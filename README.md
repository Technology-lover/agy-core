# AGY-Core v0.9

AGY-Core adds task routing, engineering and productivity skills, structural context, project memory, visual workflows and quality evidence to Google Antigravity. Workspace plugin validation is tested with AGY CLI 1.5.27. The context command requires Node.js 22+, Git, and Linux with procfs. It uses ripgrep when available.

## User-wide quick start

Install or update the current user's AGY profile from the reviewed checkout.

```sh
node scripts/plugin.mjs global-install
```

New sessions discover the enabled user-wide bundle. Remove it with `agy plugin uninstall agy-core`. [User-wide lifecycle](docs/V0.9.md#user-wide-lifecycle)

## Quick start

From the reviewed checkout on non-root Linux, install into an explicitly approved workspace. The command validates a staged bundle and uses AGY's native workspace discovery. Start a fresh `agy --sandbox` session only where host isolation is available. Keep your normal permissions. Give AGY your task in plain language.

```sh
node scripts/plugin.mjs install --root /absolute/path/to/workspace
```

Use `health`, `update`, `remove` and `rollback` with the same helper. [Lifecycle commands and security boundaries](docs/V0.9.md#workspace-local-lifecycle)

## Workspace installation

Use a trusted, stable workspace. Run from the reviewed AGY-Core checkout on Linux. Set `project` to the canonical absolute path of the target. The block rejects symlinked install directories and existing destinations, validates a staged copy, then moves it into the discovery folder.

```sh
project=/absolute/path/to/project
(
  set -eu
  [ "$project" != / ]
  [ "$(realpath -e -- "$project")" = "$project" ]
  parent="$project/.agents/plugins"
  for dir in "$project/.agents" "$parent"; do
    [ ! -L "$dir" ]
    if [ ! -d "$dir" ]; then mkdir -- "$dir"; fi
  done
  plugin="$parent/agy-core"
  [ ! -e "$plugin" ]
  [ ! -L "$plugin" ]
  stage=$(mktemp -d -- "$project/.agy-core-stage.XXXXXXXX")
  trap 'rm -r -- "$stage"' EXIT
  mkdir -- "$stage/bundle" "$stage/home"
  cp -R -- plugin.json rules skills scripts agents "$stage/bundle/"
  env -i HOME="$stage/home" PATH="$PATH" agy plugin validate --strict "$stage/bundle"
  mv -T -n -- "$stage/bundle" "$plugin"
  [ ! -e "$stage/bundle" ]
)
```

Start a new AGY conversation from the target workspace. Run `/agy-customizations` and `/skills` to confirm discovery and use slash completion to see the exact invocation on your version. Google documents both short skill names and internally namespaced plugin skills. Use the skill names in the prompts below once discovery is confirmed.

Discovery lists skills the model can select. For explicit activation, use the exact slash command offered by your CLI. Check the terminal record separately to verify a helper call. [Routing and permission diagnostics](docs/V0.2.md#live-routing-diagnostics)

| Skill | Quick-start prompt |
| --- | --- |
| `agy-engineer` | Use agy-engineer to add pagination to the orders endpoint while preserving existing callers. |
| `agy-debug` | Use agy-debug to reproduce why zero-quantity orders show a charge and add a regression test. |
| `agy-audit` | Use agy-audit for a read-only review of document authorization and input validation. |
| `agy-ui` | Use agy-ui to make the dashboard responsive and verify it at 375 px and 1024 px. |
| `agy-visual-audit` | Audit the dashboard for responsive clipping, inaccessible controls and runtime errors. Cite the rendered evidence. |
| `agy-creative` | Create and inspect a 3:4 poster through the native image-generator subagent. |
| `agy-game` | Build a small browser game and verify the controls, goal and restart behavior. |
| `agy-motion` | Add a status transition and verify the reduced-motion behavior. |
| `agy-cowork` | Compare three approved proposals and deliver a cited recommendation with recoverable checkpoints. |
| `agy-ai` | Add source-grounded retrieval with bounded tool authorization and an explicit no-answer result. |
| `agy-fullstack` | Add a preference across UI, API and storage and verify the round trip. |
| `agy-review` | Use agy-review to compare the current diff with the request and report missing evidence. |

Run the helper directly, or ask AGY to invoke the same command through its native terminal tool. Use the workspace path and normal terminal permissions.

```sh
node "$project/.agents/plugins/agy-core/scripts/context.mjs" --root "$project" --query "authentication middleware"
```

For a read-only trial before installation, run `node scripts/context.mjs` with the same arguments from this checkout. Results point to relevant paths and line ranges. For cross-module tasks, use `lookup`, `trace` or `impact` with the same helper. Advanced commands use private local state. Confirm matches and Git differences using native tools before editing. [Structural commands and memory management](docs/V0.2.md)

## Removal

Move the workspace bundle to a private backup outside the discovery folder. Start a new conversation and check discovery again.

```sh
project=/absolute/path/to/project
(
  set -eu
  [ "$project" != / ]
  [ "$(realpath -e -- "$project")" = "$project" ]
  plugin="$project/.agents/plugins/agy-core"
  [ -d "$plugin" ]
  [ "$(realpath -e -- "$plugin")" = "$plugin" ]
  backup=$(mktemp -d -- "$project/.agy-core-removed.XXXXXXXX")
  mv -T -- "$plugin" "$backup/agy-core"
  printf 'Removed from discovery. Backup: %s\n' "$backup/agy-core"
)
```

## Development

Run `npm test` with Node.js 22.13+ and Git. The tests use disposable Git repositories. If AGY is available, they also run strict validation against the staged workspace bundle with a temporary home. No npm install is needed.

See [research](docs/RESEARCH.md), [architecture](docs/ARCHITECTURE.md), [security](SECURITY.md) and the [paired benchmark procedure](docs/BENCHMARKS.md).

The v0.2 fixtures and measured retrieval results are in the [intelligence benchmark guide](docs/INTELLIGENCE-BENCHMARKS.md).

[v0.3 routing, batching and exact rollback commands](docs/V0.3.md) · [Execution benchmarks](docs/EXECUTION-BENCHMARKS.md)

[v0.3.1 sandbox behavior and live retest](docs/V0.3.md#v031-sandbox-stabilization)

[v0.4 task, audit, verification and rollback commands](docs/V0.4.md) · [Quality benchmarks](docs/QUALITY-BENCHMARKS.md)

[v0.5 visual workflows, browser isolation and rollback](docs/V0.5.md) · [Visual benchmarks and supervised test](docs/VISUAL-BENCHMARKS.md)

[v0.5.1 browser failure diagnostics and host retest](docs/V0.5.md#v051-browser-stabilization)

[v0.9 development report](docs/V0.9.md) · [Research](docs/V0.9-RESEARCH.md) · [Evaluation runner](docs/V0.9-EVALUATION.md) · [Progress and recovery](docs/PROGRESS.md)
