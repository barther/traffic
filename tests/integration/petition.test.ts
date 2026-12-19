import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../../worker/index.ts';
import type { Env, PetitionMail, PetitionStatement } from '../../worker/types.ts';

const origin = 'https://petition.example.org';
const signer = {
  firstName: 'Alice',
  lastName: 'Example',
  zip: '30122',
  email: 'Alice@Example.org',
  consent: true,
  note: 'Private memory',
};
const ip = '192.0.2.10';
const send = vi.fn(async (_message: PetitionMail) => ({ messageId: 'test' }));
const pending = { status: 'pending', expiresHours: 48 };
let now: number;
let env: Env;
let db: DatabaseSync;

function api(action: string, data?: unknown, caller = origin) {
  return worker.fetch(
    new Request(origin + '/api/petition/' + action, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', origin: caller, 'cf-connecting-ip': ip },
      body: JSON.stringify(data),
    }),
    env,
  );
}
const sign = (changes = {}) => api('sign', { ...signer, ...changes });
const token = () => send.mock.calls.at(-1)![0].text.split('/petition#confirm=')[1].split('\n')[0];
const count = async () => (await api('count')).json();
const row = () => db.prepare('SELECT * FROM signatures').get();

describe('petition Worker with the D1 migration', () => {
  beforeEach(() => {
    now = 1800000000000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    db = new DatabaseSync(':memory:');
    db.exec(readFileSync('worker/migrations/0001_petition.sql', 'utf8'));
    env = {
      ENVIRONMENT: 'production',
      ASSETS: { fetch: vi.fn() },
      PETITION_ORIGIN: origin,
      PETITION_FROM_EMAIL: 'hello@example.org',
      PETITION_SECRET: 'x'.repeat(48),
      PETITION_MAIL: { send },
      PETITION_DB: {
        prepare(sql) {
          const query = db.prepare(sql);
          let args: (string | number | null)[] = [];
          const stmt: PetitionStatement = {
            bind(...values) {
              args = values;
              return stmt;
            },
            async first<T>() {
              return (query.get(...args) as T | undefined) ?? null;
            },
            async run() {
              return query.run(...args);
            },
          };
          return stmt;
        },
      },
    };
  });
  afterEach(() => {
    db.close();
    send.mockClear();
    vi.restoreAllMocks();
  });

  it('dispatches one email, only accepts explicit single-use verification, and protects the public count', async () => {
    const log = vi.spyOn(console, 'log');
    const error = vi.spyOn(console, 'error');
    expect(await count()).toEqual({ verified: 0 });
    expect(await (await sign()).json()).toEqual(pending);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({
      from: env.PETITION_FROM_EMAIL,
      to: 'alice@example.org',
      text: expect.stringContaining(origin + '/petition#confirm='),
    });
    const link = token();
    expect(link).toMatch(/^[0-9a-f]{64}$/);
    expect(row()).toMatchObject({
      status: 'pending',
      email: null,
      zip: '30122',
      updates_opt_in: 0,
      token_expires_at: now / 1000 + 172800,
    });
    expect(JSON.stringify(row())).not.toContain(link);
    expect(JSON.stringify(db.prepare('SELECT * FROM rate_limits').all())).not.toContain(ip);
    expect((await api('confirm?token=' + link)).status).toBe(405);
    expect((await api('confirm', { token: link }, 'https://elsewhere.example')).status).toBe(403);
    expect(await count()).toEqual({ verified: 0 });
    expect(await (await api('confirm', { token: link })).json()).toEqual({ status: 'verified', signatureNumber: 1 });
    expect((await api('confirm', { token: link })).status).toBe(410);
    expect(row()).toMatchObject({ status: 'verified', token_hash: null, token_expires_at: null });
    expect(await count()).toEqual({ verified: 1 });
    now += 61000;
    expect(await (await sign({ email: ' alice@EXAMPLE.ORG ', firstName: 'Other', updates: true })).json()).toEqual(
      pending,
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(row()).toMatchObject({ first_name: 'Alice', email: null, updates_opt_in: 0 });
    expect(await count()).toEqual({ verified: 1 });
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('rotates on resend and only keeps the email for requested updates', async () => {
    await sign();
    const old = token();
    now += 60000;
    await sign({ updates: true });
    expect(row()).toMatchObject({ email: 'alice@example.org', updates_opt_in: 1 });
    expect((await api('confirm', { token: old })).status).toBe(410);
    expect((await api('confirm', { token: token() })).status).toBe(200);
    await sign({ email: 'bob@example.org' });
    expect(await (await api('confirm', { token: token() })).json()).toEqual({ status: 'verified', signatureNumber: 2 });
    expect(await count()).toEqual({ verified: 2 });
  });

  it('rejects invalid and expired links and purges expired data', async () => {
    await sign();
    await api('confirm', { token: token() });
    await sign({ email: 'second@example.org' });
    now += 48 * 3600000;
    expect((await api('confirm', { token: token() })).status).toBe(410);
    expect((await api('confirm', { token: 'invalid' })).status).toBe(410);
    now += 3600000; // Let the new rate window for the invalid POSTs expire too.
    await worker.scheduled({}, env);
    expect(db.prepare('SELECT status FROM signatures').all()).toEqual([{ status: 'verified' }]);
    expect(db.prepare('SELECT * FROM rate_limits').all()).toEqual([]);
    now += 365 * 24 * 3600000;
    await worker.scheduled({}, env);
    expect(row()).toBeUndefined();
  });

  it('rejects missing consent, invalid fields, honeypots, oversized requests and cross-site submissions', async () => {
    for (const changes of [
      { consent: false },
      { consent: undefined },
      { website: 'spam' },
      { zip: '3012' },
      { note: 'x'.repeat(501) },
      { firstName: ' ' },
      { lastName: null },
      { email: '@bad' },
      { updates: 'yes' },
    ]) {
      expect((await sign(changes)).status).toBe(400);
    }
    expect((await sign({ note: 'x'.repeat(9000) })).status).toBe(413);
    expect((await api('sign', signer, 'https://elsewhere.example')).status).toBe(403);
    expect(row()).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('enforces both email cooldown and independent IP limits', async () => {
    await sign();
    const retry = await sign({ email: 'ALICE@EXAMPLE.ORG' });
    expect(retry.status).toBe(429);
    expect(retry.headers.get('retry-after')).toBe('60');
    for (let i = 0; i < 28; i++) expect((await sign({ email: i + '@example.org' })).status).toBe(202);
    expect((await sign({ email: 'fresh@example.org' })).status).toBe(429);
    now += 3600000;
    expect((await sign()).status).toBe(202);
  });

  it('stays closed without the production binding and sanitizes provider failures', async () => {
    const log = vi.spyOn(console, 'error');
    send.mockRejectedValueOnce(new Error(signer.email));
    const failed = await sign();
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain(signer.email);
    expect(log).not.toHaveBeenCalled();
    expect(row()).toBeUndefined();
    env.PETITION_MAIL = undefined;
    expect(await count()).toEqual({ verified: null });
    expect((await sign()).status).toBe(503);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
