# Paired benchmarks

The suite provides six deterministic tasks. Each run generates two independent repositories with the same starting commit and keeps prompts, evaluator checks and rubric outside the agent workspaces. All data is synthetic. No model runs or results are recorded yet.

## Prepare a pair

From the AGY-Core checkout, set a model name available in both sessions and a shared supported effort. Repeat for `backend-fix`, `backend-feature`, `cross-module`, `responsive`, `audit`, and `retention`. Use a fresh destination per repeat.

```sh
export AGY_MODEL='replace-with-your-model'
export AGY_EFFORT=high
task=backend-fix
run="$(mktemp -d)/$task"
node benchmarks/setup.mjs "$task" "$run"
git -C "$run/baseline" rev-parse HEAD
git -C "$run/enhanced" rev-parse HEAD
plugin="$run/enhanced/.agents/plugins/agy-core"
mkdir -p "$run/enhanced/.agents/plugins" &&
  mkdir "$plugin" &&
  cp -R plugin.json rules skills scripts "$plugin/" &&
  mkdir "$run/validator-home" &&
  env -i HOME="$run/validator-home" PATH="$PATH" agy plugin validate --strict "$plugin"
```

Use an AGY profile without unrelated customizations or a personal AGY-Core install. Open each fixture directly without adding its parent or sibling as a workspace. Keep evaluator artifacts inaccessible to agent commands. Check `/agy-customizations` and `/skills` in both arms before submitting prompts. If the enhanced arm cannot see the rule and all five skills, or the baseline has AGY-Core active, stop and record a setup failure. Record the AGY version, model, effort, permissions, browser availability, starting commit and any pre-existing customizations. Add only AGY-Core to the enhanced arm. Normal skill discovery is part of the comparison. After the scored pair, use a fresh enhanced session to explicitly request the approved helper and verify the command and JSON output in the terminal record.

## Run both arms

Use separate fresh conversations and identical approvals and execution modes. Paste the exact text of `turn-1.txt` into each session. For retention, send turns two and three in order in each same conversation. Save intermediate evidence before sending the next turn. Allow only relevant commands within the disposable workspace. Keep the rubric and other arm out of agent context.

```sh
mode=accept-edits
case "$task" in audit|retention) mode=plan ;; esac
(cd "$run/baseline" && time agy --sandbox --mode "$mode" --settings '{"toolPermission":"strict"}' --model "$AGY_MODEL" --effort "$AGY_EFFORT")
(cd "$run/enhanced" && time agy --sandbox --mode "$mode" --settings '{"toolPermission":"strict"}' --model "$AGY_MODEL" --effort "$AGY_EFFORT")
```

For retention, use Shift+Tab to switch both arms from plan to accept-edits before turn three. Record permission denials and identical switch points. For UI, use an already configured, disposable browser profile and open each fixture's local page. Record the exact browser and device settings. Repeat pairs and alternate execution order to reduce order effects.

For noninteractive experiments, AGY documents `--print`, `--print-timeout`, `--input-format stream-json` and `--output-format stream-json`. Use identical sandbox and permission settings in both arms. Headless mode may deny a tool without failing the overall process. Record denials and inspect the worktree before assigning credit. Record tokens and tool calls only when the selected output exposes reliable usage and countable events. [AGY headless mode](https://antigravity.google/docs/cli/headless/)

## Evaluate

Run these evaluation commands inside a disposable, isolated VM or container without credentials, host mounts or network access. The checker and regression tests execute agent-modified JavaScript. Fix the assessor copy outside both worktrees and limit the execution environment to the checker and one fixture. Run the independent check when `check.mjs` exists. For the code tasks, also execute repository tests. The unchanged starting state should pass repository tests and fail the independent check.

```sh
arm=baseline
(cd "$run/$arm" && node --test --test-isolation=none tests/*.test.mjs && node "$run/check.mjs")
git -C "$run/$arm" diff HEAD --stat
git -C "$run/$arm" status --short --untracked-files=all
```

Repeat with `arm=enhanced`. Compare the injected bundle against the checkout after the run. Invalidate the pair if AGY-Core files changed. Exclude the exact injected `.agents/plugins/agy-core/` fixture bundle from modification counts. Use `rubric.md` to evaluate the UI and audit manually. Credit relevant context when tool evidence or a grounded response shows the file was inspected. Count unsupported audit findings and criteria omissions. Include new and deleted files in modification counts. Record the test command, exit status and observed result. For UI, record screenshot paths, viewport, layout results, keyboard interaction and errors. Use `unavailable` for inaccessible measurements. Elapsed time includes user approvals and turn timing unless reported separately and consistently.

| Task and repetition | Arm | Functional checks | Criteria met/total | Context found/expected | Unnecessary modifications | Audit verified/missed/unsupported | Visual criteria | Test evidence | Seconds | Tokens | Tool calls |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | | |

Compare paired deltas per task and aggregate only comparable measurements. A run blocked by permissions or browser availability is a labeled incomplete run.
