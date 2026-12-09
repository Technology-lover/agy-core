# Contributing

Work from a private clone on non-root Linux with procfs, Git, Python 3.11+ for the configuration tests, and Node.js 22.13+. Use an isolated checkout for experiments and keep model sessions and benchmark artifacts out of Git.

1. Run `npm ci --ignore-scripts` and `npm test` before proposing a change.
2. Keep a capability in its existing engine. If both frontends need it, expose a reusable function and preserve the CLI's argument, output and exit behavior.
3. For MCP changes, update the strict schema, help text, applicable limits, authorization, and [tool reference](mcp/TOOLS.md). Add an SDK stdio regression for a new contract or boundary.
4. For a native plugin change, run `agy plugin validate --strict .` and the workspace lifecycle tests. Keep browser, image and reviewer workflows in the native plugin.
5. Describe the affected entry points, test evidence and limitations in the PR. Review staged files and scan changes and history before pushing. Use synthetic fixtures for credential-filter and isolation tests.

The hosted workflow uses a checksum-pinned Antigravity CLI for strict validation and needs no AI account. Report sensitive findings privately to the repository owner. See [security](SECURITY.md), [benchmarks](BENCHMARKS.md) and [research priorities](ROADMAP.md).
