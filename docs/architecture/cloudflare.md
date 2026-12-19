# Hosting on Cloudflare

One Cloudflare Worker with Workers Static Assets serves everything (`wrangler.jsonc`). The campaign and study work without a database.
[Petition signing](../deployment/petition.md) optionally uses D1 and Cloudflare Email Sending.

## What is served

- **Static assets** (`dist/client`, from `npm run build`): the page, fingerprinted JavaScript, CSS and fonts under
  `/assets/`, `build-info.json` and `404.html`. The asset layer serves them directly; the Worker is not invoked for
  them (`run_worker_first` is only `/api` and `/api/*`). The page's source maps are built but not uploaded as assets
  (`public/.assetsignore`); the Worker's own source maps go to Cloudflare for stack traces (`upload_source_maps`) and
  are not served.
- **`/api` and `/api/*`** (`worker/index.ts`): read-only study JSON and separate petition endpoints. `/api/*` does not match `/api` itself, so both are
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

A filter selects the rows whose field holds exactly that value; a row without the field never matches (so
`?tag=undefined` returns no rows, not the untagged ones). Any other query parameter (a misspelt filter, say) is a 400
`unknown_filter`, and a filter given twice a 400 `repeated_filter`, rather than the whole dataset.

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

`gitCommit` is the commit checked out for the build (`git rev-parse HEAD`); the workflows check out the commit they
deploy, which is not always the tip of `main`, so `GITHUB_SHA` is used only when git cannot be run. `gitDirty` is
`true` when the build's working tree had changes to tracked files or untracked files that are not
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
  `/api/health` and error responses are `no-store` with no ETag. A body built only from data bundled with the Worker
  (the summary, the profiles, the results index and each unfiltered dataset) is serialized and tagged once per isolate
  and reused for later requests, `HEAD` and `304` included; a filtered dataset is serialized for each request. Bundled
  data cannot change inside a deployment, so the text and the tag are the same either way.
- Note: `_headers` applies to every response under a path, so a request for a missing file under `/assets/` returns
  the 404 page with the immutable cache header. Fingerprinted names are only referenced by the page of the same
  build, so this is not expected to matter.

## Errors

Outside the petition routes, every API error is `{"error": {"status", "code", "message", "requestId"}}` with the right status: 404 for unknown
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

`wrangler.jsonc` defines three environments. They differ in the Worker name, the `ENVIRONMENT` variable (reported by
`/api/health` and `/api/version`) and `preview_urls`; the rest of the configuration (entry point, compatibility date,
static assets, `run_worker_first`, observability) is the same.

| Environment  | Worker                        | Deployed by                                                              | URLs                                     |
| ------------ | ----------------------------- | ------------------------------------------------------------------------ | ---------------------------------------- |
| default      | `sweetwater-signal-study-dev` | `npx wrangler dev` locally; until the cutover, Workers Builds (below)    | Wrangler's defaults                      |
| `preview`    | `traffic-preview`             | `deploy-preview.yml`, after CI succeeds on a push to `main`              | workers.dev and preview URLs             |
| `production` | `traffic`                     | `promote-production.yml` only: started by hand, after CI, after approval | workers.dev only (`preview_urls: false`) |

The production Worker is the existing Worker `traffic` (https://traffic.bart-a2f.workers.dev). The preview Worker is a
separate Worker, so a preview never replaces production.

## Deployment

GitHub Actions is the authority for what is deployed:

1. **CI** (`.github/workflows/ci.yml`) runs on every pull request and every push to `main`: type check, lint, format,
   unit, integration, safety and validation tests, the build and a dry-run bundle of the Worker; the regression parity
   suite; and the browser smoke test. It uses no secrets.
2. **Deploy preview** (`.github/workflows/deploy-preview.yml`) runs when a CI run completes. It deploys only when that
   run succeeded and was a push to `main` of this repository, and it deploys exactly the commit CI tested
   (`workflow_run.head_sha`) to `traffic-preview`, with `--env preview`. GitHub runs it from the copy on `main`, so a
   branch cannot change it before it is merged.
3. **Promote to production** (`.github/workflows/promote-production.yml`) runs only when started by hand from the
   Actions tab, on `main` (runs started on another branch are skipped). Its first job, without credentials, resolves
   the commit (the input `sha`, or the latest commit of `main`), checks that `main` contains it and that a CI run of a
   push to `main` succeeded for that exact commit, and fails otherwise. Its second job uses the GitHub environment
   `production`, so it waits for a required reviewer to approve before it receives the credentials, then builds that
   commit and deploys it to `traffic` with `--env production`. Nothing deploys production automatically. Rolling back
   is promoting an earlier commit of `main` (one whose CI succeeded).

Both deploying workflows do nothing unless the repository variable `DEPLOY_ENABLED` is `true`, and a deploy job needs
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as secrets of its own environment (`preview` or `production`).
Without them a preview deploy is skipped with a notice and a promotion fails before deploying. Only the deploy step
receives the credentials; `npm ci` and the build do not. `tests/integration/worker.test.ts` checks these conditions.

The deploy jobs build the commit again rather than reuse CI's build: the build is the same `npm ci` and
`npm run build` CI ran on that commit, and `build-info.json` (served at `/build-info.json` and reported by
`/api/version`) records the commit it was built from, so what each Worker serves can be checked against the run that
deployed it.

### Until the cutover: Cloudflare Workers Builds

The owner has connected the GitHub repository to Cloudflare Workers Builds. That connection lives in the Cloudflare
dashboard, not in this repository. On a push to `main` it runs `npm ci` and `npm run build`, then `npx wrangler deploy`,
and serves the result as the Worker `traffic`. The first such deployment was the merge of the migration, `881830c`.
Until it is disconnected it keeps doing so, whatever the workflows above do:

- The deploy command names no environment, so it deploys the default configuration, and `/api/health` and
  `/api/version` report `"environment": "development"`.
- Workers Builds replaces the configured name `sweetwater-signal-study-dev` with the connected Worker's name,
  `traffic`, and says it will open a pull request to change the name in `wrangler.jsonc`. Such a pull request should
  be closed: the production Worker is named in `env.production`, and the default configuration is for local use.
- The default configuration sets neither `workers_dev` nor `preview_urls`, so Wrangler enables both.

While it is connected, a promotion to `traffic` would be replaced by the next push to `main`. The production cutover
is therefore: disconnect Workers Builds, then promote. It has not been performed.

### What the owner sets up

These are settings in GitHub and Cloudflare that only the owner can change; nothing in this repository changes them.
Steps 1 to 4 enable preview deployments and change nothing in production. Step 5 is the production cutover.

**1. Cloudflare: the preview Worker.** An API token can be limited to one Worker only once that Worker exists, and
creating a Worker needs account-wide access. Create `traffic-preview` once, so that no token needs that access: in the
Cloudflare dashboard, **Workers & Pages** > **Create application** > **Start with Hello World**, named
`traffic-preview` (the first preview deployment replaces its code), or from a checkout signed in with
`npx wrangler login`, `npm run deploy:preview`. This is the only new Cloudflare resource; it is a Worker on the free
plan with no bindings.

**2. Cloudflare: two API tokens.** Under **Manage Account** > **Account API Tokens**, create two account-owned tokens,
each scoped to **Specified Workers** with the role **Editor**: one for `traffic-preview` only, one for `traffic` only.
Editor can deploy a Worker but not delete it or touch any other Worker, so the preview token cannot deploy production.
Neither needs Workers Routes, KV, R2 or zone permissions: no route, custom domain or binding is configured. Note the
account id (the dashboard's account home, or `npx wrangler whoami`).

**3. GitHub: environments and secrets.** In the repository's **Settings** > **Environments**:

- `preview`: **Deployment branches and tags** > **Selected branches and tags**, add `main`. Environment secrets
  `CLOUDFLARE_API_TOKEN` (the `traffic-preview` token) and `CLOUDFLARE_ACCOUNT_ID`.
- `production`: the same branch rule (`main` only); **Required reviewers**, the people who may approve a production
  deployment (if the owner is the only reviewer and also starts promotions, leave **Prevent self-review** off);
  environment secrets `CLOUDFLARE_API_TOKEN` (the `traffic` token) and `CLOUDFLARE_ACCOUNT_ID`. The production
  secrets can wait until the cutover; until then a promotion fails before deploying.

Store the Cloudflare credentials only as environment secrets, never as repository secrets: GitHub applies an
environment's branch rule and required reviewers only to that environment's own secrets, and a repository secret is
readable by any workflow run, including one edited on another branch. Delete any repository secrets named
`CLOUDFLARE_API_TOKEN` or `CLOUDFLARE_ACCOUNT_ID` (Settings > Secrets and variables > Actions), and the repository
variable `DEPLOY_TARGET` if it was set: no workflow reads it any more.

**4. GitHub: enable and protect `main`.** Under **Settings** > **Secrets and variables** > **Actions** > **Variables**,
add the repository variable `DEPLOY_ENABLED` with the value `true`. Under **Settings** > **Rules** (or **Branches**),
protect `main`: require a pull request before merging, and require the status checks of CI to pass ("Typecheck, lint,
unit tests, build", "Regression parity with the legacy engine", "Browser smoke test"). From then on each push to `main`
that passes CI is deployed to `traffic-preview` (https://traffic-preview.bart-a2f.workers.dev).

**5. The production cutover (not performed).** When the owner decides:

1. In the Cloudflare dashboard, **Workers & Pages** > `traffic` > **Settings** > **Builds** > **Disconnect**. Existing
   deployments keep serving; pushes to `main` stop deploying to `traffic`.
2. Add the production secrets (step 3) if they are not set.
3. In GitHub, **Actions** > **Promote to production** > **Run workflow** on `main`, with the commit to promote (empty
   for the latest commit of `main`), then approve the deployment when the `production` environment asks.
4. Check https://traffic.bart-a2f.workers.dev/api/version: `environment` is `production` and the commit is the one
   promoted. Production then also stops offering preview URLs (`preview_urls: false`).

To undo the cutover, promote the earlier commit, or reconnect Workers Builds in the dashboard (which then deploys the
default configuration on the next push, as before).

No route or custom domain is configured. Adding one is a change to `wrangler.jsonc` that needs the domain owner's
authorization, and the production token would then also need **Workers Routes: Edit** on that zone.
