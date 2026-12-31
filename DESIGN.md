---
name: Sportstrivia
description: A confident, high-contrast sports editorial experience.
colors:
  editorial-navy: "hsl(222 47% 11%)"
  winner-gold: "hsl(45 93% 47%)"
  professional-steel: "hsl(215 25% 27%)"
  paper: "hsl(210 20% 98%)"
  card-white: "hsl(0 0% 100%)"
  muted-ink: "hsl(215 16% 47%)"
  input-gray: "hsl(214 32% 91%)"
  primary-on-navy: "hsl(210 40% 98%)"
  obsidian: "hsl(222 47% 4%)"
  obsidian-card: "hsl(224 47% 7%)"
  success: "hsl(142 71% 45%)"
  warning: "hsl(38 92% 50%)"
  destructive: "hsl(0 84% 60%)"
typography:
  display:
    fontFamily: "Barlow Condensed, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1
  title:
    fontFamily: "Barlow Condensed, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
  body:
    fontFamily: "Barlow, sans-serif"
    fontSize: "1rem"
    lineHeight: 1.5
  label:
    fontFamily: "Barlow, sans-serif"
    fontSize: "0.875rem"
    lineHeight: "1.25rem"
rounded:
  sm: "2px"
  md: "4px"
  lg: "8px"
  xl: "16px"
spacing:
  touch: "44px"
  input: "48px"
  input-sm: "40px"
components:
  button-primary:
    backgroundColor: "{colors.editorial-navy}"
    textColor: "{colors.primary-on-navy}"
    rounded: "{rounded.sm}"
    typography: "{typography.label}"
    height: "44px"
    padding: "8px 24px"
  button-accent:
    backgroundColor: "{colors.winner-gold}"
    textColor: "{colors.editorial-navy}"
    rounded: "{rounded.sm}"
    height: "44px"
    padding: "8px 24px"
  card:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.editorial-navy}"
    rounded: "{rounded.lg}"
  input:
    backgroundColor: "{colors.input-gray}"
    textColor: "{colors.editorial-navy}"
    rounded: "{rounded.md}"
    typography: "{typography.body}"
    height: "{spacing.input}"
    padding: "8px 12px"
---

# Design System: Sportstrivia

## Overview

**Creative North Star: "The Sporting Editorial"** (a name for the existing direction, not a rebrand).

The sports page should feel like a well-edited sporting publication: confident typography, meaningful photography, clear hierarchy and restrained athletic energy. Preserve the current logo, Barlow families, navy/white surfaces, and gold accents. Discovery and reading put content first; gameplay and admin prioritize task completion.

**Key Characteristics:**
- Editorial hierarchy, not decorative chrome.
- High-contrast light and dark themes; gold used purposefully.
- Clear calls to action and truthful content states.

## Colors

The frontmatter records incumbent light-theme values from app/globals.css; use semantic CSS variables rather than hard-coded colors in implementation. Dark swaps background/primary to obsidian/light ink, cards to obsidian-card, secondary to hsl(215 20% 65%), ring to light ink; gold remains unchanged. Functional success, warning and destructive tokens must carry text or icon meaning as well as color. Test contrast, especially functional foregrounds; do not assume compliance.

## Typography

Barlow is loaded on the body; Barlow Condensed is used for display and title roles (app/layout.tsx). Main discovery headings scale from 36px on mobile to 48px at sm and 60px at lg; the guest hero is larger. Condensed section titles are 24–30px, body uses 16px/24px, labels 14px/20px, metadata may use 12px/16px. Use sentence case for readable controls and fewer uppercase strings. Keep headings tight without clipping.

## Layout

Use existing Tailwind breakpoints (640/768/1024/1280/1536px) and responsive content containers. Prefer direct sports navigation, bounded rails and readable quiz cards over oversized promotional slots. Respect sensible image crops, mobile overflow, and 44px comfortable touch targets. Guest landing communicates purpose, libraries present choices, topic pages invite exploration, quiz play limits distractions and admin emphasizes job status.

## Elevation & Depth

Favor subtle borders and tonal layering. Existing shadows: athletic (0 4px 6px -1px rgba(0,0,0,.1), 0 2px 4px -1px rgba(0,0,0,.06)); glass (0 8px 32px rgba(0,0,0,.05)); glass-lg (0 16px 48px rgba(0,0,0,.08)). Use motion to support feedback, not attention capture: 150/250/400ms, cubic-bezier(.4,0,.2,1), reduced motion.

## Shapes

Use existing 2/4/8/16px radii and thin semantic borders. Sharper buttons and inputs support the athletic editorial character; cards use 8px where the existing primitive applies. Do not introduce another radius scale.

## Components

- Buttons (components/ui/button.tsx): default navy/light, accent gold/navy, outline for secondary actions, ghost for low emphasis. 44px default, 48px large, 36px compact; visible focus ring, hover/active, disabled and loading states. One primary action per surface.
- Cards (components/ui/card.tsx and components/quiz/ShowcaseQuizCard.tsx): border, readable title, meaningful image, truthful metadata, explicit link. Existing normal/featured variants are retained until parity-tested consolidation; resume only when a run can actually be resumed.
- Inputs (components/ui/input.tsx): 48px default / 40px compact, 16px mobile text, label plus clear error/disabled/focus state. Never communicate error only via color.
- Navigation: sport hubs are high-priority links; distinguish active states without hover-only affordances. Preserve honest empty, coming-soon, loading, unavailable and history states.

## Do's and Don'ts

### Do:
- Do use semantic tokens, actual sports imagery with appropriate alt text, visible focus and reduced motion.
- Do review 360/390/768/1440 widths, both themes, 200% zoom, keyboard and screen reader; measure contrast and performance.
- Do make discovery, gameplay, results and editorial workflows truthful and directly actionable.

### Don't:
- Don't fabricate ratings, verification, popularity or resumability; don't rely on badge clutter.
- Don't use a blanket grayscale treatment, hover-only controls or a replacement brand world.
- Don't mistake an isolated screenshot or Doctor result for accessibility conformance.
