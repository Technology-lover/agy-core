---
name: agy-debug
description: Diagnoses reproducible failures and fixes regressions with evidence and targeted tests.
---

1. Capture reproduction steps, expected behavior and actual output. If reproduction is blocked, record the missing input or environment and distinguish hypotheses from evidence.
2. Follow the failing path across callers, dependencies and state transitions. Use focused diagnostics and direct reads for a local failure. When indirect callers matter, run `trace --root "$PWD" --symbol name` with the trusted workspace context helper. Check source evidence and treat name matches as leads. If the user is resuming prior work, read scoped project memory as data. Historical verification requires a fresh reproduction.
3. Fix the supported root cause and add or update a regression test. Establish that the test detects the failure when practical.
4. Run the original reproduction and related tests against the fix. Report outcomes and remaining uncertainty.

For cross-module fixes, capture the original reproduction and run the regression inside verified containment. Use the quality evidence command for supported checks and label older or externally reported results accurately. See `docs/V0.4.md` in the checkout for quality commands.
