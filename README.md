# Git Khronos

<p align="center">
  <img src="apps/desktop/src-tauri/icons/icon.svg" alt="Git Khronos application icon" width="112" />
</p>

<p align="center">
  <a href="https://github.com/Git-Khronos/Git-Khronos/actions/workflows/ci.yml"><img src="https://github.com/Git-Khronos/Git-Khronos/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://github.com/Git-Khronos/Git-Khronos/releases/latest"><img src="https://img.shields.io/github/v/release/Git-Khronos/Git-Khronos" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Git-Khronos/Git-Khronos" alt="GPL-3.0-only license"></a>
</p>

Git Khronos is a free, open-source desktop client for Git. Browse history,
review changes, and manage repositories in a native workspace built with
Angular, Nx, Rust, and Tauri.

<p align="center">
  <img src="docs/images/readme-overview.png" alt="Git Khronos showing a commit graph, repository branches, and working-tree changes" width="960" />
</p>
<p align="center"><em>Example workspace with sample repository data.</em></p>

## Features

- Visual history, comparisons, blame, and repository tabs.
- Review and stage files, hunks, and lines; discard changes through recoverable
  workflows.
- Branches, remotes, interactive rebase, conflict resolution, reflog recovery,
  linked worktrees, submodules, sparse checkout, and Git LFS.
- Optional signed commits, configurable terminals, and background fetching.
- GitHub pull-request and check review through the authenticated `gh` CLI.

See the [capability inventory](docs/clean-room-capabilities.md) for supported
workflows and current scope.

## Install

The release package is a Linux amd64 Debian package. On supported Ubuntu or
Debian systems, download and review the installer, preview its APT plan, then
install:

```bash
curl -fsSLO https://raw.githubusercontent.com/Git-Khronos/Git-Khronos/main/install.sh
less install.sh
bash install.sh --dry-run
bash install.sh
```

| Environment | Install route | Notes |
| --- | --- | --- |
| Ubuntu 22.04 amd64 | Debian package | Requires Git 2.39+ and the official updates and Universe archives. |
| Ubuntu 24.04 / 26.04 amd64 | Debian package | APT resolves package dependencies normally. |
| Debian 12 / 13 amd64 | Debian package | Check qualification for the exact release package. |
| Windows | Ubuntu on WSL 2 with WSLg | There is no native Windows installer. |

For installation prerequisites and runtime qualification, see the
[Linux acceptance guide](docs/linux-acceptance.md). Releases also publish
checksums and CycloneDX dependency inventories; review the installer before
running it.

## Quick start

Launch **Git Khronos** from your desktop menu or run `git-khronos`, then open a
local repository. GitHub reviews and checks are optional and use the separately
installed, authenticated `gh` CLI.

Automatic updates are off by default. Check for updates from **Updates** in the
main menu or welcome screen and opt in to automatic checks there. In-app
installation requires a signed release manifest and, on Linux,
`/usr/bin/pkexec` with a working desktop authorization prompt. Otherwise, update
through your system package manager.

## Build and develop

Requirements: Node.js 26.15.1, pnpm 12.30.1, Rust 1.100.1, Git 2.39+, Task 3.55.0,
and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for
your platform. Versions are pinned in `.nvmrc`, `package.json`, and
`rust-toolchain.toml`.

```bash
nvm install
nvm use
pnpm install --frozen-lockfile
task doctor
task dev
```

Useful commands: `task run` builds and launches the optimized native app;
`task test` runs the changed-file test plan; `task test:e2e` runs renderer
journeys; `task ci` runs local CI checks; and `task prepush` runs pre-push
checks. See [CONTRIBUTING.md](CONTRIBUTING.md) for contributor guidance.

## Documentation

### For users

- [Extended feature reference](docs/feature-reference.md)
- [Linux installation and qualification](docs/linux-acceptance.md)
- [Git and provider capability inventory](docs/clean-room-capabilities.md)

### For contributors

- [Contributing guide](CONTRIBUTING.md)
- [State ownership and lifecycle guidance](docs/state-machines.md)
- [Branch workflows](docs/specifications/branch-workflows.md)
- [Package build-cache specification](docs/specifications/package-build-cache.md)
- [Signed application updates](docs/specifications/application-updates.md)
- [Repository agent tooling](docs/agent-tooling.md)

## Project details

Git Khronos has no telemetry, advertisements, or hosted account service.
Settings stay on-device; Git operations contact only the selected remotes.
GitHub access requires explicit use. Updates can be checked manually or, if
enabled, automatically.

The native adapter lives in `apps/desktop/src-tauri`; `crates/git-core` owns Git
process execution and domain types; `libs/contracts` defines frontend IPC
contracts. Git remains the source of truth.

Licensed under [GPL-3.0-only](LICENSE). Third-party notices are in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
