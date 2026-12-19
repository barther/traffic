// The Cloudflare Worker: serves the compiled page through Workers Static Assets and the study and petition APIs.
// Static files never reach this code (wrangler.jsonc: run_worker_first is only /api and /api/*). The simulation always
// runs in the visitor's browser; nothing here executes it.
import { ApiError, errorResponse } from './middleware/errors.ts';
import { petition, cleanPetition } from './routes/petition.ts';
import { health } from './routes/health.ts';
import { version } from './routes/version.ts';
import { profiles, results, summary } from './routes/study.ts';
import type { Env, Handler } from './types.ts';

interface Route {
  pattern: RegExp;
  handler: Handler;
}

/** A route for a path with optional :name segments (one path segment each). */
const route = (path: string, handler: Handler): Route => ({
  pattern: new RegExp('^' + path.replace(/:([a-z]+)/g, '(?<$1>[A-Za-z0-9_-]+)') + '/?$'),
  handler,
});

export const ROUTES: Route[] = [
  route('/api/health', health),
  route('/api/version', version),
  route('/api/study/summary', summary),
  route('/api/study/profiles', profiles),
  route('/api/study/results', results),
  route('/api/study/results/:id', results),
];

/**
 * Whether a path belongs to the API. /api itself is included, so that it gets the JSON error contract (404, or 405 for
 * other methods) rather than the asset layer's HTML 404 page; wrangler.jsonc routes the same paths to the Worker.
 */
export const isApiPath = (pathname: string): boolean => pathname === '/api' || pathname.startsWith('/api/');

export default {
  async scheduled(_event: unknown, env: Env) {
    if (env.PETITION_DB) await cleanPetition(env.PETITION_DB);
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!isApiPath(url.pathname)) return env.ASSETS.fetch(request);
    try {
      if (url.pathname.startsWith('/api/petition/')) return await petition(request, env, url);
      if (request.method !== 'GET' && request.method !== 'HEAD')
        throw new ApiError(
          405,
          'method_not_allowed',
          `${request.method} is not supported; the study API is read-only`,
          {
            Allow: 'GET, HEAD',
          },
        );
      for (const r of ROUTES) {
        const m = r.pattern.exec(url.pathname);
        if (m) return await r.handler({ request, env, url, params: { ...m.groups } });
      }
      throw new ApiError(404, 'not_found', `No API endpoint at ${url.pathname}`);
    } catch (e) {
      return errorResponse(request, e);
    }
  },
};
