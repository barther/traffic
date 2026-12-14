// Structured errors: every failure under /api is JSON {error: {status, code, message, requestId}}; no stack traces.
import { json } from './headers.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly headers: Record<string, string>;
  constructor(status: number, code: string, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

export function errorResponse(request: Request, e: unknown): Response {
  const requestId = request.headers.get('cf-ray') || crypto.randomUUID();
  if (e instanceof ApiError)
    return json(
      request,
      { error: { status: e.status, code: e.code, message: e.message, requestId } },
      { status: e.status, headers: e.headers },
    );
  console.error(JSON.stringify({ level: 'error', requestId, message: e instanceof Error ? e.message : String(e) }));
  return json(
    request,
    { error: { status: 500, code: 'internal_error', message: 'Internal error', requestId } },
    { status: 500 },
  );
}
