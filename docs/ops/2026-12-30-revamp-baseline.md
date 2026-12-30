# Revamp engineering baseline — 30 December 2026

Commit: cad3c07f551e4f8f86122f4c7fafcbe81eb93ac1 (main). Branch: codex/revamp-discovery-foundation.

Only local synthetic configuration; no live database, credentials, production deployment or user state accessed. Node 24.24.0 / npm 11.21.3. npm ci --ignore-scripts --no-audit --no-fund installed 1502 packages; Prisma generate succeeded (7.6.0). Next type generation and tsc --noEmit exit 0.

## Full Jest baseline

Command: npm test -- --runInBand --forceExit (forceExit used to bound known open handles; not a desired permanent CI solution).

- 125 passed, 6 failed, 3 skipped suites (134 total)
- 511 passed, 7 failed, 4 skipped tests (522 total)

| Red suite | Observed failure |
|---|---|
| __tests__/video/load-quiz-for-video.test.ts | First-four answer options should fail where correct option omitted; function did not throw. |
| __tests__/lib/topic-type-audit-task.service.test.ts | Test mock lacks getCurrentTaskExecutionContext. |
| __tests__/lib/topic-type-apply-task.service.test.ts | Test mock lacks getCurrentTaskExecutionContext. |
| __tests__/lib/schema-utils.topic-graph.test.ts | Expects collection-only graph without canonical URL; current graph includes DefinedTerm. Review intended SEO behavior before editing test. |
| __tests__/components/MainNavigation.test.tsx | Two tests fail because jsdom lacks window.matchMedia. |
| __tests__/api/admin.topic-content.publish.test.ts | Ready snapshot publish test expects HTTP 200, actual 500; investigate environment and revalidation mock. |

No tests disabled to change the baseline. PostgreSQL integration suites gated by opt-in env were not enabled. These failures existed before any application edits; some indicate stale mocks/expectations, not necessarily a production defect. No claim of green suite.

## ESLint

946 files checked; exit 1, 3 errors, 0 warnings. All 3 in __tests__/components/layout-public-content.test.tsx, rule @next/next/no-html-link-for-pages. Resolve intentionally colocated HTML test fixtures rather than change production links to satisfy stale test lint.

## Gates for this slice

- New behavior tests must show red before implementation and green after.
- Repeat full Jest and compare failed suite/test names; no new reds. Keep a ticket or separate PR for each baseline debt; full release gate requires clean or formally reviewed baseline exception.
- Typegen/tsc green, lint no new errors, source diff reviewed, isolated database and preview browser where available.
- Production unchanged; no approval to merge, publish or migrate.

## Production build

npm run build (with loopback DB): exit 1. Webpack compiled successfully in 33.1s; Next build reached static generation but /collections prerender and database model Level failed with DatabaseNotReachable. An isolated PostgreSQL fixture or staging environment is required to finish full build/runtime verification. No production connection used. Tracked public/sw.js was regenerated during the attempt and restored to the original commit; no generated build files are part of this baseline.
