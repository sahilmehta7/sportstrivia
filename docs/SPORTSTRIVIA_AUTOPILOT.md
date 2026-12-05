# Sportstrivia Autopilot

The Codex connector supports scoped quiz lifecycle, analytics, and diagnostics tools. Direct `create_quiz` and `generate_quiz` create unpublished website drafts without creating an Autopilot batch or Reel. The separate queue tools remain available for the review-oriented Autopilot/Reels workflow. The worker prepares a queued draft, checks its answers if fact checking is configured, and renders a three-question Reel for review. An admin uses **Content → Autopilot** to approve a specific draft, Reel, caption, and Instagram destination. The next worker run publishes the approved quiz and schedules the Reel at the approved IST time. Add `https://www.sportstrivia.in/play/instagram` as the Sportstrivia Instagram bio link. It redirects to the most recent verified live Reel's quiz with analytics tags.

## Production deployments

Vercel runs `npm run prisma:migrate` before the production build. Prisma checks `_prisma_migrations` and applies pending migrations in order. Production requires `DIRECT_URL` with permission to apply migrations. A migration error fails the build. Use schema changes compatible with the live revision because the database changes before Vercel switches production traffic. A deployment rollback leaves the database at its migrated schema.

Vercel preview and development builds skip automatic migrations. To test a migration in staging, run the command against a dedicated staging database.

## Staging setup

1. Use a staging database, a private Supabase Storage bucket for Reel previews, and a dedicated Sportstrivia test Instagram brand. Apply pending migrations to the staging database with `npm run prisma:migrate`, then deploy the branch. Set `SPORTSTRIVIA_AUTOPILOT_ENABLED=true` only in the environment you intend to test.
2. Run the worker from the same revision on a Node 24 host with the repo dependencies, Prisma Client, and the Remotion browser runtime available. Schedule `npm run autopilot:run` to run every five minutes with overlapping invocations disabled and a 25-minute timeout. Load secrets into the process before launch. The command processes at most one new batch per run and checks due Instagram posts. The worker is a separate process from Vercel's website and existing scheduler. Its database role needs server-side access to the queue table, which has row-level security enabled and no public policies.
3. Enable built-in connector authorization using the existing Google login, as described below. Use the exact staging origin configured for the resource when connecting. Configure the connector and validate a denied token before enabling drafting.
4. Configure both the website and worker with the private bucket name and their server-side Supabase credentials. Use `OPENAI_API_KEY` in the worker for quiz generation, and set `SPORTSTRIVIA_FACT_CHECK_MODEL` to a Responses model supporting web search and structured outputs if you want a source report. A missing report requires manual verification. Treat machine verdicts as leads.
5. Configure the worker with the dedicated Sportstrivia Metricool brand and verify the profile API returns both its ID and connected Instagram handle. Approve a staging draft at least 30 minutes ahead. Verify the scheduler response includes media and that the planner shows the correct account, caption, video and time. Verify Instagram returns a live URL and the bio redirect resolves. Use a nonproduction Instagram profile for this check.

## Configuration

Run `npm run mcp:generation:run` on a separate Node worker with database access, the current Prisma Client, and `OPENAI_API_KEY`. Schedule it regularly with overlapping invocations disabled and allow up to 15 minutes per run. It processes one durable website-only generation job at a time and does not depend on the Autopilot enable flag or Reel configuration. `generate_quiz` returns a job ID immediately. Poll `get_job_status` with the quiz-write scope to get the draft ID and revision on completion, or a safe failure code. The operations scope also permits polling your own Autopilot batches. Reusing the same request ID returns the same job. Submit a new request ID to retry a terminal failure. Restoring a backup clears generation jobs and draft-creation receipts.

| Environment variable | Where | Purpose |
| --- | --- | --- |
| `SPORTSTRIVIA_AUTOPILOT_ENABLED` | Web and worker | Explicit enable; disabled by default |
| `SPORTSTRIVIA_MCP_RESOURCE` | Web | Exact HTTPS endpoint, for example `https://staging.example.com/api/mcp` |
| `SPORTSTRIVIA_MCP_FIRST_PARTY_ENABLED` | Web | Set to `true` for Google-backed Sportstrivia authorization |
| `SPORTSTRIVIA_MCP_SIGNING_SECRET` | Web | Optional dedicated signing secret of at least 32 bytes. Defaults to the existing Auth.js secret. |
| `SPORTSTRIVIA_MCP_ISSUER` | Web | Only for the external issuer configuration |
| `SPORTSTRIVIA_MCP_INTROSPECTION_URL` | Web | Provider's HTTPS introspection URL |
| `SPORTSTRIVIA_MCP_INTROSPECTION_CLIENT_ID`, `SPORTSTRIVIA_MCP_INTROSPECTION_SECRET` | Web | Introspection client credentials |
| `SPORTSTRIVIA_MCP_OWNER_SUB`, `SPORTSTRIVIA_MCP_ALLOWED_CLIENT_IDS` | Web | Owner subject and comma-separated client ID allowlist |
| `SPORTSTRIVIA_REEL_BUCKET` | Web and worker | Dedicated private Supabase bucket |
| `SPORTSTRIVIA_METRICOOL_BRAND_ID`, `SPORTSTRIVIA_INSTAGRAM_HANDLE` | Web and worker | Only permitted publishing destination |
| `SPORTSTRIVIA_METRICOOL_USER_ID`, `SPORTSTRIVIA_METRICOOL_TOKEN` | Worker | Metricool API access. Prefer a dedicated provider identity with access limited to the Sportstrivia brand. |
| `SPORTSTRIVIA_FACT_CHECK_MODEL` | Worker | Optional web fact-check model |
| `SPORTSTRIVIA_AUTOPILOT_CALENDAR` | Worker | Optional JSON array of recurring drafts |
| `OPENAI_API_KEY` | Web/worker | Required by the direct quiz generator and Autopilot quiz generation |
| `GEMINI_API_KEY` | Web | Required by the cover generator; absence is reported as a configuration blocker for cover generation |

## MCP scopes and safety

The connector uses least-privilege scopes: `sportstrivia:read` for reads and validation, `sportstrivia:drafts` for the existing Autopilot draft editor, `sportstrivia:quiz-write` for direct quiz creation/generation/editing, `sportstrivia:publish` for website publish/unpublish/schedule, `sportstrivia:analytics` for analytics, and `sportstrivia:operations` for health and job diagnostics. The first-party consent page lists each requested capability separately. Direct create and generate requests require an 8–80 character request ID and retain a receipt that commits with the draft. A failed or interrupted request can release its reservation without deleting a committed receipt. Mutating quiz operations require the latest revision hash; publish, unpublish, and schedule also require the literal confirmation `PUBLISH`, `UNPUBLISH`, or `SCHEDULE`. A scheduled quiz is eligible for the website’s Coming Soon view and becomes playable at the chosen time. Website scheduling has no social side effects.

The production worker remains a separate Node 24 process. Each invocation records a timestamp, its enable flag, and whether the quiz-generation key is configured. The connector reports the heartbeat as unverified until a worker writes one. Use the database pause switch while confirming the worker deployment and reviewing pending batches before enabling release processing.

## Connect with the existing Google login

After the production deployment applies the required Prisma migrations, set `SPORTSTRIVIA_MCP_FIRST_PARTY_ENABLED=true` and set `SPORTSTRIVIA_MCP_RESOURCE` to the exact HTTPS URL of the deployment's `/api/mcp` endpoint. Confirm the existing Google login works on that origin. The built-in issuer uses the existing website login followed by an explicit consent screen. Only users with the website admin role can grant or use this connector access. Register the MCP URL in Codex and use its built-in OAuth login. Dynamic client registration is limited to supported local Codex and ChatGPT callback addresses. Codes are one-use and expire after two minutes, access tokens expire after an hour, and rotating refresh tokens are limited to 30 days. Token revocation is supported. Disabling the issuer blocks its access immediately, and downgrading an admin blocks that user's access. Use separate deployment origins and secrets for staging and production.

An external authorization server remains available when first-party mode is disabled. It requires PKCE and RFC 7662 introspection with active, iss, aud, exp, sub, scope and client_id claims. Set credentials through your hosting secret store. The connector receives only scoped OAuth tokens. Keep staging and production credentials separate. The protected-resource document is at `/.well-known/oauth-protected-resource/api/mcp`. Add the MCP endpoint in Codex and authenticate through the provider. Grant `sportstrivia:read` to list batches and `sportstrivia:drafts` to queue or edit drafts. For example, register a deployed endpoint with `codex mcp add sportstrivia --url https://staging.example.com/api/mcp` and then use `codex mcp login sportstrivia --scopes sportstrivia:read,sportstrivia:drafts`.

The calendar uses IST weekdays with Sunday as 0. Example:

```json
[{"id":"cricket-monday","weekday":1,"brief":{"kind":"generate","topic":"Ranji Trophy folklore","sport":"Cricket","difficulty":"MEDIUM","numQuestions":8}}]
```

A recurring brief creates one batch per matching local date. A recurring draft has the same review requirements as an on-demand draft.

## Quiz editing with Codex

Use `search_quizzes` to find a website quiz, then `read_quiz` to get its questions, SEO fields, cover and current content hash. Reads require `sportstrivia:read`. The following tools require `sportstrivia:drafts` and the current hash.

- `edit_quiz_draft_questions` edits existing multiple-choice questions in a fixed question pool. Each edited question is copied into the target quiz, leaving any shared question or other quiz intact.
- `update_quiz_draft_seo` changes only supplied SEO fields. Use null to clear a title or description, or an empty array to clear keywords.
- `generate_quiz_draft_cover` uses `GEMINI_API_KEY` on the web server. `upload_quiz_draft_cover` accepts plain base64 for a still JPEG, PNG, or WebP of up to 2 MiB. Both store a 1280 × 720 cover in the website's existing quiz image bucket. The finished cover URL uses that bucket's public access.
- Edits return a new content hash. Use it for the next edit. Changes to Autopilot drafts invalidate the previous preview and queue a fresh one. Published and approved quizzes cannot be changed through these tools.

## Review, pause and recovery

- Review the full question set in the admin page. Use the existing quiz editor to change questions, then regenerate the preview.
- The approval is tied to the reviewed revision, the caption and the exact destination. A later edit blocks release. The approval cap is three Reels per brand per IST day.
- The admin pause switch stops new work and further release steps. The worker still reconciles posts already scheduled with Metricool. An external request already in flight can finish. Cancel posts already accepted by Metricool in its planner.
- A failed or interrupted release is flagged for manual reconciliation. First check the live quiz and Metricool planner. An ambiguous response can correspond to an accepted post, so the worker does not automatically retry it.
- An admin can revoke an approval before the worker claims it, or retry preparation for a batch that has never reached website publication. A release can publish the quiz successfully before Metricool accepts the post. The admin page shows the website and social outcomes independently. A receipt without the expected Reel media or Instagram destination is flagged for reconciliation, and its post ID is kept when Metricool provides one.
- Keep previews in private storage. Use bucket lifecycle or periodic cleanup for superseded and cancelled previews. Public previews are unnecessary because the worker transfers approved media to Metricool using a short-lived URL.
