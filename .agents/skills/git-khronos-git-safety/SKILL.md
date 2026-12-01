---
name: git-khronos-git-safety
description: Implement or review Git Khronos actions that change a ref, checkout, index, working tree, or remote. Use when exposing an existing mutation from a new menu, changing a native Git write, or testing stale reviews and cancellation.
---

# Git Khronos Git mutation safety

Start with the operation's entry in [state machines](../../../docs/state-machines.md).
Trace the renderer request through the Tauri command to `crates/git-core`.
A new route to an existing action should reuse its review, native command,
and confirmation policy rather than making a parallel write path.

## Review and dispatch

- Capture the operation's identity when the user opens the review: repository
  path and checkout visit, plus the operation's exact refs, object IDs,
  destination, and reviewed file state as applicable. A name or row index
  alone is not an immutable target.
- Retire stale dialogs and menu actions instead of silently resampling their
  inputs at confirmation. Check the owning visit even when the branch or
  repository name matches. Keep asynchronous preview results bound to the
  review that requested them.
- Stay within the operation's scope. A fast-forward remains fast-forward-only;
  don't fall back to merge, rebase, or force. A local action doesn't become a
  push. A refusal must not dispatch another write.
- Renderer checks keep stale UI from dispatching. Native revalidation and the
  existing mutation lock guard the app's write, and Git remains authoritative
  about its refs and checkout. Do not claim the app lock excludes independent
  Git processes.

## Evidence

Use disposable Git fixtures. Cover the intended change and at least one
adversarial schedule for the operation: a moved source tip, a receiving
checkout change at the same OID, late preview completion, or conflicting
local files. Assert what is protected (for example HEAD, sibling refs, index
entries, ignored-file bytes, or destination refs), not just an error string.

Use a renderer test to verify the reviewed IPC payload or absence of dispatch.
When native write semantics change, add a Rust fixture that runs real Git.
For a packaged input or WebKitGTK regression, use the native acceptance skill.
