import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  publicDir: false,
  base: '/',
  resolve: { dedupe: ['react', 'react-dom', 'lucide-react'] },
  build: {
    outDir: 'dist', emptyOutDir: false, sourcemap: false,
    assetsDir: 'private-assets',
    rollupOptions: { input: 'botc/index.html' }
  }
});
