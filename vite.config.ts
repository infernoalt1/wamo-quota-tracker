import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const privateNames = 'play|game|decrypto|mafia|wardmoor|eldyn|medium|categories|sketch-party|wavelength|botc|cookieclicker|hollowknight|rb|vm|interstellar|rammerhead|ravenswood|private-assets|remote-desktop';
// Block source/public aliases before Vite's Windows filesystem can resolve them.
const privateSegment = new RegExp('(?:^|/)(?:' + privateNames + ')(?:/|$)', 'i');
const canonicalPrivate = new RegExp('^/(?:' + privateNames + ')(?:/|$)');
function sourceGuard(req: { url?: string }, res: import('node:http').ServerResponse, next: () => void) {
  try {
    const pathname = decodeURIComponent(new URL('http://localhost' + (req.url || '/')).pathname).replace(/\\/g, '/');
    if (pathname.toLowerCase().includes('private-lobby.html') || (privateSegment.test(pathname) && !canonicalPrivate.test(req.url || ''))) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('<!doctype html><html lang="en"><title>Page not found</title><h1>Page not found</h1></html>');
      return;
    }
  } catch { res.writeHead(404); res.end(); return; }
  next();
}

// Private content is served exclusively by the authenticated Node server.
export default defineConfig({
  plugins: [react(), {
    name: 'private-source-boundary',
    configureServer(server) { server.middlewares.use(sourceGuard); },
    configurePreviewServer(server) { server.middlewares.use(sourceGuard); }
  }],
  server: {
    host: '127.0.0.1',
    proxy: {
      '^/(?:auth|api|play|game|decrypto|mafia|wardmoor|eldyn|medium|categories|sketch-party|wavelength|botc|cookieclicker|hollowknight|rb|vm|interstellar|rammerhead|private-assets)(?:/|$)': {
        target: 'http://127.0.0.1:3000', ws: true
      }
    },
    fs: { deny: ['.env', '.env.*', '**/.git/**', '**/game/**', '**/decrypto/**', '**/mafia/**', '**/wardmoor/**', '**/eldyn/**', '**/medium/**', '**/categories/**', '**/sketch-party/**', '**/wavelength/**', '**/botc/**', '**/cookieclicker/**', '**/hollowknight/**', '**/rb/**', '**/vm/**', '**/interstellar/**', '**/rammerhead/**', '**/ravenswood/**', '**/dist/**', '**/remote-desktop/**'] }
  },
  preview: { host: '127.0.0.1' },
  resolve: { dedupe: ['react', 'react-dom', 'lucide-react'] },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false, manifest: true }
});
