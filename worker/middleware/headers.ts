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
  "frame-src 'none'",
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

const ENCODER = new TextEncoder();

/**
 * 64-bit FNV-1a of the UTF-8 bytes of a string, as 16 hex digits. Deterministic and synchronous; it identifies a
 * response body for caching and is not a security measure. The 64-bit state is kept in two 32-bit halves so every
 * intermediate value stays an exact integer in a double.
 */
export function fnv1a64(text: string): string {
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  for (const byte of ENCODER.encode(text)) {
    lo ^= byte;
    // Multiply by the FNV prime 2^40 + 0x1b3, modulo 2^64.
    const low = (lo >>> 0) * 0x1b3;
    hi = (hi * 0x1b3 + Math.floor(low / 0x100000000) + (lo << 8)) >>> 0;
    lo = low >>> 0;
  }
  return hi.toString(16).padStart(8, '0') + lo.toString(16).padStart(8, '0');
}

/** The weak entity tag of a response body. */
export const etagOf = (text: string): string => `W/"${fnv1a64(text)}"`;

const opaque = (tag: string): string => tag.replace(/^W\//, '');

/**
 * Whether an If-None-Match header matches the current entity tag, by the weak comparison RFC 9110 (13.1.2) requires:
 * W/"x" and "x" match. The header may list several tags; `*` matches any current representation.
 */
export function ifNoneMatch(header: string | null, etag: string): boolean {
  if (header == null) return false;
  if (header.trim() === '*') return true;
  return (header.match(/(?:W\/)?"[^"]*"/g) ?? []).some((t) => opaque(t) === opaque(etag));
}

/** Serialized bodies and their tags, by memo key: kept for the life of the Worker isolate. */
const MEMO = new Map<string, { text: string; etag: string }>();

/** Forgets every memoized body. Only tests need it: they change bundled data in place, which a deployment cannot. */
export const forgetMemoizedBodies = (): void => MEMO.clear();

/**
 * A JSON response with security headers and a cache policy. A `revalidate` response carries a weak ETag computed from
 * the exact serialized body, so the tag changes whenever any byte of the body changes; a successful response whose
 * tag matches If-None-Match is answered with 304. `no-store` responses (health, errors) carry no ETag.
 *
 * `memo` names a body built only from data bundled with the Worker, which therefore never changes while the isolate
 * lives: it is serialized and tagged once, and later requests (HEAD and 304 included) reuse the text and the tag. A
 * body that depends on anything else (the request's filters, a fetched asset, the time) must not be given one.
 */
export function json(
  request: Request,
  body: unknown,
  init: { status?: number; cache?: CachePolicy; headers?: Record<string, string>; memo?: string } = {},
): Response {
  const cache = init.cache ?? 'no-store';
  const status = init.status ?? 200;
  const headers = new Headers({
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': CACHE[cache],
    ...init.headers,
  });
  let text: string;
  let etag: string | undefined;
  const memo = init.memo === undefined ? undefined : MEMO.get(init.memo);
  if (memo) ({ text, etag } = memo);
  else {
    text = JSON.stringify(body, null, 1);
    if (init.memo !== undefined) {
      etag = etagOf(text);
      MEMO.set(init.memo, { text, etag });
    }
  }
  if (cache === 'revalidate') {
    etag ??= etagOf(text);
    headers.set('ETag', etag);
    if (status >= 200 && status < 300 && ifNoneMatch(request.headers.get('If-None-Match'), etag))
      return new Response(null, { status: 304, headers });
  }
  return new Response(request.method === 'HEAD' ? null : text, { status, headers });
}
