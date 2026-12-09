# Install and configure AGY-Core MCP

## Team setup

Use a trusted private clone on non-root Linux with procfs, Git, Node.js 22.13+ and Python 3.11+ for the tests. Python is also used for Python source parsing. A repository analysis project needs a standalone `.git` directory and readable index.

```sh
git clone https://github.com/kartheek088/agy-core.git
cd agy-core
git checkout v0.10.0-mcp.preview.1
npm ci --ignore-scripts
npm test
```

Choose the client example below and replace the three absolute paths with your Node executable, trusted server script and approved project. Use `realpath -e` for the project. Use a distinct server name when configuring a second project and keep the host's usual approval and isolation settings. Start a new client session to discover the configured tools. `agy_health` checks the binding and Git inventory.

| Client | Configuration |
| --- | --- |
| Antigravity CLI | Merge [Antigravity JSON](examples/antigravity.json) into the approved workspace's `.agents/mcp_config.json`, or into `~/.gemini/config/mcp_config.json` for the user. [Antigravity MCP docs](https://antigravity.google/docs/mcp/) |
| Antigravity IDE | Use **MCP Servers → Manage MCP Servers → View raw config** and merge the same [Antigravity JSON](examples/antigravity.json). [Antigravity MCP docs](https://antigravity.google/docs/mcp/) |
| Claude Code | Put [Claude Code JSON](examples/claude-code.json) in the approved project's `.mcp.json` or merge it with the existing configuration. Approve the project server through Claude Code. [Claude Code MCP docs](https://code.claude.com/docs/en/mcp) |
| Codex CLI | Merge [Codex TOML](examples/codex.toml) into `~/.codex/config.toml` or a trusted project's `.codex/config.toml`. [Codex MCP docs](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) |

The SDK stdio test suite loads every example, substitutes fixture paths and connects to the real server. Antigravity CLI strict validation also accepts the optional plugin descriptor. See the [verification record](#verification) for the difference between these checks and live client sessions.

## Optional native plugin integration

The v0.9 plugin-only installer works without npm. Use it for the 12 skills, permanent rule, native reviewer and image workflows. For MCP alongside the plugin, choose one Antigravity registration method for the workspace. The workspace config above is the simplest. For a plugin-scoped server, fill in the same Antigravity example and put it at `mcp_config.json` in the installed plugin directory. Keep the launch script pointed at the trusted clone with its installed dependencies. Native staged validation accepts that filename. A native plugin update replaces the installed bundle, so keep your optional configuration outside the bundle for reapplication, or use the workspace config. Use one structural retrieval per question and reuse existing evidence in the native skill. [Official plugin MCP format](https://antigravity.google/docs/build-plugins/#mcp-servers)

## Optional state writes

The server reads existing project records from the native local state base (`XDG_STATE_HOME` or `~/.local/state`) by default. To select a state base, pass `--state-dir` with a canonical existing directory of mode 0700 outside the project. Use the same approved base for native and MCP tools when you want to share records for the same checkout.

```sh
install -d -m 700 ~/.local/state/agy-core-preview
```

Add `"--state-dir", "/absolute/path/to/agy-core-preview", "--allow-state-writes"` to the configured server arguments only for a session authorized to update those records. The write tools also require `confirm: true` per call. The client may enforce additional approvals. With a different local state base, existing native records stay in their original location.

## Verification

- Official TypeScript SDK release line v2, with server and test client pinned at **2.5.0** and Zod at **4.6.7**. The SDK requires Node.js 20+. This preview was exercised with Node.js **26.13.0**. [Official SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- Stdio calls exercised modern MCP `2026-07-28` and the legacy lifecycle. Explicit initialization tests cover `2025-11-25`, `2025-06-18`, `2025-03-26` and `2024-11-05`, plus fallback for an unknown version.
- Antigravity CLI 1.5.27 and Codex CLI 0.174.0 recognized their configurations in temporary profiles. Claude Code 2.1.336 recognized the project configuration and passed its local stdio connection check with a temporary profile.
- Antigravity IDE, interactive model-driven tool selection and cross-platform hosts remain live verification work. Browser compatibility and comparative live models remain deferred.
