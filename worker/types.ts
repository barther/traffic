// Types of the Cloudflare Worker (the server side that serves the site; not a browser Web Worker).

/** The static-assets binding (a Cloudflare Fetcher; only fetch() is used, so tests can supply a stand-in). */
export interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  PETITION_DB?: PetitionDb;
  PETITION_SECRET?: string;
  PETITION_ORIGIN?: string;
  PETITION_FROM_EMAIL?: string;
  PETITION_MAIL?: { send(message: PetitionMail): Promise<unknown> };
  /** Workers Static Assets: the compiled page in dist/client. */
  ASSETS: AssetsBinding;
  /** development | preview | production (wrangler.jsonc vars). */
  ENVIRONMENT: string;
}

/** Contents of dist/client/build-info.json, written by scripts/build/write-build-info.ts. */
export interface BuildInfo {
  app: string;
  appVersion: string;
  simulationVersion: string;
  pageSimulationVersion: string;
  legacyCoreSha256: string;
  buildTimestamp: string;
  gitCommit: string | null;
  gitDirty: boolean | null;
}

export type CachePolicy = 'no-store' | 'revalidate';

export interface RouteContext {
  request: Request;
  env: Env;
  url: URL;
  params: Record<string, string>;
}

export type Handler = (c: RouteContext) => Promise<Response> | Response;

// The subset used by the petition, also implemented by the in-memory SQLite tests.
export interface PetitionStatement {
  bind(...values: (string | number | null)[]): PetitionStatement;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}
export interface PetitionDb {
  prepare(query: string): PetitionStatement;
}
export interface PetitionMail {
  from: string;
  to: string;
  subject: string;
  text: string;
}
