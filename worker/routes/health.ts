// GET /api/health: liveness. Touches nothing but the Worker itself.
import { json } from '../middleware/headers.ts';
import type { Handler } from '../types.ts';

export const health: Handler = ({ request, env }) =>
  json(
    request,
    { status: 'ok', environment: env.ENVIRONMENT || 'development', time: new Date().toISOString() },
    { cache: 'no-store' },
  );
