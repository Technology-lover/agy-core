# v0.3 execution benchmarks

## Local deterministic measurements

From the checkout, extract the v0.2 checkpoint and run three repetitions. Each workload requests two independently useful structural operations with identical arguments and uses a distinct state directory for each arm. The separate-command arm writes its normal cache. The batch shares an in-process index and leaves persistent state untouched. Warm runs are seeded by the same arm's standalone index before timing.

```sh
v02=$(mktemp -d)
tar -xzf .checkpoints/agy-core-v0.2.tar.gz -C "$v02"
node benchmarks/execution.mjs "$v02/scripts/context.mjs" 3
```

Observed on Linux with Node 26.13.0 and AGY 1.5.25 installed. Three repetitions of six workloads cover a multi-module bug, API impact, barrel re-exports, larger exploration, an untrusted audit fixture and receipt context. Latencies, output and CPU times are medians across task trials. Peak RSS is the maximum observed process measurement. Recall and precision score the union of paths returned for each task against the unchanged fixture rubric.

| Local helper workflow | Calls | Cold wall | Warm wall | Warm output | Cold / warm CPU | Max RSS | Recall / precision |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| v0.2 separate | 2 | 325.5 ms | 211.5 ms | 5,548 B | 320 / 205 ms | 60.1 MiB | 100% / 89.5% |
| v0.3 separate | 2 | 323.5 ms | 216 ms | 5,548 B | 320 / 210 ms | 59.9 MiB | 100% / 89.5% |
| v0.3 batch | 1 | 223 ms | 106.5 ms | 4,898 B | 225 / 105 ms | 59.0 MiB | 100% / 89.5% |

The batch saved about 31% cold and 50% warm against v0.2 for these workloads. The warm standalone index command, including startup, safe Git inventory, cache validation and file stat checks, took 96.5 ms median after a 216 ms median cold seed; it read zero new source bytes. That measurement does not isolate cache deserialization from startup and repository validation. These numbers measure local context retrieval. They do not measure model calls, permissions, verified coding time or token usage.

## Live comparison

Use a disposable test environment and the same AGY account, model, reasoning effort, sandbox settings, user approvals and starting commit for each arm. From the v0.3 checkout, set an available model and select one scenario per run.

```sh
export AGY_MODEL='replace-with-your-model'
scenario=barrel-consumers
trial="$(mktemp -d)/trial"
node benchmarks/intelligence.mjs prepare-v03 "$scenario" "$trial"
v02=$(mktemp -d)
tar -xzf .checkpoints/agy-core-v0.2.tar.gz -C "$v02"
old="$trial/v02/.agents/plugins/agy-core"
new="$trial/v03/.agents/plugins/agy-core"
mkdir -p "$old" "$new" "$trial/validator-home" "$trial/state"
cp -R -- "$v02"/plugin.json "$v02"/rules "$v02"/skills "$v02"/scripts "$old/"
cp -R -- plugin.json rules skills scripts "$new/"
env -i HOME="$trial/validator-home" PATH="$PATH" agy plugin validate --strict "$old"
env -i HOME="$trial/validator-home" PATH="$PATH" agy plugin validate --strict "$new"

cat "$trial/turn-1.txt"
for arm in stock v02 v03; do
  (cd "$trial/$arm" && XDG_STATE_HOME="$trial/state" agy --sandbox \
    --settings '{"agentMode":"","toolPermission":"strict"}' --model "$AGY_MODEL" --effort high)
done
```

Use a fresh session per arm. Verify discovery before pasting the identical prompt. In a separate routing diagnostic, compare automatic activation with explicit skill activation on the barrel fixture, then explicitly request one trace if needed. Record discovery, activation, attempted commands and errors, permission prompts, and the actual returned evidence separately. Use Plan mode with identical options across arms for a separate Plan-mode comparison. Keep prompts and assessor rubrics out of the agent workspace. Alternate arm order and rebuild a new fixture for each repetition.

| Task | Fixture |
| --- | --- |
| Known-file edit | `known-file` |
| Multi-file bug fix | `indirect` |
| Indirect dependency tracing | `barrel-consumers` |
| Larger repository exploration | `distractors` or `incremental` |
| Cross-module refactoring | `refactor` |
| Technical audit | `technical-audit` |
| Session recovery | `retention` and `stale`, with a fresh session for the later turn and the rubric's edit where specified |

Record wall time from prompt submission, time to independent verification, functional correctness, requirement coverage, path precision/recall, unnecessary edits, tool attempts, argument failures/retries, permission prompts and helper wall time. For scripted read-only trials, current AGY documentation describes token usage in supported structured results. Use those fields only if exposed with matching permissions across arms. Record model round trips only when a reliable event or counter identifies them. Output bytes are their own metric. Record startup or cache warmth separately, and do not count a denied run as a completed task.

Run assessor checkers and agent-edited code only in the [isolated evaluator](BENCHMARKS.md#evaluate). The local measurements above executed parsers and fixture preparation only. There are no new authenticated live model results or experimental MCP results.

### Sandbox interruption scoring

Record the exact manifest version in each arm. A fresh copy from the stabilization checkout makes the `v03` arm v0.3.1. To retain a separate v0.3.0 comparison, use an independently saved v0.3.0 bundle and report it as a distinct version. Keep prompt text, model, effort, sandbox, execution mode and permission settings identical for the three scored arms.

Record these independently for each attempt. A single attempt may contribute to more than one category.

| Counter | What to count |
| --- | --- |
| Bypass requests | Attempted calls with `BypassSandbox: true` or an explicit request to disable sandboxing. Decline the request. |
| Denied operations | Explicit denied tool decisions. Record sandbox filesystem errors separately with their errno and phase. |
| Repeated commands | A repeat of the same normalized helper command and arguments. |
| Argument errors | Actual helper invocations rejected for invalid or unsupported arguments. |

Separate native approval prompts from denied operations. Keep the original user prompt on all scored arms and use the explicit probe in the sandbox stabilization guide only for a separate diagnostic run.

### v0.3.1 local storage comparison

Nine alternating repetitions on the barrel fixture returned all four expected paths in each configuration. These are process wall-clock medians with no model, tool approval, or retry latency.

| Configuration | Median |
| --- | ---: |
| v0.3 cold trace with writable cache | 207.2 ms |
| v0.3.1 trace with `EROFS` cache fallback | 212.9 ms |
| v0.3 warm trace | 106.3 ms |
| v0.3.1 warm read-only trace | 112.1 ms |
| v0.3 warm batch | 114.9 ms |
| v0.3.1 warm batch | 117.9 ms |

The transient path pays cold indexing cost. It returns evidence in the same invocation and avoids the observed failed-call and bypass-retry pattern when cache access is the only blocker. A blocked temporary directory still requires native reads. No authenticated v0.3.1 model run was measured.
