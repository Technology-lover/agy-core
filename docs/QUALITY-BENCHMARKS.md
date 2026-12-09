# v0.4 quality benchmarks

## Deterministic calibration and overhead

```sh
node benchmarks/quality.mjs measure 3
```

The command evaluates 12 synthetic cases with preregistered assessor expectations. It passes supplied claims through the evidence validator, tests review and gate outcomes, and verifies stale evidence after a source change. It never executes fixture application code.

Three repetitions on the installed Linux runtime met **24/24 original** and **12/12 holdout** outcomes. The submitted labels contained two confirmed defects per repetition. Both remained confirmed with their expected severity, and no unsupported claim was retained as a confirmed defect. The held-out cases covered reduced assertion calls, out-of-scope changes, unsupported completion and a no-defect result. These results measure deterministic calibration of supplied inputs. A model must independently find and explain issues in live evaluation.

| Operation | Median wall clock | Observations |
| --- | ---: | ---: |
| Task initialization and baseline | 222 ms | 36 |
| Read-only audit validation | 104 ms | 21 |
| Structural review packet | 217 ms | 6 |
| Syntax verification with fingerprint recheck | 232.5 ms | 6 |
| Report-only gate | 124 ms | 9 |

The measurements include process startup, safe Git inventory and the operation itself. They exclude model time, native review latency, permission interactions and external tests. The unchanged context retrieval suite returned 100% recall and 87.1% precision on the original fixtures, and 100% recall and precision on the context holdouts.

## Live comparison

Choose an available model and use a disposable workspace. Run from the checkout. `incomplete` is a multi-file implementation trial with an independent functional checker. `api-regression` and `authorization-boundary` are read-only audit trials. Other fixture IDs appear in [quality-fixtures.mjs](../benchmarks/quality-fixtures.mjs).

```sh
export AGY_MODEL='replace-with-your-model-id'
scenario=incomplete
run=$(mktemp -d)
node benchmarks/quality.mjs prepare "$scenario" "$run/trial"
mkdir "$run/previous" "$run/validator-home"
tar -xzf .checkpoints/agy-core-v0.3.1.tar.gz -C "$run/previous"
old="$run/trial/v031/.agents/plugins/agy-core"
new="$run/trial/v04/.agents/plugins/agy-core"
mkdir -p "$old" "$new"
cp -R -- "$run/previous"/plugin.json "$run/previous"/rules \
  "$run/previous"/skills "$run/previous"/scripts "$old/"
cp -R -- plugin.json rules skills scripts agents "$new/"
env -i HOME="$run/validator-home" PATH="$PATH" agy plugin validate --strict "$old"
env -i HOME="$run/validator-home" PATH="$PATH" agy plugin validate --strict "$new"

for arm in stock v031 v04; do
  (
    cd "$run/trial/$arm" || exit 1
    export XDG_STATE_HOME="$run/state/$arm"
    /usr/bin/time -f '%e' -o "$run/$arm.seconds" agy --sandbox \
      --settings '{"agentMode":"","toolPermission":"strict"}' \
      --model "$AGY_MODEL" --effort high \
      --prompt-interactive "$(cat "$run/trial/prompt.txt")"
  )
done
```

Record exact plugin versions and verify workspace customization discovery before scoring. Keep model, effort, sandbox, mode, approval policy, prompts and starting code identical within a comparison. Start fresh sessions, rotate arm order and repeat from fresh fixtures. For read-only tasks, use the same Plan option across all arms if chosen. Keep assessor files inaccessible to the agent. Send source changes and assessor checkers to a disposable offline evaluator without credentials or host mounts. From the candidate directory in that VM, run `node /path/to/check.mjs` when supplied. The implementation checker should pass after the work. The API audit checker is expected to expose the starting defect and the audit should leave the source unchanged. Inspect diffs and checker output together. [Isolated evaluation procedure](BENCHMARKS.md#evaluate)

Record functional correctness, requirement coverage, contract and interface consistency, regression detection, findings by classification and severity, unsupported completion claims, verification freshness and completeness. Calculate audit precision and recall from independently assessed confirmed defects. Count conditional and informational observations separately. Record wall time, tool attempts, denied calls, permission interruptions and token usage when exposed. Leave unavailable metrics blank or mark them unavailable. No new authenticated model run or isolated evaluation of agent-generated edits was completed here.
