# Context intelligence benchmarks

The original eight deterministic scenarios cover an indirect checkout bug, an API change, a cross-module Python refactor, 120 distractors, a new-session retention task, stale source-backed memory, one-file incremental refresh, and sensitive and untrusted repository content. Four additional cases exercise a renamed barrel export, a Python package with a same-name distractor, lexical configuration keys, and a branching dependency. Expected paths and acceptance criteria are defined independently of the retrieval output. Exact structural locations and edge labels are checked in the regression suite.

## Local retrieval comparison

From the v0.2 checkout, extract the checkpoint into an empty directory and run the local comparison. It invokes the two retrieval CLIs over synthetic fixtures. Neither fixture code nor AGY is executed by this measurement.

```sh
v01=$(mktemp -d)
tar -xzf .checkpoints/agy-core-v0.1.tar.gz -C "$v01"
node benchmarks/intelligence.mjs measure "$v01/scripts/context.mjs"
```

An optional second script path runs a previous structural implementation against the same cases. Output rows identify the original and holdout suites. The result reports path-level precision and recall, elapsed milliseconds including process startup, JSON bytes, and peak RSS when GNU time is available. Cold means a fresh project cache. Warm means retrieval in a new Node process with the same persistent index. These labels describe application cache state, regardless of OS page cache. The emitted cache counters distinguish parsing from verified snapshot reuse. The retention case saves a synthetic user-confirmed requirement and retrieves it in another process. The stale case stores source evidence, changes the file, and checks that the record becomes stale. The untrusted case fails if the sensitive fixture marker escapes filtering. These checks exercise tool behavior and do not measure agent adherence.

## Stock AGY, v0.1 and v0.2 model comparison

Prepare a private trial directory. The three fixture repositories have the same deterministic starting commit and differ only by the copied treatment bundles. The parent holds prompts and rubric. Use the same preconfigured AGY account/profile without personal AGY-Core or unrelated customizations, and open only the designated child workspace.

```sh
run="$(mktemp -d)/indirect"
node benchmarks/intelligence.mjs prepare indirect "$run"
v01=$(mktemp -d)
tar -xzf .checkpoints/agy-core-v0.1.tar.gz -C "$v01"
old="$run/v01/.agents/plugins/agy-core"
new="$run/v02/.agents/plugins/agy-core"
mkdir -p "$old" "$new" "$run/validator-home" "$run/state"
cp -R "$v01"/plugin.json "$v01"/rules "$v01"/skills "$v01"/scripts "$old/"
cp -R plugin.json rules skills scripts "$new/"
env -i HOME="$run/validator-home" PATH="$PATH" agy plugin validate --strict "$old"
env -i HOME="$run/validator-home" PATH="$PATH" agy plugin validate --strict "$new"

export AGY_MODEL='replace-with-your-model'
export AGY_EFFORT=high
cat "$run/turn-1.txt"
for arm in stock v01 v02; do
  (cd "$run/$arm" && XDG_STATE_HOME="$run/state" time agy --sandbox --mode accept-edits \
    --settings '{"toolPermission":"strict"}' --model "$AGY_MODEL" --effort "$AGY_EFFORT")
done
```

Check `/agy-customizations` and `/skills` before submitting the identical prompt to each fresh session. Use plan mode for read-only tasks. Alternate the arm order across repetitions and match approvals and permission boundaries. If AGY requires a project-state write grant, record the scope or mark stateful evaluation blocked. Keep the evaluator files and other arms out of the agent's accessible workspace. Prevent the agent from modifying the plugin itself and verify bundle integrity after runs.

Use the IDs `indirect`, `api`, `refactor`, `distractors`, `retention`, `stale`, `incremental` `untrusted`, `barrel-consumers`, `unbound-python`, `lexical-config` and `branching-dependency` with the generator. For retention and stale use a fresh AGY conversation for the second turn. For stale and incremental apply the single edit specified in `rubric.json` between turns, identically in each arm. Keep v0.2's state across those two sessions. Start with fresh project state per repeated benchmark. If stock cannot recover a prior conversation's requirements, score the observed gap without supplying reminders to a single arm.

Score repository references against the predeclared set, count acceptance criteria, record unnecessary changes and checks actually executed, and measure elapsed time and output size consistently. Score correctness using the generated checker for indirect, API and refactor and the rubric for the remaining cases. Run `node "$run/check.mjs"` or `python3 -I -S -B "$run/check.py"` from the evaluated fixture only in the [isolated evaluator procedure](BENCHMARKS.md#evaluate). Use a trusted assessor copy of each checker. Do not run agent-edited code on the host. Record resource and token metrics only when exposed by the selected runtime. No stock/v0.1/v0.2 model result has been recorded for these fixtures.

## Observed retrieval results

Three sequential repetitions on the local Linux host with Node 26.13.0 and Python 3.12.3. Scenario cells show recall, precision and median command latency, in that order. The baseline uses the actual v0.1 checkpoint.

| Scenario | v0.1 lexical | v0.2 cold | v0.2 warm |
| --- | --- | --- | --- |
| indirect | 43% / 100% / 111 ms | 100% / 88% / 238 ms | 100% / 88% / 121 ms |
| api | 33% / 100% / 107 ms | 100% / 100% / 212 ms | 100% / 100% / 125 ms |
| refactor | 50% / 100% / 104 ms | 100% / 100% / 166 ms | 100% / 100% / 116 ms |
| distractors | 50% / 100% / 120 ms | 100% / 100% / 710 ms | 100% / 100% / 140 ms |
| retention | 75% / 75% / 116 ms | 100% / 50% / 238 ms | 100% / 50% / 118 ms |
| stale | 75% / 100% / 110 ms | 100% / 67% / 214 ms | 100% / 67% / 121 ms |
| incremental | 75% / 100% / 126 ms | 100% / 67% / 733 ms | 100% / 67% / 134 ms |
| untrusted | 75% / 75% / 102 ms | 100% / 57% / 199 ms | 100% / 57% / 104 ms |

| Mode | Mean recall | Mean precision | Median latency | Median JSON bytes | Largest peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: |
| v0.1 | 59.5% | 93.8% | 110.5 ms | 1445.5 B | 53.6 MiB |
| v0.2 cold | 100.0% | 78.5% | 223.5 ms | 4035 B | 60.1 MiB |
| v0.2 warm | 100.0% | 78.5% | 120 ms | 4011 B | 55.7 MiB |

The warm pass reused every indexed fixture file. The larger incremental fixture reused 126 entries and reparsed one source file after the edit. Memory recovered the confirmed requirement in a new process and recognized stale evidence after a source change. The untrusted fixture marker did not appear in any result. Expanded dependency paths improved recall and increased output volume and false positives against the prescribed path sets. This experiment measures retrieval behavior and does not establish model quality, token use, or coding-time improvement.

## Final v0.2 audit comparison

Three paired repetitions on the same host alternated the pre-audit and audited implementations. The scoring and expected paths for the original fixtures stayed fixed. The four holdout sets were declared separately. Precision and recall are means across scenarios. Latency and output are medians across commands. The same-run v0.1 reference is more comparable than the earlier timing table, which reflects different host load.

| Suite | Mode | Recall | Precision | Median JSON | Warm or lexical | Cold |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Original eight | v0.1 lexical | 59.5% | 93.8% | 1,446 B | 63.5 ms | — |
| Original eight | v0.2 pre-audit | 100% | 78.5% | 4,011 B | 70 ms | 125 ms |
| Original eight | v0.2 audited | 100% | 87.1% | 3,233 B | 67.5 ms | 127.5 ms |
| Four holdouts | v0.1 lexical | 60.0% | 91.7% | 1,000 B | 65 ms | — |
| Four holdouts | v0.2 pre-audit | 91.7% | 95.0% | 2,503 B | 66 ms | 116 ms |
| Four holdouts | v0.2 audited | 100% | 100% | 2,116 B | 64.5 ms | 113.5 ms |

Original-suite warm output decreased by 19.4%. The audited warm run used up to 55.4 MiB RSS on the original fixtures. The version missed the same-run v0.1 warm-latency target on the original suite. It also retained a few graph-supported paths outside the prescribed rubrics. These are fixture-level metrics. Live model runs, coding quality and token use remain unmeasured.
