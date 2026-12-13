// Vite builds the interactive page into dist/client, which the Cloudflare Worker serves as static assets.
// During development `npm run dev` serves the page with hot reload and proxies /api to `wrangler dev` (port 8787)
// when it is running; the page itself never needs the API.
import { defineConfig } from 'vite';
import { SECURITY_HEADERS } from './worker/middleware/headers.ts';

export default defineConfig({
  root: '.',
  publicDir: 'public',
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    assetsDir: 'assets',
    target: 'es2022',
    sourcemap: true,
    // Three.js r128 is large; it is one cacheable, fingerprinted chunk.
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three';
          return undefined;
        },
      },
    },
  },
  worker: {
    format: 'es',
  },
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false },
    },
  },
  // The preview server sends the production security headers (the same list as public/_headers), so the browser
  // smoke test sees the Content-Security-Policy the deployed site will have. The dev server does not: Vite's hot
  // reload injects styles the policy would block.
  preview: {
    port: 4173,
    headers: { ...SECURITY_HEADERS },
  },
});
