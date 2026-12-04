# Sportstrivia Autopilot

The Codex connector can list batches, create standard quiz drafts from a brief or quiz JSON, and edit draft titles and descriptions. The worker prepares a draft, checks its answers if fact checking is configured, and renders a three-question Reel for review. An admin uses **Content → Autopilot** to approve a specific draft, Reel, caption, and Instagram destination. The next worker run publishes the approved quiz and schedules the Reel at the approved IST time. Add `https://www.sportstrivia.in/play/instagram` as the Sportstrivia Instagram bio link. It redirects to the most recent verified live Reel's quiz with analytics tags.

## Staging setup

1. Use a staging database, a private Supabase Storage bucket for Reel previews, and a dedicated Sportstrivia test Instagram brand. Deploy the branch to staging and apply the committed Prisma migration with `npm run prisma:migrate`. Set `SPORTSTRIVIA_AUTOPILOT_ENABLED=true` only in the environment you intend to test.
2. Run the worker from the same revision on a Node 24 host with the repo dependencies, Prisma Client, and the Remotion browser runtime available. Schedule `npm run autopilot:run` to run every five minutes with overlapping invocations disabled and a 25-minute timeout. Load secrets into the process before launch. The command processes at most one new batch per run and checks due Instagram posts. The worker is a separate process from Vercel's website and existing scheduler. Its database role needs server-side access to the queue table, which has row-level security enabled and no public policies.
3. Set up a private OAuth 2.1 client in an authorization server supporting PKCE and RFC 7662 token introspection. Register Codex's redirect and client according to your provider and enable the exact HTTPS resource audience. Grant scopes to your owner identity. Verify that introspection returns active, iss, aud, exp, sub, scope and client_id. Use the exact staging origin configured for the resource when connecting. Configure the connector and validate a denied token before enabling drafting.
4. Configure both the website and worker with the private bucket name and their server-side Supabase credentials. Use `OPENAI_API_KEY` in the worker for quiz generation, and set `SPORTSTRIVIA_FACT_CHECK_MODEL` to a Responses model supporting web search and structured outputs if you want a source report. A missing report requires manual verification. Treat machine verdicts as leads.
5. Configure the worker with the dedicated Sportstrivia Metricool brand and verify the profile API returns both its ID and connected Instagram handle. Approve a staging draft at least 30 minutes ahead. Verify the scheduler response includes media and that the planner shows the correct account, caption, video and time. Verify Instagram returns a live URL and the bio redirect resolves. Use a nonproduction Instagram profile for this check.

## Configuration

| Environment variable | Where | Purpose |
| --- | --- | --- |
| `SPORTSTRIVIA_AUTOPILOT_ENABLED` | Web and worker | Explicit enable; disabled by default |
| `SPORTSTRIVIA_MCP_RESOURCE` | Web | Exact HTTPS endpoint, for example `https://staging.example.com/api/mcp` |
| `SPORTSTRIVIA_MCP_ISSUER` | Web | Issuer identifier from configured OAuth provider |
| `SPORTSTRIVIA_MCP_INTROSPECTION_URL` | Web | Provider's HTTPS introspection URL |
| `SPORTSTRIVIA_MCP_INTROSPECTION_CLIENT_ID`, `SPORTSTRIVIA_MCP_INTROSPECTION_SECRET` | Web | Introspection client credentials |
| `SPORTSTRIVIA_MCP_OWNER_SUB`, `SPORTSTRIVIA_MCP_ALLOWED_CLIENT_IDS` | Web | Owner subject and comma-separated client ID allowlist |
| `SPORTSTRIVIA_REEL_BUCKET` | Web and worker | Dedicated private Supabase bucket |
| `SPORTSTRIVIA_METRICOOL_BRAND_ID`, `SPORTSTRIVIA_INSTAGRAM_HANDLE` | Web and worker | Only permitted publishing destination |
| `SPORTSTRIVIA_METRICOOL_USER_ID`, `SPORTSTRIVIA_METRICOOL_TOKEN` | Worker | Metricool API access. Prefer a dedicated provider identity with access limited to the Sportstrivia brand. |
| `SPORTSTRIVIA_FACT_CHECK_MODEL` | Worker | Optional web fact-check model |
| `SPORTSTRIVIA_AUTOPILOT_CALENDAR` | Worker | Optional JSON array of recurring drafts |

Set credentials through your hosting secret store. The connector receives only scoped OAuth tokens. Keep staging and production credentials separate. The protected-resource document is at `/.well-known/oauth-protected-resource/api/mcp`. Add the MCP endpoint in Codex and authenticate through the provider. Grant `sportstrivia:read` to list batches and `sportstrivia:drafts` to queue or edit drafts. For example, register a deployed endpoint with `codex mcp add sportstrivia --url https://staging.example.com/api/mcp` and then use `codex mcp login sportstrivia --scopes sportstrivia:read,sportstrivia:drafts`.

The calendar uses IST weekdays with Sunday as 0. Example:

```json
[{"id":"cricket-monday","weekday":1,"brief":{"kind":"generate","topic":"Ranji Trophy folklore","sport":"Cricket","difficulty":"MEDIUM","numQuestions":8}}]
```

A recurring brief creates one batch per matching local date. A recurring draft has the same review requirements as an on-demand draft.

## Review, pause and recovery

- Review the full question set in the admin page. Use the existing quiz editor to change questions, then regenerate the preview.
- The approval is tied to the reviewed revision, the caption and the exact destination. A later edit blocks release. The approval cap is three Reels per brand per IST day.
- The admin pause switch stops new work and further release steps. The worker still reconciles posts already scheduled with Metricool. An external request already in flight can finish. Cancel posts already accepted by Metricool in its planner.
- A failed or interrupted release is flagged for manual reconciliation. First check the live quiz and Metricool planner. An ambiguous response can correspond to an accepted post, so the worker does not automatically retry it.
- An admin can revoke an approval before the worker claims it, or retry preparation for a batch that has never reached website publication. A release can publish the quiz successfully before Metricool accepts the post. The admin page shows the website and social outcomes independently. A receipt without the expected Reel media or Instagram destination is flagged for reconciliation, and its post ID is kept when Metricool provides one.
- Keep previews in private storage. Use bucket lifecycle or periodic cleanup for superseded and cancelled previews. Public previews are unnecessary because the worker transfers approved media to Metricool using a short-lived URL.
