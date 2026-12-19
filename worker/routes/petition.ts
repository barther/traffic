import { ApiError } from '../middleware/errors.ts';
import { json } from '../middleware/headers.ts';
import { delivery } from '../petition-mail.ts';
import type { Env, PetitionDb } from '../types.ts';

const hour = 3600;
const expiresHours = 48;
const encoder = new TextEncoder();
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const digest = async (token: string) =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token))));
const invalid = () => new ApiError(400, 'invalid_form', 'Check your name, email, ZIP code and consent.');
const unavailable = () =>
  new ApiError(503, 'unavailable', 'Signing is temporarily unavailable. Please try again later.');

async function input(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
    throw new ApiError(415, 'json_required', 'Expected JSON.');
  const reader = request.body?.getReader();
  if (!reader) throw invalid();
  const buffer = new Uint8Array(8192);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > buffer.length) {
      await reader.cancel();
      throw new ApiError(413, 'too_large', 'Request too large.');
    }
    buffer.set(value, length);
    length += value.length;
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(buffer.subarray(0, length)));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    /* Fall through without logging the request body. */
  }
  throw invalid();
}

// Fixed windows begin on the first attempt. A single conditional write keeps
// parallel requests from racing past the limit.
async function limit(db: PetitionDb, bucket: string, now: number, seconds: number, maximum: number) {
  const allowed = await db
    .prepare(
      `INSERT INTO rate_limits VALUES (?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET
      attempts=CASE WHEN expires_at<=? THEN 1 ELSE attempts+1 END,
      expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END
    WHERE expires_at<=? OR attempts<? RETURNING attempts`,
    )
    .bind(bucket, now + seconds, now, now, now, maximum)
    .first();
  if (!allowed) {
    const row = await db
      .prepare('SELECT expires_at FROM rate_limits WHERE bucket=?')
      .bind(bucket)
      .first<{ expires_at: number }>();
    throw new ApiError(429, 'rate_limited', 'Too many attempts. Please wait before trying again.', {
      'Retry-After': String(Math.max(1, (row?.expires_at ?? now + 60) - now)),
    });
  }
}

async function confirm(db: PetitionDb, request: Request, token: unknown, now: number) {
  if (typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)) {
    const row = await db
      .prepare(
        `UPDATE signatures SET status='verified', verified_at=?, token_hash=NULL,
      token_expires_at=NULL, signature_number=(SELECT COALESCE(MAX(signature_number),0)+1 FROM signatures)
      WHERE token_hash=? AND token_expires_at>? AND status='pending' RETURNING signature_number`,
      )
      .bind(now, await digest(token), now)
      .first<{ signature_number: number }>();
    if (row) return json(request, { status: 'verified', signatureNumber: row.signature_number });
  }
  throw new ApiError(
    410,
    'invalid_link',
    'This link expired, was replaced or was already used. Use your latest email or sign again.',
  );
}

function field(value: unknown, max: number) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > max ||
    Array.from(value).some((c) => c.charCodeAt(0) < 32)
  )
    throw invalid();
  return value.trim();
}

export async function petition(request: Request, env: Env, url: URL) {
  const action = url.pathname.slice('/api/petition/'.length);
  if (!['sign', 'confirm', 'count'].includes(action))
    throw new ApiError(404, 'not_found', 'Unknown petition endpoint.');
  const methods = action === 'count' ? ['GET', 'HEAD'] : ['POST'];
  if (!methods.includes(request.method))
    throw new ApiError(405, 'method_not_allowed', 'Unsupported method.', { Allow: methods.join(', ') });
  try {
    const db = env.PETITION_DB;
    const mail = delivery(env, url);
    if (!db || !mail) {
      if (action === 'count') return json(request, { verified: null });
      throw unavailable();
    }
    if (action === 'count') {
      const count = await db.prepare("SELECT COUNT(*) AS verified FROM signatures WHERE status='verified'").first();
      return json(request, count, { headers: { 'Cache-Control': 'private, max-age=30' } });
    }
    if (request.headers.get('origin') !== url.origin)
      throw new ApiError(403, 'origin', 'Use the petition page to sign.');
    const now = Math.floor(Date.now() / 1000);
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(mail.secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const hash = async (value: string) =>
      hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value))));
    const ip = await hash('ip:' + (request.headers.get('cf-connecting-ip') ?? 'unknown'));
    await limit(db, action + ':' + ip, now, hour, action === 'sign' ? 30 : 100);
    const data = await input(request);
    if (action === 'confirm') return await confirm(db, request, data.token, now);

    const first = field(data.firstName, 80);
    const last = field(data.lastName, 80);
    const email = field(data.email, 254).toLowerCase();
    const zip = field(data.zip, 5);
    const note = data.note ?? '';
    const updates = data.updates === true;
    if (
      !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) ||
      !/^\d{5}$/.test(zip) ||
      typeof note !== 'string' ||
      note.length > 500 ||
      data.consent !== true ||
      (data.website !== undefined && data.website !== '') ||
      (data.updates !== undefined && typeof data.updates !== 'boolean')
    )
      throw invalid();

    const emailHash = await hash('email:' + email);
    await limit(db, 'cooldown:' + emailHash, now, 60, 1);
    await limit(db, 'email:' + emailHash, now, hour, 5);
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    const pending = await db
      .prepare(
        `INSERT INTO signatures
      (first_name,last_name,email_hash,email,zip,note,updates_opt_in,status,token_hash,token_expires_at,created_at)
      VALUES (?,?,?,?,?,?,?,'pending',?,?,?)
      ON CONFLICT(email_hash) DO UPDATE SET first_name=excluded.first_name,last_name=excluded.last_name,
        email=excluded.email,zip=excluded.zip,note=excluded.note,updates_opt_in=excluded.updates_opt_in,
        token_hash=excluded.token_hash,token_expires_at=excluded.token_expires_at,created_at=excluded.created_at
      WHERE signatures.status='pending' RETURNING id`,
      )
      .bind(
        first,
        last,
        emailHash,
        updates ? email : null,
        zip,
        note.trim() || null,
        Number(updates),
        await digest(token),
        now + expiresHours * hour,
        now,
      )
      .first();
    // Identical response for an existing verified address. Never overwrite its consent.
    if (pending) {
      try {
        await mail.send(email, token, updates);
      } catch {
        // A failed delivery must not retain an unusable application or remove a newer resend.
        await db
          .prepare("DELETE FROM signatures WHERE status='pending' AND token_hash=?")
          .bind(await digest(token))
          .run();
        throw unavailable();
      }
    }
    return json(request, { status: 'pending', expiresHours }, { status: 202 });
  } catch (error) {
    // D1 and mail binding errors can include personal details.
    if (error instanceof ApiError) throw error;
    throw unavailable();
  }
}

export async function cleanPetition(db: PetitionDb) {
  const now = Math.floor(Date.now() / 1000);
  await db.prepare('DELETE FROM rate_limits WHERE expires_at<=?').bind(now).run();
  await db
    .prepare('DELETE FROM signatures WHERE token_expires_at<=? OR verified_at<=?')
    .bind(now, now - 365 * 24 * hour)
    .run();
}
