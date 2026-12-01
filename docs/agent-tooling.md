# Repository agent tooling

[Codex skills](https://developers.openai.com/codex/skills/) are kept in
[`.agents/skills/`](../.agents/skills/). Start a session in this checkout to use
them. The repo version is the shared reference if a personal installation
also appears in the skill picker.

- **Modern Web Guidance**: consult it for client-side platform and
  accessibility decisions. Prefer patterns that work in the desktop app's
  WebKitGTK/WebView2/WKWebView targets; Chromium preview alone is not proof of
  desktop compatibility. Keep the current fallback when advice requires a
  browser API the app's supported WebViews don't all have.
- **Angular**: the [official Angular skills](https://angular.dev/ai/agent-skills)
  cover framework guidance and standalone app scaffolding. Use
  `angular-developer` for this app. Within this repo, build and generate
  through Nx rather than applying the standalone CLI commands.
- **Git Khronos Git safety**: use it when connecting UI actions to Git
  mutations or changing native write semantics. It points to the existing
  review and checkout invariants and distinguishes renderer from native tests.
- **Git Khronos native acceptance**: use it for an exact package, real inputs,
  desktop behavior that cannot be qualified in a browser preview, or
  interleaved performance measurements.
- **Nx workspace, tasks, and CI**: use the existing repo skills for project
  discovery, running tasks, and CI. The cloud CI skills still require a
  workspace that is connected to Nx Cloud.

## Shared MCP configuration

Codex reads [`.codex/config.toml`](../.codex/config.toml) in a
[trusted project](https://developers.openai.com/codex/config-advanced/). It
contains no credentials and adds no dependencies to the app or its CI.
The configured packages are pinned; fetching them on first use requires the
package registry and the project's Node and pnpm toolchain.

- **Nx MCP** is enabled for project, target, and generator discovery.
- **Playwright Local** is opt-in. Prefer the normal Playwright suite for
  regression testing; use this server to inspect the local renderer, try
  keyboard paths, or collect a screenshot. It's headless, uses an isolated
  browser profile, and is configured for the repo's loopback renderer URLs.
  Its origin filter limits ordinary requests but is not a security sandbox.
  The server exposes no general script-execution or file-upload tool in Codex.

To use Playwright Local with the CLI from this checkout:

```bash
# One-time browser installation if this pinned server has no Chromium yet.
pnpm --silent dlx playwright@1.66.0-alpha-2026-11-18 install chromium

# In one terminal (keep it running):
pnpm exec nx run desktop:serve -- --host 127.0.0.1

# In another terminal, opt in only for this session:
codex -c 'mcp_servers.playwright-local.enabled=true'
```

Open `http://127.0.0.1:4200` in the browser tools. In a Codex session,
use `/mcp` to confirm which tools are loaded. Prefer the existing authenticated
GitHub connector or `gh` for GitHub; keep any personal tokens and MCP
credentials out of checked-in files.

## Optional cross-layer code navigation

CodeGraph helps trace renderer actions through Tauri IPC into Rust and locate
affected tests. If the host already supplies CodeGraph tools, use those rather
than enabling a duplicate. Otherwise, with the local `codegraph` executable
installed and an existing project index, opt in for a single Codex session:

```bash
codegraph status
codex -c 'mcp_servers.codegraph-local.enabled=true'
```

The repository does not initialize an index. If `codegraph status` reports
that it is not initialized, continue with ordinary search until the checkout
owner decides to index it. Do not check an index into Git.
