# Hosting on Cloudflare

One Cloudflare Worker with Workers Static Assets serves everything (`wrangler.jsonc`). No database, KV, R2, Durable
Object, queue or paid feature is used, and no route or custom domain is configured.

## What is served

- **Static assets** (`dist/client`, from `npm run build`): the page, fingerprinted JavaScript, CSS and fonts under
  `/assets/`, `build-info.json` and `404.html`. The asset layer serves them directly; the Worker is not invoked for
  them (`run_worker_first` is only `/api/*`). Source maps are built but not uploaded (`public/.assetsignore`).
- **`/api/*`** (`worker/index.ts`): read-only JSON.

| Endpoint                     | Returns                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| `GET /api/health`            | `{status, environment, time}`, never cached                                                             |
| `GET /api/version`           | app version, simulation version, legacy core hash, build timestamp, git commit (from `build-info.json`) |
| `GET /api/study/summary`     | the model notice, the lead-vehicle criterion count and headline rows from the published baseline        |
| `GET /api/study/profiles`    | every GDOT design hour: volumes by movement, truck percentages, best plans and sources                  |
| `GET /api/study/results`     | the index of published datasets with their provenance                                                   |
| `GET /api/study/results/:id` | one dataset; filter with `?profile=`, `stage=`, `plan=`, `tag=`, `scenario=`, `variant=`, `load=`       |

The data are the curated datasets in `study/results/published/`, bundled into the Worker at build time
(`worker/data/published.ts`). The Worker never runs a simulation; heavy computation stays in the browser or in the
headless study runner.

## Headers

- Security headers on every response: Content-Security-Policy (`default-src 'self'`, no inline script or style, no
  third-party origins), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`,
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `X-Frame-Options: SAMEORIGIN` and HSTS. Static assets
  get them from `public/_headers`; API responses from `worker/middleware/headers.ts`. `tests/integration/worker.test.ts`
  checks the two lists match.
- Caching: fingerprinted `/assets/*` are `immutable` for a year; the page, `build-info.json` and `/data/*` revalidate on
  every load; API responses revalidate with ETags (`304` on a match), except `/api/health` (`no-store`).
- Note: `_headers` applies to every response under a path, so a request for a missing file under `/assets/` returns
  the 404 page with the immutable cache header. Fingerprinted names are only referenced by the page of the same
  build, so this is not expected to matter.

## Errors

Every API error is `{"error": {"status", "code", "message", "requestId"}}` with the right status: 404 for unknown
endpoints or datasets, 405 (with `Allow: GET, HEAD`) for anything but GET and HEAD, 500 without internal detail for
unexpected failures (logged with the request id). Unknown page paths get `404.html`.

## Local development

No Cloudflare account or credentials are needed.

```bash
npm run dev          # Vite on http://localhost:5173 (proxies /api to 8787 if wrangler dev is running)
npm run build        # dist/client + build-info.json
npx wrangler dev     # Worker + static assets in the local Workers runtime, http://localhost:8787
```

`npx wrangler deploy --dry-run --outdir dist/worker` bundles the Worker without deploying (CI does this).

## Environments

`wrangler.jsonc` defines the default (development, `sweetwater-signal-study-dev`), `preview`
(`sweetwater-signal-study-preview`, workers.dev and preview URLs) and `production` (`sweetwater-signal-study`,
workers.dev only). They differ only in name and the `ENVIRONMENT` variable.

## Deployment (not enabled)

Nothing in this repository has been deployed. `.github/workflows/deploy.yml` deploys only when the repository
variable `DEPLOY_ENABLED` is `true` and the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set. Pushes
to `main` then deploy to `DEPLOY_TARGET` (`preview` unless set to `production`); a manual run chooses the target.
Configure GitHub environments named `preview` and `production` with required reviewers to gate them. The API token
needs only the "Workers Scripts: Edit" permission on the one account. Adding a custom domain or route is a change to
`wrangler.jsonc` that needs the domain owner's authorization.

Manual deployment by someone authorized: `npm run deploy:preview` or `npm run deploy:production` with the two
variables in the environment.
