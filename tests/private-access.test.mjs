import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { createQuickEntry } from '../quick-entry.mjs';
import { createPrivateAccess, privateRoots, notFound, notFoundBody, isPrivate } from '../private-access.mjs';

async function fixture(t) {
  const sessions = new Map();
  let permission = true;
  const pool = { async query(sql, args) {
    if (sql.startsWith('INSERT')) sessions.set(args[0], { expires: Date.now() + 365 * 86400000 });
    if (sql.startsWith('DELETE')) sessions.delete(args[0]);
    const session = sessions.get(args[0]);
    return { rowCount: session && permission && session.expires > Date.now() ? 1 : 0 };
  } };
  const access = createPrivateAccess(pool, { secure: false, intervalMs: 20 });
  const app = express();
  app.use(access.middleware);
  app.post('/auth/entrance', access.unlock);
  app.post('/logout', async (req, res) => { await access.logout(req, res); res.end(); });
  app.get('/mafia/events', (_req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('data: ready\n\n'); });
  app.get('/mafia/*', (_req, res) => res.end('private content'));
  app.get('/', (_req, res) => res.end('tracker'));
  app.use(notFound);
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, ws => ws.send('connected')));
  access.protectUpgrades(server);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { access.close(); for (const ws of wss.clients) ws.terminate(); wss.close(); server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = async () => (await fetch(base + '/auth/entrance', { method: 'POST', headers: { 'X-Wamo-Entry': 'five-clicks' } })).headers.get('set-cookie').split(';')[0];
  return { base, login, revoke: () => { permission = false; }, expire: () => { for (const value of sessions.values()) value.expires = 0; } };
}

test('all private paths, assets, invitations, aliases and malformed URLs are classified', () => {
  for (const root of privateRoots) for (const suffix of ['', '/', '/room/ABC', '/app.js']) assert.equal(isPrivate('/' + root + suffix), true);
  for (const path of ['/MAFIA/app.js', '/%6dafia/app.js', '/api/vm/socket', '/private-assets/a.js', '//cookieclicker/main.js', '/x/%2e%2e/hollowknight/index.html', '/x%2f..%2fbotc/index.html', '/%zz']) assert.equal(isPrivate(path), true);
  for (const path of ['/', '/auth/login', '/api/problems', '/assets/index.js']) assert.equal(isPrivate(path), false);
});
test('browsers without the entrance cookie receive the same real 404 as a missing URL', async t => {
  const f = await fixture(t);
  for (const cookie of ['', 'token=ordinary-account', 'wamo_session=invalid']) {
    for (const path of ['/missing', ...privateRoots.map(root => '/' + root + '/app.js'), '/mafia/room/ABC', '/api/vm']) {
      const res = await fetch(f.base + path, { headers: { cookie }, redirect: 'manual' });
      assert.equal(res.status, 404, path);
      assert.equal(await res.text(), notFoundBody);
      assert.equal(res.headers.get('location'), null);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    }
    assert.equal(await (await fetch(f.base + '/', { headers: { cookie } })).text(), 'tracker');
  }
});
test('entrance works without an account; logout and expired cookies close access', async t => {
  const f = await fixture(t);
  let cookie = await f.login();
  assert.equal((await fetch(f.base + '/mafia/app.js', { headers: { cookie } })).status, 200);
  await fetch(f.base + '/logout', { method: 'POST', headers: { cookie } });
  assert.equal((await fetch(f.base + '/mafia/app.js', { headers: { cookie } })).status, 404);
  cookie = await f.login(); f.expire();
  assert.equal((await fetch(f.base + '/mafia/app.js', { headers: { cookie } })).status, 404);
  cookie = await f.login(); f.revoke();
  assert.equal((await fetch(f.base + '/mafia/app.js', { headers: { cookie } })).status, 404);
});
test('WebSocket upgrade denied before handlers; active sockets close on revocation', async t => {
  const f = await fixture(t);
  const url = f.base.replace('http:', 'ws:') + '/mafia/ws';
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.on('unexpected-response', (_req, res) => { assert.equal(res.statusCode, 404); res.resume(); resolve(); });
    ws.on('open', () => { ws.terminate(); reject(new Error('Unauthorized upgrade')); });
    ws.on('error', reject);
  });
  const cookie = await f.login();
  const ws = new WebSocket(url, { headers: { cookie } });
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const closed = new Promise(resolve => ws.once('close', resolve));
  f.revoke();
  await closed;
});
test('revoked event streams terminate', async t => {
  const f = await fixture(t);
  const cookie = await f.login();
  const response = await fetch(f.base + '/mafia/events', { headers: { cookie } });
  const reader = response.body.getReader();
  await reader.read();
  f.revoke();
  await assert.rejects(reader.read());
});


test('five clicks unlock once, slow clicks reset, and opening requests do not overlap', async () => {
  let time = 10000, opens = 0, complete;
  const click = createQuickEntry(() => { opens++; return new Promise(resolve => complete = resolve); }, () => time);
  for (let i = 0; i < 4; i++) { await click(); time += 150; }
  assert.equal(opens, 0);
  const opening = click();
  assert.equal(opens, 1);
  for (let i = 0; i < 5; i++) await click();
  assert.equal(opens, 1);
  complete(); await opening;
  for (let i = 0; i < 4; i++) { time += 3000; await click(); }
  assert.equal(opens, 1);
  for (let i = 0; i < 3; i++) { time += 100; await click(); }
  const second = click();
  assert.equal(opens, 2);
  complete(); await second;
});

test('entrance persists for a year, needs no account, and rejects accidental requests', async t => {
  const f = await fixture(t);
  assert.equal((await fetch(f.base + '/auth/entrance', { method: 'POST' })).status, 404);
  const response = await fetch(f.base + '/auth/entrance', { method: 'POST', headers: { 'X-Wamo-Entry': 'five-clicks' } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { location: '/play/' });
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /Max-Age=31536000/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.equal((await fetch(f.base + '/mafia/app.js', { headers: { cookie: cookie.split(';')[0] } })).status, 200);
});
