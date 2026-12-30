# Sportstrivia domain glossary

Living reference for shared product and engineering language. Terms describe existing concepts; desired behavior marked **proposed** is not a claim about current production.

| Term | Meaning |
|---|---|
| Sport | A recognizable sporting discipline, represented by a Topic with schemaType SPORT where classified. Not a generic root such as Sports or General. |
| Sport alias | An alternative input/display spelling for the same discipline, not another topic or sport. Proposed: Soccer and Football (Soccer) display as Football (association football); American Football stays distinct. Audit ambiguous legacy records first. |
| Topic | A taxonomy node (sport, competition, team, player, historical theme etc.). ID and slug are stable identifiers. Parent/child hierarchy organizes discovery. |
| Entity relationship | Typed connection such as BELONGS_TO_SPORT or COMPETES_IN, separate from the taxonomy tree. |
| Sport hub | A public discovery landing page for a real sport that links to relevant quizzes and subtopics. |
| Quiz | A configurable published or unpublished experience with a stable slug, question selection, mode and scoring rules. |
| Question pool | Membership and ordering of questions in a quiz; one question can be shared between quizzes. |
| Quiz topic configuration | Association between quiz and topic, including difficulty and selection parameters. May be derived from question pool. |
| Playable | A published quiz whose schedule allows a new attempt; individual eligibility (auth, user attempt limit, mode) is additional. Distinguish from discoverable, indexable and coming soon. |
| Discoverable | Visible in an appropriate public preview, catalog, or search. A scheduled quiz may intentionally be discoverable before play opens. |
| Indexable | Eligible for public search-engine indexing under the SEO policy, not a synonym of playable. |
| Attempt | A user's run of a quiz, selected question IDs and submitted answers, from start to completion. |
| Completed attempt | An attempt with completedAt set; history, not an active resume target. |
| Resumable attempt | An unfinished, eligible attempt that can truly restore the same run, question sequence, progress and timer. Proposed future capability: standard play currently starts a new attempt. |
| Repeat-play history | Completed recurring quiz history; may suggest visiting a quiz again but does not assert that a new attempt is eligible now. |
| Recurring quiz | A quiz refreshed according to its recurring type and existing reset rules. Not the same as a standalone daily game. |
| Daily game | Date-specific Wordle, grid or other game record with its own rules and attempt state. |
| Streak | Consecutive qualifying play days under the current streak policy. A historical streak is not necessarily current. |
| Job | Persisted background work with a lifecycle, attempt identity, cancellation and result. |
| Publication | A transition that releases eligible content at an approved revision with existing cache and sitemap invalidation. |
| Content verification | Evidence-backed checking of answer correctness and editorial claims, distinct from generating or publishing content. |
| Deep module | A small, stable interface hiding complex domain invariants; callers and tests observe behavior through the same seam. |

See [sport discovery ADR](docs/adr/0001-sport-discovery-identity.md) and [availability/attempt ADR](docs/adr/0002-quiz-availability-and-attempt-semantics.md). Keep new terms aligned with code and explicit database migration plans.
