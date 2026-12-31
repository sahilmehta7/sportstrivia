# Remaining revamp stack — review and release

The Phase 1/2 release is the base. This branch stacks independently reviewable changes into one draft integration PR; it does not merge or change production data. Preserve URLs, quiz scoring, reset rules, permissions, OAuth scopes and feature flags. No new migrations or dependencies.

## Implementation
1. Discovery: native GET search (sport/difficulty filters, canonical links, pagination, differentiated failure/empty states); scoped topic detail navigation, shared breadcrumbs/JSON-LD, deduplicated eligible listings; homepage uses shared featured-sport counts.
2. Quiz experience: truthful primary action for account, publication, schedule and attempt eligibility; answer review is the default, including skipped questions only when reveal policy allows; remove fake grid rarity and unverified replay promises. Preserve attempt creation, selection, scoring and timers.
3. Authenticated home: persisted puzzle progress, actual completed results, direct sport hubs, stale streak read-time correction, eligible recommendation windows, truthful popularity labels and clearer hierarchy.
4. Admin task recovery: common retry eligibility, owned task access, attempt compare-and-set, stale result reset and stale callback guards; clear status/error feedback and active-only visible-tab polling. Single-claim workers bind the original attempt; backup restore stays in its validated admission workflow; manual processing and parse retries require scoped admin access.
5. Architecture: count actual available quiz groups; normalize association-football aliases while preserving American Football, bound each sport preview to 12 cards and query batches to four. Full catalogue remains paginated via Browse all quizzes; no forced data cleanup.

## Verification and release
- Run one full Jest suite, ESLint, TypeScript via production build, disposable PostgreSQL-compatible fixture SQL, SSR HTTP and Chromium matrix. The fixture is not native production PostgreSQL, performance evidence, or production auth/MCP.
- Review the integrated diff, keep the PR draft until all required checks and preview QA are reviewed. No production merges or task retries.
- Measure landing-to-start, completion, repeat daily play, SEO engagement, query latency and CWV on a real baseline before claiming improvements. Roll back via branch revert if needed.

## Follow-up work not safe to infer from source
- Taxonomy: preserve IDs/slugs; consolidate display aliases for explicit Soccer and Football (Soccer) only. Keep explicit American Football separate. Generic historical Football labels require read-only inventory of title, topic metadata and question pools, followed by approved row-specific corrections. Investigate mismatched emoji/description separately. Exclude non-SPORT children from hub candidacy unless legacy direct sports children pass existing discovery rules; keep real empty sports discoverable but omit from featured counts.
- Native PostgreSQL read-only EXPLAIN and production Core Web Vitals; no performance claim from fixture.
- Actual resume/practice eligibility lifecycle, end-to-end real quiz play and PWA lifecycle, deeper breadcrumb ancestry, broader admin publishing/fact-verification/MCP workflow. No changes to external providers, OAuth, payment, or production publishing.
- No invented grid rarity, ranking, streak or SEO metrics. Connect reliable data before introducing those claims.
