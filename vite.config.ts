// Vite builds the interactive page into dist/client, which the Cloudflare Worker serves as static assets.
// During development `npm run dev` serves the page with hot reload and proxies /api to `wrangler dev` (port 8787)
// when it is running; the page itself never needs the API.
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { SECURITY_HEADERS } from './worker/middleware/headers.ts';

/**
 * The study findings and the assumptions block, kept as their own files under src/ui/study/, are written into
 * index.html in place of their <template> mount points when the page is built or served. They are part of the HTML,
 * as in the legacy page, so they read without JavaScript.
 */
const STUDY_CONTENT = [
  { mount: '<template id="study-findings"></template>', file: 'src/ui/study/findings.html' },
  { mount: '<template id="study-assumptions"></template>', file: 'src/ui/study/assumptions.html' },
];

function studyContent(): Plugin {
  return {
    name: 'sweetwater-study-content',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        for (const { mount, file } of STUDY_CONTENT) {
          if (html.split(mount).length !== 2) throw new Error(`index.html must contain ${mount} exactly once`);
          const content = readFileSync(new URL(file, import.meta.url), 'utf8').trimEnd();
          html = html.replace(mount, () => content);
        }
        return html;
      },
    },
    // The dev server reloads the page when either file changes (they are not modules, so hot update misses them).
    handleHotUpdate({ file, server }) {
      if (STUDY_CONTENT.some((c) => file.endsWith('/' + c.file))) server.ws.send({ type: 'full-reload' });
    },
  };
}

export default defineConfig({
  root: '.',
  plugins: [studyContent()],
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
          // Only the library itself. Its example modules (the glTF loader the model check imports on demand) stay
          // with the code that asks for them, so the default page does not download them.
          if (id.includes('node_modules/three/build/')) return 'three';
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
