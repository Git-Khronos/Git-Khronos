---
name: git-khronos-rust
description: Develop and review Rust in Git Khronos. Use for Cargo, Clippy, Tauri IPC and generated contracts, native threading, Git process integration, or platform-specific Rust changes.
---

# Git Khronos Rust development

Use the toolchain pinned in [rust-toolchain.toml](../../../rust-toolchain.toml)
and the existing Cargo lockfile. Start with the narrowest checks in
[CONTRIBUTING.md](../../../CONTRIBUTING.md); do not change Rust editions,
lockfile entries, or lint policy just to get a local check to pass.

## Keep the native boundary clear

- `crates/git-core` owns Git process execution, parsing, and domain behavior.
  `apps/desktop/src-tauri` owns IPC, native window/lifecycle integration,
  and scheduling. Keep system and Git access behind the existing native
  command surface, not in renderer code.
- Use the existing Git process helpers and structured arguments; do not
  build shell commands from paths, ref names, or other user data. Preserve
  repository scope, cancellation and ownership of child processes.
- Follow nearby Tauri commands for blocking Git or filesystem work.
  Use the existing blocking worker path rather than blocking the UI or
  async executor. Keep GTK and native window operations on the thread
  required by the toolkit. Keep expected failures in typed results; do not
  turn ordinary I/O or Git refusals into panics.
- For writes, use the **git-khronos-git-safety** skill. For a platform path,
  isolate OS-specific code and keep unsupported cases honest. A Linux
  result does not qualify Windows or macOS behavior.

## Choose verification by layer

- For Git logic, exercise real Git in the crate's disposable fixtures.
  Use `pnpm exec nx run desktop:git-core-unit-test -- <test-filter>`;
  if behavior depends on Git version, preserve the documented compatibility
  floor instead of checking only your host Git.
- For Tauri wire changes, edit the Rust source and run
  `pnpm exec nx run contracts:generate` and
  `pnpm exec nx run contracts:check`. Review the generated diff and test its
  renderer consumer. Do not repair generated declarations by hand.
- `cargo fmt --all` fixes formatting, while
  `pnpm exec nx run desktop:check` includes the locked, all-targets Clippy
  and renderer checks. Use `pnpm test:changed` for the change-specific plan.
  Use **git-khronos-native-acceptance** for actual packaged or WebView behavior.

For language and tool guidance, use the official
[Rust Style Guide](https://doc.rust-lang.org/style-guide/),
[Clippy book](https://doc.rust-lang.org/clippy/), and
[Cargo book](https://doc.rust-lang.org/cargo/). Project behavior and
compatibility are defined in this checkout, not in generic examples.
