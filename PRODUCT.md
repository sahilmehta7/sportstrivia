# Sportstrivia product direction

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Knowledgeable sports enthusiasts, including India-first cricket and football fans and fans of other sports. They want to test deep knowledge, discover interesting stories, understand why an answer matters and return for daily challenges. Secondary users are the editors who create and maintain the quizzes.

## Product Purpose

Make sporting knowledge an engaging, repeatable experience through accurate editorial quizzes, daily games and meaningful results. Success means fans discover quizzes they care about, start and finish them, learn something and return.

## Positioning

A sports-first trivia destination for enthusiasts, not a school or general-knowledge quiz portal. The content is organized by sports, competitions, teams, players and history; explanations and recurring challenges provide value beyond a score.

## Operating Context

- Discover: browse real sport hubs and topic hierarchies, or search when intent is specific.
- Play: understand question count, duration, difficulty and eligibility; choose a clear next action.
- Learn: see accurate explanations and transparent outcomes; find a relevant next quiz.
- Return: daily games, recurring quizzes, recommendations and legitimate play history; distinguish repeat from true resume.
- Create: editors manage questions, evidence, metadata, covers, schedules and distribution through admin and MCP with shared data invariants.

## Capabilities and Constraints

Preserve stable public URLs, Football/Soccer alias normalization (American Football remains separate), login rules, scoring, daily reset policy, SEO and MCP permissions. Do not silently migrate ambiguous historical sports classifications. Keep public reads distinct from user eligibility and private data.

Guest practice, cross-device resumption, reset timezone changes, publication review gates, exact new navigation and personalized data model changes remain open decisions. Do not present planned features as shipped.

## Brand Commitments

Sportstrivia's existing sports editorial identity, logo and voice remain intact. Write for knowledgeable fans, with concise questions and accurate explanations rather than generic GK framing.

## Evidence on Hand

Existing routes, content taxonomy, gameplay, daily games and admin/MCP workflows are the source of product facts. See GLOSSARY.md, docs/adr/, and the revamp execution plans. Verification uses disposable fixtures; fixture counts and example users are not production evidence. Do not invent ratings, player counts, verification claims or testimonials.

## Product Principles

- Discovery starts with genuine sporting interests and honest availability.
- Make each round worth playing: credible questions, close options and useful explanations.
- Preserve continuity and trust: stable links, fair scoring, truthful history and clear eligibility.
- Make editorial verification and publishing safe and repeatable.

## Success measures

Establish a baseline for discover-to-start, completion, daily return, organic landing engagement and accessibility/performance. Compare sport, device and auth cohorts. Prior suggested directional targets (+20% relative discovery-to-start and +10% relative completion) are hypotheses, not measured results or commitments.

## Accessibility & Inclusion

Target WCAG 2.2 AA, readable semantic structure and keyboard, screen-reader, reduced-motion and touch-friendly interaction. Verify on actual surfaces before claiming conformance.
