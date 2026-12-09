# AGY-Core v0.1 research

## Local environment

Zorin OS 18.2 (Ubuntu noble), Linux 7.0.0-44-generic x86-64, AMD Ryzen 7 5700U with 16 logical CPUs, 14 GiB RAM with 9.8 GiB available at inspection and 4 GiB swap. Node 26.13.0, Git 2.43.0, ripgrep 16.0.0 and AGY 1.5.25 were present. The starting Git worktree had no reported changes. Inspection used version and help output. AGY treats arguments to uninstall as names, so subcommand help should be obtained through the top-level plugin help. An attempted uninstall help lookup targeted the literal name and was rejected by the read-only filesystem.

## Antigravity compatibility

- A plugin uses a root `plugin.json` with the official v1 schema, `rules/AGENTS.md` for the always-on rule, and `skills/<name>/SKILL.md` for independently activated skills. Use name and description frontmatter. Keep scripts in the bundle as optional helpers. The installed CLI advertises strict and JSON validation. [Build plugins](https://antigravity.google/docs/build-plugins/) · [Skills](https://antigravity.google/docs/skills/)
- A workspace discovers plugins under `.agents/plugins/<folder>/`. The CLI's install/list/uninstall interface also supports personal installation, which this project leaves opt-in. Workspace discovery manifests can extend the default lookup. AGY supports session-only settings via its documented `--settings` option. [Plugins](https://antigravity.google/docs/plugins/) · [Customization discovery](https://antigravity.google/docs/customization-discovery/)
- Native exploration and review include targeted path mentions, context and diff views, compaction and, where available, browser tools and custom subagents. Use targeted reads and test feedback before adding infrastructure. Headless print mode supports model and effort selection and stream JSON for multiple turns. Interactive runs are suitable when approval or browser inspection is needed. [CLI best practices](https://antigravity.google/docs/cli/best-practices/) · [Headless mode](https://antigravity.google/docs/cli/headless/)
- Hooks can run at lifecycle and tool boundaries. Automatic hooks add execution and permission complexity and are outside this version. The codelab distinguishes workflow customization from core harness behavior and explains the role of OS containment. [Lifecycle hooks](https://antigravity.google/docs/hooks/) · [Google harness engineering codelab](https://codelabs.developers.google.com/harness-engineering-antigravity)

## Decisions and open questions

Use focused skill activation, optional lexical context and executable verification. These can improve elicitation, repository discovery and evidence reporting. Reasoning quality, internal tool selection and context compaction, multimodal capability and model accounting depend on the native agent. Session-long retention remains probabilistic and needs a multi-turn benchmark. Keep the first trial workspace-scoped. Actual rule and skill activation, browser and reviewer availability, and benchmark deltas require a real session on the target account. No third-party implementation is reused.

## Engineering references

- Claude Code documents a gather-context, act, verify loop with filesystem search, edits and execution feedback. Persistent project instructions, on-demand skills, separate subagent context and compaction help manage attention. Compaction can lose details, so the engineering skill maintains acceptance criteria across turns. [Claude Code](https://code.claude.com/docs/en/how-claude-code-works)
- agy-fast (MIT) batches search, outlines and verification with a local MCP and session integration. Use bounded batching with an explicit command. Its reported speed gains do not measure AGY-Core. [agy-fast](https://github.com/INK-Q/agy-fast)
- Serena uses language servers for definitions and references. Its SolidLSP component is MIT and Serena is GPL-3.0-or-later. v0.1 leaves symbol tracing to native tools and uses literal context ranking. [Serena](https://github.com/oraios/serena)
- Superpowers (MIT) uses scoped planning, testing and review skills. Context Mode (ELv2) processes tool output locally and retrieves evidence through FTS5. Adopt selective activation and output limits. [Superpowers](https://github.com/obra/superpowers) · [Context Mode](https://github.com/mksglu/context-mode)
- Aider (Apache-2.0) ranks repository definitions using a graph and dynamic context budget. The v0.1 overview summarizes observed paths and lexical matches. [Aider repo map](https://aider.chat/docs/repomap.html) · [Aider repository](https://github.com/Aider-AI/aider)
- Playwright and Chrome DevTools MCP (both Apache-2.0) demonstrate viewport, screenshot, interaction and runtime inspection. Prefer already available browser tools. [Playwright](https://github.com/microsoft/playwright) · [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp)
- Lost in the Middle found position-sensitive retrieval degradation in the tested models and tasks. Keep evidence compact and measure the impact on present-day AGY directly. [Lost in the Middle](https://arxiv.org/abs/2307.03172)

All requested sources were accessible. Licensing findings informed the original implementation.
