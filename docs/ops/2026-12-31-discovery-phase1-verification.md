# Phase 1 discovery foundation — verification (31 December 2026)

Branch: `codex/revamp-discovery-foundation`. Baseline main: `cad3c07`. Draft review only; no production changes or schema migration.

## Implemented

- Sport hubs select existing classified SPORT nodes and legacy untyped direct children of the Sports container. General is visible only if populated. Typed non-sport entities are excluded. Existing slugs stay unchanged.
- Counts select published, currently available quiz IDs using the catalog predicate. PostgreSQL UNION collapses config and question-pool memberships and exact tag-slug matches in batches of 1,000 eligible IDs. Ancestry walking deduplicates quizzes, protects against cycles/orphans, and propagates config/pool memberships but not tag-only memberships (matching public topic search). The legacy `_count.quizTopicConfigs` response field now represents distinct eligible quizzes across these relations, not the raw row count. Featured requires a positive count.
- Association Football/Soccer/Football (Soccer) share one catalog label and case-insensitive exact filter; American Football remains separate. Preserve historic URLs and stored data. Small sports stay visible. Filtered routes use a single bounded paginated result set with matching JSON-LD and clean navigation; unrelated promotional sections are not shown on filtered pages.
- Daily challenge and sport navigation precede featured material. Completed recurring quiz history is limited to the preceding seven days, clock-injected, uses existing quiz details, shows no false resume or active status, and does not claim replay eligibility. Legacy payload and analytics names are preserved.

## Decisions / review

Independent whole-branch review identified four important issues (pool and tag quiz counts, malformed query parameters, misleading replay CTA, raw alias echo) and a pre-existing cyclic descendant-cache risk. All were addressed with red/green tests. View quiz replaces proposed Play again because a previous completion may still be in a weekly/monthly/never reset window. Dates are UTC calendar labels aligned to standard quiz attempt reset. Streak metadata remains on the payload for compatibility but the card does not describe a truncated history as a streak. No attempt-engine changes.

Deferred: historic whitespace-padded sport values and ambiguous Football/NFL records require data audit and migration; exact filter does not match padded stored values. No data rewriting. Full unfiltered catalog still loads all pages, pending bounded per-sport reads. The raw membership query is parameterized and unit-tested at the data boundary; actual PostgreSQL execution and latency must be verified against a disposable database before merge. Browser visual verification remains blocked pending a safe fixture environment.

## Verification

- Jest: `npm test -- --runInBand --forceExit` with loopback-only DB URL: 127 passed, 6 failed, 3 skipped suites; 524 passed, 7 failed, 4 skipped tests. Same six failing suites and seven test failures as the baseline; 13 additional passing tests. No test disabled. ForceExit remains baseline workaround for open handles.
- `npx next typegen`; `npx tsc --noEmit`: pass.
- `npm run lint`: 3 existing next/no-html-link-for-pages errors in layout-public-content.test.tsx, no new errors.
- Baseline failure details: [revamp baseline](2026-12-30-revamp-baseline.md).
- No PostgreSQL server available in local executor. Production credentials/database not accessed. Build/runtime proof and fixture-browser test are release blockers, not a claim of readiness.

Next: fix pre-existing baseline failures in separate focused commits, provision isolated PostgreSQL fixture and run integration checks for count membership, publication windows, attempts, pool mutations and public layouts; then review draft before merge.
