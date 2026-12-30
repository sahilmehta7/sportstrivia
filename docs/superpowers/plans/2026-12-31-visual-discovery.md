# Phase 2 — editorial discovery refinement

**Goal:** Let sports fans find a relevant quiz immediately. Preserve Sportstrivia's current identity, public URLs and game/publishing semantics. This is a first visual slice, not a new brand or full application redesign.

**Design direction:** Barlow Condensed headings, Barlow body, near-black/white theme surfaces, gold accent. Treat actual quiz cover images as content, not decoration; do not blanket-grayscale them. Use plain language, restrained borders and native controls. Avoid unsupported trust badges, fake metrics, empty decorative images and hover-only actions.

## Implemented first slice

- Guest home: quiz catalog is the primary action, sign-in remains available. Removed the hard-coded spotlight placeholder; published featured quizzes retain their data-driven rail.
- Four sports shortcuts link to the existing catalog filters. Featured and catalog cards share a direct, honest detail-link action. Metadata is legible, sport and context are visible where supplied, and attempt counts are not mislabeled unique players.
- Catalog: responsive sport rails, native scrolling, keyboard focus, overflow-aware controls, stable links; filtered results remain a responsive grid. Short duration is formatted from actual seconds.
- Topics: featured and more sports are complementary, never duplicate links. Full index and description matching preserved; trim whitespace and expose results/no-results status plus a clear-and-refocus action. Remove unused server-side L2 and search-telemetry queries.
- Mobile tab bar: stable targets, identifiable active section, exact page/location semantics and focus states. Preserve existing tab destinations and quiz-play hide policy.
- Search result cards use the canonical quiz slug instead of a synthetic ID. Existing route metadata is preserved.

## Verification and release gates

- Red/green component tests for truthful copy/action, topic search and recovery, active nav state, featured-link deduplication, and overflow controls/endpoints. Shared card supports old metadata props.
- Independent review: found the carousel/rail affordance and 0-minute duration display, addressed with shared scroll behavior and existing duration formatter. Use current page vs active parent section semantics.
- Full suite, lint, TypeScript, fixture-backed production build and HTTP DOM verification required. Impeccable detector runs on changed code; setup issues are separately tracked. Local browser capability restored; see latest verification below. Live preview opened after user authentication. No claim of WCAG AA conformance until measured; actual mobile deployed session and browser zoom remain untested.
- Stacked draft PR based on Phase 1. Do not merge before Phase 1 is released, then retarget to main and reverify.

## Next slices

1. Complete public discovery: search empty/failed states and filters, sport topic detail pages and breadcrumbs; replace homepage popular-topic raw root counts with the shared count policy. Test actual sports coverage and canonical internal links.
2. Quiz detail/play/results: define one truthful primary action per eligibility state; model attempt lifecycle before adding real resume; preserve scoring, daily reset and question ordering. Improve readable question/answer states, feedback and result explanations.
3. Authenticated home: integrate daily activity, genuine history, recommendations and direct sport navigation; define return and replay eligibility. No synthetic streak or ranking data.
4. Admin/MCP: task-focused publishing, fact-verification status and failure/retry UX; document shared state invariants and keep OAuth scopes.
5. Architecture and performance: bounded per-sport reads, investigate indexing and query plans using native PostgreSQL read-only benchmark, reduce duplicate queries and measure Core Web Vitals. Audit historical ambiguous sport/taxonomy data before proposing migrations.

## Product measurement

Establish current discover-to-start, completion, daily return, organic landing engagement and performance baselines before comparing cohorts. Do not claim conversion or speed improvements without measurements. Roll out changes separately; retain rollback path.

## Verification record (31 December 2026)

- Jest: 541 passed, 4 skipped; 135 suites passed, 3 skipped. TypeScript and ESLint passed. Stale Browserslist data warning remains.
- Fixture-backed production build and live PostgreSQL-compatible fixture SQL checks passed. Production HTML DOM assertions passed for /, /topics, /quizzes, /quizzes?sport=Football, /topics/cricket and /search?search=World%20Cup (including the canonical quiz link).
- Impeccable source detector returned no findings on changed TSX; not a substitute for live visual/contrast checks. Independent code review found no critical or important issues after corrections; minor possible hydration layout shift in featured carousel remains.
- Browser harness extended to 360, 390, 768 and 1440 widths, light and dark, URL assertions, topic search recovery, and actual rail scrolling. Browser execution restored using a disposable Chromium installation outside the repository. Live preview found a real overflow regression: absolutely positioned screen-reader-only card metadata lacked a positioned card ancestor; regression test and relative-position fix committed. Corrected deployment had 1348px viewport/document width, Football rail scrolled from 4px to 1024px, 17 distinct Football results across 12 + 5, topic search and recovery, and homepage render. Local fixture browser passed all five routes at four widths in both themes (40 checks); local screenshots were inspected. Fixture explicitly disables service-worker support to avoid blocked Workbox registration and external traffic; PWA lifecycle is not covered. Existing taxonomy errors include Football emoji/description, misclassified sports subtopics and empty sports. Track separately; no production data writes.
