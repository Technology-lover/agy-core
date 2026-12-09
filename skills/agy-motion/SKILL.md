---
name: agy-motion
description: Designs and tests interface animations, motion graphics, transitions and rendering performance with reduced-motion alternatives.
---

1. Establish purpose, timing, trigger, end state and reduced-motion behavior. Keep semantic state and interaction available when motion is reduced. Reuse durations/easing and prefer compositor-friendly properties where they meet the requirement.
2. Check actual and reduced-motion modes, interruption, focus behavior, resize and cleanup. Inspect relevant start/end states. For continuous rendering, bound the loop and pause work when inactive. Use native traces only when performance warrants it.
3. Use recordings selectively if available. Freeze dynamic content for comparison when feasible. Report browser sampling and artifacts separately from human visual judgment.
