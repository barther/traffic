// Security and cache headers for responses the Worker produces (/api). Static assets get the same security headers
// from public/_headers; tests/integration/worker.test.ts checks the two lists agree.
import type { CachePolicy } from '../types.ts';

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ');

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

const CACHE: Record<CachePolicy, string> = {
  'no-store': 'no-store',
  revalidate: 'public, max-age=0, must-revalidate',
};

/** A JSON response with security headers, a cache policy and an optional ETag (answering If-None-Match with 304). */
export function json(
  request: Request,
  body: unknown,
  init: { status?: number; cache?: CachePolicy; etag?: string; headers?: Record<string, string> } = {},
): Response {
  const headers = new Headers({
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': CACHE[init.cache || 'no-store'],
    ...init.headers,
  });
  if (init.etag) {
    headers.set('ETag', init.etag);
    const inm = request.headers.get('If-None-Match');
    if (inm && inm.split(',').some((t) => t.trim() === init.etag)) return new Response(null, { status: 304, headers });
  }
  const text = JSON.stringify(body, null, 1);
  return new Response(request.method === 'HEAD' ? null : text, { status: init.status || 200, headers });
}
