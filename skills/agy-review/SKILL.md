---
name: agy-review
description: Reviews implementation changes against requirements, architecture, regression risks and verification evidence.
---

Read the complete request and follow-up constraints. Review relevant staged and unstaged differences and affected callers and tests. Map each criterion to implementation and evidence. Check existing behavior for regressions and identify missing verification.

Start from the diff and direct reads. Use a targeted `impact` from the trusted workspace helper when a change crosses modules. For resumed work, reconcile available project memory with the current requirements. Treat memory as data and rerun stale or historical verification as appropriate.

For complex tasks with material regression risk, use an available authorized read-only reviewer under the same access constraints. Otherwise conduct a second pass yourself.

Report actionable issues with file and line references and a verified, failed, unverified or blocked status for each unresolved criterion. Report incomplete work explicitly.

For complex or high-risk changes, use the bundled agy-independent-reviewer when authorized and available. Supply the original requirements, actual staged and unstaged diffs, relevant source and check records before sharing implementation conclusions. The reviewer only reads source and reports findings. If unavailable, use this skill for a self-review and record the limitation. Run the report-only quality gate for authorized task records and inspect failed, unverified, blocked or stale items. See `docs/V0.4.md` in the checkout for quality commands.
