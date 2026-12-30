# Phase 1 release verification — 31 December 2026

Supersedes the outstanding test, lint and database findings in [the original verification](2026-12-31-discovery-phase1-verification.md). No production data was modified.

## Evidence

- Full Jest suite: 134 passing suites, 3 skipped; 536 passing tests, 4 skipped. All seven baseline failures resolved. Existing force-exit workaround remains. Test fixtures now reflect production video answer preservation, task execution fencing/progress, browser matchMedia/fetch, and publish cache invalidation. The layout fixture uses Next Link.
- ESLint: pass (only stale Browserslist data warning). Next production build: pass using isolated fixture.
- A PostgreSQL-compatible PGlite fixture (actual PostgreSQL compiled to WASM) executes the Prisma-generated schema through a loopback TCP socket. No production connection string is used. Verified actual union SQL for config/pool/tag memberships, distinct ancestor counts and tag scope, publication windows, sport aliases and deterministic disjoint pagination for all supported sorts, and mutation visibility. This is not a native multi-session PostgreSQL concurrency or latency benchmark.
- Production bundle served from localhost: HTML/DOM assertions passed for `/`, `/topics`, `/quizzes`, `/quizzes?sport=Football`, `/topics/cricket` with synthetic records. Canonical JSON-LD rejects entities lacking a canonical URL; stable ordering uses a unique ID tiebreaker.
- Visual gate: local Chromium is unavailable and the Playwright download returned 403. Vercel preview is READY but deployment protection redirects to sign-in; desktop/mobile visual and deployed real-data checks are still outstanding. Do not merge on the basis of SSR or build alone.

## Reproduce

In a disposable development environment run `npm ci`, `npm run fixture:db` (in a separate terminal, leave running), then use the loopback credential/port printed by the fixture as `DATABASE_URL` and `DIRECT_URL`. Run `npm run fixture:verify`, `npm run build`, serve with `npm start -- -H 127.0.0.1`, then `npm run fixture:http` and (with Chromium installed) `npm run fixture:browser`. The fixture verification refuses non-loopback/non-fixture targets before mutation. Run `npm test -- --runInBand --forceExit` and `npm run lint` as usual. Fixture seed records are synthetic; no deployed database is touched.

## Release decision

Keep Phase 1 draft until latest preview is accessible, key routes have been checked on mobile/desktop with actual read-only data, and deployment checks are green. Phase 2 can proceed on a separate stacked branch without altering Phase 1 or main.
