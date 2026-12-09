# AGY-Core architecture

The native plugin and the stdio MCP preview share the existing Node.js engines. Antigravity owns native skills, authorization, terminal and browser tools, image generation and independent reviewer delegation. The MCP process returns bounded local evidence and advisory workflow decisions to the client that started it.

| Component | Responsibility |
| --- | --- |
| `plugin.json`, `rules/`, `skills/`, `agents/` | Native manifest, permanent engineering rule, 12 skills and read-only independent reviewer |
| `scripts/plugin.mjs` | Native workspace install, health, update, rollback and reversible removal |
| `scripts/repository.mjs`, `index.mjs`, `graph.mjs`, `intelligence.mjs` | Descriptor-anchored inventory, vetted source indexing, static import graph and ranked lookup, trace and impact |
| `scripts/context.mjs`, `batch.mjs` | Legacy retrieval CLI and batched read-only context with shared preparation and deduplicated evidence |
| `scripts/state.mjs`, `memory.mjs`, `task.mjs` | Private, atomic local state, project notes, revisioned task checkpoints and artifact observations |
| `scripts/quality.mjs`, `quality/` | Audit evidence validation, baseline comparison, completion gates and fixed syntax workers |
| `scripts/route.mjs` | Workflow, permission profile and bounded retry advice |
| `scripts/visual.mjs`, `visual/` | Native and experimental local visual workflows, browser diagnostics and capture evidence |
| `mcp/server.mjs`, `schemas.mjs`, `tools.mjs` | Launch authorization, SDK transport, strict argument schemas, bounds and in-process engine mapping |
| `tests/`, `benchmarks/` | Deterministic regression, real stdio tests, fixtures and comparative evaluation harness |

One MCP process binds to one canonical root and checks the root identity before opening workspace data. It invokes one engine operation at a time. The inventory uses a bounded Git index copy in private scratch and evaluates ignore rules there. Static parsers receive vetted strings and run with a small environment. Read-only retrieval reuses valid local cache entries and builds missing context in memory. State namespaces use root path and filesystem identity; repository state also uses Git directory identity. Native helpers and MCP can share records for the same checkout and state base.

See [native architecture and inventory constraints](docs/ARCHITECTURE.md), [MCP security](SECURITY.md) and the [tool reference](mcp/TOOLS.md).
