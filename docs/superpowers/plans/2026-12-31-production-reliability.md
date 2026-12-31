# Production reliability: admission, search and completion recovery

Base: PR #34, squash commit `bea58c4197e0d784a768686877eb65cacd7a0c01`.
Preserve Sportstrivia's sports-enthusiast positioning, quiz rules, routes and editorial design.

## This increment

- Competitive attempt admission locks the user row, then checks the reset window and inserts the attempt in the same Read Committed transaction. Practice attempts do not consume the limit. The persisted start timestamp and window calculation use the same clock. Reject if a selected question is missing, and deduplicate overlapping topic selections.
- Public search and suggestions use distinct bounded in-process rate-limit buckets (30 and 60 requests/minute, respectively) if Redis is unavailable. Upstash uses distinct deployment/environment/profile prefixes when configured. Treat the SDK's successful-looking timeout response as unavailable; strict checks deny rather than accepting the timeout. Public read failures never imply that authentication/write endpoints are safe to fail open.
- Replace narrow unit-test selection in Actions with the full regression suite against an isolated native Postgres database and retain separate OAuth, lifecycle and migration fixture gates. Add lint and type checking; add public API production HTTP smoke assertions to the fixture.

## Configuration evidence / launch limits

Inspection of Vercel project variable metadata on 31 December 2026 (no values retrieved):
- Neither `UPSTASH_REDIS_REST_URL` nor `UPSTASH_REDIS_REST_TOKEN` is configured. The local fallback is per application instance, not globally enforced; general proxy rate limiting is also instance-local. No infrastructure purchase or credential changes made. To complete distributed enforcement, provision an approved Redis plan, use separate environment scopes, test PING and independent counters from preview, then review global proxy/auth limits and alerting.
- `CRON_SECRET` is not configured. The scheduled daily-games route rejects unauthorized requests in production. Do not weaken authorization; before enabling the job, review its generated content and install a securely generated production-only secret, then verify the scheduled run. Existing backup cleanup and topic refresh routes require the same secret.
- No production data/schema changes in this increment; no new dependencies.

## Remaining: durable completion processing (separate migration-bearing increment)

`PATCH /api/attempts/[id]` commits scores but uses `after()` for progression, leaderboard, topic statistics, bonus, badges and collections. An already-completed replay returns APPLIED without proving effects ran. Parallel read-modify-write updates can lose increments and `Promise.allSettled` does not surface rejections. A bonus award row may be committed without the matching attempt points update.

Proposed sequence:
1. Add additive per-attempt completion-work state (unique attempt ID, pending/running/applied/failed, retry count, next eligible time, lease and safe failure code). Write it inside the completion transaction. Never automatically replay historical completed attempts: their effect status is unknown.
2. Claim pending work with row locking/lease and bounded retry; trigger from the existing completion request and an authenticated periodic recovery worker. Test worker loss after claim, retry after failure, lease expiration, and duplicate completion.
3. Apply core database effects under one per-user transaction, with per-attempt application marker; read latest user points/streak/topic/leaderboard data while serialized. Award the bonus and update the attempt in the same transaction; preserve existing practice eligibility and reset policies. Do not add points to existing totals twice.
4. Process badge, collection, recomputation and notification effects in dependency order after core updates; persist independently retryable states for external deliveries. Do not send notifications inside a database transaction. Treat already-applied effects as success.
5. Return truthful pending/applied/failed state, make results polling bounded and observable, and reconcile legacy anomalies via a separately reviewed dry run before any destructive repair.
6. Gate release on native PostgreSQL tests for simultaneous completions for one user, duplicate/replayed work, partial failure/rollback, crash recovery, practice versus ranked eligibility, and result UI state. Verify a freshly seeded quiz from start to completion in browser/preview.

Other remaining work: production browser/PWA play and resume verification, authenticated collection rules, full admin and MCP pool/write audits, and performance baselines. No conversion, latency or ranking improvement claimed without measurement.

## Stacked increment: atomic core completion (Phase 2B)

The regression demonstrated a completed attempt with 22 persisted points but zero points applied to the user's account when the background callback was not run. The core effects do not require an async worker: commit score, bonus award, final attempt points, user total/streak/tier, topic stats and ranked leaderboard in one attempt transaction under a user row lock. The additive nullable core-effect timestamp and bonus amount distinguish new completions from historical unknowns without backfilling data. A replay returns the saved bonus and never increments progress again. Practice retains the prior points/statistics policy but never gets the completion bonus or ranked leaderboard entry.

This supersedes steps 1–3 above **for core effects**: do not enqueue additive points/stat writes. Use the durable outbox design only for derived badge, collection, gamification-history and notification effects; they remain best-effort in this increment, with per-effect failure logging. Legacy completions return bonus status UNKNOWN and are not replayed automatically. This migration requires the production deployment's existing migration gate; isolated PostgreSQL verifies the additive migration and concurrent/rollback contracts. Preview deployment must use an isolated migrated database to exercise authenticated completion; do not apply preview migrations to shared production data.
