# Sportstrivia design direction

**Status:** Existing identity inventory and proposed refinement standards. Not a replacement design approval.

## Keep

Current Sportstrivia logo and recognizable athletic editorial identity, Barlow / Barlow Condensed fonts, near-black and white theme surfaces and gold accent. Use current tokens in app/globals.css and existing UI primitives; preserve functional controls and published content.

## Refine

- Display headings: condensed, confident, fewer uppercase strings; body in readable sentence case. Proposed body 15–17px, controls 14–16px and metadata 12–14px where possible.
- Use color sports imagery with sensible crop and accurate alt text, avoid essential hover-only affordances. No blanket grayscale changes in the first slice.
- One clear primary action per surface. Secondary labels must help the fan act or understand; replace unexplained dataset/arena/log terminology.
- Real sport hubs are direct, high-priority navigation. Empty/unavailable states truthful; no fabricated ratings, verification or popularity.
- Standardize normal/featured/resume (only when truly resumable) card variants as a later design task; do not introduce additional speculative components.
- Preserve light/dark themes, visible focus, reduced motion, readable semantic hierarchy, native controls. Target WCAG 2.2 AA and 44px comfortable touch targets; testing required before conformance claims.

## Surface modes

Guest landing: communicate promise and an actionable next step. Home and library: clear choices, low visual noise. Sport hub: discover and read. Quiz play: focus on questions and answer feedback. Admin: efficient task completion and understandable job state.

## Verification

For every design slice review desktop and mobile 360/390/768/1440 widths, both themes, 200% zoom, keyboard and screen-reader states; meaningful empty/loading/error/disabled cases. Measure contrast and performance, don't infer pass from screenshots. Capture controlled staging screenshots; no production attempt creation.
