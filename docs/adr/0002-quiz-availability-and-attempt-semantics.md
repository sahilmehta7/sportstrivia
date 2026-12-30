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
