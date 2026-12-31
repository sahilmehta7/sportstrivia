# Integrity increment verification — 2026-12-31

Based on the tree of merged revamp PR #33. This is the first integrity increment, not a full domain migration.

## Regressions

Local, disposable PGlite fixture reproduced: foreign-question answer IDs accepted; grid rarity counter persisted despite failed answer insertion; missing batch question counters; grid completion overwrote awarded cell points; fixed-pool deletion left stale topic config; pool addition reported success despite sync failure; ended quiz advertised as upcoming; import appended by count rather than highest order.

## Local verification

- Complete Jest suite on disposable loopback fixture: 590 passed / 9 skipped / 0 failed; 145 suites passed. `--forceExit` remains necessary for existing open handles.
- ESLint: exit 0 (stale Browserslist data warning). TypeScript: exit 0 following import correction.
- Next.js production build: exit 0 on disposable fixture. Build regenerated tracked service-worker output; excluded unrelated generated diff.
- Impeccable Doctor: rerun after approved incumbent documentation refresh; product-schema-legacy and design-md-coverage resolved. Design map/compaction recommendation remains; do not run --write without approval. Project hook not installed. No claim of visual accessibility conformance.
- Native PostgreSQL checks added to the Actions workflow using a separate database with four connections. Five native-only tests cover failure rollback and competing writes; they cannot be faithfully validated by the local PGlite socket emulator. The default skipped tests also include existing opt-in integrations. Hosted CI results must be checked before merging.

## Remaining work

Durable completion-side-effect replay, cross-attempt progression, start-attempt admission races, remaining collection/indexing policy work, other admin quiz and question write paths, and wider UI audit are not included. No production migration, data cleanup, new scoring formula or auth-policy change.
