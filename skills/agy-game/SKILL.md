---
name: agy-game
description: Develops and verifies original 2D and 3D browser games, interactive simulations and procedural WebGL or Canvas experiences.
---

1. Specify the playable loop or simulation goal, controls, success/failure and restart behavior, device targets and performance constraints. Choose native Canvas, DOM or WebGL when sufficient. Reuse an established project library when justified.
2. Keep simulation state separate from rendering. Bound frame work, elapsed-time steps and active entities. Handle input focus, resizing, resource cleanup and pause/resume. Own and dispose assets, listeners and render loops. Use deterministic seeds or fixed time steps for repeatable verification when appropriate.
3. Play through the main loop and exercise controls, collision boundaries, restart, resize and degraded states in an approved isolated browser. Sample frame stability on representative hardware when possible. Record gameplay, functional tests and measurements separately. A successful build does not verify playability.
