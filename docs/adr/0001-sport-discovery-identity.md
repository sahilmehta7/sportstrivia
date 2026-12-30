# ADR 0001: Sports are canonical discovery nodes

- Status: Proposed for tactical Phase 1; existing schema supports approach
- Date: 2026-12-30

## Context

Production /topics and /quizzes reveal Sports and General instead of directly exposing sports. Existing public read logic changes semantics when a second root exists. Quiz.sport is free text; catalog separates Football/Soccer, and historical AI classification used Football for NFL and Soccer for association football.

## Decision proposed

Use existing classified SPORT topics and explicit legacy Sports-container direct children for public sport selection, independent of number of roots. Exclude typed non-sports from sport hubs. General may be an independently labelled mixed category when useful. Compute distinct eligible quiz IDs via topic-config membership at all descendant depths; use a cycle-safe read; do not sum child counts twice. Preserve original slugs and topic IDs. Normalize association alias display and filter inputs (Soccer and Football (Soccer) → Football); explicit American Football is separate. Unknown labels stay as authored. No bulk updates, entity merges, or SEO redirects before a data dry run and explicit review.

## Alternatives rejected for this slice

Adding a parallel sport table, hardcoded list of sports, treating root count as semantic type, blanket DB rewrite.

## Consequences and validation

A user sees real sports regardless of roots. Source entity metadata or historically ambiguous Football rows still need review. Test roots+General, typed non-sport, legacy SPORT, deep repeated memberships and aliases. Keep public links indexable.
