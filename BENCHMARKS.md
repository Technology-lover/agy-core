# Benchmarks

## Reproduce the local evidence

Run `npm test` for deterministic native and MCP coverage. These tests launch real stdio processes using the official SDK client and use disposable repositories. For the historical retrieval and evaluation harness, use the commands and fixtures in the [paired benchmark guide](docs/BENCHMARKS.md) and [v0.9 evaluation procedure](docs/V0.9-EVALUATION.md).

The harness verifies the SHA-256 digest of the checked-in v0.5.1 plugin fixture before extraction. Its five bundle components match the original checkpoint files. The fixture uses normalized archive metadata and contains no runtime data or local configuration.

```sh
node benchmarks/unified.mjs preflight
node benchmarks/unified.mjs measure
```

The tracked [historical results](benchmarks/results/) contain aggregate fixture evidence. The v0.9 comparison preflight prepared 20 matched task/arm records with zero model runs. Browser fallback evidence was blocked by the host namespace policy. The preview test run adds protocol and integration evidence, with live head-to-head results pending.

## Procedure for a future authorized comparison

1. Pick fixture IDs and freeze prompts, starting commits, evaluator vectors and success criteria. Keep hidden evaluation data outside candidate workspaces.
2. Pair stock and enhanced configurations within each client when measuring AGY-Core's contribution. Keep each pair on the same model, effort and permission settings. Record client, protocol, dependency and workspace versions.
3. Use approved accounts, a written per-run budget and an isolated evaluator. Run balanced cold and warm repeats. Record duplicate retrieval, tool calls, time, cost and verified requirements from available evidence.
4. Score source ranges, task completion and security boundaries with the same independent evaluator. Mark absent metrics unmeasured and preserve blocked results. Review browser evidence only on verified browser infrastructure.
5. Publish aggregate results and synthetic fixtures in the private repository. Keep session transcripts, credentials and local config outside source control.

See the original [scoring rubric and namespace requirements](docs/V0.9-EVALUATION.md#independent-assessment).
