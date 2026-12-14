# Hosting on Cloudflare

One Cloudflare Worker with Workers Static Assets serves everything (`wrangler.jsonc`). No database, KV, R2, Durable
Object, queue or paid feature is used, and no route or custom domain is configured.

## What is served

- **Static assets** (`dist/client`, from `npm run build`): the page, fingerprinted JavaScript, CSS and fonts under
  `/assets/`, `build-info.json` and `404.html`. The asset layer serves them directly; the Worker is not invoked for
  them (`run_worker_first` is only `/api` and `/api/*`). The page's source maps are built but not uploaded as assets
  (`public/.assetsignore`); the Worker's own source maps go to Cloudflare for stack traces (`upload_source_maps`) and
  are not served.
- **`/api` and `/api/*`** (`worker/index.ts`): read-only JSON. `/api/*` does not match `/api` itself, so both are
  listed in `run_worker_first`, and `isApiPath()` in `worker/index.ts` treats the same paths as the API.

| Endpoint                     | Returns                                                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`            | `{status, environment, time}`, never cached                                                                                |
| `GET /api/version`           | app, simulation and build simulation versions, legacy core hash, build time, git commit, `gitDirty`, environment           |
| `GET /api/study/summary`     | the notice, the lead-vehicle criterion count, the dataset index and headline baseline rows (`stopsInZone`: below)          |
| `GET /api/study/profiles`    | a notice (model inputs and model output); every GDOT design hour's volumes by movement, truck percentages and best plans   |
| `GET /api/study/results`     | the notice and the index of published datasets with their provenance                                                       |
| `GET /api/study/results/:id` | the dataset's notice and the dataset; filter with `?profile=`, `stage=`, `plan=`, `tag=`, `scenario=`, `variant=`, `load=` |

The data are the curated datasets in `study/results/published/`, bundled into the Worker at build time
(`worker/data/published.ts`). The Worker never runs a simulation; heavy computation stays in the browser or in the
headless study runner.

Every successful `/api/study/*` response has a top-level `notice` saying what its data are, and that they are not field
measurements: simulated results (model output), a calculation, or model input. Each dataset also keeps its own
`provenance.note`. A dataset's notice follows the engine its provenance records (`provenance.engine`, written by
`study/runner/publish.ts`), never its id (`producedBy()` and `datasetNotice()` in `worker/routes/study.ts`):

- the simulation engine (`... (src/simulation)`): the simulated-results notice;
- a formula (today the Webster dataset, `Webster formula (study/analysis/stats.ts)`): a notice that it is a
  calculation from model inputs and assumptions, that the simulation model was not run, and that it is not simulated
  results or field measurements;
- any other engine: a notice that claims neither and points to the provenance. No published dataset has one;
  `tests/integration/worker.test.ts` fails if one is published.

The results index and the summary list every dataset, so their notice is the simulated-results notice followed by the
datasets whose engine is not the simulation engine, named as exceptions.

Stops in the clear zone (from the Temple Street stop line to the far side of US 78) are counted by the engine only
under the unified signal (stage 4; `src/simulation/vehicles.ts`). In the published rows for stages 1 to 3, `zoneStops`
and `zoneSec` are therefore 0 whether or not vehicles stood there: not a count. The rows are served as published, and
the notice of every dataset whose rows have those fields says so. In the summary, `stopsInZone` is `null` for stages 1
to 3 (existing signal and detection pilot) and the count only for stage 4, and the summary's notice explains the
`null`.

`/api/study/profiles` keeps the sources of the two kinds of data apart: `volumesSources` (the GDOT concept report the
volumes were digitized from) and `bestPlansBasis` (`model-output`) with `bestPlansSources` (the timing search on the
model), both resolved through `data/reference/sources.json`, so the timing plans are never attributed to the report.
Dataset ids are looked up as own properties only, so a name such as `constructor` or `__proto__` is an unknown dataset
(404).

`gitDirty` is `true` when the build's working tree had changes to tracked files or untracked files that are not
ignored, `false` when it was clean, and `null` only when git could not be run (`scripts/build/write-build-info.ts`).

## Headers

- Security headers on every response: Content-Security-Policy (`default-src 'self'`, no inline script or style, no
  third-party origins), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`,
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `X-Frame-Options: SAMEORIGIN` and HSTS. Static assets
  get them from `public/_headers`; API responses from `worker/middleware/headers.ts`. `tests/integration/worker.test.ts`
  checks the two lists match.
- Caching of static assets (`public/_headers`): fingerprinted `/assets/*` are `immutable` for a year; the page and
  `build-info.json` revalidate on every load.
- Caching of API responses (`json()` in `worker/middleware/headers.ts`): every successful response except
  `/api/health` is `public, max-age=0, must-revalidate` with a weak ETag, `W/"<hash>"`, where the hash is the 64-bit
  FNV-1a of the exact JSON text of the body. Any change to the body (data, provenance, the dataset index, a notice,
  the Worker's own fields) changes the ETag; it identifies the body and is not a security measure. `If-None-Match` uses
  weak comparison (`W/"x"` matches `"x"`), accepts a list of tags and `*`, and a match gets `304` with no body.
  `/api/health` and error responses are `no-store` with no ETag.
- Note: `_headers` applies to every response under a path, so a request for a missing file under `/assets/` returns
  the 404 page with the immutable cache header. Fingerprinted names are only referenced by the page of the same
  build, so this is not expected to matter.

## Errors

Every API error is `{"error": {"status", "code", "message", "requestId"}}` with the right status: 404 for unknown
endpoints or datasets, 405 (with `Allow: GET, HEAD`) for anything but GET and HEAD, 500 without internal detail for
unexpected failures (logged with the request id). This includes `/api` with no trailing slash, which has no endpoint:
GET and HEAD get the JSON 404 and other methods the JSON 405. Unknown page paths get `404.html`.

## Local development

No Cloudflare account or credentials are needed.

```bash
npm run dev          # Vite on http://localhost:5173 (proxies /api to 8787 if wrangler dev is running)
npm run build        # dist/client + build-info.json
npx wrangler dev     # Worker + static assets in the local Workers runtime, http://localhost:8787
```

`npx wrangler deploy --dry-run --outdir dist/worker` bundles the Worker without deploying (CI does this).

The Worker's types are `Env` in `worker/types.ts`, declared by hand, and the Workers runtime types from
`@cloudflare/workers-types` (`worker/tsconfig.json`). `npx wrangler types` is not used; if someone runs it, its output
(`worker-configuration.d.ts`, wherever it is written) is ignored by git, Prettier, ESLint and the type check, so it
cannot make the working tree dirty (which would stop study results from being published) or fail the checks.

## Environments

`wrangler.jsonc` defines the default (development, `sweetwater-signal-study-dev`), `preview`
(`sweetwater-signal-study-preview`, workers.dev and preview URLs) and `production` (`sweetwater-signal-study`,
workers.dev only). They differ in the Worker name, the `ENVIRONMENT` variable and `preview_urls` (`true` for preview,
`false` for production; the default environment sets neither `workers_dev` nor `preview_urls`, so Wrangler's defaults
apply). The rest of the configuration (entry point, compatibility date, static assets, `run_worker_first`,
observability) is the same for all three.

## Deployment

### Cloudflare Workers Builds (set up by the owner)

The owner has connected the GitHub repository to Cloudflare Workers Builds. That connection lives in the Cloudflare
dashboard, not in this repository. On a push to `main` it runs `npm ci` and `npm run build`, then `npx wrangler deploy`,
and serves the result as the Worker `traffic` at https://traffic.bart-a2f.workers.dev. The first such deployment was
the merge of the migration, `881830c`.

Its build log shows how this differs from the environments above:

- The deploy command names no environment, so it deploys the default (development) configuration, and `/api/health`
  and `/api/version` report `"environment": "development"`.
- Workers Builds replaces the configured name `sweetwater-signal-study-dev` with the connected Worker's name,
  `traffic`, and says it will open a pull request to change the name in `wrangler.jsonc`.
- The default configuration sets neither `workers_dev` nor `preview_urls`, so Wrangler enables both.

No route or custom domain is configured. Settings for this connection, such as the deploy command, which branches
build, and whether other branches upload preview versions, are changed in the Cloudflare dashboard.

### The repository's deploy workflow (not enabled)

`.github/workflows/deploy.yml` deploys only when the repository
variable `DEPLOY_ENABLED` is `true` and the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set, and
only from `main`. Pushes to `main` then deploy to `DEPLOY_TARGET` (`preview` unless set to `production`); a manual run
chooses the target. GitHub lets a manual run (`workflow_dispatch`) be started on any branch and offers no branch filter
for it, so both jobs also require `github.ref` to be `refs/heads/main`, and a run started elsewhere is skipped.
`tests/integration/worker.test.ts` checks these conditions. A branch could still edit them in its own copy of the
workflow, so before enabling deployment configure the GitHub environments `preview` and `production` with a
deployment branch rule that allows only `main`, and with required reviewers.

Store `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as **environment secrets** of `preview` and `production`,
never as repository secrets. GitHub applies an environment's branch rule and required reviewers only to that
environment's own secrets. A repository secret is available to every workflow run in the repository, so a workflow
edited on another branch could read it without passing either rule. Give each environment its own token, each with
only the "Workers Scripts: Edit" permission on the one account. The deploy job names its environment
(`environment:`), so it reads the secrets of the environment it deploys to and no others. Adding a custom domain or route is a change to
`wrangler.jsonc` that needs the domain owner's authorization.

Manual deployment by someone authorized: `npm run deploy:preview` or `npm run deploy:production` with the two
variables in the environment.
