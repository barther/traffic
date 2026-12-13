# Designing for a future advocacy platform

The site may later become part of a larger public platform (explanations for residents, petitions, updates). This
migration prepares for that without building any of it: no petition collection, no personal data, no accounts, no
paid services, and the simulation works with no database.

## Boundaries kept now

- **Engineering, results and advocacy stay apart.** Engineering inputs are in `data/`, the model in `src/`, results in
  `study/results/`, engineering documents in `docs/engineering` and `docs/findings`. Advocacy content, when it comes,
  belongs in its own directory and its own pages, and must cite published results rather than restate or round them
  differently.
- **The simulation is a static application.** The built page in `dist/client` needs only static hosting. It can be
  served at a sub-path or embedded in an `<iframe>` from the same site (`frame-ancestors 'self'`; allowing another
  origin is a one-line CSP change in `public/_headers` and `worker/middleware/headers.ts`).
- **Results are an API.** Other pages can read `/api/study/*` (same origin today) instead of copying numbers. Every
  dataset carries its provenance and the model notice.
- **No personal data.** Nothing collects or stores visitor data; there are no cookies, analytics or third-party
  requests (the CSP forbids them).

## When the platform is built

- Add new routes under `worker/routes/` and keep `/api/study/*` read-only and free of personal data.
- Anything that collects personal information (petitions, sign-ups) needs a privacy notice, data retention rules,
  abuse protection and an explicit decision on storage (for example Cloudflare D1). Keep it out of this Worker's study
  routes and out of the simulation bundle.
- Advocacy text must distinguish simulated results from field conditions and link to
  `docs/engineering/known-issues.md`.
- Keep the security headers; relax the CSP only for named origins with a documented reason.
