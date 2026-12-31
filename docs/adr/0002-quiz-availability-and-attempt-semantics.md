# ADR 0002: Availability and attempt semantics

- Status: Proposed shared domain vocabulary; no engine migration in Phase 1
- Date: 2026-12-30

## Context

Publication and schedule checks appear across route handlers, catalog reads, collections, sitemap and personalized rows. The attempt-start endpoint enforces schedule and attempt limits, and standard QuizPlayClient posts a new attempt. The current personalized continue rail uses completed recurring history but describes it as resume.

## Decision proposed

Distinguish published, discoverable, indexable, coming soon, playable, expired, preview; these are not interchangeable. Reuse existing playable filter for public playable counts until the Phase 2 policy is deliberately designed. Preserve scheduled public preview/link policy and existing sitemap invalidation. Auth and user attempt eligibility remain distinct.

Completed attempts are history. Until true restore behavior exists for a valid unfinished attempt, use plain recent/play-again labels and existing quiz-detail links, not Resume. Do not alter scoring, streak, repeat limits, timer or reset timezone in this slice.

## Consequences and validation

No inaccurate promise that old runs can resume. Future attempt and availability deep modules must pass a frozen-clock matrix and actual PostgreSQL concurrency/side-effect tests before switching adapters.

## Implementation increment — 2026-12-31

`lib/quiz-availability.ts` is the shared schedule policy for attempt start, quiz-detail CTA and public search/catalogue predicates. The published filter used by the sitemap deliberately retains published upcoming and historical detail URLs; schedule eligibility is not crawler eligibility. Start and end boundaries are inclusive. An already-ended quiz takes precedence over a future start, avoiding a misleading coming-soon offer.

`withAttemptWrite` serializes answer submissions and completion on the attempt row. New answers and associated per-question counters commit in the same transaction; grid rarity is serialized on the question row and grid completion retains cell points. Completion side effects (user progression, badges, leaderboard, collection progress) still run through the existing background callback; durable replay and cross-attempt progression are a separate follow-up. No change to reset timezone, attempt limits or practice admission.

`withQuestionPoolWrite` coordinates admin membership changes and imports with fixed-pool topic configurations and revision updates. MCP fixed-pool changes retain their existing serializable, revision-checked transaction and use the same reconciliation operation. Random-selection topic configs are not derived from the fixed pool. Other write paths (bulk question editing/merging and full-quiz editing) still require separate integration coverage.
