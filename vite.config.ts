// Vite builds the interactive page into dist/client, which the Cloudflare Worker serves as static assets.
// During development `npm run dev` serves the page with hot reload and proxies /api to `wrangler dev` (port 8787)
// when it is running. Test signing directly on the local Worker origin.
import { technical, workspaceShell } from './scripts/site/technical.ts';
import { downloads } from './scripts/site/study-data.ts';
import { pageHTML, title } from './src/campaign/pages.ts';
import type { Page } from './src/campaign/shell.ts';
import { readFileSync } from 'node:fs';
import { defineConfig, type Connect, type Plugin } from 'vite';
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

/**
 * The label above the study findings: which simulation version produced the published results the findings report,
 * read from the index of published results (every dataset records its version). It is written into the HTML, so it
 * reads without JavaScript, and it is the same on every version's page: the results are of the version that produced
 * them, whichever version the page above runs.
 */
export function studyVersionLabel(): string {
  const index = JSON.parse(readFileSync(new URL('study/results/published/index.json', import.meta.url), 'utf8')) as {
    datasets: { id: string; simulationVersion?: string }[];
  };
  const versions = [...new Set(index.datasets.map((d) => d.simulationVersion ?? 'unknown'))].sort();
  const named = versions.map((v) => `<a href="/?simulation=${v}">simulation ${v}</a>`).join(' and ');
  return (
    `<p class="study-version" id="study-version">The study results below are the published results of ${named}, ` +
    'run on the schematic model of the intersection. They are not results of the reconstructed-site simulation. ' +
    'See the <a href="/study/findings#s5-1">3.1.8 design-hour comparison</a> and <a href="/data">2.0.0 corrected datasets</a>.</p>'
  );
}

const redirectStudySection: Connect.NextHandleFunction = (req, res, next) => {
  const section = req.url?.split('?')[0].match(/^\/study\/(site|demand|proposal)\/?$/)?.[1];
  if (!section) return next();
  res.writeHead(301, { Location: `/study#${section}` });
  res.end();
};

function studyContent(): Plugin {
  const files = downloads();
  return {
    name: 'sweetwater-study-content',
    generateBundle() {
      for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source });
    },
    configurePreviewServer(server) {
      server.middlewares.use(redirectStudySection);
      // Static preview has no Worker or database. Never proxy signers to another process.
      server.middlewares.use('/api/petition/count', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end('{"verified":null}');
      });
    },
    configureServer(server) {
      server.middlewares.use(redirectStudySection);
      server.middlewares.use((req, res, next) => {
        const path = req.url?.slice(1) ?? '';
        const asset = files.get(path);
        if (asset === undefined) return next();
        res.setHeader('Content-Type', path.endsWith('.csv') ? 'text/csv' : 'application/json');
        res.end(asset);
      });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const route = html.match(/data-study="([a-z]+)"/)?.[1];
        if (route === 'simulation') return html.replace('<template id="campaign"></template>', workspaceShell);
        const page = (html.match(/data-route="(demo|study|petition)"/)?.[1] ?? 'home') as Page;
        const studyPage = route === 'findings' ? 'Findings' : route === 'study' ? 'Engineering brief' : 'Data';
        const pathname = route === 'findings' ? '/study/findings' : '/' + (route ?? page);
        html = html
          .replace('<title>Campaign</title>', () => `<title>${title(page)}${route ? ' · ' + studyPage : ''}</title>`)
          .replace('<template id="campaign"></template>', () =>
            pageHTML(page, route ? technical(route) : undefined, pathname),
          );
        if (page !== 'home') return html;
        for (const { mount, file } of STUDY_CONTENT) {
          if (html.split(mount).length !== 2) throw new Error(`index.html must contain ${mount} exactly once`);
          const content = readFileSync(new URL(file, import.meta.url), 'utf8').trimEnd();
          const label = file.endsWith('findings.html') ? studyVersionLabel() + '\n' : '';
          html = html.replace(mount, () => label + content);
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
      input: [
        'index.html',
        'demo.html',
        'petition.html',
        'study.html',
        'study/findings.html',
        'simulation.html',
        'data.html',
      ],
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
    proxy: {},
    headers: { ...SECURITY_HEADERS },
  },
});
