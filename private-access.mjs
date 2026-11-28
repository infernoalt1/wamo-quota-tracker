import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { posix } from 'node:path';

export const privateRoots = ['game', 'decrypto', 'mafia', 'wardmoor', 'eldyn', 'medium', 'categories', 'sketch-party', 'wavelength', 'botc', 'cookieclicker', 'hollowknight', 'rb', 'vm', 'interstellar', 'rammerhead', 'ravenswood', 'private-assets'];
export const notFoundBody = '<!doctype html><html lang="en"><title>Page not found</title><h1>Page not found</h1></html>';
export function notFound(_req, res) {
  res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(notFoundBody);
}
export function isPrivate(url = '/') {
  try {
    const pathname = posix.normalize(decodeURIComponent(new URL('http://localhost' + url).pathname).replaceAll('\\', '/')).toLowerCase();
    return privateRoots.some(root => pathname === '/' + root || pathname.startsWith('/' + root + '/')) || /^\/api\/vm(?:\/|$)/.test(pathname);
  } catch { return true; }
}
const hash = value => createHash('sha256').update(value).digest('hex');
export function createPrivateAccess(pool, { secure = process.env.NODE_ENV === 'production', intervalMs = 2000 } = {}) {
  const cookieName = secure ? '__Host-wamo_session' : 'wamo_session';
  const cookie = req => (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const active = new Set();
  async function allowed(req) {
    const token = cookie(req);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return false;
    try {
      const result = await pool.query(`SELECT 1 FROM private_sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > NOW() AND u.private_access = TRUE AND u.role <> 'guest'`, [hash(token)]);
      return result.rowCount === 1;
    } catch { return false; }
  }
  function setCookie(res, token, maxAge) {
    res.setHeader('Set-Cookie', `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
  }
  async function logout(req, res) {
    const token = cookie(req);
    if (token) await pool.query('DELETE FROM private_sessions WHERE token_hash = $1', [hash(token)]);
    setCookie(res, '', 0);
    await sweep();
  }
  async function issue(req, res, user) {
    await logout(req, res);
    if (!user.private_access || user.role === 'guest') return;
    const token = randomBytes(32).toString('hex');
    await pool.query("INSERT INTO private_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL '4 hours')", [hash(token), user.id]);
    setCookie(res, token, 4 * 60 * 60);
  }
  function track(req, connection) {
    const entry = { req, connection };
    active.add(entry);
    connection.once('close', () => active.delete(entry));
    if ('writableEnded' in connection) connection.once('finish', () => active.delete(entry));
  }
  async function sweep() {
    await Promise.all([...active].map(async entry => {
      if (!await allowed(entry.req)) { entry.connection.destroy(); active.delete(entry); }
    }));
  }
  const timer = setInterval(sweep, intervalMs);
  timer.unref();
  async function middleware(req, res, next) {
    if (!isPrivate(req.url)) return next();
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Cookie');
    if (!await allowed(req)) return notFound(req, res);
    track(req, res);
    next();
  }
  // Install after game registration: no upgrade listener runs before authorization.
  function protectUpgrades(server) {
    const listeners = server.listeners('upgrade');
    server.removeAllListeners('upgrade');
    server.on('upgrade', async (req, socket, head) => {
      // The native home connector has its own server-side bearer credential;
      // it cannot carry a browser cookie. The relay validates it again.
      const machineToken = process.env.VM_AGENT_TOKEN;
      if (req.url === '/api/vm/agent' && !req.headers.origin && machineToken &&
          timingSafeEqual(Buffer.from(hash(req.headers.authorization || '')), Buffer.from(hash('Bearer ' + machineToken)))) {
        for (const listener of listeners) listener.call(server, req, socket, head);
        return;
      }
      if (!isPrivate(req.url) || !await allowed(req)) {
        socket.end(`HTTP/1.1 404 Not Found\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: ${Buffer.byteLength(notFoundBody)}\r\nConnection: close\r\n\r\n${notFoundBody}`);
        return;
      }
      track(req, socket);
      for (const listener of listeners) listener.call(server, req, socket, head);
    });
    server.once('close', () => clearInterval(timer));
  }
  return { middleware, allowed, issue, logout, protectUpgrades, close: () => clearInterval(timer) };
}
