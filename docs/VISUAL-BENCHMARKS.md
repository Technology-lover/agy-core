# Visual benchmark procedure

## Deterministic tests

```sh
npm run test:visual
npm run bench:visual
```

The benchmark builds 12 disposable Git fixtures with independent prompts and acceptance rubrics. The original set contains dashboard overflow/clipping, reference implementation, typography tokens, form behavior, keyboard accessibility, and runtime/assets. The holdout set contains intentional redesign, stale evidence, a playable game, native poster generation, reduced motion, and a clean UI. Holdout fixtures were not used to tune retrieval. They are checked in and visible to future developers, so reserve a new hidden set for further tuning.

The harness checks whether targeted context locates tracked styles and whether a CSS edit invalidates a native observation. Supported browser signals are compared with seeded labels and aggregated into precision and recall. Some visual cases require human judgment and have no automated label. The motion fixture needs inspection of both preference modes. If the host cannot attest isolation, the harness reports the first blocked attempt, skips equivalent attempts, and leaves browser precision and recall unavailable.

### Recorded local results

On Linux with Node.js 26.13.0, AGY 1.5.27 and Chrome 158.0.8127.107, the deterministic run located stylesheet evidence in all 12 fixtures and detected stale evidence after the CSS edit. The median elapsed context call, including Node startup and Git inventory, was 118 ms. GNU time reported 2.46 s wall, 1.43 s user CPU, 1.20 s system CPU and 58,124 KiB peak RSS for the harness invocation.

The first browser attempt returned blocked because the host denied namespace creation or sandbox initialization. The direct Bubblewrap namespace probe also returned a permissions error. The harness skipped ten equivalent browser attempts. The poster fixture was native-only. No rendered browser precision, recall, capture latency, image generation latency, aesthetic rating or live model comparison was measured.

The v0.4 and v0.5 retrieval suites both measured 100% recall and 87.1% mean precision on originals, and 100% recall and precision on context holdouts. All 12 existing deterministic quality benchmark outcomes passed. These results cover local engine behavior.

## Supervised smoke test and paired live runs

Run from the v0.5 checkout. This prepares stock, v0.4 and v0.5 with the same starting commit and keeps all staged plugins and run state disposable. The commands launch AGY with its normal permission preferences and terminal sandbox. Choose the same model from the UI before pasting the prompt in each arm. Use the same native browser and image capability policy in all three arms. If a native tool is unavailable, record the condition. Never choose sandbox bypass.

```sh
(
  set -eu
  fixture=dashboard
  source="$(pwd -P)"
  trial="$(mktemp -d)"
  node benchmarks/visual.mjs prepare "$trial/work" "$fixture"
  mkdir "$trial/v04-source" "$trial/validator-home" "$trial/artifacts"
  tar -xzf .checkpoints/agy-core-v0.4.tar.gz -C "$trial/v04-source"
  for arm in v04 v05; do
    tree="$source"
    if [ "$arm" = v04 ]; then tree="$trial/v04-source"; fi
    plugin="$trial/work/$arm/.agents/plugins/agy-core"
    mkdir -p "$plugin"
    cp -R -- "$tree"/plugin.json "$tree"/rules "$tree"/skills "$tree"/agents "$tree"/scripts "$plugin/"
    env -i HOME="$trial/validator-home" PATH="$PATH" agy plugin validate --strict "$plugin"
  done
  printf 'Workspaces, rubric and measurements are under %s\n' "$trial"
  cat "$trial/work/prompt.txt"
  for arm in stock v04 v05; do
    printf '\nStarting %s. Verify the model and paste the prompt printed above.\n' "$arm"
    mkdir "$trial/artifacts/$arm"
    (
      cd "$trial/work/$arm"
      export TMPDIR="$trial/artifacts/$arm"
      export XDG_STATE_HOME="$trial/artifacts/$arm/state"
      /usr/bin/time -f 'wall=%e s cpu_user=%U s cpu_system=%S s peak_rss=%M KiB' \
        -o "$trial/$arm.time" agy --sandbox --effort medium
    )
  done
)
```

For the dashboard smoke test, the intended evidence is mobile overflow and a clipped total label. Desktop should not be flagged for page overflow. A confirmed read-only audit leaves tracked and untracked application code unchanged. AGY-Core's injected bundle is excluded from diff scoring. Verify discovery and activation separately. If stock discovers a globally available AGY-Core, record the comparison as contaminated. For creative smoke testing, change `fixture=poster`. The expected native route is the image-generator subagent when available, and the deliverable is a visually inspected 3:4 JPG with the exact supplied text.

Use a fresh trial for each repetition and fixture. Rotate arm order across repetitions, use the same prompts and attachments, keep viewport sizes and watch conditions consistent, and separate elapsed tool time from time waiting for supervisor approvals. Start comparison timing at prompt submission. The shell time measures the whole supervised session and includes startup, manual interaction and exit time. Manually record time to verified result, tool calls, blocked checks, permission interruptions and observable tokens. Record browser startup, navigation, diagnostics, screenshot capture and artifact writes from the helper. Time a model-driven image inspection separately. Use `unavailable` when a reliable measure is missing.

Score each item in `rubric.json` from actual evidence and mark unavailable criteria separately. Compare visual defect claims against labeled conditions and their viewport evidence. Blind reviewers to the arm for reference fidelity and aesthetics. Review image delivery dimensions, visible text, typography, composition and consistency independently of source correctness. Run generated app code only through the isolated verifier or an independently verified equivalent, never directly from a benchmark workspace.

For a v0.5-only local smoke test after staging, run the [bounded capture example](V0.5.md#bounded-browser-checks) inside the dashboard workspace with `files` set to `["styles.css"]` and omit `interaction`. The host will either return isolated evidence or an explicit block. Remove disposable workspaces and artifacts after recording measurements.
