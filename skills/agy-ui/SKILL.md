---
name: agy-ui
description: Builds frontend and reference-based interfaces, redesigns, design systems and responsive UI fixes. Uses rendered evidence for visual changes.
---

1. Identify the audience, required interactions, viewports and acceptance criteria. Distinguish supplied reference details from interpretation. Inspect existing components, CSS, tokens and tests. For a small known-file edit, use native reads and a focused check. For cross-component work, batch a targeted visual inventory with impact or source reads.
2. For design or visual debugging, inspect the starting render when authorized. Prefer native browser tools with an isolated profile and a disposable app. Use `scripts/visual.mjs` for bounded static captures if native tools are unavailable. If isolation is blocked, use source checks and report visual verification as blocked. Never request sandbox bypass.
3. Compose the hierarchy, typography and spacing for the existing aesthetic and requested audience. Reuse appropriate components and tokens. Check semantics, keyboard and focus behavior, form feedback, navigation, and loading, empty and error states where relevant. Avoid introducing a design system for a local edit.
4. Render at the relevant desktop and mobile sizes. Verify requested interactions, responsive behavior and runtime issues. Use targeted screenshots for visual judgment and DOM metrics for objective issues. Capture once per meaningful state. Correct evidenced issues and recheck the affected viewports. Keep automated correction to two rounds, then report unresolved issues.
5. For complex work, use the quality task record to separate requirements from assumptions, bind visual evidence to the current workspace state, and run focused engineering checks. Use a read-only reviewer when the scope warrants it. Report visual inspection, executed checks and unavailable evidence separately.
