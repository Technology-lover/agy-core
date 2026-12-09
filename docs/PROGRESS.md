# Development progress

| Phase | Status | Evidence |
| --- | --- | --- |
| Baseline | Verified | 62 tests passed. Clean source-only v0.5.1 checkpoint saved. All three CLI executables are present. |
| v0.6 | Implemented and tested | Three routing, permission and recovery regression cases passed. |
| v0.7 | Implemented and tested | Acyclic recovery, revision conflicts, stale artifacts and filesystem boundaries passed. |
| v0.8 | Implemented and tested | Native validation, five expected synthetic dependencies, independent syntax check, and 12 of 12 existing quality fixtures. |
| v0.9 | Release verified locally | Adaptive skills, private lifecycle tooling and benchmark preparation. AGY CLI 1.5.27 strict validation passed, with all 82 regression tests. |

The starting workspace had no Git commits. The MCP preview records the reviewed baseline as Git tag `v0.9.0`. Checkpoints contain the explicit project source directories and omit Git metadata, settings, runtime state and earlier archives. Extract an archive from `.checkpoints/` into a new empty directory. The starting checkpoint `agy-core-v0.5.1.tar.gz` has SHA-256 `f3288ff5c659101ed9b09dea90f43423cc6414938540174d8854c72793664c65`.

The browser fallback remains experimental. The earlier Bubblewrap probe was blocked by namespace policy in this execution environment. Successful native browser execution and live comparisons remain open.

Final release evidence is in [the completed development report](V0.9.md), [benchmark records](../benchmarks/results/) and the local test log at `benchmark-results/v0.9/tests.log`. In the original development workspace, use `.checkpoints/v0.9-series.sha256` to verify the locally retained milestone archives. Live model comparisons and unresolved browser compatibility are deferred.
