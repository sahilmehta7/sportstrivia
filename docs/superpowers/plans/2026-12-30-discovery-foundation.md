# Sportstrivia discovery foundation implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Fix the confirmed discovery and false-resume defects without changing the quiz engine, published URLs, or production data.

**Architecture:** Concentrate public sport-hub selection and distinct playable counts in the existing topic read module. Centralize the association-football display alias for catalog reads; preserve the stored source values until a verified migration can be reviewed. Distinguish completed quiz history from a genuine resumable attempt.

**Tech stack:** Next.js 16, React 19, TypeScript, Prisma 7/PostgreSQL, Jest.
**Spec:** Sportstrivia Revamp Plan (2026-12-30), Phase 0 and Phase 1 / D01–D03. Library source: Sportstrivia_Revamp_Plan.md.

## Global constraints

- Preserve existing quiz/topic URLs, auth and publication behavior; no production migrations or CMS edits in this slice.
- Use existing Topic.schemaType and hierarchy; avoid root-count-dependent discovery and a new sport table.
- Association football is displayed as Football; Soccer and Football (Soccer) are aliases; explicit American Football remains separate. Audit ambiguous legacy records before any data migration.
- Keep existing styling, public crawlable headings and anchors. Approved tactical UX adjustments, not a visual rebrand.
- Existing attempt creation does not currently restore a saved attempt: no simulated Resume link.
- Use synthetic fixtures and loopback-only database URL in local verification.

## Review focus

- A second General root must not hide Cricket or Football.
- A quiz linked to a sport and multiple descendants is counted once; unpublished, future and expired entries do not inflate playable counts.
- Typed non-sport entities cannot become sport hubs; support legacy untyped direct children of the Sports container pending explicit classification.
- Soccer alias does not combine American Football, and a sport with one quiz remains visible.
- Stale completed daily attempts are not active runs; an actual daily challenge takes precedence.

---

### Task 0: Establish the current engineering baseline and domain documents

**Files:** GLOSSARY.md, PRODUCT.md, DESIGN.md, docs/adr/0001-sport-discovery-identity.md, docs/adr/0002-quiz-availability-and-attempt-semantics.md, docs/superpowers/plans/2026-12-30-discovery-foundation.md; baseline results in docs/ops/2026-12-30-revamp-baseline.md.

- [x] Install locked dependencies; generate Prisma client using dummy loopback database configuration.
- [x] Run baseline Jest, Next type generation, TypeScript and ESLint. Record actual outcomes, skipped integration tests and pre-existing failures. Run build with isolated fixture database if provisioned; document blockers otherwise.
- [x] Record domain concepts and constraints, distinguish decisions from proposals.
- [x] Commit docs separately.

### Task 1: Select real sport hubs and count them consistently

**Files:** lib/services/topic.service.ts; app/topics/page.tsx; app/quizzes/components/all-sports-topics-widget-section.tsx; __tests__/lib/sport-discovery.service.test.ts; existing __tests__/components/quizzes/all-sports-topics-widget-section.test.tsx.

**Interface:** Existing public read functions getRootTopics(), getFeaturedTopics(limit?), getL2TopicsForPopularSports(); consumers receive canonical existing id/name/slug, description, emoji and count. No callers outside the two public surfaces and search suggestions currently use these functions.

- [x] Red: fixture Sports root + General root + typed Cricket + Football + typed non-sport + legacy direct untyped sport. Assert public hub links include Cricket and Football, not Sports or empty General. Separate fixture with top-level SPORT is discoverable. Ensure exact existing href values.
- [x] Red: assert one quiz associated with two descendants and direct sport is counted once, with draft, scheduled and expired excluded. Fixture for cycle/orphan terminates. Avoid mocking count arithmetic.
- [x] Green: select explicit SPORT nodes, legacy direct untyped children of known Sports container, and nonempty General only as separate mixed category if applicable. Read topic ancestry once with cycle guards; load eligible QuizTopicConfig pairs using the established public visibility predicate, deduplicate quiz IDs per ancestry. Use one count per hub; do not add counts again in app/topics/page.tsx. A bounded, typed projection replaces any-cast consumer. Retain legacy slug.
- [x] Verify both surfaces use same hub/count policy, no spurious featured empty hubs, no partial fallback masking errors. Update display copy where relevant ("quizzes" vs "datasets").
- [x] Run targeted suites, then full suite checks. Commit.

### Task 2: Canonical catalog labels and navigation

**Files:** lib/sport-identity.ts; app/quizzes/QuizzesContent.tsx; lib/dto/quiz-filters.dto.ts; lib/services/public-quiz.service.ts; app/quizzes/components/quiz-list-section.tsx; app/quizzes/page.tsx; existing quiz/topic component suites plus new alias/filter tests.

**Interfaces:** normalizeSportLabel(sport: string | null | undefined): string; getSportFilterAliases(sport: string): string[]; existing getPublicQuizList() and parsePublicFilters() remain caller surface.

- [x] Red: fixture Football, Soccer, Football (Soccer), American Football and Badminton with one quiz each. Assert one Football rail with all three association aliases, independent American Football and Badminton rails. Assert alias filtering matches all association spellings and not American Football; preserve unrecognized labels.
- [x] Green: small central display alias and case-insensitive exact alias predicate. Do not update existing DB records. Unknown values remain unchanged. Hide no sports solely because fewer than five quizzes exist.
- [x] Red: filtered /quizzes?sport=Football must pass sport filter to quiz list; search and page also honored. Assert rendered list/structured data includes filtered results, no unrelated sports.
- [x] Green: honor existing parsePublicFilters. Use bounded page for explicitly filtered requests with working pagination; unfiltered browse keeps existing sport rails until bounded per-sport read model in Phase A6. Move widget and daily sections before featured promotional cards; preserve headings and crawlable anchors.
- [x] Run targeted tests and compare against baseline. Commit.

### Task 3: Honest repeat-play experience

**Files:** lib/services/personalized-home.service.ts, types/personalized-home.ts, components/home/AuthenticatedPersonalizedHome.tsx, components/home/personalized/PersonalizedContinueCard.tsx, app/page.tsx, __tests__/components/home/authenticated-personalized-home.test.tsx, __tests__/lib/personalized-home.payload.integration.test.ts.

- [x] Red: completed recurring history never renders "In Progress" or "Resume"; repeat CTA links to existing quiz detail. Daily challenge comes before repeat history when present; no row for stale history (>7 days). Today-completed and practice history cannot be labeled active. Fixture using supplied now, not wall clock.
- [x] Green: call previous completed-history module "Recently played" / "Play again", with explicit labels, timestamp cutoff and reference date. Do not change attempt engine or award/reset semantics. Keep payload compatibility and analytics identifiers during migration (document legacy names).
- [x] Verify existing personalized recommendation/analytics behavior, no claim to resume an attempt that is not restored. Actual resumable attempt support is Phase 2, after attempt-lifecycle design.
- [x] Run targeted and full checks. Commit.

### Task 4: Review and handoff

- [x] Review branch diff for typed seams, no unnecessary wrappers, static evidence and safe defaults.
- [ ] Verify full suite / tsc / lint independently against baseline. Run build and browser desktop + mobile in preview when environment supports fixture data; no production state writes during review.
- [ ] Push feature branch and open draft PR for review; do not merge or deploy to production. Include exact tests run, baseline debt, remaining work, and screenshot/preview evidence where possible.
- [x] Plan next slice: real PostgreSQL integration for attempt, availability and pool mutations; design comps only after confirming UX direction.

## Out of scope

Bulk data/topic entity correction, including wrong Football/Historic Clubs source documents; perform separately after evidence review. Global redesign, production migrations, changing quiz attempt/session behavior, full server-paginated catalog architecture, PWA or provider auth changes, production merge/deploy.

## Execution note — 31 December 2026

See [verification and review decisions](../../ops/2026-12-31-discovery-phase1-verification.md). The implementation also includes question-pool and exact-tag matching, since these are existing topic-list membership paths. The card uses View quiz rather than Play again because replay eligibility is not known. No production deployment; draft review requires isolated PostgreSQL/browser verification and resolution of baseline failures.
