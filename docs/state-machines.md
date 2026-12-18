# State machines

**Find an owner:** [Renderer and cross-layer inventory](#frontend-and-cross-layer-inventory)
· [Native authority](#native-authority-and-durable-protocols)
· [Delivery and tooling](#delivery-and-tooling-protocols).

**Audit result (2026-12-10).** The source review identified 68 renderer or
cross-layer families, 21 native families and 6 delivery protocols. A family
can contain multiple independent lifecycles. The checked routes cover 179
runtime TypeScript files, 141 runtime Rust files and 302 registered IPC
commands. The counts measure inventory coverage, not the number of bugs or a
proof over every event ordering.

**Decision:** keep state local to its owner. Make mutually exclusive phases
explicit where it prevents a real failure; keep independent events separate.
This pass fixed workspace retry after a failed module load, fallback display
of operation errors, stale repository-link copy feedback, and stale identity
edits in both the header and Workspace Center. No new runtime dependency or
global state store was needed. See the [startup comparison](performance-benchmarks.md#renderer-workspace-creation-startup-recovery-trial).

For a machine-readable lookup, run `node tools/state-machine-index.mjs --list`,
then e.g. `node tools/state-machine-index.mjs --family F12`. The latter returns
the documented owner, transitions, coverage and matching paths for named files;
ambiguous basenames return all matches. Without arguments the tool checks row
IDs, component routes and named TS, Rust, HTML and script files against the
source tree. An unpacked source archive works too; no Git history is needed.
Run `pnpm nx run desktop:state-machine-check` for the index tests and the live
worktree check. It also runs under `desktop:check`; the lookup is not bundled
into the app. Use `--component checkout-worktree-dialog` for a component or
`--native crates/git-core/src/discard.rs` for a native module. The [native
module crosswalk](#native-module-crosswalk) covers both crates' runtime source trees.
For any mapped TypeScript or Rust module, pass its repository-relative path:
`node tools/state-machine-index.mjs --source libs/contracts/src/safe-json.ts`.
The [renderer and contract crosswalk](#renderer-and-contract-module-crosswalk)
includes pure helpers so future files cannot silently escape review.
A resolving path is a navigation aid, **not** proof that a test passed or
that the inventory is exhaustive.

| If the symptom is… | Start here |
|---|---|
| A blank or failed workspace, or the wrong tab after reopening | [Workspace bootstrap](#workspace-bootstrap), then [saved-tab restoration](#deferred-saved-tab-restoration). For a dead renderer, see [crash recovery](#what-crash-recovery-can-restore). |
| A late reply changes the wrong view, or Cancel appears to finish too early | [View-owned cancellation](#cancelling-an-owned-read-versus-finishing-it-f08f09f27f41f42) versus [live operation ownership](#live-operations-and-background-fetch-f01-f10-f11). |
| Staged files jump back, or a stale result overwrites a newer change | [Predicted versus confirmed status](#predicted-versus-confirmed-working-tree-status-f04f12); for revision files see [changed-file ownership](#changed-files-for-a-revision-or-comparison). |
| An export or bundle import failed; is it safe to retry? | [Offline exchange outcomes](#offline-exchange-outcomes-f21f22f22an18) separates untouched destinations, partial output, imported objects, and a recovery reference missing only from the refreshed view. |
| A change seems slower | [Validation](#validation-and-safe-continuation): distinguish work avoided, emitted bytes, renderer milestones and installed-app latency. |

From a native command or IPC log, use the [command crosswalk](state-machine-commands.md)
or `node tools/state-machine-index.mjs --command open_repository`. The latter
returns the matching families, transitions and available test paths.

## Desktop component crosswalk

Start from a component when tracing a user report. Each name below is the stem of
a file under `apps/desktop/src/app/` with the .component.ts suffix. Routes identify
the first families to inspect, **not** sole ownership: a dialog can render a
parent's state, own a local request and participate in focus management at once.
The dash marks presentation-only files with no lifecycle to trace on their own.

| Component stems | Start with |
|---|---|
| `startup`, `welcome-launcher` | F01, F02 |
| `app` | F01, F02, F27a, F46 |
| `repository-dialog` | F03, F02 |
| `activity-log-drawer`, `background-operation-warnings`, `error-toast` | F10, F11 |
| `application-updates-dialog` | F57 |
| `authentication` | F36 |
| `bisect-start-dialog` | F52 |
| `branch-workflow-dialog` | F20 |
| `branch-drop-menu`, `integrate-branch-dialog`, `merge-rebase-dialog` | F15, F58, F46 |
| `bundle-exchange-panel`, `patch-exchange-panel` | F22 |
| `subtree-split-panel` | F22b |
| `checkout-worktree-dialog`, `worktree-lock-dialog`, `worktree-move-dialog`, `worktree-registration-dialog` | F23 |
| `ci-panel`, `ci-provider-picker`, `sidebar-runs` | F28a |
| `coauthor-picker`, `commit-policy-fields`, `commit-template-banner` | F13 |
| `command-palette` | F46, F46a |
| `compact-repository-actions`, `main-menu-content`, `repository-tab-menu-content`, `sidebar-item-actions`, `toolbar-options`, `keyboard-shortcuts-dialog` | F46 |
| `commit-edit-form` | F62 |
| `commit-reference-strip`, `revision-inspector` | F07, F19, F62 |
| `commit-signature` | F50 |
| `configured-tools-panel` | F43 |
| `conflict-editor` | F16 |
| `conflict-reuse-preferences` | F16 |
| `diff-workspace` | F07, F47 |
| `editor-draft-recovery` | F39, F40 |
| `fetch-options-dialog` | F10, F19 |
| `file-action-menu` | F12, F46 |
| `file-confirmation-details` | F18, F60 |
| `file-blame`, `file-history` | F09 |
| `file-content-dialog`, `file-media` | F41 |
| `file-tools-dialog` | F42 |
| `git-documentation-dialog`, `git-help` | F49 |
| `gitlab-clone` | F34 |
| `gitlab-fork-create`, `gitlab-fork-records`, `gitlab-forks` | F35 |
| `gitlab-projects` | F33 |
| `graph-action-menu`, `graph-settings-content` | F46, F53 |
| `graph-row`, `graph-viewport`, `worktree-graph-row` | F47a, F53 |
| `history-review-dialog` | F61, F18 |
| `history-search` | F08 |
| `hosted-fork-remote` | F32 |
| `hosted-forks` | F31 |
| `hosted-pager`, `hosted-repository-browser` | F28, F30 |
| `hosted-write-panel` | F29 |
| `hosting-panel`, `hosted-inline-comments`, `hosted-review-threads` | F28 |
| `hosted-issue-branch` | F28b |
| `gitlab-fork-remote` | F32a |
| `gitlink-range` | F24 |
| `hosted-catalogue-clone-batch` | F30a, F34, F56 |
| `hosted-pull-commits` | F29e |
| `hosted-pull-template-picker` | F29f |
| `inline-review-text` | F28, F29 |
| `workspace-hosted-reviews` | F27, F28, F33 |
| `workspace-layout` | F27b |
| `hosted-issue-editor` | F29 |
| `incoming-links-dialog`, `repository-link-dialog` | F45 |
| `integrity-panel` | F26 |
| `interactive-rebase-editor` | F15 |
| `json-preview` | F54 |
| `lfs-prune-dialog`, `lfs-tracking-dialog` | F25 |
| `mail-patch-panel` | F21 |
| `markdown-preview` | F48 |
| `merge-preview-dialog` | F58 |
| `preferences-dialog` | F44, F46 |
| `recovery-history-dialog`, `saved-discard-list` | F14, F18 |
| `reference-action-dialog`, `reference-edit-dialogs` | F19 |
| `repository-confirmations` | F19, F23, F51 |
| `repository-setup-dialog` | F19, F23, F24 |
| `stash-action-menu`, `stash-clear-dialog`, `stash-delete-dialog`, `stash-options-dialog` | F17 |
| `submodule-state-review` | F24 |
| `terminal-panel` | F37 |
| `windows-launcher` | F55 |
| `working-file-editor` | F38 |
| `working-tree-summary`, `working-tree-viewport` | F06, F12, F47a |
| `workspace-center` | F27, F27a |
| `workspace-edit-dialogs` | F27 |
| `workspace-clone` | F56 |
| `brand-mark`, `icon`, `repository-form-styles`, `terminal-base-styles`, `worktree-list` | — |

## Decision and boundaries

Use local discriminated unions, Angular signals, and Rust enums at native
ownership boundaries. Keep the existing Specta IPC generator as the schema
source. Do not introduce a global store, statechart dependency, shadow Git
sequencer, or another durable journal merely to standardize presentation.

A local statechart would add a second way to express transitions already
checked by a typed owner. Reconsider it if coordinating independent regions
repeatedly produces invalid transitions that local types and tests cannot
keep out; the number of named phases alone is not a reason to migrate.

| Decision | When to use it | Example |
|---|---|---|
| Keep a generation guard | A newer read makes the older reply irrelevant; only the current owner may publish. | Workspace overview (F27) |
| Use a local union | Two phases of one owner's request cannot coexist. Keep independent facts outside that union. | A history page cannot be both pending and exhausted (F05). |
| Observe Git | Git already records whether a sequence is active. A renderer copy cannot authorize the next write. | Branch finish reconciliation (N05) |
| Keep a durable receipt | An external write may have started before interruption. A missing reply is not permission to replay it. | Application installation (F57) |

The inventory starts with the source audit at `dce1c58` and includes later
runtime owners cross-checked at `8f7da54c`. Use the F (renderer/cross-layer),
N (native) and D (delivery) tables as the index. It is a static inventory, not a
claim that every possible interleaving has been exercised or every family has
been migrated. Large families contain several orthogonal machines. Source
symbols and test filenames are preferred to line numbers, which move during
refactoring. Frontend owners below are in `apps/desktop/src/app`, native owners
in `apps/desktop/src-tauri/src`, and core owners in `crates/git-core/src`.
Renderer coverage names are relative to `e2e/renderer` unless stated otherwise.

To recognize an implicit machine, ask which earlier event makes the same next
event acceptable or stale. Look beyond `loading` flags: pending promises,
registered listeners, timers, generations, outstanding reviews and on-disk
receipts can each carry that history. For a change, start at the table's
owner, trace both acceptance and retirement, and exercise the two reply
orders if events can race. An enum naming one phase does not make independent
lifetimes in the same row explicit.

Separate these facts rather than compressing them into one phase:

- Cancellation requested, cancellation accepted, and actual operation completion.
- A confirmed mutation, a failed post-write inspection, and an unknown outcome.
- A retired read context and a confirmed write receipt that still must be kept.
- User intent, externally observed Git state, and native one-use authority.
- Request lifecycle, content classification, dirty drafts, and process lifetime.

Keep repository IDs, expected object/revision identities and request generations
with their existing owners. Ignore stale reads, but never discard confirmed
write receipts just because their panel closed. Unknown outcomes require
inspection and fresh review, not automatic replay. Never record credential
values, native capability tokens, or user draft contents in transition logs.

## Selected Git process context

The UI-selected checkout remains authoritative when spawning Git or its owned
terminal/file-tool/hosting children. The shared native environment boundary
removes inherited repository/index selectors, pathspec reinterpretation flags,
and legacy `GIT_CONFIG`, which can redirect config queries without redirecting
ordinary Git commands. Explicit internal alternate indexes are applied after
sanitization. System/global configuration and command-count policy remain user
authority, not application-owned defaults. This is process-context isolation,
not a lock against concurrent external configuration edits.

For Linux AppImage launches, use `host_command` for programs supplied by
the host: Git, the GitHub CLI, reviewed file and kernel tools, desktop
openers, private tmux commands and the external terminal. The PTY builder
applies the same library policy. Remove bundle directories from the child's
library search path only when the running binary matches the AppDir.
Remove the GTK hook’s GIO module override only when it points at that
bundle’s module directory. Drop the GTK executable prefix, input method
cache and image loader cache independently only when each matches the
current bundle's injected path. Likewise remove a bundle-specific Python
home and the launcher’s leading schema, desktop data and introspection
paths. Both schema lookups must use host data. Preserve the remaining
host entries and leave the parent WebKit environment untouched.
Attaching must not restart a surviving terminal job to change its
environment.

Bare repository selection has a separate process lifetime. On a successful
explicit bare-root probe, `resolve_repository` remembers the canonical root.
Subsequent Git commands for that path set an explicit `GIT_DIR` **after**
removing inherited selectors. This permits reading a user-selected bare root
without treating arbitrary internal directories as checkouts. Closing a tab
is not removal from the process-local bare-root registry. The registry keys
on path, not filesystem identity: do not infer support for replacing a bare
repository with a different repository at the same path while the application
is running. `bare_repository_opens_read_only_with_explicit_git_dir` covers the
read-only open, snapshot and staging refusal, not such a replacement.

Coverage: `git_environment_context.rs` uses isolated child processes to verify
selected identity reads, actual commit author, local identity writes and native
push-review evidence while preserving unrelated config bytes and valid policy.
Packaged inherited-environment acceptance independently checks the selected
identity and the outside fixture's config, index, HEAD and working bytes.

Cancellable Git capture waits for both the owned process exit and the two
output readers. Those readers wake the coordinator on completion; the
bounded poll still checks cancellation when Git has closed its output but
is running, or a descendant keeps a pipe open after Git exits. EOF alone
never completes the operation or substitutes for Git's exit code.
Unix output readers use [bounded pipe readiness](https://man7.org/linux/man-pages/man2/poll.2.html)
instead of sleeping before every nonblocking read. The stop check still
runs when a writer is silent, and the reader drains bytes before returning
EOF on normal completion.

Repository watchers observe Git's metadata directories, not its object
database. In a reftable repository this includes the shared stack and any
private stack of the selected linked checkout. Watch the directories rather
than individual files so Git's atomic stack replacement is visible.
If attaching one path fails, keep the successful paths and try the remaining
paths. Reopening the canonical checkout rediscovers the bounded set of Git
metadata directories, skips paths already registered, and retries failed
attachments. This includes a first `worktrees` directory created after open;
there is no periodic metadata directory scan.
Periodic status reads still report file state; they need not detect a
same-branch ref change. To test coverage, create the first linked worktree after
open, reopen the original checkout, then change nested registration metadata.
Check both native notification and the refreshed display without manual refresh.

## Implemented transition ownership

### Command palette

The deferred palette builds and ranks command options from live root state.
The palette owns cursor and combobox focus; a new open visit resets both.
The root still owns the tracked-file search lease, command dispatch, and
repository-specific review authorities. A captured action must pass the same
dispatch guards after the palette closes or the repository changes. While the
chunk loads, Cancel and Escape can close its view without running any Git
command. A failed chunk remains dismissible and a late load cannot reopen it.
The tracked-file debounce belongs to the open palette visit, query and
checkout visit. Both dispatch and receipt recheck the visit, including a
switch away and back to the same repository ID. Git emits distinct paths
for tracked-file search; multiple unmerged index stages do not reserve
multiple results or change the existing bounded search limit.
The palette waits 180 ms and requests at most 30 results by default. It
dispatches only while open, with a checkout, outside branches-only scope,
and after at least two trimmed JavaScript string units. Native code trims
the query: empty succeeds with no paths; more than 200 Unicode scalar values
or embedded NUL, CR or LF is invalid. The native result limit is clamped to
1–100. ASCII search uses an escaped case-insensitive Git pathspec and a
1,000,000-byte stdout cap; Unicode search filters a bounded 16 MiB inventory
locally. Hitting a byte cap can return complete path records marked truncated.
The native listing has a five-second ceiling and respects any earlier
deadline. On timeout Git is stopped without publishing partial results,
and the palette distinguishes a failed file search from no matches.

### Rebase review

Both the interactive editor and the merge-preserving review belong to one
active checkout visit. Accepting a prepared plan, starting Git, and
applying navigation or focus changes cannot cross visits. An
away-and-back tab change retires the earlier review even when the renderer
never drew the intervening checkout. The original native mutation receipt
still belongs to the command; retiring the review does not cancel or replay it.
The native interactive plan records both local branch tips. Start must
submit those tips even when the common base and replay commits are unchanged.
Git receives the reviewed destination commit ID, not a moving branch name;
a changed tip before execution requires a fresh plan instead of a new replay.

The workspace retains the prepared plan and checkout identity while the
deferred editor owns ordering, drag state, selection, actions, destination,
messages and validation. A replacement preparation resets that draft. Start
requires the mounted editor to still own the exact preparation, even when
the checkout itself has not changed. No editor means no execution.

Autosquash previews a plan; it does not start Git. `previewAutosquash` requires
unique commit IDs and every action set to Pick. For each marker, it searches
earlier rows by exact subject or ID, then unique abbreviated ID, then unique
subject prefix. An ambiguous or unmatched target refuses the whole preview
without changing the draft. Success groups the steps; `amend!` becomes
`fixup-reword` so the target message can change. Reset restores the original
plan; only Start submits it. See `rebase-fixup.spec.ts` and core
`autosquash_amend_marker_replaces_the_target_message_and_keeps_both_trees`.

### Diff patch export

The patch panel owns the reviewed diff scope and explicit path selection.
Do not open the destination picker for an empty, conflicted or incomplete
scope. An empty chooser result is cancellation even if Escape closed the
owning Preferences panel. Keep its activity receipt, not an error or a
write request. For a nonempty destination, recheck the originating
checkout visit and reviewed selection. A stale path blocks the whole
selected export until the user explicitly removes it or changes the
selection. A valid selection expresses intent about paths, not a frozen
copy of their bytes.
Native Git reads the current diff and refuses partial selected exports; the
destination must be a new file outside the repository and its metadata.
`patch-exchange.spec.ts` covers the renderer gate before and after the picker.

**Diff patch import uses different evidence.** `PatchRequest` carries the
file, worktree/index/both target, complete patch bytes, HEAD OID, symbolic HEAD
and staged-index listing. Patch and index each have a 4 MiB limit. Core
requires a clean checkout, runs `git apply --check` for the target and samples
state again. Confirmation repeats review and refuses before apply if the
bytes, HEAD, ref or index differ. A bundle fingerprint cannot replace this.

Import consent belongs to the originating checkout **visit**, not just the
repository ID. Check that visit after the picker, before publishing or focusing
a review, and before dispatching Apply. Leaving and returning in the same turn
retires consent even if Git state and the repository ID are unchanged. This
renderer check does not replace the native byte, ref and index checks.

Tracked patch export, review and import wait for the native repository
operation lock on blocking workers, not the UI thread. Import keeps the lock
through mutation and snapshot refresh. Committed-revision export uses a
separate asynchronous command. A responsiveness check must hold Git, observe
an unrelated native request, then release Git and verify the actual result.

Diff line actions submit hunk-relative indices against the exact displayed
native patch. Within a hunk, only the first prefix character determines an
addition or deletion: file content that begins with `++` or `--` is still
selectable. End-of-file notices are shown without consuming a source line or
a change index, and do not separate the removed and added sides of a
replacement. Native selection retains the notice on the appropriate patch
side and refuses a partial change that would concatenate final lines.
Git can omit the prefix on blank context rows. Safe discard interprets an
exact bare newline as unchanged context but still matches the complete
displayed patch and the working-file bytes before writing.
On Linux x86-64, nested whole-hunk discard requires that displayed patch
and exactly one eligible tracked regular text file. It uses the same
confined writer, checkout revalidation, and durable recovery as whole-file
discard. Nested individual-line discard remains unsupported.

### Workspace bootstrap

Before repository initialization (F01), `StartupComponent` owns one workspace
import per document: **loading → ready or failed**. Ready means the workspace
component was created, not that any repository was restored. On failure the
shell stops announcing busy and offers Retry. Only that user action reloads
the document: repeating an import in the same document can replay the cached
evaluation error without running the module again. Do not apply this recovery
to an already-running workspace with drafts or Git operations. The
`workspace-bootstrap.spec.ts` fixture fails module evaluation, then serves
a healthy chunk; `startup-failures.spec.ts` separately covers native startup
and saved restoration after the workspace is created.

One workspace frame spans import and saved-checkout restoration. Its live
status sits outside the busy pane so the checkout name can change without
replacing the announcement or moving focus. During restoration the frame
shows no launcher button. The new-repository shortcut (Ctrl+T or ⌘T by
default) opens the launcher without cancelling the pending checkout.
With no saved checkout, or if all attempts fail, the launcher opens
automatically. The frame
does not publish repository data or stand in for a graph. It leaves when
the repository is active or the deferred launcher or its recovery view
mounts. No timer or extra readiness gate delays the workspace.

On desktop the shell starts the read-only system capability probe and
loads the inert incoming-links module alongside the workspace. The service
consumes the original result or error once. Reinitialization probes again.
Module loading does not subscribe or read the inbox: system information
must succeed before listener registration, and the inbox and policy reads
still precede repository restoration. Browser preview does not prefetch.

### Deferred saved-tab restoration

Saved workspace tab paths are the intent; loaded repository snapshots and the
cache are observations. Opening, closing, and reordering visible tabs must not
erase the still-pending paths or change their relative slots. Returning to a
partially cached workspace resumes its missing tabs, without changing a visible
selection. An unreadable saved path remains saved during restoration and is
reported rather than treated as an explicit close.

Repository overview can locate an unopened saved checkout at its new path.
It passes the original saved path as a starting-location hint to the native
picker. The hint does not open a checkout or change its saved membership.
The folder picker and native open reply belong to the originating overview
and workspace visit. Only a successful current reply can replace the old
membership in its original slot, using the canonical path returned by Git
and revoking any pending restore of the old path. After a successful
relocation, the canonical path inherits the retired path's display name
unless it already has its own. Recent repositories retain the canonical
entry only; reopen history for the originating workspace retires the old
path. An invalid folder or a canonical path already in the same workspace
leaves membership and these preferences alone. Other layouts are unchanged. `workspace-center.spec.ts` covers these replies,
late picker cancellation and draft handoff.

Bulk locate freezes the selected paths in layout order and prompts for
each replacement separately. Folder-picker cancellation stops all remaining
prompts without undoing confirmed replacements. Invalid choices leave
their old path saved and report an individual error. Closing the overview
retires the current assignment as well as undispatched prompts.

Selection for removing unopened entries is independent of the open-tab
selection. Confirmation revalidates the entire reviewed set against the
owning workspace and the currently open tabs before changing any
membership. One stale or reopened path refuses the whole removal.
Successful removal revokes every matching pending restore before updating
the saved layout. This does not close tabs or invoke Git.

Close history is session-local and scoped to the workspace that closed the
tab. Reopen uses its former saved position without dropping inaccessible
paths. A failed open retains the history for retry, and a native reply from
a retired workspace visit cannot restore the tab into another layout.
Ordinary opens consume only matching entries in the current workspace.

One restore instance owns an active workspace visit. Both its timer and replies
check instance identity, including when the user leaves and returns to the same
workspace. Closing a tab revokes that pending path so an earlier read cannot
reopen it. Renderer incoming-link tests cover saved-path restoration before
review, and the packaged workspace scenario checks returning to cached tabs.
The renderer shows queued and in-flight paths as opening, and only failed
reads as couldn't open. Failed paths stay reviewable for that visit without
changing saved membership. Opening, replacing or removing a path clears its
status; switching visits drops the previous visit's status.
The service spec `apps/desktop/src/app/repository-restoration.spec.ts`
exhausts the two reply orders and both
outcomes for the same saved path across two visits, with and without removal.
It drives the service with a fake clock and held native replies, then checks
the selection, displayed restore status, and saved order after each delivery.

Saved startup has three independent milestones, not one ready flag:

| Lane | What becomes usable | Failure or delay |
|---|---|---|
| Workspace and checkout | After the retryable workspace import, if no checkout is active, restoration tries the saved active path first, then alternatives until one opens. | Remaining tabs normally wait for a three-second timer. Foreground work, live refresh or background fetch rearms it; pending incoming links bypass it. This is a scheduling delay, not a completion deadline. |
| History | The graph module can load during restoration, before a graph mounts. A visible commit row is a later observation than a successful import. | A failed graph import gives restart guidance. A pending file scan need not block history. |
| Working tree | The first scan must publish for the active checkout before Changes can show usable file rows. | Until then status is unknown, not clean. A failed scan offers a read retry, not an app restart. |

`startup-failures.spec.ts` holds replies to distinguish module ready from
graph mounted, and visible history from usable file rows. These are ordering
checks, not startup timings.
The startup placeholder names the saved checkout at the front of the active
restore order. Its polite status updates when that checkout fails and the
next one is tried, without moving focus from the repository launcher action.
This feedback observes the existing restore state; it does not dispatch reads
or change the saved order.
If restore ends on Welcome with an unavailable path, the same restore
status is visible there and announces politely. Its review action opens
the existing Repository overview without retrying the path. Closing the
overview returns focus to the action; successful retry still follows the
existing saved-path flow.

The first usable snapshot may omit tags. Its full metadata read stays pending
while a status read or foreground action is active, with at most one deferred
timer per repository in each workspace. Two cached views of the same checkout
can have different metadata readiness. A superseded refresh cannot settle the
pending read, including after leaving and returning to the same workspace.
Only a current snapshot from the owning visit and checkout clears it.
`background-status.spec.ts` holds a status reply across the first timer and
verifies that the restored tag then appears without a manual refresh.
A failed full read is distinct from ready metadata with zero tags. The Tags
pane discloses loading, failure with an explicit read-only retry, confirmed
empty, or no filter matches. Retry returns focus to the Tags heading without
clearing the filter or closing the pane.

Restoring the active saved checkout defers Git LFS executable discovery to
that metadata read, both on cold startup and on the first visit to a saved
workspace. Deferred secondary tabs and manually opened repositories keep
their ordinary open behavior. Native repository configuration, LFS availability, and LFS
file counts are independent. Unchecked availability is neither unavailable nor
permission to start an LFS action. The existing visit-guarded metadata reply
settles it without blocking the graph; a metadata failure leaves it unchecked.
Explicit native LFS diagnostics retain their own checks.

### Submodule review filters

Path and attention filters only change visible entries, not the inspected
state or bulk-operation scope. A new request starts with empty filters.
An open confirmation disables filtering so the reviewed entry cannot
disappear before confirmation or cancellation.

An explicit remote update rechecks native submodule status before starting
transport. A refusal may name a deeper dirty or conflicted checkout using a
bounded, read-only inspection; failure to inspect it does not lift the refusal.
A clean detached HEAD does not, by itself, prevent an explicit update.

### Prepared single-file discard

Single-file discard from the row or context menu prepares a native token for
the exact selected path before opening the confirmation. A token that names
a different path, has exclusions or has a changed tracked/untracked status
does not open a confirmable review. Confirmation sends the token, not a path
to rediscover on disk. If working bytes or the index changed, native code
refuses the stale review instead of capturing and discarding the new edit.
The renderer keeps the checkout-visit and review-generation checks.

**Repository Files → Move files between folders** is a handoff, not permission
to mutate a path. Opening the folder and refreshing status are separate user
actions. Only the same checkout visit and still-open disclosure can navigate
to Working Directory after refresh. A failed refresh leaves the review open;
neither action stages or renames a file. See `workspace-center.spec.ts`.

**Repository Files → Delete with recovery** uses the same native preview.
The confirmation requires one explicitly selected regular untracked file;
the delete command checks the repository, token and exact path. A changed
checkout, index or file invalidates the plan. A refused confirmation cannot
reuse its consumed token; the user must review the file again.
Closing a review or rejecting a late preview releases only its repository and
token, not a newer review's captured bytes. Confirmation instead transfers
the token to the native mutation. For **Delete and stage** on Windows, the
native command also rechecks the reviewed branch (or detached state) and HEAD
before `git rm`; two branches at the same commit are not interchangeable.

### Restore from a commit while selecting a different file

After a successful restore, the root switches to Changes only if the
original file view still owns the completion. Include the selected
commit-file path as well as the loaded diff: two consecutive inspections
can both have no diff while their replies are pending. A newer selection
keeps its inspector and the service still rejects the older file reply.
This only governs navigation; the native restore result remains authoritative.
`file-operation-lifecycle.spec.ts` holds both replies across completion
and delivers them in reverse order.

### Focus after staging or unstaging one file

A focused file action can disappear when the file moves between sections.
After the existing Git operation settles, the renderer returns focus to
that file's action if the original section restored it, or to the
matching inverse action in the destination. If that action is not visible,
focus goes to the destination section heading without expanding the list.
A newer focus event or a different checkout visit cancels the handoff.
This changes focus only; it does not initiate a second Git operation or
turn a predicted status into an authoritative result.

### Blocked discard subset review

The root owns file-action identity, preview requests and confirmation; the
deferred review body owns rendering. The root binds the confirmation to the
active checkout visit, branch and HEAD. A stale review explains why it cannot
be confirmed, even when a revisit still has the same repo ID and patch.
Rendered controls identify the review they belong to; a retired control
cannot submit, dismiss or change a replacement. A delayed bulk preview is
discarded if another review opened in the meantime. The eligible-file subset
chooser cannot start until the matching first review has rendered. Returning
from the chooser
discards the selection and restores focus only after that review is rendered
again. Choosing a subset still requires a fresh native preview before any
destructive confirmation. The Select all eligible and Clear selection controls
only update the current candidate list; neither starts a preview or touches
excluded paths. Eligibility comes from native preview, not from the presence
of a slash in a path. `discard-recovery.spec.ts` holds the review chunk,
asserts that no second preview starts during loading, and checks focus and
the exact subset sent after the chunk is released.
`diff-action-lifecycle.spec.ts` checks same-tip branch changes, return visits
and retired submit controls. Native exact-patch and recovery checks remain
authoritative when working bytes change independently.

Bulk discard carries a stable focus target through preview and review.
Closing the working-directory menu uses its toggle as the return target;
selected-file review uses the Discard selected button. A refused preview
only returns focus when it would otherwise be lost, and never takes focus
from another control or a different checkout.
If the user cancels selection while a preview is running, the late result
cannot open a review. For an active selection, every returned path must be
in scope and every selected row must be accounted for (including blocked
or skipped results). A selected untracked directory summary may expand to
its descendants, but never to a sibling directory.
When native metadata identifies an oversized file in a mixed blocked
review, that path is labeled as too large to save for recovery. Other
blocked paths keep the general explanation; the label never makes a path
eligible or changes what gets captured.

### Ignore rule review

Ignoring one untracked path applies directly. Directory and extension rules
can hide other untracked paths, so they use the checkout-bound file review
even for an untracked selection. Cancel makes no Git request. Confirming an
untracked selection adds the rule without requesting an index change;
confirming a tracked selection can untrack only the selected file.
Both paths keep the native mutation and snapshot refresh under the same
repository lock on a worker. If the write succeeds but refresh fails,
the outcome remains distinct from a refusal or an unknown write.
`diff-action-lifecycle.spec.ts` covers both scopes and dispatch arguments;
native `ignore-responsiveness` checks both writes with Git held.

### Commit followed by push

The composer previews the same route the toolbar uses: push to the selected
remote and target branch, open a publish review for a branch without an
upstream, or commit locally when there is no usable route. A publish review
is not itself a network write.
The composer retains the selected remote, its displayed push URL, and
the target branch when it starts a commit (or stage-and-commit).
After staging, a mismatch leaves the staged changes for explicit review.
After committing, a mismatch keeps the local commit but skips the push.
The user can review the new destination and push explicitly. This check
covers the renderer's selected destination and latest accepted repository
snapshot; it is not a lock against external Git configuration changes.
The commit response retains its own reported HEAD separately from any
reconciliation refresh. If the view later shows a different HEAD, it cannot
be adopted for the follow-up push or recorded as the commit's Undo target.
`Push` also sends the selected local commit ID to native. A different HEAD
before launch is a refusal, and the push refspec uses the requested object
ID rather than a symbolic HEAD so a later move cannot change the commits
the transport sends. This is a regular, non-force push.
`commit-policy.spec.ts` covers both phases and the unchanged destination.

### Toolbar menu dismissal and focus

The active toolbar overlay owns the opening button. Escape closes the menu
and returns focus to it. Tab or Shift+Tab makes the closing menu inert and
anchors focus on the opener before the browser performs native sequential
navigation. Closing a menu must not send keyboard focus to the page start
or through detached menu items.

The compact More menu defers its presentation and responsive item styles.
The root retains the opener, loading and failure dismissal, and dispatch.
The deferred presenter receives a read-only view and emits an action; the
root checks the current repository scope before executing it. A late chunk
does not reopen the menu or take focus away from another control.

### Fast-forward a different local branch to the checkout

In an expanded graph or commit-detail reference group, right-clicking
the name of a local branch opens that branch's menu, even if another
branch shares its tip. The remote icon still owns its own actions.
Matching HEAD disables advancing the branch, not pushing it.

The local branch menu labels both directions explicitly. With `dev`
checked out, selecting `main` and choosing **Fast-forward main to dev**
advances only the local `refs/heads/main`. The opposite action remains a
checkout integration. Neither a commit menu nor a remote-tracking menu
offers the new direction. There is no checkout, push, force, reset or
merge fallback.

The two actions reuse the same menu visit and pair of tips. For this
direction the selected row is the receiver. An equal tip or a branch
shown in another worktree disables the action. The renderer rechecks
ownership, checkout, availability and both tips before dispatch. Native
Git must independently verify the local branches, checkout identity,
worktree occupancy and ancestry. The ref transaction checks HEAD and
the receiver's old OID. It does not update the index, working files,
upstream or remote. The application lock does not exclude external
worktree changes or same-OID checkout switches after preflight.

### Push from a local branch menu

Each destination in the local branch menu names the remote and same-name
branch. Choosing it directly requests a normal push with upstream setup.
The menu indicates a new or changed upstream. It does not switch branches,
use the toolbar destination, open another dialog, or retry with force.
The toolbar still uses its existing publish dialog for untracked branches.

The menu captures the repository visit, source ref and tip, upstream and
remote URLs. Before dispatch the renderer checks those values against the
current snapshot. The shared native publish command checks the direct local
branch tip and single effective push URL again under the mutation lock.
Git resolves the fully qualified named branch and updates its upstream on
success. The lock cannot exclude an external Git process changing refs or
configuration between those checks and Git's own read.

### Upstream status actions versus toolbar sync

The ahead/behind status badges compare the checkout with its configured
upstream. Their actions target that same remote branch, independently of
the toolbar's selected remote. The toolbar and the composer still use the
selected remote, showing upstream counts only when the toolbar targets it.
Git reports the upstream's remote name, source branch, and local tracking
ref separately; a tracking ref may use a different namespace or name.
Local-only upstreams retain their counts without remote action buttons.
An explicit pull fetches the full branch ref, not a same-named remote tag.
`pull-strategies.spec.ts` covers both destinations and local-only tracking;
Git core tests cover custom fetch mappings and the remote tag collision.

All app Pull routes pass the original checkout's branch and commit to
native. A workspace batch captures each checkout when the batch is started,
not when it reaches the front of the queue. It also captures the saved Pull
strategy once for the batch; each checkout still uses its own Git upstream,
not the active tab's toolbar remote. The native command requires an explicit
strategy; it does not silently choose merge when omitted. Under the app's
repository mutation lock, native refuses a changed checkout before starting
Git, even when the new branch shares its old commit. This preflight isn't a lock against Git
clients outside the app after the check.
Before an implicit batch Pull, native also reads the checkout's configured
merge sources. More than one distinct source is a per-repository error
before fetching; the batch does not perform an undisclosed octopus merge.
Explicit toolbar Pull still uses the single branch shown in its menu.

Pull integrates the parent commit and its recorded submodule revisions.
It does not fetch into or check out nested repositories, even when Git's
recursion settings are enabled. Users can review and update the submodule
separately after Pull.
Both configured and explicit Pull disable pruning for that invocation.
Integration does not delete local tags or stale tracking refs as a side
effect, even when pruning is configured. This does not disable normal tag
following or change the configured fetch mappings.
Pull also disables all-remote fetching. Before transport, native rejects
configured fetch destinations that can write directly to a local branch
(`refs/heads/`, wildcard parents, or ambiguous short names). Explicit
toolbar Pull can still select a branch outside the source of a dangerous
mapping. Normal remote-tracking, fully qualified custom tracking refs,
and a configured local branch upstream remain supported. Legacy remote
files are refused because normal config queries do not describe their
mappings. A checked-out branch and commit are rechecked after this
preflight. It is not a lock against other Git clients.
For a named receiving branch, all three modes protect ignored files when
Git takes its fast-forward path, including the fast path of Pull with Rebase.
Pull passes Git's no-overwrite option using the receiving branch's
invocation-scoped merge options; it does not save settings. If a detached
checkout or complex merge defaults prevent safely enabling the guard, Pull
refuses before transport when ignored paths are present. On an actual
checkout collision, transport may already have refreshed tracking refs,
but the current branch, index and file are preserved. This is not
ignored-file protection during a divergent Pull merge or rebase.
None of the three Pull strategies stages a squash. The app overrides
`--squash` in receiving-branch merge options for those invocations,
including the fast-forward path of Pull with Rebase.
A clean divergent merge may still stop before committing when the receiving
branch has `--no-commit` configured. The app preserves that review boundary:
Pull and local Merge call it a prepared, uncommitted merge when their own
matching native result introduces an active merge. Workspace Pull marks
that repository as needing review and continues processing the batch.
Pull with Rebase replays only the selected receiving branch. It suppresses
`rebase.updateRefs` for the operation without changing repository settings.
A conflict and later Continue Rebase do not add sibling branches to the replay.

### Local branch deletion

The context menu and palette confirm one local branch tip, displayed in the
dialog. Safe delete and its optional force follow-up send the same tip.
The renderer rejects a moved or now-current branch, and native verifies
the named ref before and after capturing the reviewed commit for recovery.
Git still checks branch merge status and linked worktree occupancy. The
preflight does not lock out independent Git writers before Git starts.
Packaged `stale-branch-delete-reviews` covers both safe and force requests
when a branch moves or becomes occupied by a linked checkout after review.
The force follow-up uses the safe deletion's own native refusal. A
background refresh or another action clearing or replacing the global
error cannot turn that refusal into success or erase an unrelated error.
Leaving the checkout also retires branch deletion and rebase confirmations;
a late refusal cannot open a force-delete follow-up in a new visit.
Local branch rename likewise requires the current checkout visit in both
the context menu and command palette. A retired field cannot change a
replacement draft, and late success cannot rewrite the new visit's pinned
or filtered branch preferences.

### Worktree removal and sparse checkout

These confirmations belong to the checkout visit in which they opened. A
switch away and back invalidates the previous review even if the repository
ID and path are unchanged. An old confirmation control cannot dispatch
removal or change sparse checkout; force removal and returning to the sparse
editor also require the active review to belong to the current visit.

Force-push review uses the same visit boundary. A destination lookup from a
retired visit cannot enable confirmation, and a previously enabled button
cannot initiate a push after leaving and returning. Native ref and destination
leases still authorize the actual Git operation.

LFS cleanup uses the same visit boundary for both the reviewed object list
and retention-based prune. An LFS status redraw may open a read-only preview
from the same still-enabled toolbar menu, but not from a closed or replaced
menu. A retired preview cannot update a new visit.
Branch publishing and remote removal also require the original checkout
visit. The remote removal review owns its target and focus opener together,
so replacing the review cannot leave either value from the old one.

Commit history confirmations carry both checkout-visit and rendered-review
identity. An obsolete control cannot execute, change the options of, or
dismiss a replacement review. Reset previews and mutation completions can
update only the review that started them.
Graph menus captured in a previous visit retire without returning focus to
that checkout. History actions also require the menu that rendered the
control, so a stale click cannot open a review for a replacement selection.

Stash options also belong to one checkout visit. Leaving the checkout retires
the form, including its draft and focus intent, whether saving, applying a
stash or one file, branching from it, or stashing before switching branches.
The stash menu uses the same boundary for immediate Apply and Pop. A late
result must not replace the inspected commit after switching away and back.
Delete Stash and Clear All Stashes require both the active checkout visit
and the rendered request. Native still verifies the reviewed stash object
or stack and saves recovery captures before removing entries.

The stash overlap review pins and rechecks the selected stash object. Native
compares its saved working and index changes and optional untracked tree
against Git's current staged, unstaged, and non-ignored untracked paths.
It reports path intersections, including file/directory collisions, not
content or a merge prediction. Bounded or unrepresentable listings are
incomplete; even a complete empty intersection cannot authorize an apply
or pop. The write retains its own identity checks and native guards.

Mixed hunk selection has a read-only native planner. It binds the plan to
the reviewed checkout and both exact native diffs, independently projects
the two stash trees and the two cleanup images, and refuses edits that
depend on lines from the other side. Verification repeats the selected
file reads and checks the checkout and metadata directories. Unrelated
index entries do not retire a plan. The native writer locks the current
index and prepares changes to only the selected entries in a private copy.
It saves a working-file recovery capture before storing the two-parent stash,
then verifies and cleans the selected working bytes before publishing the
private index. If Git cannot confirm the stash, no cleanup starts. If
cleanup cannot be confirmed after publication, keep the stash and recovery
and report both outcomes; never replay the write. This native path is not yet
connected to the renderer or exposed through desktop IPC.

### Remote branch rename and deletion

Tag and remote-branch actions require a menu and rendered review from the
current checkout visit. An old action cannot dispatch or update branch
filters after leaving and returning.

Before sending a rename or deletion, native checks that Git's configured
fetch mappings uniquely resolve the selected tracking ref to the same
remote branch name. A displayed alias can share its commit with another
branch; the commit lease alone does not prove the destination. Symbolic
aliases, conflicting mappings, and mappings to a differently named branch
are refused without a push. A rename also checks that the new name will be
tracked before changing either the remote branch or local upstreams.
After the remote rename succeeds, Git verifies the new tracking tip and
removes the old one only at the reviewed object ID, in one local reference
transaction. If the refs no longer match when Git acquires their locks,
native reports the remote rename as partially applied without changing
local upstreams. The remote rename is not replayed or rolled back automatically.

### Manual co-author entry

Text typed in the co-author picker belongs to the checkout's in-memory
editor, not to the submitted commit message. It survives switching tabs
without opening the picker in the destination tab. A successful commit
can consume the matching message and added trailers without consuming
the unsubmitted text. Closing the checkout abandons both drafts.
`commit-policy.spec.ts` covers delayed commit completion, tab switches,
and reuse of a closed tab's repository ID.

### Selected commit references

The selected commit's reference strip is loaded on demand. The inspector
keeps rendering commit text and files while that module is pending or
unavailable. The parent retains ownership of actions, selection, and the
hover/keyboard stack; dismissing the inspector or selecting Working
Directory does not mount a late reference strip. The loader and menu
behavior are covered by `commit-reference-loading.spec.ts` and the
reference-stack interaction tests.

### Checkout-scoped graph visibility

Hide and Solo are mutually exclusive display choices stored under the active
checkout path. Their entries are full Git refs, not abbreviated labels:
`refs/heads/origin/topic` and `refs/remotes/origin/topic` can have different
visibility even when their labels match. Changes to a remote group affect
only refs belonging to that remote. Navigating between linked worktrees
reloads each path's choices; a branch or remote overlay must still belong to
the active checkout visit before it can change them. Git refs, the checkout
and index are not modified by graph filters.

An old short-name list keeps its previous effect on every matching ref. The
first graph-filter edit saves exact refs; it does not guess which side of a
collision the previous setting was meant to select. Native tracking-ref
identity also keeps Smart Branches from showing another similarly named ref.

### Changed files for a revision or comparison

The commit/stash and comparison inspectors share one changed-file list
and one virtualized row renderer. The row's source and target revision
still belong to the active inspector. Path mode adapts only the visible
rows, while tree mode keeps its directory and collapse state. A capped
commit file list and a comparison with partial line counts retain distinct
notices; the shared renderer does not treat uncounted comparison files as
binary or hide their diff actions.

For a selected merge, the default baseline is the first parent (the
receiving branch before the merge). Choosing another parent starts a new
inspector read; native Git validates that the full object ID is one of that
merge's parents. The inventory, counts, individual patches and file content
tools use the same baseline. The inspector clears the old list and patch while
the new baseline loads, and reopens the previously visible path only if that
path still exists and the navigation still owns the same checkout. Late file
reads cannot publish into another details result, even for the same commit
and path. A failed or truncated read is not an unchanged tree: a complete empty
inventory means the result tree has no file changes relative to the selected
parent. Switching the baseline does not change the checkout or Git history.

### Repository change notifications

Filesystem notifications and explicit file-tool change notices request a
debounced metadata read for an open repository. At most one queued request
per repository owns the timer. Quiet bursts debounce for 450 ms, but continuous
notifications cannot schedule the first attempt more than 1.5 seconds out. A
status read, foreground Git action, or background fetch may still defer the
read without consuming the notification. Closing the tab or switching
workspace retires queued work for that visit. A native read error is not
automatically replayed. Both the filesystem event and periodic status remain
read-only; status alone does not invalidate a same-branch ref change.

In `background-status.spec.ts`, a held status reply crosses the first
metadata deadline. After the reply settles, the delayed refresh reads and
applies the changed ref metadata without requiring another notification.
Another case keeps producing events and observes a refresh before the burst ends.

### Deferred workspace editing

Workspace create, rename and delete forms share a deferred view without
moving mutation authority out of the renderer shell. Cancel and Escape work
while its module is pending, returning focus to the opener. A completed
load cannot reopen a cancelled request. The loaded view focuses the name
field or deletion's Cancel button after render; the loader exposes only a
non-mutating close action. `workspace-edit-dialogs.spec.ts` covers cancellation
and load failure with saved state unchanged.

Repository management likewise owns keyboard shortcuts while its shell
request is live, not while the deferred dialog happens to remain mounted.
Closing retires that ownership immediately: a key reaching the old
focused button can reopen the command palette without another keystroke.
Timers for dialog-mode focus retain the originating focus request and
cannot focus a retired dialog. `workspace.spec.ts` exercises the closing
gap as well as the ordinary keyboard path from Clone and Initialize.
The native destination picker belongs to the same dialog request, its current
mode, and its own invocation. Closing, switching modes, or starting another
picker retires the old reply; neither a path nor an error from it may replace
the shared form draft. A path confirmed while its form is still current
remains a draft across ordinary closes and reopens.

An ordinary Browse, Recent, or Favorite open is a read, not a filesystem
creation. Its picker and native reply belong to the active checkout visit
and the current Browse request. A closed, replaced, or superseded request
does not activate a tab, change saved membership, or announce a late
failure in the replacement dialog. A live request can still open the
selected repository normally.
Installed `repository-open-scope` holds Git's path resolution for a real
Recent entry while the manager is closed and reopened. It verifies unchanged
tab, draft, saved membership, and Git data before allowing the replacement
manager to open a fresh selection.
Clone (URL or provider review) and Initialize separate navigation ownership
from the native result. Only the originating form and repository visit may
activate the new checkout. If that visit retires after dispatch, a confirmed
creation is saved unopened to the original workspace and recorded in Recent
repositories (Recent only if the workspace no longer exists). An old result
cannot close a replacement dialog or replay the native command.
An advanced URL clone captures its sparse selection and blob filter at
dispatch. Native Git transfers objects first and configures the cone before
populating the worktree. A filtering refusal or failed checkout is not
published as a ready repository; retained data is not deleted automatically.
Installed `repository-creation-scope` exercises the manual Clone form with a
real folder chooser and an owned Git HTTPS transfer held mid-pack. It verifies
the saved result stays unopened after retirement, then opens it from Recents
without a second transfer.

The repository tab menu keeps positioning and keyboard ownership in the
shell, but loads action content and styles on demand. Escape closes a
pending or failed load without running an action. Once the content is
painted, only the current menu request can fit the menu, take focus, or
dispatch a tab action. A newly opened menu for the same repository is a
different request.

### Deferred diff workspace

The diff viewer's on-demand component turns the shell's current patch into
rows, syntax tokens, line totals and navigation markers. The shell still
owns file selection, source-anchor capture, navigation intent and Git
operations; keyboard hunk navigation reads the loaded viewer's hunk list.
For large patches, the viewer owns measured row geometry and mounts only
a buffered window. It resolves a requested hunk or source anchor in the
current layout before moving the scroll window. Measured heights preserve
the current row or the document end, including wrapped and stacked rows.
When scrolling evicts the focused row, the viewer restores focus to its
scroller after that render and reapplies the intended offset. A different
control that already took focus keeps it.
Selection and native patch/change indices do not depend on DOM lifetime.
Wrapping, displayed tab width, and changes between inline, hunk and split
layouts do not resample the selected patch. Split view marks both selected
sides using the same hunk and change indices as inline, not screen row
positions. Native still checks the exact patch at dispatch.
Full view presents the same patch as one selectable text document for Find
and range selection; Copy patch always uses the original patch text. Before the
viewer loads, the fallback can
return to the graph and the diff shortcuts cannot move an invisible file
or hunk. Closing unmounts the request; a late chunk cannot reopen it.
When the loading fallback held focus, a rendered viewer takes it only
if no other control took focus. Loading, closing and failed import
are covered by `diff-workspace-loading.spec.ts`.

The syntax scanner counts source fragments before combining adjacent
unhighlighted plain text. Combining runs reduces the number of DOM spans in
wrapped rows without merging across syntax or changed-word highlights,
altering source coordinates, or raising the scanner budget.
`diff-performance.spec.ts` checks the span count and exact source text on
both sides of a wrapped split diff.

Diagnose first-open and scrolling separately. The viewer processes the whole
patch into rows before selecting the mounted window. Word comparison runs
when either side of a replacement first enters the window; both sides share
the result. Syntax scanning runs only for mounted rows. Copying uses the full original text.
Detailed decoration is limited to 64,000 JavaScript string
units and 1,500 lines. A syntax line over 2,048 units or 256 scanned fragments
falls back to plain text; two decorative SVG paths draw at most 512 mark slots,
separately from the accessible hunk buttons. Revision
previews window above 128 rendered lines, independently of the syntax budget;
working-tree previews retain their 1,500-line threshold. The mounted window
defaults to a 240 px buffer on each side. Full view exposes the entire patch.
Fewer than 100 mounted context rows in the 6,000-line `diff-performance.spec.ts`
fixture is a work bound for that fixture, not a universal limit or frame time.

### Working-tree line recap freshness

Porcelain status describes file states, not file contents. A successful
standalone status refresh of the active dirty checkout advances a separate
content revision even when the renderer can retain its existing status object.
The recap binds that revision, repository ID, path, status and the active
checkout visit to its one in-flight native read. An away-and-back tab switch
invalidates results even if it reuses the same repository snapshot. The recap
discards outdated results and coalesces new requests.
Full snapshots already provide a fresh status input. Clean or hidden recaps
do not start reads just because a refresh ran. `unstaged-summary.spec.ts`
exercises unchanged-status updates, superseded counts and return visits.

### History search read ownership

The paged history engine is not part of startup. The search dialog and file
history share one lazy service instance. A file-history request retains the
checkout visit, diff viewer, revision and path while the engine loads;
closing the viewer or starting a new request before that load completes
does not submit a native page. First use does not reset a newly started
read. Single-commit lookup and blame navigation use their own native reads.

Repository search and paged file history belong to the active workspace visit
and checkout, not just the reusable repository ID. Results and paging
continuations from a retired read cannot update the new view, even if the new
workspace opens the same checkout. Retirement cancels outstanding reads on a
best-effort basis; their replies remain invalid if cancellation fails.
Ordinary snapshot updates within the same view do not reset pinned results.
The scope is checked after cancellation and native replies, not only when the
renderer next runs its reset effect. For changed-line searches, the native cursor
advances over the pinned traversal candidates before diff filtering. The
read of candidate IDs and their diff check are one cancellable page with
one deadline. An empty intermediate page still owns a continuation;
it does not clear a prior result or become a completed empty search. `history-search-lifecycle.spec.ts`
exercises same-checkout workspace switches and in-place snapshot refreshes.
Repository history search keeps focus on its Search or Continue/Retry action
while a page is pending. The actions ignore activation while unavailable.
Closing the search dialog or its deferred loader restores focus only for the
current checkout and only if another control has not taken it. If compact
layout hides the advanced-search button, focus returns to the visible compact
search toggle instead of the hidden button.
After a cancelled continuation settles, focus returns to Retry only if it
would otherwise be lost with the Cancel button and the original search view
still owns it. The same paging control reports when all matches are loaded.
A file history starting point can differ from its owning diff revision. The
owning revision and exact path determine whether the pane can resume existing
results or a replacement pending cancellation. A replacement uses a fresh
cursor; continuation resolves no alias again. Another file or checkout cannot
reuse the alternate starting point.
File History keeps keyboard focus on Reload and Load older while a native
read makes those actions unavailable. Their activation checks the current
file target and read state; Enter or Space during a pending page does not
start another read. After the last page, the focused pagination control
reports that all available history is loaded.
Historical file and blame navigation also retain the originating viewer and
read scope. A closed or replaced viewer or a newer navigation retires the
older request before it can select a commit, open a different file, or surface
its error in the current view. Tests hold the native blame lookup across these
transitions without weakening ordinary Parent navigation.
File History's Parent versions lookup retains the exact row commit and
literal path, originating checkout visit, and history read owner. Replacing
or closing it invalidates its reply and requests cancellation. Git resolves
the path separately against each recorded parent, without fetching. An
absent path is not a missing parent object. A present result opens a read-only
preview of that parent and path; it does not select a different graph row or
read the working copy. A pinned diff-revision action remains available when
rename-following traversal omits that revision.
A history row can also open a read-only preview of its own immutable
revision and literal path. It does not substitute the previous rename path or
look in the working copy. A deleted row has no version at that revision;
Parent versions is the explicit way to inspect its predecessors.

Working-file reveal is separate from historical navigation. The live working
diff offers it only for its current non-deleted path. Native code checks the
exact path in the current checkout and refuses missing, ineligible or
redirected paths before asking the file manager to select the file. Failure
does not fall back to opening a directory, historical version, or another
file. Only the owning diff and checkout visit can report a result.

### Reviewed shallow-history fetch

The native depth mutation compares the original shared Git shallow
boundaries with the result. If Git reports success but leaves the
boundary set identical, a single follow-up with the same reviewed scope
can obtain missing parents that were skipped while fetching new tips.
It rechecks tracking destinations and the boundary before dispatch and
shares the original cancellation token.
Changes to the boundary set, including partial progress, never trigger
a second depth change. An unchanged or partially extended result
cannot be reported as full success; the existing fetch failure flow
refreshes the graph and retains the user's options. This is not a lock
against independent Git processes.

After a failed or cancelled depth fetch, the open dialog also obtains a
new native depth observation for the same checkout visit. It retains the
selected mode and count while checking, and labels the old count as
historical. If the read fails, retrying the read does not fetch; a depth
mutation remains unavailable until a new observation arrives. If the
checkout is already complete, the dialog requires an explicit selection
before the action can become a fetch without a depth change.

### Tag preview read ownership

Pointer and keyboard tag previews belong to the active checkout visit. A
delayed pointer request cannot start in a different checkout; replies must
still match the originating visit and the displayed tag name and target.
The Git reader verifies the exact tag ref, not a descendant with the same
prefix. A new preview reads the annotation again: the tag object may have
changed even when its target commit has not. Missing or moved tags and failed
reads report unavailable details rather than assuming a lightweight tag.

### CI/CD runs and jobs

CI/CD access is provider-neutral. Native code names each provider with a closed
id (currently only GitHub Actions), reports each provider's availability for the
selected remote (`list_ci_providers`), and maps provider state into a neutral
run status (queued, running, success, failure, cancelled, unknown) while
keeping the provider's own wording for display. The CI/CD view shows one tab
per provider, disabling unavailable tabs. Pull requests and issues
remain under Reviews and checks; the old workflow commands were removed.

The toolbar Runs button and the Workflow runs palette command open the
CI/CD view in the workspace center and attempt one load for the current branch.
If Git is busy when the deferred launch runs, it skips the read; becoming idle
does not retry it. A checkbox widens the filter to all branches. The filter is part of
the list owner key, so changing it hides earlier results and cancels any
in-flight request; later loads remain explicit. The sidebar CI/CD group is
collapsed by default, loads the current branch's runs only after being
expanded (or refreshed), and opens the workspace center when a run is chosen.
It opens jobs only if the refreshed page still contains the selected run with
details and an attempt, and no operation is busy. Otherwise it stays on the list.
Native code validates the
branch name and encodes it into the read-only runs request.

On detached HEAD there is no branch to encode. With a supported remote the
toolbar launch can request all branches (`branch: null`) without showing the
branch checkbox; the sidebar declines to load without a current branch.

The jobs view is a read-only detail of one workflow run attempt. The run list
stays loaded while detail loads, fails or is cancelled. Detail belongs to the
active repository visit and the originating remote, run, attempt and head
commit; a reply for another owner, or one arriving after Back to runs, a new
visit or cancellation, is discarded. Native code resolves the repository from
the selected remote and rejects mismatched identifiers; no write or rerun is
possible from this view.

A completed job's explicit log action owns one checkout visit, remote, page,
run attempt and job row. Native re-reads the exact attempt and job page under
one credential snapshot before requesting its log. It accepts a single
documented HTTPS download location, sends no API credentials to that host,
and rechecks the credential and repository before publishing. The response is
a bounded inert preview: no terminal formatting, automatic links or stored
log downloads. Closing, changing pages or leaving the view retires the read.
Missing, denied and expired responses do not replace the independently
validated browser handoff.

Cancellation acknowledgement and read completion are separate. The read can
settle and a replacement can start before the original cancellation returns.
Only the operation that requested cancellation may publish a refusal or error,
or clear its cancelling indicator. A late acknowledgement for the prior read
must leave the replacement's warning and indicator untouched.

### Working-tree rename index actions

An unambiguous Git rename row retains both literal paths. Stage and Unstage
submit those paths together with their checkout context; native Git status
must still confirm the same pair on the requested side of the index before
the single index operation runs. A reviewed rename that now matches a copy,
an ambiguous pair or the wrong side is refused, not silently reduced to a
one-file operation. A missing exact source is likewise refused. Grouped
actions refuse sparse checkouts or a directory replacement that would expand
the index change beyond the two reviewed file paths.
The renderer waits for the returned status instead of predicting a half
rename. The operation does not move working files, and the review is not a
lock against independent Git processes.

An ordinary filesystem move may instead appear in porcelain as a deletion and
an untracked file (or directory). The Changes list pairs unique same-name
regular files only after checking the destination bytes against the original
index blob and mode. It expands a collapsed directory only if a match is
found. Matching is bounded and does not add intent-to-add entries. Git's raw
status remains authoritative for other operations. Stage and diff recheck
the pair; discard requests a native review of both paths. A submodule opened
directly uses its own index, not its parent's gitlink.

The rename diff also binds the exact source and destination to the selected
staged or unstaged side. Git compares the two paths in one bounded read; the
destination is not presented as an entirely new file. The diff is read-only:
the renderer sends the user to whole-rename indexing instead of offering hunk
or line actions that could split its two entries. Normal edits to the
destination on the other side of the index still use the ordinary file diff.

### Source-bound branch, sparse-checkout and worktree-removal reviews

Branch deletion/rebase and worktree removal requests capture the repository ID,
checkout path and return-focus target with their review data. Sparse checkout
uses one scoped request containing its action, selected paths and sparse-index
choice; the older scalar action view is derived from that request. Later edits
to a preferences draft cannot change the reviewed sparse payload or count.
These UI records are transient intent, not native mutation capabilities.

Removing a linked checkout **and its branch** first saves its branch commit
in Recovery History. If that save fails, neither is removed. Native then
rechecks the linked branch, commit, and observed change count before Git
removes the checkout. Git retains its own dirty-checkout guard unless the
user explicitly forces removal. If the checkout was removed but the branch
could not be removed, the result identifies the partial operation and
keeps the saved commit. Recovery here protects committed history, not
uncommitted files in a worktree that the user chose to force-remove.

A scope effect retires mismatched requests without restoring focus into another
checkout. Confirmation independently checks ID/path and request identity before
calling the service, including the pre-effect interval. Rendered request aliases
are passed to confirm/cancel and force-choice handlers, so an outgoing control
cannot consume or alter a replacement review. Loading/error dismissals preserve
those sparse/worktree leases too. Each review displays its captured checkout.

Branch and sparse reviews keep their identity while a native operation is in
flight. Native work disables confirmation and force inputs; closing a review
retires UI intent, not the operation. Late branch refusals cannot reopen a
canceled review or replace a newer one, and late sparse completion cannot reload
another checkout's draft or close its review. Worktree force choice is captured
before dismissal resets the control. Focus restoration is source-checked again
when its microtask runs and yields to a newer scoped review. Native service
operation receipts remain authoritative even after UI retirement.

Coverage: `repository-confirmation-scope.spec.ts` exercises repository switches,
same-ID path changes, valid native payloads, outgoing confirm/cancel/force
controls, captured sparse settings, busy cancellation and late completions.
The packaged keyboard suite additionally performs a real explicit deletion of
an owned branch, checks unrelated staged/untracked contents and index/config
bytes, and requires the native recovery receipt. Refusing every valid command
would therefore not satisfy the acceptance gate.

### Source-bound local branch renaming

The palette rename request captures its branch, repository ID/path and opener.
Repository/path changes retire it; confirmation independently checks scope and
rendered request identity before dispatch, including the pre-effect interval.
Outgoing confirm/cancel controls cannot consume a replacement request. Busy
confirmation cannot close the request or start another mutation. The dialog
shows the selected checkout, contains keyboard focus/shortcuts and restores its
opener only while that source still owns the UI.

Context-menu local rename also checks the rendered menu identity and captured
repository ID/path. Both entry points consume the service's actual mutation
outcome rather than a later global error signal. Successful operations retain
source-owned undo history even after a tab switch; only matching active-source
completion may update pinned/hidden/solo preferences. A changed pin is not
silently restored while the rename is in flight. These UI guards do not lock
Git against external reference edits or replace native branch semantics.

The palette rename form explicitly cancels browser-default Enter submission for
modifier chords, repeated keys and composition. Stopping propagation alone
isolates background shortcuts but does not cancel a browser's implicit form
submission. Plain Enter and explicit confirmation remain supported. Renderer
coverage checks both default cancellation and the valid submission path; native
acceptance records the delivered key flags, final default-prevented state,
focus/submit events and checkout footprint after each single chord. Event state
is read after dispatch completes, not from a capture-phase microtask that could
run before the form's bubbling listener.

Coverage: `branch-rename-scope.spec.ts`, `operation-history-lifecycle.spec.ts`,
reference and branch-panel journeys. Packaged setup-keyboard acceptance adds
explicit palette/context rename round trips with independent ref/index/config/
working-byte checks and a commit-attempt marker.

### Staged and unstaged line recaps

`WorkingTreeSummariesDirective` owns one optional native read for the visible
working-directory inspector. The two section components only render its
results. The staged recap compares the index with HEAD (or the empty tree
before the first commit); a pure rename contributes no changed lines. The
unstaged recap compares tracked working files with the index and counts
untracked text with the attribute-aware counter. Conflicted entries stay
in their separate section. Binary or uncounted files are disclosed, not
silently interpreted as no changes. The compact counters in each header have
one accessible name that identifies the stage, counts, and any exclusions
or partial result.

An unchanged-status recount keeps the last measured counts visible and
marked as updating. It does not borrow counts across visits, checkout
paths, or changed status snapshots. A failed recount reports missing
counts, and both sections still share one in-flight read.
An unavailable section can request a read-only Retry using its painted
state and checkout scope. It keeps the other section's measured totals for
the same snapshot if the retry cannot measure them again. The initiating
section's heading takes keyboard focus when its Retry control is removed;
an obsolete painted control cannot start a new count or move focus.

The installed `first-status` release check holds the initial complete
file scan while history is usable. It requires a loading state instead of
false zeroes, then checks both real recaps and an unchanged Git footprint.

With early status explicitly enabled in its owned process, the packaged
`first-status-visits` matrix holds original Tauri replies across workspace
leave/return and tab close/reopen. Same-HEAD branch switches and same-branch
HEAD advances count as distinct scopes. Neither a retired success nor a
retired error may publish after the visit is replaced. The new visit obtains
its own authoritative complete status; the ordinary rollout default stays off.

Both sides share a status scan capped at 4 MiB of stdout. A truncated
scan is not used as a path list: the staged side falls back to the
index diff, and the unstaged side verifies unmerged paths separately
before scanning tracked and untracked changes. A failed status scan
fails the read. Each summary counts at most 2,000 entries with 4 MiB
of numstat output per side. The 16 MiB direct-read budget is
charged against the opened untracked files, not their earlier status snapshot;
files too large to count are disclosed as partial. Direct readers refuse
symlink substitutions rather than opening their targets. The recap gives
its Git subprocesses a shared three-second deadline and checks it between
local file probes. A timed-out
side is unavailable without discarding a count that already finished;
size-limited numstat totals are labeled partial.
When the unstaged recap contains only untracked entries, it skips the
tracked-file diff and counts those paths under the same attribute policy.
The unstaged diff disables automatic index refresh: a working file can
return to its indexed contents between status and numstat, and disabling
optional locks alone does not prevent Git from updating cached file stats.
External diff and text conversion are disabled and untracked symlink targets
are not opened. The same thread-scoped fetch-free policy used for file
preview and incoming-link reads covers the status and both diffs. It
overrides inherited transport permissions for these reads without a
configuration preflight or any persistent Git change. If local blobs are
unavailable for one diff, that side is unavailable without hiding a valid
count from the other.

Status bursts coalesce to one in-flight read and one latest desired checkout.
Only the same checkout visit, repository ID/path and status object may accept a response,
and the inspector must still be visible and Git idle. A clean section shows
zero; two clean sections or a hidden inspector skip the native read.
Filtering, collapse, and list/tree presentation do not redefine the totals.

A comparison against the working directory uses the same 16 MiB untracked
line-count budget. Exceeding that budget does not remove paths from the
comparison or disable their individual diffs. The native result marks the
aggregate line counts partial, and a file without a count is not labeled
binary solely because its numbers are unavailable.

The commit and working-directory comparison commands, including
individual file diffs, run on the native blocking worker pool. They
retain the repository's existing operation lock and read policy.
Moving them off the UI lane does not change which checkout or inputs a
request owns, or authorize a write while the comparison completes.
Stash details and stash file previews use the same worker and operation
lock; previewing saved changes does not apply them or replace the
current worktree's contents.
In the renderer, once a comparison opens a file, that file request owns
the loading indicator. A completed or failed auto-opened file cannot
clear the indicator for a later selection.

Coverage: `unstaged-summary.spec.ts`, real Git tests for both summaries,
and the packaged `native_unstaged_summary_scenarios.py` fixture. Packaged
qualification is a separate gate; source coverage is not evidence that
the fixture ran.

### Stage All and Commit

The shortcut treats staging and committing as separate steps. A failed or
uncertain staging response must not commit changes that were already staged.
The commit step requires the successful staging status to be applied to the
same checkout, with the same workspace, HEAD, draft, and commit options still
current. A changed context keeps the draft and requires a fresh explicit
commit. These checks do not lock out an independent Git process.

Bulk Stage All and Unstage All are unavailable while the index has unresolved
entries. Native code checks the current index before either write so a stale
renderer status cannot silently turn conflicted files into ordinary staged
files or erase their conflict stages. Individual file actions and the reviewed
merge editor remain separate. The native check is a preflight, not an index
transaction across independent Git processes.

### Canceling an ordinary commit

Linux exposes Cancel only when the native host advertises it and the
submission is an ordinary commit. Amend, fixup and sequencer commits keep
their existing path. The native operation owns an ID and the repository
mutation lock; cancellation targets its Git process group, gives Git a
bounded chance to clean up its own locks, and never skips hooks. Once Git
stops, recheck the original symbolic ref, HEAD and index lock outside the
canceled scope. If the result cannot be verified or HEAD changed, report
that the commit state needs review, not that retry is safe. A post-commit
hook can still be running after publication. The app preserves the draft
on cancellation or failure, refreshes repository state, and never resubmits
it automatically.

### Working-file editor index review

A file editor revision captures the target's index entry independently of
the saved disk bytes. Saving to disk alone does not stage or adopt an
external index update as a new review. Before staging, native Git prepares
a private index under the real index lock, starting from the latest
unrelated staging. The target entry must still match the review, and the
saved file's bytes and identity must still match after the private Git add.
Only then may the prepared index be published; a refusal leaves the real
index unchanged. An external program writing directly past Git's lock is
not serialized by this protocol.

Save and Stage can save to disk and still refuse staging. Preserve that
distinction and require a reload when the selected index entry changed or
publication is uncertain. A deliberate reload creates a fresh review;
a successful stage updates the current review to its new entry.

### Commit draft ownership

Commit completion consumes only the submitted draft. Both the live form and
saved per-tab drafts retain edits made after submission, even when the user
types the same text again. A tab switch can save a new draft for the original
checkout without letting the old completion erase it. Repository navigation
saves the visible draft again at handoff, so edits made during a pending
native open stay with their original checkout. A same-checkout transition
keeps the live form, and explicit tab closure does not re-save the closed
tab's draft. An optional push uses
the original consent only while the same tab, checkout, and branch remain
active; otherwise the user must review and push explicitly.

Draft text is stored on the device under a stable workspace ID and native
checkout path. After restart the renderer hydrates only the summary, body,
and added co-authors; command options, including amend, hooks, and push,
remain in-session state and must be reviewed again. An automatic commit
template is not a storage edit. Closing a tab or deleting a workspace
removes its draft; committing consumes only the submitted draft, not edits
made after dispatch. Restoration does not stage, commit, push, or write
checkout configuration.

### Detached checkout review

Current checkout labels use the native status branch and HEAD OID, not the
presence or current marker of a branch-list row. A missing or older metadata
row may withhold tracking details but cannot display a false detached HEAD,
attach a real detached HEAD to the old branch, or navigate to an old tip.

Status and worktree registration are sampled separately. If the collected
branch or HEAD samples disagree, native code rereads the snapshot once. If
they still disagree, it asks the user to refresh instead of publishing mixed
checkout state. This check does not lock the repository or replay writes.
The installed `checkout-snapshot` scenario switches branches at the same
commit during a native read to exercise the retry.

**Checkout this commit** reviews the destination commit, repository path,
and current checkout before dispatch. The user must explicitly choose
**Check out detached HEAD**; Cancel is the initial focus. A changed checkout
visit, branch, or HEAD invalidates the review, including a move to a different
branch at the same commit. Native code rechecks the reviewed HEAD and
symbolic branch before asking Git to switch without force. This preflight
does not lock out independent Git processes. Git retains responsibility for
refusing conflicting index or working-tree changes. Tags still navigate to
their commit without checking it out.
Installed `detached-checkout` covers cancellation, a stale branch at the
same commit, and an explicit checkout with non-overlapping staged and
working changes. Branch and tag refs must remain unchanged, including
when they share a name.

### Local branch merge and ignored files

Local merge, squash and fast-forward request that Git preserve ignored files,
and do not recurse into submodule working trees. Ordinary merge and squash
also compare Git's prospective tree with the ignored checkout paths before
starting: on some Git versions a divergent merge can overwrite ignored files
despite the merge flag. The check includes rename destinations and paths that
would replace a file with a directory or the reverse. It never updates the
index or worktree but may write immutable objects to the local object store.
If the detailed ignored-file list exceeds its limit, summarized directories
can establish that an incoming change is outside the ignored paths. A
possible overlap in a summarized checkout is still refused.
If custom merge behavior, a promisor remote, or incomplete output prevents
verification, the app refuses the operation when ignored files are present.
Only the receiving branch's default merge flags apply. Standard fast-forward,
commit, and statistics toggles remain usable because they do not widen the
paths the merge may write; unknown options on the receiver are still refused.
Merge and Fast-forward explicitly disable squash, and Squash explicitly
enables it. A saved branch option cannot substitute one mode for another.

The native command runs on a background worker using the existing repository
mutation lock. It rechecks the reviewed receiver after the preflight and still
integrates the exact reviewed source commit. These checks do not lock external
Git clients or file edits between the preflight and Git startup. Local
Rebase and interactive Rebase with an explicit or known base separately
check the initial checkout against ignored paths, including a source-branch
checkout if needed. This check does not predict paths created during replay,
or cover whole-history replay without a destination. Pull's separate guard
applies only to the fast-forward path.
Abort Rebase inspects the original tree recorded by the active rebase, not
the mutable `ORIG_HEAD`, and checks the native autostash against that tree.
If either restore could replace an ignored local file,
the app leaves both the checkout and operation in progress. Move the
obstructing file and retry Abort. Native status recognizes the apply backend's
rebase marker separately from `git am`; apply-based rebases get the normal
Continue, Skip, and Abort controls without interactive Edit or Split controls.
Skip checks its initial reset to the current commit against the current index,
including paths that became ignored and untracked during conflict resolution.
Merge Abort, including the branch workflow's Abort, checks the receiving
tree and additions from a native autostash before resetting. A refusal
keeps the native operation active; a branch workflow still consumes its
command revision as before. These checks do not predict subsequent rebase
replay or where Git could apply a rebase autostash on a different base
after Continue or Skip.
Standalone mail-patch Skip and Abort also check the reset against the
current index. Skip checks HEAD; Abort checks Git's effective `ORIG_HEAD`,
not the separate metadata used by Rebase Abort. Refusals keep the series
paused. The check does not predict subsequent patches after Skip.
Mail-patch submission preparation is separate from applying mail. Selecting
a base or count resolves to an ordered set of consecutive committed OIDs.
The renderer can retire the review on selection or checkout changes, even
while the save picker is open. The native request binds the exact regenerated
bytes, including version, cover letter, To/Cc and reply headers. Mailbox and
individual-message exports never replace a pre-existing destination or move
Git refs. Review and export run on a worker while retaining the repository
operation lock. Preview, clipboard, and local export do not send mail.
Unix delivery is a separate native prepare/confirm flow: offline review binds
the exact message bytes, envelope and transport to a short-lived token scoped
to the repository. Closing or editing the review retires its approval. Explicit
confirmation consumes the token before invoking the transport. SMTP credentials
belong to the active operation and are not staged with the messages. A failed,
cancelled or interrupted send may have been partly accepted and is never
retried automatically.
Kernel diagnostics require fresh explicit checkout trust for each action.
They use the reviewed patch messages rather than the mutable working diff,
skip the cover letter and do not apply any suggested recipients. The checkout
scripts run as the user; a timeout or output cap is not a security sandbox.
Bisect Reset checks the recorded start against the live local branch or
detached commit and leaves the session active on an ignored-file collision.
A Git-managed `--no-checkout` session requires no restore and keeps its
native reset behavior. Starting or advancing a bisect is separate.
The bisect start command takes modal keyboard ownership synchronously.
The feature slot moves from idle to loading on user intent. Only the same
request and checkout visit can reach ready. An import failure or stale load
shows a close action; closing returns to idle. Opening a new review explicitly
requests the code again, never the mutation. Angular owns the outlet's
component, element injector, bindings and option signals. Closing destroys
that view; disposing the workspace permanently retires the slot. Only the
module promise is shared. See `feature-activation.spec.ts`.

Starting a bisect binds both displayed commit IDs and the original checkout
visit, path and branch to the confirmation. A stale review cannot substitute
the latest HEAD for the displayed bad commit. Native start validates the
actual branch and HEAD again before Git can record its initial state.
Switching to candidates requires a clean working tree. An explicit
**Keep current checkout** choice passes Git's no-checkout option instead;
staged, unstaged and untracked work can stay in place. The banner names
the candidate independently of HEAD and can open its commit details.
An independent first-parent choice passes Git's own first-parent option:
merges are tested on the primary line, not as individual commits on
the merged branch.
Good, Bad, and Skip capture the displayed candidate and checkout visit,
whether invoked from the banner or palette. For Git's no-checkout mode,
the candidate is the exact `BISECT_HEAD` ref and is independent of HEAD.
The banner and palette use the native session's terms, including old/new
or custom terms from a session started outside the application.
Native validation compares the current candidate, checkout mode,
first-parent setting and terms before voting for an explicit OID. Invalid or ambiguous terms do not
authorize a native vote. A term cannot be a built-in bisect operation.
Ordinary terms work in both scripted Git 2.39 and later implementations.
An option-shaped custom term is only sent with the explicit separator
supported by newer Git, never where it could be interpreted as an option.
The scripted version refuses that special term without recording a vote.
An unavailable candidate disables votes but does not disable Reset.
When Git records a unique result, the banner shows that exact commit
instead of presenting another test candidate. Only View result and Reset
remain. If skipped revisions leave more than one possible first bad/new
commit, the banner offers those exact commits for inspection without
offering another vote. A bounded terminal log must match the current
bad/new or skipped references and the session's configured new term.
The reader accepts both older bare terms and the single-quoted terms
observed in Git 2.56; apostrophes that are part of a custom term remain
literal. Git's exit code 2 counts as a recorded
vote only when both the inconclusive result and the reviewed vote's ref
are verified. An unreadable or inconsistent result does not authorize
a new vote.
In switching mode, starting or voting checks ignored paths against a
bounded superset of the candidate trees before Git moves or records a
vote. The check includes possible merge bases and, when voting, the
original checkout that Git can restore. First-parent searches can use
a smaller candidate set when the known-good revisions are ancestors;
possible merge bases still need the conservative check. The app does
not replicate Git's candidate selection. Beyond the per-tree limit, Git can still prove
that none of the ignored top-level names ever appeared in the candidate
ancestry. This proof follows the eligible merge parents and includes Git links;
the original checkout is verified separately. A collision or exhausted
verification deadline or data bound leaves the current checkout and
bisect state unchanged. No-checkout mode does not need this tree scan.
Cherry-pick and Revert Skip check the current HEAD reset, while Abort
checks the native sequencer's original commit for a multi-commit replay.
Single-step and app-owned no-commit Abort check the current, original HEAD.
A refusal preserves the replay and staged state. This does not predict
later commits in the sequence after Skip.
Merge, squash, fast-forward, and rebase from the branch context menu carry a
separate review tied to that menu opening, the repository visit, and both
branch tips. Alongside fast-forward, the branch and single-commit tip menus
offer a separate reset review. It targets the captured commit, not a moving
branch name, and accepts a prepared reset token only for the reviewed
receiving ref and HEAD. Divergence does not trigger an automatic reset. Recovery refs
and synced capture metadata are published before Git executes the reviewed
reset. If publication stops between the refs and metadata, the refs remain
protected, the capture is not offered, and the checkout has not been reset.
A complete capture can restore the original tip and tracked contents on a
new branch after restart; a dirty checkout refuses that restore. The native
`hard-reset-recovery` suite drives these boundaries with owned fixtures.
The commit menu exposes fast-forward only for one selected
commit that is a different local branch’s tip. Its review is the same as
the branch menu’s. Their labels retain the selected receiver instead of mutating
with a refresh. The renderer refuses a changed checkout or tip before
dispatch; native checks the same identities against Git. A detached or
unborn checkout does not offer these direct integrations. The rebase
confirmation retains the same review rather than resampling the current
checkout, and native replay does not update sibling branch refs even if
Git's `rebase.updateRefs` is enabled.

### Commit rewrite review ownership

The inline author/message editor reviews a target OID against the active
checkout visit, branch and HEAD. The target must remain the sole selected
commit, including at dispatch. Before dispatch, a changed checkout or tip
invalidates the draft rather than authorizing a rewrite against the newer
history. Native rewrite commands check both the reviewed branch (or detached
HEAD) and its expected tip. Ancestor edits recheck after building replacement
objects and only then ask Git to compare-and-swap the original ref. The
checkout recheck occurs before Git's ref transaction; it is not an atomic
lock on HEAD across independent Git processes. The native rewrite and
its snapshot refresh hold the repository operation lock on a worker.
That keeps independent native commands responsive without admitting
competing mutations of the same checkout. A successful rewrite
reconciles the repository through the service, but only the same active
editor may navigate to the replacement commit. Leaving the editor does not
undo or discard an already-dispatched mutation.

Renderer coverage: `commit-edit.spec.ts` exercises stale tips, same-tip
branch changes, away-and-back visits, and selection during an in-flight save.
The installed `commit-rewrite` suite verifies both native stale-branch
refusals and an editor rewrite against independent ref, tree, index and
worktree checks.

Only the editor's presentation loads on demand. The shell still owns the
draft and the native rewrite review. Each form is keyed to that review so
outputs from a retired form cannot target its replacement. A cancel control
remains available during loading or on error; a late form only takes focus
if the user has not moved it elsewhere.

### Saved checkout status

Workspace overview can inspect saved checkout roots without registering a
native repository session, opening a tab, or starting a watcher. It checks
one path at a time and records failures separately. Read-only checks cannot
follow a saved path into a different canonical root; locate reviews are
separate and explicit. Native reads disable optional index writes, implicit
promisor downloads and configured fsmonitor hooks. Untracked directories
may count as one porcelain entry. Tracking counts refer only to local refs.

The scan belongs to the workspace dialog instance. Stop retires the current
result and prevents new reads; closing or changing workspace requests
cancellation and cannot publish a late result in the next workspace.

### Revision comparison entry

History search and the dedicated comparison command share a comparison form.
The opening request belongs to one checkout visit, even while its renderer
code is loading. Closing the dialog or changing the visit retires pending
comparison results. Starting from a commit supplies its exact object ID;
typed refs and the branch/tag lists are resolved by native Git at submission.
Native comparison uses one frozen pair for both merge-base selection and the
resulting file diff. The inspector shows the requested revisions and the
object IDs actually compared. Neither entry point checks out a revision.

Saving a comparison patch belongs to the displayed committed comparison and
its checkout visit. If either changes while the destination chooser is open,
that chooser cannot authorize a write. After dispatch, the native operation
uses only the resolved IDs, not the names, file filter or selected diff.
It verifies the full patch by applying it to a private index seeded with the
base tree and checking the resulting target tree ID. Only then may it create
a new destination file outside the checkout and Git metadata. WIP is not an
eligible comparison export; it has its own tracked-patch workflow.

Commit, stash and comparison bodies share an on-demand revision inspector.
The shell still owns the sticky title and close action, selection, file
viewport, checkout scope and pending Git reviews. A slow renderer load
displays the latest selection rather than restoring an old one, and
returning to the working directory leaves the draft and focus with its
owner. A failed inspector can be closed or left for the working directory.
The reference strip and commit editor retain their own loading lifecycles.

Reference navigation uses the graph and scrolls to the commit when its row
is loaded. Otherwise it reads the exact local object and opens its inspector
without paging the graph or clearing filters. A late read cannot replace a
newer selection or a different checkout visit. Palette tags are distinguished
by full reference name, including aliases that share a target; activation
checks that the named tag still points to the captured object.

### Deferred toolbar menu ownership

The primary toolbar buttons and their split toggles are always available.
All seven split menus share one deferred presentation component; it cannot
run Git directly. The active overlay owns the menu, opener and checkout visit.
Changing the visit retires the overlay, and action dispatch rechecks the
current menu view before using its data. The loading and error states can
be dismissed using the same keyboard path as the loaded menu. When content
arrives, it can focus the first enabled action only if focus still belongs
to that menu or its opener. If no action is enabled, focus stays on the
opener. Native review and confirmation ownership do not move into the menu.

### Toolbar and compact branch search

Both branch pickers search the same catalog of local branches and grouped
remote-tracking branches. Exact names and qualified refs are resolved before
the display cap is applied. For a specific remote-only peer, the row and its
action identify the same remote. A short remote name with an existing local
counterpart keeps the local checkout action; a qualified remote ref explicitly
selects the fetch-and-checkout action. A missing qualified ref cannot become
a new branch draft. In the toolbar search field, Enter can use a single
match, but does not guess between multiple choices. A checkout visit owns
the toolbar picker: results and focus from a retired visit cannot act on the
next repository. The existing native checkout and occupied-worktree reviews
remain authoritative.

**Find previous local branch…** opens a scoped palette visit and reads Git's
previous-checkout entry for the selected worktree. The lookup presents only
an existing local heads ref; detached checkout IDs, missing heads and
tag-only matches are not substitutes. There is no checkout while the
lookup is pending or lacks a result. Selecting the displayed branch uses
ordinary checkout or the existing occupied-worktree review. Editing the
search retires the lookup; leaving the palette or changing its checkout
cannot reuse a late result or dispatch an outdated choice.

### Workspace clone queue

Bulk clone takes up to 20 sources and one chosen parent folder. Reviewing the
source-to-folder mapping and each row's branch, depth, and blob filter does
not start Git. Confirmation snapshots the values in that review and dispatches
them serially through the standard native clone and authentication path. Each
unmodified row uses the remote's default branch, full history, and no filter.
No row initializes submodules. Native clone enforces destination vacancy and
uses the regular Git transport for shallow and filtered local paths. An
ordinary failure belongs to its own row and does not abandon later rows. If
the server rejects the filter, that row reports the failure and is not
retried as an unfiltered clone; any native partial destination is preserved.

Successful clones are added without switching an existing active tab. Stop
leaves the current clone running and prevents dispatch of further rows.
Cancelling the current native operation ends the queue too. If unrelated
foreground work takes Git between rows, remaining rows stay **not started**.
The queue does not resume on idle or roll back completed clones. Leaving the
overview retires the plan; if a committed clone returns after retirement, the
existing repository-creation recovery saves its location in the originating
workspace rather than opening a tab in the unowned view. No queue or retry
intent survives restart.

**Share clone recipe** snapshots the open workspace rows and offers only
shareable fetch URLs. Copy rechecks the selected repository and URL against
the latest visible state before writing the clipboard. The version 1 JSON
recipe carries only a format marker, version, and source/folder pairs. It
does not carry local checkout paths, push destinations, workspace names,
authentication state, or per-row clone options. The import rejects unsupported
fields, nonportable URLs, and invalid or colliding folder names as a whole. Pasting or reviewing
a recipe never starts Git; the recipient chooses a parent and explicitly
confirms using the same clone queue as a plain list.

### Deferred task-dialog shell

Nine on-demand task dialogs share an eager loading/error shell. It offers
only dismissal: Tab stays on that control, Escape dismisses the owning
request, and keyboard chords cannot reach the application's Git shortcuts.
The shell preserves each dialog's layer, status/alert announcement, and
opener. Request-backed shells cannot dismiss a replacement request, and
completed module loading cannot reopen an already closed request. The actual
task and its Git authority stay in the deferred component. Reopening after a
chunk error does not reload it in the
same renderer; the fallback tells the user to restart.

For merge preview, the deferred fallback checks focus ownership before
returning focus. The loaded dialog schedules focus return without that check.
If focus moves before the callback, it could displace the newer target; this
is a source-level risk, not a reproduced accessibility failure. A shared guard
should preserve intervening focus as well as the ordinary compact fallback.

### Shared deferred fetch and worktree review ownership

Fetch options and linked-worktree move/repair capture the checkout ID/path and
request identity. Their deferred children consult synchronous root ownership,
not only possibly stale child inputs. Scope changes retire the review; outgoing
confirm/cancel/field events cannot act on its replacement. Keyed form views
prevent obsolete ngModel state from surviving a request reset. Busy native work
freezes the submitted payload; successful native outcomes govern dismissal.
Fetch also belongs to the originating workspace visit, so showing the same
checkout in a new workspace does not inherit its review. A selected remote
branch opens a fixed fetch-only review. A changed fetch URL in the current
snapshot disables confirmation rather than retargeting the action.

Directory selection has a separate generation and source predicate. Replacing a
request releases its presentation-level choosing state, without letting an old
picker result, error or finally block affect a newer picker. Suppressing retired
picker feedback does not discard any native Git mutation receipt.

The shared deferred loader captures all four request pointers (reference, fetch,
worktree and stash). Its escape/keyboard handlers require that exact lease and
source. Closing a loaded review captures the post-close lease for focus return:
any newer review, including an open/close ABA cycle, retires the old focus intent.
Native operations remain independent of these transient presentation leases.

Coverage: `deferred-action-scope.spec.ts`, fetch options/result lifecycle,
worktree move/repair, reference/stash scope and deferred-background journeys.
Packaged `native_deferred_review_scenarios.py` checks actual fetch/prune/deepen/
complete and dirty linked-worktree move/repair against independent Git oracles. The
`stale-worktree-reviews` suite additionally adjudicates a newly occupied
move destination, a lock acquired during a removal review, and a repair
whose old registration path becomes occupied again. The refusals preserve
both checkouts and their registration links.
Picker interleavings are renderer coverage, not physical directory-picker or
cross-platform acceptance.

### Inline stash keyboard intent and draft consumption

The WIP stash-message editor passes its rendered checkout ID/path with Enter.
Only a non-repeated, non-composing, unmodified Enter may start a stash; other
keys remain editing input rather than background application shortcuts. A stale
rendered editor cannot dispatch against a newly selected checkout. Modifier-key
controls were already safe under the previous filtered Enter binding and remain
negative controls, not evidence of a newly fixed modifier-key regression.

Immediate stash completion consumes only the captured source and draft revision,
using its actual mutation outcome. Typing a new message, including editing away
and back to identical text, retires the earlier consumption intent. A newer draft
or a refused/cancelled operation cannot be erased merely because the global
error was cleared. This does not add persistent per-repository stash drafts or a
new native lifecycle; Git and the existing operation receipts remain authoritative.

Coverage: `inline-stash-keyboard.spec.ts` checks composition/repeat flags, source
changes, newer/same-text drafts, refusal inspection and a valid plain Enter.
Packaged acceptance separately checks real modifier-key isolation and a single
plain-Enter stash with exact index/worktree/untracked objects and unchanged HEAD.
Synthetic composing-event tests do not qualify a physical IME on every platform.

### Source-bound advanced stash reviews and form lifetimes

Advanced stash save, index-restoring apply, selected-file apply, branch-from-stash
and stash-before-switch requests retain checkout ID/path and their original
immutable stash/head/target metadata. Root ownership is consulted synchronously
by the deferred child, including the interval before Angular updates its inputs.
Scope changes retire the review without focusing another checkout. Captured
confirm/cancel, draft-change and shared loading/error escapes cannot consume a
replacement stash review. Native work freezes its option controls and payload;
its actual mutation result, not a subsequently cleared global error, determines
successful dismissal. Retiring UI intent does not cancel or lose native receipts.

The command palette opens the same reviews for saving with options, applying
a selected stash with optional staged-state restoration, and creating a branch
from a selected stash. Palette results carry the checkout visit and, when
applicable, the stash reference and object ID. If that visit or reference
changes before activation, the result cannot open a review for the new target.
Opening a review does not mutate Git; confirmation remains separate.

Selected stash paths are limited to entries eligible for the current mode.
Changing mode or untracked-file preference drops paths that no longer match;
dispatch also intersects with the latest visible status. The native command
rechecks every explicit path before stashing, rather than saving only the
eligible subset of an outdated selection.

Selected Apply, Pop and staged-state Apply check the immutable stash's saved
untracked tree against the current untracked paths, including ignored files.
An obstruction refuses before Git applies tracked changes or changes the
index. The stash remains selected and the user can move the local file
and retry. Ignored files at the literal destinations of the tracked stash
deltas are also guarded, including changes in the saved index. This does
not predict relocated paths on arbitrary divergent merges or turn later
native conflicts and external worktree changes into a rollback guarantee.

Each stash and tag/reference request also owns its form-control instances. Their
loaded components key the rendered view by request identity. Ignoring an obsolete
`ngModelChange` event protects signal state but is not sufficient to reset the
DOM: an unchanged model reset value can leave the old control's internal value
visible. Replacing the keyed view prevents that stale text from carrying into a
new review while preserving normal edits throughout one request's lifetime.

Coverage: `stash-review-scope.spec.ts`, stash option/file/action/delete/preview
journeys, and the outgoing-field regression in `reference-action-scope.spec.ts`.
Packaged stash review acceptance verifies real save/index restore/file apply/
branch/switch through their UI against independent index trees, exact saved Git
objects and working bytes. Fixture-only resets separate restoration cases; they
are not automatic application repair or write retries.

### Source-bound tag and remote-reference actions

Tag push/deletion/rename and remote-branch deletion/rename capture the original
checkout ID/path, exact reference and return-focus target. The root retires
mismatched reviews and independently owns their identity. The deferred child
checks a synchronous root ownership predicate as well as its input: parent
request replacement can precede Angular's input update. Rendered action, close,
field-change, preview and cancel-operation handlers cannot consume a replacement
review during that interval. Deferred loading/failure escapes retain the same
reference request identity.

Remote-tag read results require the same request, source, destination and read
generation. Dispatch consumes the checked remote tag object; the captured value
goes to Git's lease, but a failed or cancelled attempt cannot be submitted
again without checking the remote tag. Successful mutation outcomes, not the
later global error signal, control dismissal. Remote-rename presentation events retain their request and
are emitted/applied only while it still owns that source; native mutation and
activity receipts are not discarded by retiring a dialog. Focus restoration is
source-checked and cannot steal focus from a replacement reference review.
Ordinary Enter may confirm a valid rename; modifier Enter and background palette
shortcuts do not silently submit it or reach the staged commit draft.

Coverage: `reference-action-scope.spec.ts` exercises all six actions, same-ID path
replacement, outgoing controls, held completion/read results and shortcut
isolation. `native_reference_review_scenarios.py` exercises actual annotated-tag
push/rename/delete and remote-branch rename/delete through the packaged UI using
only an owned local bare remote. Independent Git checks preserve the annotated
object, unrelated local heads, dirty files/index/config and the staged draft.

### Application shortcut preferences

The shortcut reference and dispatch use the effective app binding. A recorded
chord is a draft until an explicit save. The settings editor validates the
entire override map before publishing it; an unreadable or conflicting
saved map leaves defaults active. Successful saves replace all aliases of the
edited action and rebuild the context indexes once. Restoring defaults removes
the overrides, not the registered bindings.

Custom bindings are application-only. Workspace-wide bindings overlap with
Changes and Diff; those two custom contexts are mutually exclusive. Custom
terminal bindings require focus in the terminal. The dialog and focus-navigation
bindings that make the reference reachable remain fixed. Existing modal precedence,
IME/AltGr protection, text editing, and Git review gates still apply; saving a
shortcut does not grant permission to dispatch its operation. The recorder does
not attempt to intercept or discover shortcuts owned by the operating system.

### Optional Git LFS checkout diagnostics

An automatic snapshot first detects local LFS configuration, then gives the
external executable check and structured checkout count one shared two-second
budget. If the version check completes but listing does not, LFS actions stay
available and the counts stay unknown. An unresponsive executable is not reported as
available. These checks do not fetch; explicit LFS transfers have their own
operation lifecycle and do not inherit the snapshot deadline.

### Source-bound publish, force-push and LFS cleanup reviews

Publishing, force-push and LFS cleanup capture repository ID/path and their own
return-focus target. Confirmation checks source scope, rendered request identity
and busy state before dispatch. Publish remote selection and the handoff to the
remote editor use the same guard. Force-push keeps the existing pinned local
and remote object IDs and native force-with-lease authority unchanged.
The toolbar may open a fresh force-push review after a status redraw only
when the same menu opening still owns the same upstream name and branch.
A replaced menu or changed destination cannot open a review from its old
button. Activation alone does not dispatch a push.

An ambiguous transport failure from a scoped branch push is not a rejection
or a success. Native optionally reads the exact branch ref at the single
configured push endpoint, not the fetch URL or a local tracking ref. It
requires the captured destination configuration to match, refuses an extra URL
rewrite, and performs a bounded read without app authentication prompts.
Missing or ambiguous destinations stay unknown. Even when the ref points to
the reviewed commit, the feedback states the observation rather than claiming
that this invocation was acknowledged. No read-back can replay the write.

Push to a selected branch, Publish Branch and Force Push with Lease send only
the requested branch ref. They do not inherit automatic annotated-tag push or
recursive submodule push configuration. Publish uses the full local and remote
branch names, even when a tag has the same name, and Git sets the upstream only
as part of its successful push. Configured mirror mode still refuses an explicit
branch refspec; the operation never falls back to a mirror push. These overrides
apply per invocation; unscoped native Push and stored Git configuration are
unchanged, apart from Publish's explicit upstream update.

Each LFS preview belongs to one review instance: an older success, failure or
loading completion cannot overwrite or close a replacement. Preview arrival
does not steal focus from a control already inside the dialog. Exact cleanup
uses the captured repository and reviewed preview; native receipts survive UI
retirement. Shared confirmation loading/error controls capture all their request
leases, and a retired loader stops intercepting ambient keyboard events.

Coverage: `remote-cleanup-review-scope.spec.ts` checks source/path changes,
outgoing controls, positive IPC payloads, remote-editor handoff and overlapping
preview completion. The packaged `remote-reviews` suite publishes to an owned
local bare repository, proves a stale lease refuses a concurrent remote update,
then proves a fresh review succeeds. It also removes a real aged unreferenced
LFS cache object while checking unrelated refs, staged/untracked data and index.
These UI scopes are not remote endpoint capabilities or a new native journal.

Force-push additionally obtains a native `PushDestinationReview` before enabling
confirmation. The native owner fingerprints complete effective Git configuration
and Git-expanded push URLs, bound to source path and remote name; it returns
only an opaque digest and credential/query-redacted destination labels. It reads
all push URLs, including the multiple fetch-URL fallback, not merely the first
URL shown in the ordinary repository summary. Incomplete, control-containing or
oversized metadata is refused rather than silently truncated (256 KiB per read,
128 destinations). The request identity/path guard also owns this async preview:
retired results cannot reopen a review or populate another source's destination.

Labels preserve Git's SCP/IPv6 address syntax, literal local paths and URI case,
escapes and path segments instead of normalizing them through a general URI
serializer. URI userinfo, query and fragment details are omitted for privacy;
custom helper addresses use a generic label. These labels are presentation,
never replacement transport URLs.

Native confirmation rechecks that configuration evidence before starting the
push, alongside the existing local/remote commit leases. Normal Git transport,
hooks and credential policy remain in charge; no endpoint is substituted and no
configuration is rewritten to force a match. This is optimistic launch preflight,
not an immutable endpoint capability or a lock against a concurrent external
configuration/DNS change after validation. Any effective Git configuration
change conservatively requires a new review, even if unrelated to the remote.
Multiple destinations remain supported; Git can update earlier destinations
before a later failure, so the review warns to inspect results before retrying.
The destination list participates in the modal keyboard cycle.

Core regressions prove stale explicit push URLs, `insteadOf`/`pushInsteadOf`
rewrites and added destinations refuse without writing either owned bare remote;
fresh single/multiple-destination reviews still push. A red regression against
the old implementation wrote the rebound bare remote despite the pinned commit
lease. Renderer coverage exercises native review payloads, pending/refused
inspection, retired previews and keyboard access. Packaged qualification must
also exercise refusal after an actual local URL rebind and a fresh successful
review; renderer IPC interception alone is not proof of native refusal.

### Confirmation keyboard ownership

Force-push, worktree removal, sparse checkout, branch publishing, workspace
deletion, LFS pruning, file actions, branch actions, stored-reference deletion,
bisect startup and history reviews suppress ambient document shortcuts while
their own independent request is present, including the pre-render focus gap.
This is a derived keyboard guard, not a shared review state, native authority or
new lifecycle store. Plain Enter can activate a focused explicit confirmation;
modified Enter cannot submit or activate it implicitly. Existing text editing,
Tab and Escape handling remain local. Bisect startup uses the common modal Tab
trap. A retired history review stops intercepting keys before its DOM disappears.

Checkpoint and original-reference deletion also bind the selected ref and
commit to the repository path and active visit. Both the menu and the
confirmation check ownership before dispatch. Confirm and Cancel retain the
rendered request: an outgoing button cannot delete or dismiss a replacement
review. Late completion restores focus or clears selection only while the
original repository visit still owns the response. Native continues to
compare the expected ref tip against Git when actually deleting it.

Coverage: `confirmation-keyboard.spec.ts` checks all eleven request families,
focus gaps, retired DOM, Tab/Escape and explicit Enter. The packaged
`setup-keyboard` suite additionally opens a real branch-deletion review and
checks that background commit/staging/palette shortcuts preserve the owned
checkout and commit draft, without reaching the local commit-hook marker.

### Deferred main-menu presentation

`MainMenuContentComponent` owns optional menu markup and its exclusive styles;
the root retains the open flag, service/action callbacks, outside dismissal,
keyboard navigation, opener and return focus. The root menu container remains
available while its content loads or fails, with a real keyboard-reachable
Cancel/Close action. No Git command is dispatched by loading menu code.

Content readiness transfers focus from the opener or retired loading control,
but not from a control outside the menu. Closing the menu removes the deferred
view, so late imports cannot resurrect it. Tab excludes outgoing controls before
resuming normal focus order; retired DOM stops intercepting menu navigation.
The content styles preserve the existing scroll area and compact-height rules.

Coverage: `deferred-main-menu.spec.ts` holds/fails the actual module request and
checks escapes, late content, outside focus, Tab/Shift+Tab and retired DOM.
Workspace menu journeys exercise existing actions and compact/full-height
layout. Packaged smoke waits for the focused real Manage Repositories action,
not the loading escape, before measuring menu layout and testing Tab dismissal.

### Fetch toolbar review

The open toolbar menu and checkout visit own the review opener. A refreshed
remote status line can replace the presentation model without retiring that
visit. Opening Fetch Options in that interval does not fetch: it opens a
review for the live checkout, with a separate submit action. An old menu
visit or an active foreground Git operation still blocks the opener. Direct
menu actions that can run Git retain the stricter rendered-model guard.

Coverage: `fetch-options.spec.ts` delivers a click between a remote status
update and the next render and checks review focus, no fetch and focus return.
It also exercises a retired menu callback after reopening the same menu.

### Deferred graph action presentation

The graph action menu's optional template and exclusive form styles live in
`GraphActionMenuComponent`. The root retains the overlay request, source scope,
Git callbacks, menu DOM handle, keyboard navigation, outside-click dismissal and
return-focus target. The child receives a typed presentation view; it does not
own operations or replay commands.

Loading and failed imports expose a root-owned cancel/close action. Once actual
content renders, the root refits it against the viewport and statusbar rather
than retaining the smaller loading placeholder's dimensions. Keyboard focus
transfers from a removed loading action to an enabled action, without forcing
focus into pointer-opened menus. A replaced or retired request remains governed
by the root; resolving an old code import does not recreate the old request.
Refitting changes only the menu position, not the request identity: Escape
still dismisses the menu between measurement and repaint. If its opener was
a commit row, focus returns to the rendered row for that OID in the same
checkout visit, unless focus has already moved elsewhere.

Coverage: renderer `deferred-graph-actions.spec.ts`, existing
`context-menu-interactions.spec.ts` and `reference-actions.spec.ts`.

### Deferred graph settings

The root retains the popover shell, its close action, contextual anchor, focus
return and preference callbacks. The controls and their styles load only when
opened. Loading or a failed chunk leaves the same keyboard-accessible Close
and Escape behavior. A late load cannot reopen a dismissed popover or change
focus. When a live contextual popover grows after loading, the root refits it
against its original anchor rather than leaving the new controls off-screen.

Coverage: `deferred-graph-settings.spec.ts` holds or fails the settings
chunk and checks focus and context fitting; `graph-columns.spec.ts` checks
compact layout and visible controls under normal loading.

### Source-bound repository setup reviews

Worktree creation (new or existing branch), submodule addition, remote editing
and remote removal retain independent root-owned repository ID/path and request
object identities. Submission checks that owner synchronously before dispatch;
a scope effect alone cannot protect the interval before Angular runs it.
Changing the repository or changing its path retires only the mismatched review.

The worktree, submodule and remote editors share an on-demand presentation
component. The root retains the drafts, operations and return focus. Each view is
keyed by its rendered request and passes it to submit, browse, edit and dismissal
handlers. Replacing a request before Angular renders cannot let an old control
act on the new review. Loading and import failure keep a focused Cancel/Close
control without submitting or modifying Git state. The request is transient UI
intent, not a native capability or journal.

Creation completion checks the original request and source before opening a
worktree, and terminal handoff additionally requires the destination path to be
active. Late directory choices cannot overwrite a replacement review. Remote
rename preferences can follow a confirmed rename in the still-active source
without rewriting replacement editor fields. Native operation/activity ownership
and confirmed write receipts remain with the service; closing a review does not
cancel or replay its operation.

Editors and remote-removal confirmation display the captured checkout path.
Editable and destructive setup controls are disabled during native work, while
Cancel/Close remain available. Delayed initial focus checks the owning request
and offers a safe cancel target when inputs are disabled. Remote editing and
remote-removal confirmation have separate return-focus owners.

These setup review signals also own keyboard routing before their first render
or initial focus. Ambient commit, stage/unstage, undo/redo, fetch, navigation,
terminal and palette shortcuts cannot run behind the review. Modified Enter is
consumed so it cannot implicitly activate a focused button or submit the form;
plain Enter, native text editing, the local Tab cycle and Escape remain usable.
After dismissal the retired DOM does not retain this keyboard ownership.
Responsive inspector focus cannot supersede an active modal, even if the
viewport becomes narrow while that modal is open. Dismissing Create Worktree
restores its opener after layout renders. When a narrower layout hides the
references sidebar, its launcher receives focus instead.

Coverage: `repository-setup-scope.spec.ts` exercises pre-effect repository/path
changes, outgoing rendered controls, valid native payloads, closed reviews,
replacement drafts, late write receipts, independent focus, and directory
choices. Existing reference, worktree, workspace and accessibility journeys
remain part of the local targeted gate.
`setup-dialog-keyboard.spec.ts` additionally covers real control key presses,
pre-render focus gaps and events from outgoing controls after dismissal.
`deferred-overlay-styles.spec.ts` holds, fails and cancels the setup import,
and checks narrow layout and focus after the deferred CSS loads.
`working-directory-navigation.spec.ts` checks the normal inspector focus
handoff when the window narrows without an open modal. The
packaged `setup-keyboard` suite checks actual staged/untracked fixture data,
HEAD, refs, per-worktree index/config bytes and a commit-hook attempt marker;
it does not replace Git operations with renderer mocks.

### Source-bound tag and upstream editors

`pendingTagTarget` and `pendingBranchUpstream` remain independent root-owned
requests with captured repository ID and path. Deferred presentation components
read narrow views; they do not own Git writes or introduce a durable journal.
A scope effect retires mismatched requests, but submission independently checks
the owner before dispatch, including the interval before that effect runs.

Tag completion checks both request identity and source ownership before clearing
its fields, so a completed old write cannot dismiss a replacement draft.
Editable controls are disabled during a native operation. Cancel can retire the
review without replaying its command; the service still owns the original write
receipt. Once a request is retired, its still-mounted form ignores local
keyboard handling until Angular removes it, allowing the next global shortcut
to reach its owner instead of being swallowed by a closing editor. Missing editor chunks expose keyboard-contained loading/failure escapes
and never submit a command. Native signing failures retain the original draft
and require an explicit retry.

Coverage: renderer `reference-actions.spec.ts` includes cross-repository and
same-ID/path-change refusals, replacement drafts, normal payloads, signing
failure and late/failed editor imports.

### Occupied local-branch navigation

`AppComponent.checkoutWorktreeRequest` owns the transient source repository ID,
source path, requested branch, registered owner path and return-focus target.
Sidebar, graph, picker, palette and local-branch context actions share this
review. Current branches are no-ops; available branches still use native Git.
Shift+Enter on a local branch in the sidebar, graph, or inspector uses the
same review. It does not fire for repeating keys or rendered branch entries
that no longer belong to the live checkout; plain Enter remains a read-only
branch-tip jump.
Compound checkout-then-integrate and reviewed history mutations retain their
original checkout semantics; navigation must not silently continue those writes
in another repository.

The deferred review permits explicit navigation only after refreshing the
source and rechecking the exact owner path, branch and non-prunable status.
Changed ownership or failed inspection stays in review with an error; there is
no fallback checkout, force option, repair or automatic replay. The review and
its refresh belong to one visit to a checkout. Closing the review, changing
repositories or switching workspaces (even when both show the same checkout)
retires the request. A late read cannot navigate or reopen the old review.
Opening the owner saves the source commit draft. Before activating a tab,
the returned native snapshot must still show the reviewed path, branch
and shared worktree registration, and the source checkout visit must still
be active. Cancel retires the review during either the ownership refresh or
the open. An in-flight read may finish, but cannot publish its late metadata
or file counts, or activate a tab. The dialog does not claim to interrupt Git.
A late open can neither redirect to a different branch nor
navigate after an away-and-back tab switch. A mismatched destination leaves
the source tab active and shows the failure inside the review. Success reveals
the destination tab and gives it focus if the dialog still owned focus. Git's
registration paths are compared separately from the platform's canonical
path spelling. If occupancy changes before an ordinary native checkout, Git still decides
whether the switch is allowed. After a refusal, native code
classifies a fresh, bounded registration read without parsing Git's error text.
The same source checkout may then offer navigation if refresh confirms an owner;
it never retries the switch or opens the owner without confirmation. Unrelated
errors or failed ownership reads retain the ordinary Git error.
If the selected local branch disappears, native reports that fact rather than
creating a local branch from a same-named remote. Checkout uses Git's
no-overwrite guard for ignored files and leaves initialized nested checkouts
alone. The fast-forward in reviewed remote checkout also refuses an ignored
file collision; a completed fetch and local switch can precede that refusal.
Ordinary worktree snapshots use Git's NUL-delimited porcelain format so
embedded newlines and tabs in registered paths survive navigation unchanged.

Coverage: `repository-location.spec.ts`, renderer
`branch-checkout-worktree.spec.ts` (including a stale graph double-click,
late native reply, mismatched destination, and canonical alias), branch-panel
interaction tests, and the real-Git occupied-branch test preserving both
worktrees.

### Saved workspace repositories

Saved workspace paths are membership, not a mirror of the open tabs.
Restoration can be deferred, or fail when a folder is unavailable. Tab
activation, workspace switches and tab reorder keep unopened paths. An open
can replace a saved alias with the canonical checkout path; closing a tab
removes that checkout from the active workspace. Repository overview offers an
explicit retry and a workspace-only removal for each unopened path. Removal
revokes pending restoration for that exact path. A late native result cannot
add it back, and the same path saved in another workspace is unaffected.
The tab strip's keyboard close and reopen shortcuts return focus to the
resulting selected tab when the action originated on the strip. A late
reopen cannot take focus from a different owner. Focus work is scoped to the
resulting repository visit; switching away and back does not revive it.
Workspace-local reopen history restores the saved position without
discarding unavailable saved paths.
After an explicit open, the shell restores the new checkout's draft and
view only when the successful reply still identifies the active checkout.
Unrelated background errors do not decide whether to switch the draft.
The native first-frame snapshot deliberately reads HEAD without scanning files.
The working-directory inspector reports its status as unknown until the first
working-tree scan succeeds, and offers retry on failure. A tracked-only
metadata read cannot settle that first scan, nor replace an already known
working directory with a loading screen.
Bulk open uses the same shell action for each new checkout, in selection
order, keeping individual outcomes in the overview. Closing the overview
stops undispatched paths without undoing a native open already in flight.
Bulk close reviews the exact tabs, including selections hidden by a filter.
It refuses the complete request if any identity or path changes before
confirmation. The shell closes any selected active tab last, using the
existing close-and-discard-draft behavior without deleting repository files
or changing another workspace's saved paths. Closing all tabs keeps the
workspace available; dismissing the overview focuses the replacement workspace
switcher on the welcome screen.
Bulk fetch and pull advance one repository at a time. Stopping the queue
marks only undispatched repositories as not started and leaves the current
native operation to report its actual outcome. If the native operation itself
is cancelled, the batch also retires all remaining work. Ordinary Git
errors still leave other repositories eligible for their own attempt.

Coverage: `startup-failures.spec.ts`, `workspace-center.spec.ts`, and the
packaged `workspace-restore` suite.

### Transient overlays (F46)

`OverlayController<T>` owns a read-only `activeOverlay` signal, a discriminated
union with its payload and return-focus target. Its transitions are:

| Event | Before | After / effect |
|---|---|---|
| `open(overlay, returnFocus)` | Any | Replace the previous member of this scope atomically. |
| `toggle(overlay, returnFocus)` | Same kind | Closed, without focus restoration. |
| `toggle(overlay, returnFocus)` | Closed or different kind | Open the requested member. |
| `close(kind, restoreFocus)` | Different kind or closed | No change; an obsolete sibling close cannot dismiss the active member. |
| `close(kind, restoreFocus)` | Matching kind | Closed; optionally queue focus restoration. |
| `closeAll(restoreFocus)` | Any | Closed; optionally queue focus restoration. |
| Focus microtask | A newer transition happened, or opener disconnected/inert | Ignore; do not steal focus from a new owner. |

`AppComponent.toolbarOverlays` replaces the eight fetch/pull/push/branch/stash/
LFS/sparse-checkout/more-actions flags and the separate toolbar focus field.
Existing `*MenuOpen` names are read-only computed projections. The menu-render
callback checks its captured owner before focusing.

`AppComponent.actionOverlays` owns the nine graph/file/commit-file/stash/
repository-tab/remote-group/worktree/submodule/reference-pane payload variants.
Existing payload names are read-only computed projections. Context-specific
fitting, selection, dialog handoff and fallback-focus logic stay in the
component; those are not interchangeable with toolbar focus restoration.

These are **scoped**, not global, owners. Preferences, editor/file-tool dialogs,
confirmation/help nesting, palette, inspector, reference stacks, and persisted
disclosures remain independent. Existing nested merge-review/help behavior is
covered by `merge-rebase.spec.ts`; collapsing it into one global overlay would
destroy the underlying review. Not every remaining overlay has been converted.

**Keyboard shortcut reference.** `shortcut-bindings.ts` indexes app command
chords by normalized key and modifier mask. The reference derives displayed
chords and collision warnings from that registry. Separate physical-number
routing takes precedence for workspace switching (shifted digits vary by
layout). Overlapping entries in the same index do not dispatch. Control-local
behavior such as arrow navigation in menus and Tab focus remains with its
owner. With the reference open, Escape or the reference chord closes it and
other app shortcuts do not reach the workspace. Closing restores focus
only if the captured opener still owns it. Terminal tab chords are distinct
from repository tab chords; xterm lets the visible panel handle its registered
keys before sending input to the PTY.

Coverage: `shortcut-bindings.spec.ts`, `keyboard-shortcuts.spec.ts`,
`terminal-tab-navigation.spec.ts`, `terminal-lifecycle.spec.ts`, and the
native `setup-keyboard` suite.

Coverage: `overlay-controller.spec.ts` (unit), `state-machine-characterization.spec.ts`,
`context-menu-interactions.spec.ts`, `workspace-menu.spec.ts`, `merge-rebase.spec.ts`.

### Repository operation observations (N04)

Rust `RepositoryOperation` is an internally tagged enum: `merge`,
`rebase { editStopped, split }`, `cherryPick { noCommit }`,
`revert { noCommit }`, or `mailPatch`. `RepositoryStatus.operations` contains
normalized observations across independent operation families, not a single
global winner; the empty collection means idle.
`bisectInProgress` remains orthogonal. Native status construction derives the
deprecated legacy fields from this collection through one exhaustive match.

The field is nullable for older/preview snapshot producers. The frontend's
`repositoryOperationState` is the only compatibility adapter: it uses the
legacy fields only when the collection is absent. Otherwise an exhaustive
switch projects these observations for banner, palette, commit/rebase guards,
service commands and mail-patch tools. There is no independently mutable
frontend operation engine and no assumption that closing UI aborts Git.
Status reconciliation compares this projection, including marker-only updates.

Coverage: core `repository_operation_*` tests exercise filesystem markers,
legacy projection, concurrent observations and serialized camelCase fields;
`repository-operation.spec.ts` exercises every enum variant and compatibility;
renderer characterization exercises both typed and legacy producers.

The replay detector gives the application-owned no-commit journal precedence;
its persisted kind determines whether the typed operation is `cherryPick` or
`revert`. Older journals without a kind default to cherry-pick. The active
no-commit step's matching `CHERRY_PICK_HEAD` or `REVERT_HEAD` is owned by that
journal and is removed only after the corresponding step is resolved; an
unexpected marker is preserved and reported as stale state. Without an owned
journal, native marker precedence remains `CHERRY_PICK_HEAD`, then
`REVERT_HEAD`, then the sequencer. If both head markers exist, the typed
collection contains the detected cherry-pick, not both raw marker files. This
is **not lossless raw-marker forensics**, nor evidence that two marker files
are two valid Git operations. The focused
`repository_operation_replay_markers_keep_legacy_precedence` fixture pins this
compatibility limitation. Expanding forensic observations or adding controls
for ambiguous replay markers requires separate native semantics/review.

The packaged `replay-restart` suite confirms that a native multi-commit
cherry-pick's pending todo, message draft and conflict index stages survive
a restart. Continue consumes only the pending steps after the conflict is
resolved; Abort restores the receiving tip without modifying the source.
This is Git's durable message draft, not an app commit field kept in memory.

### Inbox async reads (F45)

`AsyncStateController<T>` owns `idle | loading(previous, error) | ready(value) |
error(previous, message)`, a retained value, and monotonic request tokens.
`begin` starts a request; `publish` accepts content without ending dependent
hydration; `resolve`/`fail` settle only the current token. `finish` cannot clear
a newer request or an error. `invalidate` retires outstanding work while
retaining accepted contents and errors; `reset` explicitly returns to idle.
Quiet requests retain the existing presentation until they settle.

`IncomingLinksController` uses this owner for inbox reads, acknowledgement and
overflow dismissal. Accepted inbox contents become visible before read-policy
hydration finishes. Acknowledgements remain quiet unless superseding an
already-visible loading state. Listener registration has its own generation;
initialization readiness, conservative pending protection, listener errors and
repository policy generations remain orthogonal. Late subscriptions are still
released, stale snapshots ignored, and failed/retired reads never empty the inbox.
Native acknowledgement/overflow commands emit an inbox event before returning.
Their confirmed outcome is independent of the refresh generation started by
that event. An acknowledgement removes only its exact ID from retained contents;
it cannot overwrite newer requests or clear a newer read error. A temporary
confirmed-ID receipt filters already-started snapshots until an accepted native
snapshot observes its absence. Stopping the controller suppresses UI publication,
not the confirmed acknowledgement result.

Overflow has no item/revision identity. A late overflow receipt updates only the
overflow field, and only if no newer snapshot has been accepted since dispatch.
Otherwise the newer observation wins. Pending protection stays conservative
while the newer refresh is pending/failed; a read retry is still required.
`AsyncStateController.updateValue` retains confirmed changes without completing
the current read, clearing its error, or advancing its request generation.
Rejection or a malformed command response is **unconfirmed**, not proof of no
mutation: native commands mutate before returning a fresh snapshot. The error
asks for a read refresh before deciding whether to retry; no dismissal is replayed
automatically. `acknowledge` returning false includes this unknown outcome.
Uncertainty has an orthogonal error/admission owner and mutation epoch, not the
read request token. Dismissal controls and controller entry points remain blocked
until an accepted read **started after the unknown outcome** reconciles the
inbox. A read already in flight cannot release the guard: it may have captured
pre-mutation contents even if its response arrives later. Such reads may still
publish newer contents without erasing uncertainty or releasing pending
protection. A later event can start the required read; otherwise the explicit
read retry does so. Deferred-read fixtures cover delayed/failed native events.
Closing and reopening the dialog does not remove this protection.
Injected post-mutation rejection/malformed-response tests verify retained
contents, conservative protection, and read-only reconciliation. They do not
claim that the underlying native post-mutation failure has been reproduced.
This helper is not a replacement for confirmed mutation receipts or native
capabilities. Other loader families remain candidates, not completed migrations.

Coverage: `async-state.spec.ts`, `incoming-links-controller.spec.ts` and
`incoming-repository-links.spec.ts` (renderer).

### Live operations and background fetch (F01, F10, F11)

`OperationTracker` owns a collection of live foreground operation identities,
not a mutable count or the activity-log length. Each identity carries its
repository and native operation ID, plus an orthogonal cancellation state:
`idle | requested(request) | accepted(request)`. A refused/failed cancellation
returns to idle for retry; acceptance does not complete work. Only the original
operation's `finally` removes that identity. Startup restoration also owns an
identity without adding a presentation-log entry. Late cancellation replies cannot
attach to a replacement. The existing per-call `success | error | cancelled`
result and activity-log outcome remain authoritative for completion.

The background region is independent: `idle -> waitingForHistory(repository,
request) -> fetching -> reconciling -> idle`, with early exit/error allowed from
any active phase. Busy and repository identity are atomic read-only projections;
obsolete cleanup cannot release a newer owner. Repository-keyed failure/timestamp
history, automatic authentication-retry suppression, history barriers, inbox
pausing, and closed-repository reconciliation retain their existing owners.
An older background result cannot set a timestamp or pause a reopened tab.
A confirmed manual Fetch clears only the failure record it began with, for
the checkout that it actually fetched. This applies to Workspace Fetch as
well as the toolbar. Auth and transport failures can be retried by covering
all remotes or the checkout's one configured remote. A configured-scope
refusal requires successful ordinary Fetch All; branch-only or named Fetch
may succeed without checking the scope used by automatic Fetch.
Foreground branch-mutation admission remains a separate lock. Recovery,
post-write inspection, receipts, and warning delivery are not collapsed into
the tracker.

Ordinary foreground Fetch and background sync do not prune refs, even when
Git config enables pruning. Use the explicit branch-only Fetch options to
prune stale remote-tracking branches. A background fetch also leaves
`FETCH_HEAD` alone; foreground Fetch still records its result there. Both
paths preflight configured destinations before starting transport. Named
Fetch, Fetch All and background sync refuse a mapping that may write
directly to a local branch. They don't change the remote config. Other
configured tracking mappings remain available, and explicit branch-only
Fetch options already isolate the configured mapping. Fetch All and the
background path honor remote opt-outs; the background path fetches each
changed remote by name:
Git 2.39 does not carry the no-write flag into multi-remote fetch children.

Coverage: `operation-tracker.spec.ts`, `operation-tracker-characterization.spec.ts`,
`activity-log-concurrency.spec.ts`, `fetch-result-lifecycle.spec.ts`,
`background-status.spec.ts`, `snapshot-mutation-lifecycle.spec.ts` and
`workspace-menu-busy.spec.ts`.

### Observed facts and hypotheses

- **Observed:** context menus replace different context-menu kinds; toolbar
  siblings replace each other. Escape returns focus; outside presses and blur
  dismiss transient menus. Existing capture-phase dismissal is significant.
- **Observed:** merge plus bisect, rebase plus bisect, replay plus bisect, and
  multiple externally supplied operation markers remain separately visible.
  Any operation representation must preserve these combinations.
- **Observed:** no-commit cherry-pick and revert share the durable review
  journal, but Continue/Skip/Finish-manually guards remain distinct in the
  banner and command palette; no-commit sequences deliberately have no Skip.
- **Observed and corrected:** acknowledgement superseding an in-flight inbox
  read invalidated its cleanup without clearing `loading`, leaving the spinner
  stuck. A deferred-response unit test failed before migration and now requires
  the newest request to settle loading. Ordinary acknowledgement remains quiet.
- **Observed and corrected:** a malformed inbox reply silently retained old
  contents without reporting the read failure. A characterization test failed
  before migration; invalid replies now use the existing retryable read-error
  presentation and retain the accepted inbox.
- **Observed and corrected:** the native event delivered before a dismissal
  reply advanced the shared generation, so a confirmed acknowledgement returned
  false and a failing event refresh left the dismissed inbox entry/overflow
  visible. Deferred event/reply tests reproduce this ordering. The pilot now
  preserves confirmed exact-ID receipts separately from read freshness; tests
  cover failed reads before/after the reply, newer accepted snapshots, late
  pre-confirmation snapshots, and teardown. Unversioned overflow is deliberately
  conservative rather than allowed to erase a newer observed overflow.
- **Hypothesis, not a reproduced bug:** asymmetric app/workspace toggle reset
  lists could leave two menus open. Pointer capture already dismisses outside
  dropdowns; differing reset lists alone do not prove a visible inconsistency.

No intentional UX change follows from a static risk alone. The goal is less
distributed state without changing the domain's safety or observable behavior.

### Share-link copy feedback (F45)

Once the selected remote has a generated URI, each Copy click starts a new
feedback lifetime. A retry clears the previous message; only its own success
or failure may announce a result. Changing the remote, losing the source,
regenerating the URI or leaving the dialog retires that feedback. This does
not cancel clipboard writes or open, fetch or clone a repository.

### History prefetch admission (F05)

`AppComponent.prefetchOlderHistory` decides **whether to ask** for another
page; it does not own the cursor or decide whether a reply can be appended.
A hidden (zero-height) list, an exhausted history or an in-flight page does
not prefetch. At the top, fill a viewport with no scroll range, but leave an
already scrollable list alone even when its bottom is within the lookahead.
After scrolling, proximity to the bottom can admit the next read. A successful
load rechecks the same mounted list rather than continuing against its
replacement. The two short-history cases in `graph-virtualization.spec.ts`
exercise opposite admission decisions; neither measures native Git latency.

On the first active open of an uncached saved workspace, the renderer
blocks new pages but can ask native to open while an existing page is
outstanding. Native first resolves the requested path and checks the
registered checkout identity, not the saved path spelling. A match with
an outstanding page refuses the open before touching the cursor; the
renderer waits, rechecks that the original restore still owns that
path, and retries. An unrelated checkout can publish and complete its
switch immediately. A late page error belongs only to its original
checkout visit. Deferred tabs, manual opens, snapshots and mutations
retain their existing ordering. Service tests cover alias retry,
disjoint progress and late errors including A→B→A.

### WSL display notifications (F44/N11)

On WSL, `startup_window.rs::watch_wsl_display` observes GTK monitor, screen
size and window scale changes. These events ask the main renderer to remeasure;
they do not supply a zoom value or change the user's saved preference.
The renderer subscribes outside browser preview, then schedules a measurement
to catch changes during registration. Bursts share one animation frame. A
disposed subscription cancels its frame and releases its listener, including
a listener whose registration finishes after disposal. The GTK screen handlers
are disconnected on window destruction. Unit zoom tests cover the calculation.
With a simulated native event source, `wsl-display-zoom.spec.ts` checks that
three notifications cause one screen measurement, preserve the selected
multiplier, and cannot remeasure after the listener is retired. This does
not exercise physical monitor changes or GTK-to-webview event delivery.

### GitHub issue edit ownership (F28/F29)

The REST list supplies a node ID, not editable text. Opening an editor
fetches the full issue and viewer together. The checkout visit, remote,
repository ID and name, issue ID and number, viewer ID and login, permission,
timestamp and original fields bind review. Never retarget an existing draft.
Retire its preview on navigation or edit. A conflicting read retains the
draft, shows the latest text and requires explicit comparison or manual
resolution. Explicit comparison adopts the latest values for untouched
fields and retains edited values for review. An account mismatch never
adopts the new account.

The native preview expires after 15 minutes. Confirmation consumes it
before rechecking the target and dispatching a single update by node ID.
Send only changed fields. GitHub has no conditional update for this operation:
a same-field write can still race the last check, so disclose this before
confirmation. Require both the mutation response and read-back to match;
lack of confirmation is not permission to replay. See `hosting_issue.rs`,
`hosted-issue-editor.component.ts` and the `hosted-issue-edit` suite.

### GitLab merge-request read ownership

The GitLab project catalogue owns the selected project, connection, page
and optional merge-request detail. Native GETs reuse the connection's read
lease, and recheck the account and exact project identity; detail binds its
project-local IID as well. Cancellation, Back, disconnect, and catalogue
closure invalidate the owning renderer operation before a late reply can
publish. A provider refusal is not an empty page. Merge-request titles and
descriptions are displayed as text and do not authorize any Git or provider
mutation.

### GitLab merge-request comments (F33)

A connection explicitly opened for comments has a separate note writer,
not a fork writer. Neither the default read connection nor a fork connection
can issue note previews. The native session owns at most one pending comment,
valid for ten minutes or until the session expires. Editing, navigating away
or closing retires the renderer preview; a late discard cannot clear a newer
token. The preview shows the verified account, project, MR and literal body.
Slash commands are refused because comments must not perform other actions.

Confirmation consumes the matching token before reading the account, project
and MR again under the connection lease. A changed global MR ID, local IID,
account or reviewed detail prevents sending. GitLab does not condition this
general comment on a head SHA. Send only the reviewed body once. Require
a 201 and a matching author, target, body and note ID; an ambiguous response
requires inspection, not a retry. Comments do not authorize Git transport.

### GitLab fork destination, review and submission (F35/N08)

`gitlab-fork-create.component.ts` distinguishes the namespace query in the
form from the last query actually loaded. Editing the search or owned-only
filter clears selection; typing alone neither reads the provider nor authorizes
a fork. Preparing binds the account, source, namespace, path and optional
project name. Editing a reviewed destination discards its native token.
Submission consumes that token before awaiting the result.

Do not use the same stale-reply rule for a namespace read and a submission.
Stopping a read retires its result. Stopping a submission wait can still
yield a saved outcome for the current view; disconnecting retires the view,
not the record. An ambiguous submission leads to inspection, never automatic
resubmission. `gitlab-fork-creation.spec.ts` checks changed queries, mismatched
previews, cancellation, disconnect and offline inspection independently.

### Operation error presentation (F11/F46)

Keep three lifetimes separate: the Git operation and its result, the current
error message, and the component that displays it. The service records
activity separately from `git.error`; dismissing the alert clears the message,
not the log or the operation result. Some reviews suppress the global alert
while they own feedback. Suppression is not acknowledgement.

When the global alert is eligible, the workspace loads `ErrorToastComponent`.
If that chunk fails, the workspace template displays the original operation
error with **View log** and **Dismiss error**. Neither action retries Git.
View log opens the activity drawer; dismissing the alert does not close it.
`error-feedback.spec.ts` refuses the toast chunk while leaving the drawer
available. The drawer's own load failure is covered separately by
`deferred-overlay-styles.spec.ts`.

### Authentication prompt delivery versus operation completion (F36/N02)

The renderer registers prompt and dismissal listeners **before** reading the
pending snapshot. A partial subscription is released; a failed snapshot does
not tear down working listeners. Events and snapshot entries are deduplicated
by request ID. The renderer remembers at most 256 dismissed IDs; this is not
a durable record. Answers belong to a prompt, not to whichever repository
is visible when IPC returns. Submitting clears the credential input before
waiting for a reply. Neither a late failure nor a dismissal of the old prompt
may supply an answer to its successor.

In native `authentication.rs`, each interactive prompt owns a pending entry
and a one-use reply channel. Registration precedes notification. An accepted
reply consumes its entry. On failed delivery, cancellation, timeout or channel
closure, the waiter cleans up, emits dismissal and cancels its token if there
was no answer. Accepting an answer is not Git success; inability to confirm a
cancellation is not proof Git stopped. `authentication-lifecycle.spec.ts`
exercises partial registration, unavailable snapshots and cancellation failure;
`authentication.spec.ts` covers queued prompts and clearing the input.

### Bisect candidate, result and reset (F52)

A bisect session can remain active **without a commit that may be voted on**.
After start, native `add_bisect_progress` distinguishes four observations:
a verified test candidate, a single found result, an inconclusive set after
skips, or insufficient evidence to offer either a vote or a result. Found and
inconclusive results can be inspected without casting another vote. Reset
remains available even when native evidence is unreadable. A terminal result
is not itself a reset.

For a vote, `sameBisectCandidate` compares the OID, no-checkout mode,
first-parent setting and both custom terms. The OID comes from `BISECT_HEAD`
in no-checkout mode, not the unchanged checkout HEAD. A refreshed candidate
with the same OID but different terms or mode retires the old button and
palette intent. Preview traversal is a fixture, not a second Git sequencer.
Native reads verify terminal log records against the current bisect refs;
a malformed terminal block must not be interpreted as permission to vote.

Coverage: `bisect-review-scope.spec.ts` exercises both start options, stale
votes, and inspection of found and inconclusive results. Core tests include
`unchanged_bisect_candidate_cannot_use_replaced_or_unverified_terms`.

### Search caches are not interchangeable (F53/F60)

| User action on an unchanged source | File filter (`incremental-query.ts`) | Loaded commit search (`graph-search.ts`) | Branch picker (`branch-picker.ts`) |
|---|---|---|---|
| Clear the query | Return the original rows; drop cached matches. | Return **no search hits**; do not hide the graph. | Show the unfiltered catalog, subject to the per-group display cap. |
| Extend a partial query | Filter previous matches. | Filter previous hits; match each text field separately, and OIDs by prefix. | Narrow the complete membership of both local and remote groups, **not** just the visible rows. |
| Change source or widen the query | Recheck the input list. | Recheck the graph rows. | Recheck the index; exact ref/name lookup is independent of cached partial results. |

These caches reduce work; none authorizes a checkout or a Git read. In
particular, the displayed row count is not the total number of branch matches.
Unit `incremental-query.spec.ts`, `graph-search.spec.ts` and
`branch-picker.spec.ts` exercise the three different contracts.

### Cancelling an owned read versus finishing it (F08/F09/F27/F41/F42)

`CancellableOperation` is used by history, file, media, workspace and
file-tool views. It is not the foreground activity tracker. Concurrent cancel
clicks share one pending request. A negative native reply may mean registration
has not happened yet: try at most three times, 50 ms apart. An unanswered IPC
has a different rule: stop after its one-second deadline and return
`unacknowledged`; do not automatically send a duplicate. The view can
explicitly try again. A late acknowledgement of the timed-out request
cannot settle the replacement or make the read finished.

An accepted cancellation suppresses further cancel dispatch, but the original
work remains unsettled until its owner calls `finish()`. Finishing during a
retry delay suppresses the next attempt. `cancellable-operation.spec.ts`
controls the clock and counts IPC calls; `history-search-lifecycle.spec.ts`
and `workspace-center.spec.ts` exercise the visible retry paths.

### Predicted versus confirmed working-tree status (F04/F12)

A stage or unstage click may update displayed rows and counters **before**
Git answers. `working-tree-status.ts` predicts from the visible list, leaving
conflicts and entries outside a truncated page for native inspection. The
prediction is feedback, not a receipt for a subsequent operation.

`GitKhronosService.changeWorkingTree` tracks both a pending count and a status
generation per repository. Every completion invalidates older replies. While
another mutation is pending, it does not install its returned status. Once the
last finishes, it may accept that reply only for the current generation and
matching checkout (path, HEAD and branch); otherwise it requests fresh status.
Do not restore the pre-click snapshot on failure: it might undo newer feedback.
A successful command and a confirmed status suitable for a follow-on action
are distinct results. `mutation-concurrency.spec.ts` exercises both reply
orders, a forced read during staging and closing/reopening a checkout;
unit `working-tree-status.spec.ts` covers the prediction itself.

## Renderer service lifetimes

Angular's root injector lasts for the current renderer, **not** for the native
process. Closing a panel need not clear its service; reloading the document
does not reconstruct an in-memory draft from nothing. Use this list when
deciding whether an event belongs to a dialog, the renderer, or native state.

| Root provider | State owned here versus elsewhere |
|---|---|
| `GitKhronosService` | Repository/workspace selection, read generations, operation tracking and renderer projections across the families below. It does not own Git's live sequencer or durable installation outcome. |
| `HistorySearchService` | F08/F09: history search and per-file history have separate reads, cancellation and result state. |
| `RepositoryFormDrafts` | F03: ordinary Clone/Initialize drafts survive dialog closure. The repository-link dialog overrides this provider locally: a nested clone review cannot overwrite the user's ordinary clone draft. |
| `MailSubmissionDrafts` | F21: the latest eight submission drafts and latest eight SMTP-setting drafts are retained separately in memory; the last export handoff is scoped separately. None is authority to send. |
| `CONFIGURED_TOOLS` (`ConfiguredToolsService`) | F43: validated program profiles/defaults can persist to local storage; unreadable storage is not replaced until explicit clearance. A saved profile is not a running program. |
| `FileToolActionsService` | F42: pending action and uncertain outcome each block a new start. Finishing the matching action clears pending; acknowledging uncertainty is separate and cannot occur while pending. |
| `GitDocumentationService` | F49: topic request and opener belong to the renderer; loading, manual-opening feedback and search text belong to the documentation view. |
| `WindowsLauncherService` | F55: shared inspection can outlive a menu opening. Persisted acknowledgement is keyed to path and fingerprint, not the current check. |
| `ApplicationUpdatesService` | F57: shared IPC/listener/poll state and the latest accepted native status; closing the dialog is not declining an update or stopping an installer. |

### Native event routing

These are the seven application-defined event bindings in `native.ts`, not all
DOM, Tauri window or plugin events. An event is evidence for its receiving
owner, not proof of another phase. In particular, reconnecting a listener
cannot reconstruct every missed event.

| Event | Where to trace it | What the event does not establish |
|---|---|---|
| `repositoryChanged` | N15 watcher → F04 refresh admission/generation | A refreshed snapshot has been accepted. |
| `applicationUpdateChanged` | F57 shared update listener and latest status | The package was installed just because an update was observed. |
| `incomingRepositoryLinksChanged` | N16 native inbox → F45 renderer reads | User consent to open or clone. |
| `gitAuthenticationPrompt`, `gitAuthenticationDismissed` | N02 native reply channel → F36 prompt identity | Success or cancellation of the parent Git command. |
| `terminalOutput`, `terminalExit` | N03 session identity and output/exit ordering → F37 panel | That any particular command typed in the shell succeeded. |

### State retained outside components and root services

Some files export pure functions; others return an object or closure that keeps
history. Look at **where it is instantiated**, not only at its filename:

| Lifetime / owner | Examples and boundary |
|---|---|
| A controller instance | `async-state.ts` gates publication by request generation; `incoming-links-controller.ts` coordinates a live inbox; `operation-tracker.ts` owns foreground identities and the background fetch slot; `cancellable-operation.ts` owns one view's cancellation acknowledgements and warnings. Dropping a view is not completion of native work (F10/F11/F45). |
| One document, editor or panel | `editor-draft-snapshots.ts` serializes draft writes (F39). `json-preview-place.ts` distinguishes history retained across commit views from transient side state (F54). `incremental-query.ts` retains one query's source and results per created filter (F60). |
| One interaction or DOM attachment | `overlay-controller.ts` owns a menu instance (F46). `resize-pointer.ts` binds a drag to a pointer and restores the previous document cursor and selection style on finish (F47). `text-value.directive.ts` defers model updates during composition (F59); `viewport-size.directive.ts` disconnects the observer when its element is destroyed (F47a). |
| One rendered diff layout | `diff-viewport.ts` keeps measured heights and prefix offsets. A changed batch rebuilds from its first changed row; an unchanged batch does not rebuild. The component ignores measurements belonging to replaced geometry, then preserves the source-row anchor or the document end. See [deferred diff workspace](#deferred-diff-workspace) and `diff-viewport.spec.ts`. |
| One module, derived performance state only | `natural-name-order.ts` creates the default-locale comparator on first comparison and reuses it on later sorts. This is not a user-visible phase. Similarly a queue or set constructed *inside* a pure projection is not a persistent workflow. |
| Across the renderer/native boundary | `safe-json.ts` checks arguments **before** dispatch and the result **after** the native promise settles. Bad input prevents dispatch; a rejected result does not prove a write never ran. `dispatch.ts` and generated bindings share this boundary. `ipc-contract.spec.ts` checks both directions; D06 covers how the bindings are produced. |

### Renderer and contract module crosswalk

The component table covers Angular views. This companion table covers the
remaining runtime TypeScript modules: paths omit the .ts suffix and are
relative to the indicated source root. An entry can implement a transition,
derive the view of a state, or simply supply data to it. Do not turn a pure
function into a stateful service because it appears here. Declaration files,
specs and the compile-only contract typecheck are not runtime modules.

| Start with | Renderer (`apps/desktop/src`) | Contracts (`libs/contracts/src`) |
|---|---|---|
| `D06` | — | `native-deferred-hosting` |
| `F13` | `app/commit-draft-storage` | — |
| `F46` | `app/destructive-review-focus`, `app/shortcut-customization` | — |
| `F27b` | `app/workspace-layout` | — |
| `F13` | `app/messages/commit-composer.messages`, `app/messages/commit-policy.messages` | — |
| `F07`, `F12` | `app/messages/file-confirmation.messages`, `app/messages/file-review-shell.messages` | — |
| `F07`, `F15` | `app/messages/history-review.messages`, `app/messages/integration-review.messages`, `app/messages/merge-parent.messages` | — |
| `F19` | `app/messages/reference-edit.messages`, `app/messages/remote-reference.messages` | — |
| `F01`, `F02`, `F03` | `app/messages/repository-review.messages`, `app/messages/startup-shell.messages`, `app/messages/startup-workspace.messages`, `app/messages/welcome-launcher.messages` | — |
| `F17` | `app/messages/stash-review.messages` | — |
| `F06`, `F12` | `app/messages/working-tree-summary.messages`, `app/messages/working-tree.messages` | — |
| `F01` | `main`, `app/repository-preview` | — |
| `F01` | `app/startup-system-info` | — |
| `F01`, `F53` | `app/startup-graph-trace` | — |
| `F01`, `F04` | `app/startup-status-timer-probe` | — |
| `F02`, `F04`, `F11` | `app/git-khronos.service` | — |
| `F02` | `app/repository-favorites`, `app/repository-tabs` | — |
| `F23` | `app/repository-location` | — |
| `F04`, `F05` | `app/commit-history` | — |
| `F11` | `app/async-state`, `app/cancellable-operation` | — |
| `F11`, `F10` | `app/operation-tracker` | — |
| `F14` | `app/operation-history` | — |
| `N04` | `app/repository-operation` | — |
| `F06`, `F12` | `app/working-tree-status` | — |
| `F07` | `app/diff-rendering`, `app/diff-viewport` | — |
| `F08`, `F09` | `app/history-search.service`, `app/history-search-focus` | — |
| `F18` | `app/discard-recovery-display` | — |
| `F15` | `app/rebase-autosquash` | — |
| `F16` | `app/conflict-blocks` | — |
| `F19` | `app/pull-strategy`, `app/remote-order` | — |
| `F24` | `app/submodule-findings` | — |
| `F25` | `app/lfs-checkout-summary` | — |
| `F27` | `app/workspace-actions`, `app/repository-file-actions` | — |
| `F27a` | `app/identity-profiles` | — |
| `F28`, `F29`, `F29a` | `app/remote-hosting` | — |
| `F37` | `app/terminal-output-window`, `app/terminal-tab-navigation`, `app/terminal-appearance`, `app/terminal-theme`, `app/terminal-pins`, `app/terminal-history`, `app/terminal-history-journal` | — |
| `F39` | `app/editor-draft-snapshots` | — |
| `F40` | `app/editor-draft-recovery` | — |
| `F42` | `app/file-tool-actions.service`, `app/file-tools-dialog-request` | — |
| `F43` | `app/configured-tools.service` | — |
| `F44` | `app/app-theme`, `app/ui-zoom` | — |
| `F45` | `app/incoming-links-controller` | — |
| `F46` | `app/overlay-controller`, `app/dialog-fallback`, `app/feature-activation`, `app/shortcut-bindings`, `app/shortcut-labels`, `app/tab-key` | — |
| `F46`, `F46a` | `app/command-query`, `app/command-palette-actions`, `app/branch-picker`, `app/branch-order` | — |
| `F47` | `app/resize-pointer` | — |
| `F47a` | `app/viewport-size.directive`, `app/virtual-list` | — |
| `F48` | `app/markdown-preview`, `app/markdown-preview.worker` | — |
| `F49` | `app/git-documentation.service`, `app/git-documentation-topics` | — |
| `F52` | `app/bisect-candidate` | — |
| `F53` | `app/graph-layout`, `app/graph-scroll-markers`, `app/graph-search`, `app/reference-summary` | — |
| `F54` | `app/json-preview-changes`, `app/json-preview-document`, `app/json-preview-editor`, `app/json-preview-place` | — |
| `F55` | `app/windows-launcher.service` | — |
| `F56` | `app/workspace-clone-recipe` | — |
| `F57` | `app/application-updates.service`, `app/application-update-shortcut` | — |
| `F59` | `app/text-value.directive` | — |
| `F60` | `app/incremental-query` | — |
| `F06`, `F07` | `app/file-tree`, `app/natural-name-order`, `app/search-highlight`, `app/search-highlight.pipe` | — |
| — | `app/icon-shapes` | — |
| `D06` | — | `index`, `native`, `dispatch`, `safe-json` |

## Frontend and cross-layer inventory

The transition sketches are descriptive, not instructions to merge their
owners. Unless explicitly listed above as implemented, entries are existing
protocols or future migration candidates; the listed tests are relevant
coverage, not proof of all transitions.

| ID / family | Owner | States and transitions | Relevant coverage |
|---|---|---|---|
| F01 Initialization | `startup.component.ts`, `startup-system-info.ts`, `git-khronos.service.ts`, `app.component.ts` | [Workspace bootstrap](#workspace-bootstrap) precedes service initialization. Uninitialized -> system-info pending -> native ready / native failed / browser preview -> restoration. | `startup-failures.spec.ts`, `repository-open-failures.spec.ts` |
| F02 Workspace/tab selection | `GitKhronosService`, `AppComponent` | Saved -> switching -> cached/restored/unavailable tabs -> selected; closed -> recently closed -> reopened. | `workspace.spec.ts`, `workspace-menu-busy.spec.ts` |
| F03 Open/init/clone | `repository-dialog.component.ts` | Closed -> local/init/provider selection -> destination -> submitting -> opened/error/cancelled; keep drafts independent. | `clone-options.spec.ts`, `welcome-launcher.spec.ts` |
| F04 Snapshot reconciliation | `GitKhronosService`, `scheduleRepositoryRefresh` | Scheduled -> reading -> accepted/stale/failed/deferred; per-repository mutation/status/history generations. The opt-in first-status experiment publishes a scan only for its original checkout visit and generation, with native branch and HEAD checks. Later metadata for the same checkout preserves the file list and does not walk the working tree again. | `background-status.spec.ts`, `snapshot-concurrency.spec.ts`, `snapshot-mutation-lifecycle.spec.ts`, `startup-failures.spec.ts` |
| F05 History pagination | `GitKhronosService`, native cursor registry | Idle -> barrier -> page pending -> appended/exhausted/stale/error. Closing the tab retires renderer requests, not the native session cursor (N01). A paged native cursor starts with a walk or CLI frontier. A walk that encounters a decode failure latches an incomplete result: another page request still fails, even if the object was repaired. Explicit refresh/reset may reuse a healthy same-path walk but not a failed one. A complete snapshot needs no paging cursor. See [prefetch admission](#history-prefetch-admission-f05). | `history-pagination.spec.ts`, `history-review-loading.spec.ts`, core `incremental_history_reports_damaged_objects_until_an_explicit_refresh` |
| F06 Status paging/file search | `GitKhronosService`, native repository reads | Debounced query/page -> reading -> accepted/complete/stale/error; search and authoritative status differ. One page read at a time per repository; a late error does not follow the user into another checkout. Native status retains a page of rows, counts overflow, and concurrently drains bounded diagnostics. | `status-pagination.spec.ts`, `working-tree-lifecycle.spec.ts`, `bounded_status_drains_diagnostics_before_parsing_records` |
| F07 Details/diff/comparison | `GitKhronosService` | Unselected -> details pending -> selected details -> file diff pending -> loaded/error; new identity invalidates old request. | `history-comparison-lifecycle.spec.ts`, `stash-preview-lifecycle.spec.ts`, `diff-action-lifecycle.spec.ts` |
| F08 Whole-history search | `history-search.service.ts` | Prompt -> searching -> partial/complete/error; stopping -> acknowledgement -> incomplete; preserve prior results. | `history-search-lifecycle.spec.ts`, `history-search.spec.ts` |
| F09 File history/blame | `GitKhronosService`, `file-blame.component.ts` | Unbound -> captured target read -> page/more/error -> source navigation; target includes revision/path/line. | `blame-pages.spec.ts`, `file-content-entry.spec.ts` |
| F10 Auto-fetch/live status | `AppComponent`, `GitKhronosService` | Disabled/paused/hidden -> scheduled -> due/waiting-for-busy -> fetching -> timestamp/error -> scheduled. | `deferred-background-ui.spec.ts`, `fetch-result-lifecycle.spec.ts`, `background-status.spec.ts` |
| F11 Foreground activity/cancellation | `GitKhronosService.run`, `OperationTracker` (distinct from [view-owned cancellation](#cancelling-an-owned-read-versus-finishing-it-f08f09f27f41f42)) | Registered/running -> cancel requested -> accepted/unacknowledged/finished -> success/error/cancelled; operations may overlap. [Error presentation](#operation-error-presentation-f11f46) is independent of the result. | `activity-log-concurrency.spec.ts`, `mutation-concurrency.spec.ts` |
| F12 Working-tree mutation | `repository-file-actions.ts`, `GitKhronosService` | Dispatch -> applied/refused/unknown -> inspection -> confirmed/inspection failed; defer competing reads. | `file-operation-lifecycle.spec.ts`, `snapshot-mutation-lifecycle.spec.ts`, native `ignore_outcome_tests.rs` |
| F13 Commit composer | `AppComponent`, `GitKhronosService`, `commit-template-banner.component.ts` | Edit/restore/template -> validation -> committing -> committed -> optional push -> pushed/push failed. Native commit/amend and snapshot refresh share the repository operation lock on a worker, without blocking other native UI commands. | `commit-template.spec.ts`, `commit-policy.spec.ts`, `push-sync.spec.ts`, native `commit-responsiveness` |
| F14 Undo/redo | `operation-history.ts`, `GitKhronosService.replayHistory` | Undo/redo success flips only the captured per-repository entry. A HEAD move supplies expected and target OIDs; checkout uses a branch name, rename a name pair, and discard a recovery ID or toolbar recovery action. A verified checkout followed by failed fast-forward can still be undone; dismissing a generic failure does not create an entry. | Unit `operation-history.spec.ts`, `operation-history-lifecycle.spec.ts` |
| F15 Rebase planning | `AppComponent`, rebase editor and merge-rebase dialog | Closed -> prepare -> reviewed/editing -> applying -> native running/conflicted/edit-stopped/completed; stale plan retired. A linear completion can attach four immutable comparison endpoints to its activity, not the current tips of branch names. A reviewed stop carries optional comparison metadata in Git’s live sequencer directory, bound to the exact original tip, destination and branch. Only the Continue that completes a matching bounded linear series attaches it; another stop, a refusal, an aborted or replaced sequence, and unsupported ranges do not. This metadata neither authorizes nor blocks Continue. The activity drawer reads on request and declines late output after its entry, tab or checkout visit retires. | `rebase-loading.spec.ts`, `selected-rebase.spec.ts`, `merge-rebase.spec.ts` |
| F16 Conflicts | `GitKhronosService`, `AppComponent`, `conflict-editor.component.ts`, `conflict-reuse-preferences.component.ts`, `rerere_config.rs` | Checkout-owned Show conflicted files -> focused file list (or paging when truncated); navigation issues no Git mutation. Inspect -> editable/read-only content -> reviewed draft write (index remains unmerged) or reviewed resolution (write and stage) -> saved/resolved/refused/reinspect. Native refuses edited output with recognizable opening markers before writing or staging. Merge Tool reads reuse settings without running `rerere`. Separately, a visit-owned Preferences review changes only its selected shared local key under Git's config lock: set `rerere.enabled` or turn off `rerere.autoupdate`. Stale or changed-action reviews refuse, and publication and durability failures are distinguished. | `conflict-lifecycle.spec.ts`, `conflict-safety.spec.ts`, `patch-exchange.spec.ts`, real-Git config fixtures, native `conflict-navigation` and `conflict-reuse-preferences` |
| F17 Stash actions | `GitKhronosService`, `stash-delete-dialog.component.ts`, file confirmation | Select exact ref/OID -> review -> apply/delete -> success/conflict/refusal/error; retain identity across reordering. Hunk review captures branch, HEAD, patch and ordinal; native stages privately, revalidates, publishes a stash, then uses capture-backed cleanup. The native batch entry point prepares all selected tracked files together, checks each exact patch, sorts distinct hunk ordinals and reverses the selected hunks from the end of each file. One private index and one publication cover the batch. Stale input prevents publication; failure after publication still preserves the stash and recovery evidence. An explicit staged or unstaged side on a partially staged file uses native projection over the exact HEAD-to-index and index-to-worktree diffs. The planner refuses overlap and stale bytes; the writer publishes separate index and working stash images before any cleanup, and commits reviewed index cleanup under Git’s index lock. Unselected stages and working edits stay intact. The diff queue is owned by the active checkout visit and can span files and both sides of one file. Confirm shows exact file paths, sides and hunk ordinals; it dispatches the captured patches once, never a new diff sampled after review. Stale mixed reviews and uncertain writes retire the queue without hiding the native warning. Nested files use the existing confined worktree writer on Linux x86-64; standalone hunk discard also uses that writer; individual-line discard stays root-only. A failure after publication leaves the stash intact and triggers reconciliation. | `stash-action-lifecycle.spec.ts`, `stash-delete-lifecycle.spec.ts`, `stash-file-restore.spec.ts`, `diff-action-lifecycle.spec.ts`, native `stash-selection` |
| F18 Discard/reset/recovery | `AppComponent`, core `operation_recovery.rs` | Prepare -> review -> preserve -> apply -> refreshed/failed/unknown; saved capture -> restore/reverse/forget. N19 distinguishes the on-disk capture and its restore marker from the current working files. Cancel only retires the captured review; after render it returns focus to the mounted opener, replacement commit/path, or source region, only while the same visit still owns focus. It must not move selection, scroll, or write Git. | `discard-recovery.spec.ts`, `operation-recovery.spec.ts`, `destructive-review-focus.spec.ts` |
| F19 Reference/remote confirmations | `AppComponent`, `reference-action-dialog.component.ts` | Select -> inspect expected refs -> review -> applied/stale/error; dismiss retires review. Local branch and history review cancellation resolves focus by branch ref or commit OID after rendering, without stealing focus from a different visit or a newer review. Single `refs/original/*` deletion captures repository ID, full name and direct commit OID; an atomic non-dereferencing lease rejects changed or symbolic refs. | `reference-actions.spec.ts`, `push-sync.spec.ts`, `original-references.spec.ts`, native `original_reference_*` tests |
| F19a Fetch and switch to a remote branch | `GitKhronosService.checkoutRemote`, `remote_checkout.rs` | Resolve the exact fetch mapping → verify remote branch → fetch its tracking ref → inspect local ancestry → create tracking branch or switch to existing local branch. If behind, verify the switched branch and HEAD before fast-forward; ahead or diverged is a checkout outcome, not consent to merge or reset. Cancellation after fetch cannot undo the fetched objects/ref. A failed fast-forward after the switch does not imply the old branch is still active; reconcile the observed checkout before recording Undo. | Real-Git `sync_checkout_remote_branch_handles_fresh_branch_and_divergence`, `remote_checkout_fast_forward_refuses_to_overwrite_an_ignored_file`; renderer `operation-history-lifecycle.spec.ts` |
| F20 Branch workflows | `branch-workflow-dialog.component.ts`, core finish journal | Settings -> prepare -> review -> apply -> durable ready/conflicted/complete/aborted. Retry and acknowledgement depend on journal revision and Git evidence (N05), not phase alone. | `branch-workflows.spec.ts`, core `branch_workflow_finish.rs` tests |
| F21 Mail patch | `mail-patch-panel.component.ts`, core `mail_patch.rs` | Choose -> import/export review -> execute -> stopped/conflict/completed; continue/skip/abort rediscovered from Git. Submission settings lead to an exact-byte review, optional trusted diagnostics and local export, or a separate one-time confirmation for Unix mail delivery. | `mail-patch.spec.ts`, native `kernel-submission`, packaged SMTP and system sendmail |
| F22 Patch/bundle exchange | `patch-exchange-panel.component.ts`, `bundle-exchange-panel.component.ts` | Patch import and export bind consent to the checkout visit; import also rechecks full bytes and Git state (see [patch exchange](#diff-patch-export)). Bundle import binds a fingerprint; incremental bundle export binds the visit, branch tip and prerequisite commit. See N18 for publication and partial failures. | `patch-exchange.spec.ts`, `bundle-exchange.spec.ts` |
| F22a Committed source ZIP | `graph-action-menu.component.html`, `source_zip.rs` | Visit-owned picker -> offline archive of the exact commit using committed export attributes under `source-<first 12 OID characters>/`. A locally available shallow tip is eligible; promisor repositories are refused. Generation is limited to 64 MiB compressed and 30 seconds. Check ZIP signature, commit-ID comment and cancellation before exclusive write. Preserve an existing destination; once the write starts, report its actual outcome even if cancelled. | `source-zip.spec.ts` for picker ownership; real-Git fixtures in `source_zip.rs` for archive contents and refusal |
| F22b Extract directory history | `subtree-split-panel.component.ts`, `subtree_split.rs` | Checkout-visit review binds source ref, commit, directory tree and new branch. Generate in private scratch storage; revalidate before import and before the create-only Git ref transaction. Cancellation ends before import. Import without publication and publication without refresh are distinct outcomes. | `patch-exchange.spec.ts`, real-Git subtree fixture, native `patch-export` |
| F23 Worktrees | Worktree move/registration/lock dialogs, `AppComponent` | Inspect location/registration -> review -> create/move/repair/prune -> actual result/error. Registration removal requires the current reviewed entry and the original checkout visit. Lock rechecks the owned request and unlocked target on confirmation; the reason is optional and an owned failure stays visible. Unlock dispatches directly for a locked target without a reason. | `worktree-move.spec.ts`, `worktree-registration.spec.ts`, `worktree-repair.spec.ts` |
| F24 Submodules | `submodule-state-review.component.ts`, core `submodule_review.rs` | Inspect independent worktree/config facts -> confirm per-item/bulk action in the original checkout visit -> execute -> reload/partial/error. A workspace or path change retires the old review even if the repository ID is unchanged. Opening a missing checkout is review-only. Single remote update also requires explicit review and rechecks the selected checkout for local changes natively before transport. | `submodule-review.spec.ts`, `--suite submodule-initialize`, core `adds_initializes_and_updates_submodules` |
| F25 LFS | `lfs-tracking-dialog.component.ts`, `AppComponent`, native commands | Inspect -> fetch/hydrate/lock/prune review -> execute -> result; distinct target and auth scopes. | `lfs-tracking.spec.ts`, `lfs-locks.spec.ts`, `lfs-prune.spec.ts`, `desktop:test-lfs` |
| F25a Advanced LFS retention refusal | Native transport diagnostic facts, `lfs_prune` | Explicit advanced retention runs the configured Git LFS policy, distinct from reviewed local removal. The exact pre-deletion remote verification refusal reports that no objects were removed; a generic failure does not imply either successful verification or rollback. The explanation is based on a bounded streaming diagnostic, not remote-body text or a new operation. | transport diagnostic tests, native `lfs-retention-verification` |
| F26 Integrity/maintenance | `integrity-panel.component.ts`, core `integrity.rs` | Standalone inspection is cancellable. Truncation is not a pass even on exit zero; partial-clone/promisor configuration is refused. Confirmed maintenance runs a fresh inspection rather than trusting the displayed report. Only a complete pass admits metadata work (commit graph and reference packing); admitted maintenance is not cancellable and a failure may leave partial effects. | `integrity.spec.ts` |
| F27 Workspace center | `workspace-center.component.ts`, `workspace-actions.ts`, `GitKhronosService.refreshWorkspaceOverview` | Refresh at most two checkouts concurrently, metadata then status within each. Recheck workspace visit, repository ID/path and status generation before publication; a branch mismatch reports a per-repository error, a retired workspace returns no results. Batch actions remain sequential with per-item outcomes; identity validation/persist/apply and file search/review/mutate are separate flows. | `workspace-center.spec.ts`, `file-operation-lifecycle.spec.ts`, unit `identity-profiles.spec.ts` |
| F27b Portable workspace layout | `workspace-layout.component.ts`, `workspace-layout.ts`, core checkout resolver | Export selects local rows and previews a bounded, versioned document of portable IDs, short labels, order and preferred tab only. Import parse -> map each ID to an explicitly chosen canonical local checkout or omit it -> review name, mappings, omissions and preferred tab -> recheck paths and persist the inactive workspace. Duplicate paths/aliases and names never merge implicitly. A retired view drops late picker and resolver results; storage failure does not publish a workspace. Saving does not activate or open a checkout, fetch or clone. | `workspace-layout.spec.ts` (unit and renderer), native `workspace-layout` |
| F27a Identity profiles | `workspace-center.component.ts`, `identity-profiles.ts`, `GitKhronosService.setRepositoryIdentity` | A device profile can be drafted, validated, saved or deleted without touching Git. Publish the saved list only on storage success. Applying instead captures a profile snapshot, path and repository visit. Only the same live review can dispatch or publish the outcome: editing, replacing or dismissing it does not undo an already dispatched write. A refreshed HEAD in the same visit does not invalidate this repository configuration action. The header popover is a separate, visit-owned closed/summary/edit flow with the same repository-local write. A saved reply cannot close a replacement form or discard later edits. Neither flow rewrites past commits or global configuration. | `workspace-center.spec.ts` (confirmation, late completion and storage refusal), `header-identity-lifecycle.spec.ts`, `identity-profiles.spec.ts` |
| F27c Scoped Git identity review | Workspace Center, `preview_identity_scope`, `apply_identity_scope`, `identity_scope.rs` | Read-only preview owns the Workspace Center request, repository visit and checkout. Changing the draft or scope or leaving the panel retires the preview and discards late results. Confirmation passes the exact reviewed destination, effective identity and proposed values. Native Git reads the active origins; native confirmation rechecks the target and prior state under the destination config lock, preserving unrelated values. A global write affects inherited defaults but never writes another repository’s config. Leaving after dispatch does not roll back a published config. | `workspace-center.spec.ts`, git-core `identity_scope` tests |
| F28a CI/CD runs | `ci-panel.component.ts`, `sidebar-runs.component.ts`, core `ci.rs` | One-shot launch may skip the read while Git is busy. Keyed runs/detail pending -> loaded/error/cancelled; remote, provider or branch change invalidates reads. A missing or ineligible sidebar selection stays on the list. | `hosting-center.spec.ts` |
| F28 Hosted reads | `hosting-panel.component.ts`, `hosted-inline-comments.component.ts`, `hosted-review-threads.component.ts`, core `hosting.rs` and `hosting_threads.rs` | Keyed page/review pending -> loaded/error/cancelling; context change invalidates read. A stale revision reported by a current commit, inline comment or thread read retires the matching inspection, including decisions and checks; transient failures stay local. Inline comment pages load separately on demand and retire on close or context change; native code verifies remote, head and account. An incoming suggestion preview belongs to that page and only opens the provider's comment; it grants no Git write authority. The separate conversation disclosure requests one GraphQL page at a time; it retires on close or context change, binds pagination to the original viewer and rejects incomplete or stale results. | `hosting-center.spec.ts`, `hosted-writes.spec.ts`, native `hosted-inline-comments` |
| F28b Local branch from GitHub issue | `hosting-panel.component.ts`, `hosted-issue-branch.component.ts`, core `issue_branch.rs` | One loaded issue page and checkout visit own the edit -> exact-base review -> create-only local ref flow. A retired issue, workspace, checkout, or changed base cannot dispatch a new operation. Native verifies the selected remote and checkout, checks the base and creates a missing ref in one Git transaction. No checkout or provider write. | `hosting-center.spec.ts`, core `issue_branch` tests, native `issue-branch` |
| F28c Filtered GitHub pull requests | `hosting-panel.component.ts`, core `hosted_pull_filters.rs` | Explicit filtered load starts a state-, destination repository-, and account-bound read. Following or returning pages verifies the original account ID, repository ID, filters, and state. Native applies exact include/exclude rules to the raw candidate page; an empty filtered page may still have a continuation. A filter edit immediately retires pending reads and selected-record review without discarding an unrelated creation draft; cancellation does not make an old reply eligible again. Unfiltered PRs, issues and CI reads retain their separate paths. | `hosting-center.spec.ts`, native `hosted-pull-filters` |
| F29 Hosted writes | `hosted-write-panel.component.ts`, core `hosting_writes.rs` | Edit -> prepare -> immutable reviewed plan -> submit -> confirmed/refused/uncertain; unknown blocks replay. Targeted actions belong to one checkout visit and comment, changed-files or conversation page. Preparation and dispatch verify the GitHub account, PR head and the top-level parent, exact path and blob, or conversation node with its starting state and permission. Line and same-side contiguous range comments revalidate the complete patch fingerprint and send the reviewed commit and exact anchors. Replacement suggestions are added-side comments, not Git mutations. The thread receipt must confirm its node ID and requested state. Neither comment nor conversation writes atomically check the inspected head. | `hosted-writes.spec.ts`, core hosting-write tests, native `hosted-inline-comments` |
| F29b GitHub PR close/reopen | Hosting inspector, hosted write panel and native one-shot plan | Only consistently unmerged inspections offer the opposite state. Prepare and submit recheck account, repository, PR identity, head, base and starting state. GitHub does not condition this PATCH on the head. Require matching response and read-back; never replay an uncertain write or delete a branch. | Core hosting-write tests, `hosted-writes.spec.ts`, native `hosted-pull-state` |
| F29c Merged source cleanup | Hosted inspection and separate one-shot write, `hosting_cleanup.rs` | Only an already merged, closed, same-repository PR with an unprotected, non-default, non-base source at the reviewed OID and one matching push destination is eligible. Recheck account, PR and branch at preparation and execution. Consume the plan before the repository lock; compare push configuration again under the lock. Git authenticates separately and enforces the explicit deletion lease. No automatic replay. | Core merged source cleanup tests, `hosted-writes.spec.ts`, native `hosted-cleanup` |
| F29d GitHub reviewer requests | Hosted write panel, `hosting_reviewers.rs` and the one-shot hosted write plan | User-initiated paged candidate discovery belongs to the selected GitHub account, repository, PR and visit. Only the exact eligible user and team IDs can enter the plan; native revalidates the account, repository ID, head, eligibility and existing requests before consuming the provider write. One POST, then a scoped read classifies each recipient as requested or not confirmed; unknown results cannot be replayed. GitHub does not atomically check the inspected head on submit. | hosting core tests, `hosted-writes.spec.ts`, native `hosted-reviewers` |
| F29e Pull-request commits | `hosted-pull-commits.component.ts`, `hosting_pr_commits.rs` | Explicit load belongs to the visit, remote, repository and PR node IDs, base and head. Re-read each requested page, including backwards navigation. Require the same viewer and total after page one. A stale revision clears the list and requires inspection again. Closing the list retires pending reads. Only displayed commit OIDs can open details. | Core hosting tests, `hosting-center.spec.ts`, native `hosted-pull-commits` |
| F29f Pull-request template chooser | `hosted-pull-template-picker.component.ts`, core `hosted_pull_templates.rs` | On-demand catalog and individual preview belong to one destination remote and creation editor visit. Native binds account, target repository ID, and its default branch revision. Changing selection or entering review retires the old read. The template is inert text; Append preserves the current draft. Only the edited description carried in the existing immutable reviewed write plan can be submitted. | `hosted-writes.spec.ts`, core template tests, native `hosted-pull-templates` |
| F29a Local suggestion application | `hosted-inline-comments.component.ts`, core `hosted_suggestion_apply.rs` | A visible comment page owns the review. Native stores the exact provider selection, checkout, target index entry, file identity and replacement. Confirmation consumes the token, re-reads GitHub, then uses the working-file editor under the repository operation lock. Only file bytes may change; never stage, commit, push or resolve a conversation. Unknown results cannot replay. | `hosting-center.spec.ts`, native `hosted-inline-comments` |
| F32a GitLab fork remote attachment | `gitlab-fork-remote.component.ts`, core `gitlab_fork_remote.rs`, native `fork_remote_commands` | One checkout visit and one verified GitLab connection own an add or replacement review. Verify source remote, fork project/ancestry, personal or group Owner status, and exact HTTPS/SSH fetch and push addresses. Consume the native token before revalidation, release the provider lease before coordinating the local write, then compare the config snapshot and publish only the chosen remote under Git's exclusive config lock. There is no network Git transfer. Retired previews are discarded; a real publication is not undone by a late cancel. | Git core `fork_remote` tests, `gitlab-forks.spec.ts`, native `gitlab-fork-remote` |
| F30 Hosted browsing/clone | `hosted-repository-browser.component.ts`, core `hosted_clone.rs` | Filter/page -> select -> inspect -> options -> prepare -> review -> clone -> opened/failure/cancel. The one-shot plan captures normalized sparse directories and blob filtering; edits retire it. A remote that ignores filtering leaves the new repository without checkout. | `hosted-repositories.spec.ts`, `clone-options.spec.ts`, native `hosted-clone` |
| F31 Hosted forks | `hosted-forks.component.ts`, core `hosted_fork_request.rs` | Discover -> preview -> dispatch -> awaiting/accepted/metadata/ready/conflict -> reconcile/archive; retain confirmed receipt after view retirement. | `hosted-forks.spec.ts`, core `hosted_fork_request_tests.rs` |
| F32 Fork remote | `hosted-fork-remote.component.ts`, core remote implementation | Configure -> inspect -> preview -> apply -> confirmed/stale/error; local mutation identity differs from remote-read identity. | `hosted-forks.spec.ts`, core `hosted_fork_remote_tests.rs` |
| F33 GitLab account/projects | `gitlab-projects.component.ts`, native `gitlab_commands.rs` | Disconnected -> connecting -> verified session -> listing/selected -> expired/stale/disconnecting. | `gitlab-projects.spec.ts`, native `gitlab_commands_tests.rs` |
| F30a Hosted catalogue batch clone | `hosted-catalogue-clone-batch.component.ts` | Select stable repository IDs across pages in one provider account and workspace. Duplicate IDs are toggled, not repeated; normalized destination names must be distinct. Native reviews create one provider-checked token and destination per row. Only explicitly reviewed rows dispatch, serially, through the existing guarded clone; stopping runs no further rows and retires unused tokens. Account/view retirement discards late previews and never replays a completed clone. Successful clones retain the active repository where possible; per-row outcomes remain in the catalogue. | `hosted-repositories.spec.ts`, `gitlab-clone.spec.ts`, native `catalogue-clone-batch` |
| F34 GitLab clone | `gitlab-clone.component.ts`, native clone commands | Inspect -> options -> prepare -> review -> clone -> actual result; close/cancel retires view, not confirmed receipt. The native plan captures normalized sparse paths and the blob filter choice; option edits retire consent. The API lease is released before Git transfer. | `gitlab-clone.spec.ts`, native clone tests |
| F35 GitLab forks | GitLab fork/create/records components and native submission | See [destination, review and submission](#gitlab-fork-destination-review-and-submission-f35n08). Discover/search -> draft -> reviewed -> submit -> awaiting/accepted/rejected/storage-unconfirmed; saved record inspection/archive never restores authority. | `gitlab-forks.spec.ts`, `gitlab-fork-creation.spec.ts`, native fork tests |
| F36 Authentication | `authentication.component.ts`, native/core `authentication.rs` | Module load; listener setup/snapshot/listening; queued prompt -> active -> sending -> dismissed/expired/error; operation cancellation is separate. See [prompt delivery versus completion](#authentication-prompt-delivery-versus-operation-completion-f36n02). | `authentication-lifecycle.spec.ts`, `authentication.spec.ts`, native transport suites |
| F37 Terminal | Root terminal intent, `terminal-panel.component.ts`, native terminal registry/I/O | A loading or failed renderer chunk can be dismissed before a PTY exists. Opening, listener registration and xterm mount have separate failure paths; see [Terminal admission and I/O](#terminal-admission-and-io). | `terminal-loading.spec.ts`, `terminal-lifecycle.spec.ts`, native `terminal_lifecycle_tests.rs` |
| F38 In-app editing | `working-file-editor.component.ts`, native working-file commands | Loading -> clean/dirty/read-only/needs-reload -> save -> confirmed/uncertain write plus independent staging outcome. Windows save-only contexts keep drafts in memory and refuse staging before any write. Closing during a save must not replay it. If window destruction is refused, retain the draft. Browser preview guards `beforeunload` while dirty or writing; native admission is in F41. | `working-file-editor.spec.ts`, `editor-draft-recovery.spec.ts`, native editor tests |
| F39 Draft snapshots | `editor-draft-snapshots.ts` | Idle -> pending -> saving -> saved/failed; failure pauses retry. Keep one admitted recovery write plus only the latest replaceable unsent text per generation, even across multiple 350 ms debounce windows. With A acknowledged, B admitted and A desired again, B's success must trigger a new A write without a flush; do not claim saved until the final A acknowledgement. A superseded flush cannot confirm its old request. Rebind/dispose retires unsent work and stale replies, not a write already sent. | `tools/editor-draft-snapshots.test.mjs`; the 3 MiB per-write limit and debounce are not memory or latency measurements |
| F40 Recovery inventory | `editor-draft-recovery.component.ts`, native/core recovery stores | Inspect partial/complete inventory -> exact-copy review -> read/load/discard -> removed/unknown -> reconcile; preserve corrupt/pending evidence. | `editor-draft-recovery.spec.ts`, native recovery suites |
| F41 File/media loading | `file-content-dialog.component.ts`, `file-media.component.ts` | Target read -> content classification -> decode/display/error; close/context invalidates late reads/decodes. Offer the built-in editor only when native system information reports working-file editing available. Unsupported platforms keep preview access and refuse edit admission before capturing a baseline. Before opening a writable native editor, wait for close-listener registration. Failure leaves editing unopened and retryable; unregister a late listener if its request was replaced. | `file-media.spec.ts`, `file-content-entry.spec.ts`, `working-file-editor.spec.ts` |
| F41a LFS file details | `file-media.component.ts`, core `file_media.rs` and `lfs_fetch.rs` | On a selected pointer, inspect primary cache and local tool independently. A bounded cache file must match size and raw SHA-256 before the standard image rules can display it. Metadata, missing, oversized, unsafe and corrupt cases do not fetch or hydrate. A cache-only preview never grants mutation authority. Explicit fetch preview must match the side's pointer and current committed HEAD. Side, comparison or checkout retirement drops the review and UI result, not a transfer already admitted. Native rechecks HEAD, literal path, pointer and effective settings before fetching only the object into cache. Only a recognized Git LFS denial is reported as access denied; unknown transport errors do not establish availability. | `file-media.spec.ts`, core `file_media` and `lfs_fetch`, native `lfs-file-availability` and `lfs-image-preview` |
| F42 External tools | `file-tools-dialog.component.ts`, `file-tool-actions.service.ts`, native runtime | Launch review -> launch -> running/exited/failed -> result/save/stage/cleanup reviews -> closed/cleanupFailed; pending and uncertainty can coexist. | `file-tools.spec.ts`, native/core file-tool tests |
| F43 Configured programs | `configured-tools.service.ts`, panel | Absent/default or valid version -> decoded configuration; unreadable -> preserved/blocked; async validate -> persist -> activate. | Unit `configured-tools.spec.ts`, configured-tool renderer cases |
| F44 Appearance | `AppComponent`, `ui-zoom.ts`, native `display_environment.rs` | Read/normalize -> DOM/webview apply -> native projection -> persist; reset selected preferences; requested/applied/persisted differ. See [WSL display notifications](#wsl-display-notifications-f44n11). On Linux an effective `WEBKIT_DISABLE_COMPOSITING_MODE=1` supplies the document-start font flag before Angular bootstrap (N11). | `startup-fonts.spec.ts` checks typography, not timing; unit `app-theme.spec.ts` and `ui-zoom.spec.ts`, `font-layout.spec.ts`, native display tests |
| F45 Incoming links | `incoming-links-controller.ts`, link dialog, native inbox (N16) | Listener and inbox read independent; pending/overflow -> discover -> review/open/clone -> acknowledge; failures retain guard and pause fetch. | `incoming-repository-links.spec.ts`, `repository-links.spec.ts` |
| F46 Overlays/focus | `AppComponent`, dialogs, `OverlayController` | Closed -> open -> rendered/focused -> action/nested review -> dismiss -> opener/fallback; local scopes, not one global phase. See [toolbar dismissal and focus](#toolbar-menu-dismissal-and-focus) and [deferred menu ownership](#deferred-toolbar-menu-ownership). | Controller unit tests, characterization and context-menu/workspace/nested-review specs |
| F46a Previous local branch lookup | `AppComponent.findPreviousLocalBranch`, `command-palette.component.ts`, `previous_branch.rs` | Open branch palette → lookup pending → exact local ref selectable / unavailable / error. The read never switches branches. Results belong to one lookup, palette visit, repository visit, branch and HEAD. Typing retires the lookup and returns to ordinary search; closing or changing checkout retires late results. Enter while pending or unavailable cannot fall through to a different branch. | `previous-branch.spec.ts`; inline real-Git tests in `previous_branch.rs` for detached checkouts, local ref identity and linked-worktree history |
| F47 Pointer/resize/hover | `resize-pointer.ts`, `AppComponent`, `TerminalPanelComponent`, viewport components | Only an active resize owns document move/end listeners. Ignore foreign pointers; detach before releasing capture on finish, cancellation, capture loss, blur or teardown. Restore cursor and selection styles. Hover pause/timer is independent. | `resize-pointer.spec.ts`, `workspace.spec.ts`, `branch-panel-interactions.spec.ts`, `graph-scrollbar.spec.ts`, `diff-keyboard-scroll.spec.ts` |
| F47a List viewport | `ViewportSizeDirective`, reference and working-tree lists | Mount and observe -> scroll **or resize** -> update visible rows -> disconnect on unmount. Each working-tree pane retains its own scroll position. Selection, membership and native paging do not depend on mounted DOM. Check that the last row is reachable and resizing fills the viewport, not only that few rows mount. | `reference-list-virtualization.spec.ts`, `working-tree-virtualization.spec.ts` |
| F48 Markdown worker | `markdown-preview.component.ts`, `markdown-preview.ts` | New input clears old nodes/errors and marks the preview busy. Debounce 200 ms before worker creation; its two-second watchdog starts after creation. Replacement/disposal clears timers and terminates the owned worker. Limits are 128 KiB UTF-8 input, 6,000 conversion nodes and depth 24. Refusal, failure or timeout leaves the draft unchanged; these bounds are not paint deadlines. | Unit `markdown-preview.spec.ts`, `working-file-editor.spec.ts` |
| F49 Documentation/feedback | Documentation service/dialog, template banner | Topic selection -> manual opening -> success/error; copied/failed -> cleared; retry review -> restore focus. | `git-documentation.spec.ts`, unit topic tests, `commit-template.spec.ts` |
| F50 Signing diagnosis | `GitKhronosService`, native signing inspection | No result -> diagnosis -> available/attention/failed. The cache belongs to the repository, not the signing authority. The active read scope guards admission and publication: a new visit may start a check before the old one finishes; stale success or failure cannot replace the active result or clear its busy state. | `desktop:test-signing`, `commit-policy.spec.ts` |
| F51 Sparse checkout | `AppComponent`, core sparse commands | Edit -> set/disable confirmation -> apply -> refreshed/left-out-path warning/error; reapply is explicit and separate. | `sparse-left-paths.spec.ts`, core sparse tests |
| F52 Bisect | `AppComponent`, `GitKhronosService`, core marker inspection | Start review -> active with candidate, verified result, or unverifiable evidence -> reset. Candidate identity is not just HEAD. See [candidate, result and reset](#bisect-candidate-result-and-reset-f52). | `bisect-review-scope.spec.ts`, core bisect tests |
| F53 Graph-local navigation | `AppComponent`, pure graph helpers | Search expand/filter -> derived matches -> next/previous/select; reference pin/solo/hover and viewport navigation are independent. | `history-search.spec.ts`, unit graph-scroll tests, `graph-virtualization.spec.ts` |
| F54 JSON comparison | `json-preview.component.ts`, `json-preview-place.ts` | Mount side/mode -> restore place -> navigate/fold/search -> capture on replacement. Commit places use bounded history; transient places belong to the media object. Copy feedback is independent: latest click wins, and replacing the editor retires pending feedback, not the clipboard write. | `file-media.spec.ts`, unit `json-preview-document.spec.ts` |
| F55 Windows shortcut inspection and repair | `windows-launcher.service.ts`, `windows-launcher.component.ts`, native `windows_launcher.rs` | Menu open -> shared inspection -> complete/partial/failed -> refresh. Acknowledgement belongs to path and fingerprint, not the menu visit. Repair is separately reviewed; neither an acknowledgement nor successful inspection authorizes a write. | `windows-launcher.spec.ts` |
| F56 Workspace clone queue | `workspace-clone.component.ts` | Edit/import -> choose parent -> review -> running -> per-row results. Stop suppresses later dispatch; it does not cancel an admitted clone. See [Workspace clone queue](#workspace-clone-queue). | `workspace-center.spec.ts`, unit `workspace-clone-recipe.spec.ts` |
| F57 Application updates | `application-updates.service.ts`, native `application_update_model.rs` | Dialog and poller lifetime are independent of consent, verified package and durable install outcome. The WSL terminal handoff (N20) cannot prove installation. See [update intent and receipts](#application-update-intent-consent-and-installation-receipts). | `application-updates.service.spec.ts`, renderer `application-updates.spec.ts` |
| F58 Read-only merge preview | `merge-preview-dialog.component.ts`, core `merge_preview.rs` | Bind direction, ref names, tip OIDs and operation ID; revalidate tips before calculation and publication. A moved tip hides the result; cancellation suppresses late success. Only an explicit verdict means clean or conflicted. Unsupported or incomplete input yields **no verdict**, and zero conflict paths does not mean clean. No merge is applied. | `merge-preview.spec.ts`, core merge preview tests; see [dialog focus](#deferred-task-dialog-shell) |
| F59 Text composition | `text-value.directive.ts` on bound inputs and textareas | Ordinary input publishes the DOM value. Between composition start and end, the element displays provisional text but the filter or draft retains its previous value. Composition end publishes the current DOM value. This does not by itself guard a parent's keyboard shortcut. | `form-bindings.spec.ts` observes both the displayed input and the still-unchanged results during composition |
| F60 Incremental file filtering | `createIncrementalQuery` in `incremental-query.ts`; `AppComponent.revisionFileViews` and working-tree queries | Empty query drops the cache and returns the input rows. Same source array and query reuse the exact result; extending the query scans only prior matches. Shortening/replacing the query or changing the source array scans the full input. Requires an unchanged array and a predicate for which extending the query cannot add matches. Separate caches per view; never share matches across checkouts or staged/unstaged lists. | Unit `incremental-query.spec.ts` checks results, row visits and reference identity |
| F61 History action review | `AppComponent.confirmHistoryAction`, `history-review-dialog.component.ts` | Open captures action and checkout visit; reset starts a mode-specific preview. A newer preview or dismissed review retires the old reply. Confirmation checks the live owner and any required parent, checkout or preview evidence. Checkout before cherry-pick is a separate step: recheck the review and receiving branch before continuing. Only the same review can close or focus an error after completion. Native sequencer state remains separate (N04). | `history-review-loading.spec.ts`, `history-replay.spec.ts`, `ordered-revert.spec.ts`, `rebase-split.spec.ts` |
| F62 Selected commit edit | `AppComponent.submitCommitMessageEdit`, `commit-edit-form.component.ts` | Select one commit → capture review → edit → validate against target, checkout, branch and reviewed HEAD → submit once. A HEAD message-only edit uses amend; an author change or older target takes the rewrite route. After success, select the replacement only if the original review still owns the selection; the old HEAD is not required after the rewrite. Independent of the working-tree composer (F13). | `commit-edit-loading.spec.ts`, `commit-edit.spec.ts` |

F58 requires Git 2.39 or newer. It refuses shallow, partial or promisor
repositories, replacement refs, configured merge drivers or merge defaults,
and unrelated histories. The isolated calculation uses the target's committed
attributes. Before Git 2.43 the compatibility path limits the tree listing to
8 MiB and attributes to 512 files and 4 MiB total. Truncated output or more
than 5,000 conflict paths is incomplete, not a usable partial verdict.

## Native authority and durable protocols

| ID / family | Owner | States and transitions | Relevant coverage |
|---|---|---|---|
| N01 Repository/operation registries | Native `lib.rs` | Reopening the same canonical root reuses its session and reuses or extends watcher coverage. Renderer tab close does not release that session. Each operation has a separate registration: cancellation signals it; dropping its guard unregisters it. | Native checkpoint tests; renderer concurrency suites |
| N02 Git child/askpass/deadlines | Core `git_cancellation.rs`, `authentication.rs`, native authentication | Scoped -> child running/readers -> complete/cancelled/timeout/output-limited -> terminate/reap; prompt response/refusal/timeout -> cleanup. | Core cancellation/transport tests, native HTTPS/SSH scenarios |
| N03 Terminal exit join | Native `lib.rs`: `TerminalLifecycle::claim_exit`, `announce_terminal_exit`; `terminal_io.rs` provides cancellable I/O | Reader done and child reaped can arrive in either order; announce exit once only after both. EOF alone does not release a handle needed to retry cleanup. | Native `terminal_lifecycle_tests.rs`, renderer terminal lifecycle |
| N04 Git operation observations | Core `lib.rs`, `no_commit_replay.rs`, `rebase_split.rs` | Git markers -> independent observed operations; replay applying/conflicted/index and split preparing/active require exact OID/tree journals. | Core replay/split/revert/rebase tests; renderer characterization |
| N05 Branch finish journal | Core `branch_workflow_finish.rs` | ready -> checkingOut -> merging -> conflicted/next target -> tagging -> cleaning -> complete. Check record ID and revision; consume the revision before advancing a nonterminal command. A verified integration advances without replay; unclear Git evidence can pause for explicit retry because hooks may have run. Abort retains completed integrations, tags and recovery refs. Acknowledge only an unchanged terminal record with no active sequence. | Inline journal tests, `branch-workflows.spec.ts` |
| N06 Review capabilities | Native review stores and command modules | Published -> used or invalidated. Some owners reserve a slot during preparation or enforce a deadline; neither is universal. See [process-owned state](#native-process-owned-state). | Native file-tool/GitLab review tests; renderer stale-token tests |
| N07 Hosted fork journal | Core `hosted_fork_request.rs` | awaitingConfirmation -> acceptedPending -> metadataAvailable -> ready/conflict; unknown remains inspectable; acknowledge/archive exact record. | `hosted_fork_request_tests.rs` |
| N08 GitLab submission/journal | Native submission/session; core fork record/journal | Independent account lifetime, response, durable-storage confirmation, provider import and immutable successor revisions -> inspection/archive. | Native fork submission/recovery; core journal/reconcile tests |
| N09 Editor revision/recovery | Native working-file/recovery; core recovery/write modules | Current revision -> active write -> confirmed/uncertain -> new revision; committed/pending/corrupt recovery evidence -> reconcile/retire. See [publication and inspection](#linux-draft-recovery-publication-and-inspection-n09f39f40). | Native editor/recovery tests, core recovery tests |
| N10 External tool resources | Native file-tool runtime/reviews; core process model | Session launching/launched/failed/cleanupFailed; independent child running/exited/cancellation; reviewed result -> save/stage/cleanup. | Native/core file-tool suites |
| N11 Native startup/chrome | Native `lib.rs`, `startup_window.rs`, `display_environment.rs`, `wsl_accessibility.rs`, `window_recovery.rs` | Before GTK, default `WEBKIT_DISABLE_COMPOSITING_MODE=1` only on WSL with no inherited value and no `GIT_KHRONOS_WEBKIT_COMPOSITING=1` opt-out (renderer effect: F44). Separately, eligible WSL/X11 startup allows 600 ms for a session-bus lookup: continue without a usable address, otherwise re-exec once with the explicit address. Capture args before reveal. On WSL with software composition and one eligible display, map the real main window at its final geometry using the saved background; guard WebKit draws only until the initial navigation commits or finishes, then let WebKit request paint. Otherwise retain hidden construction and placement before reveal. The native incoming-link listener still precedes reveal on macOS. Second instance forwards URI. Linux [window recovery](linux-acceptance.md#recovering-an-existing-window) retains the WebView and respects modal dialogs. Only explicit confirmation arms reopening the installed binary after normal close, without replaying arguments; refresh is coalesced and persisted chrome is a projection. | Native incoming-link/display and WSL accessibility tests |
| N12 GitLab HTTPS | Core `gitlab_https.rs` | Validate origin -> connect -> response/refusal/timeout/cancelled; redirect refused; no automatic write replay. | `gitlab_https_tests.rs`, native GitLab fixtures |
| N13 Renderer process recovery | Native `renderer_recovery.rs` | On Linux an API-requested stop spends no budget. A crash or memory termination reloads unless three reloads remain in the rolling 60-second window; then exit with status 1. A reload exactly 60 seconds old no longer counts. An ordinary page reload is not a new native process. | Inline `RecoveryPolicy` tests |
| N14 External terminal handoff | Native `external_terminal.rs` | Resolve candidate -> spawn -> optional helper readiness -> hand off or try next candidate. On WSL, honor an explicit terminal preference; otherwise open the matching Windows Terminal profile in the current distro and repository. If the Windows launch fails, report it rather than silently switching to a Linux GUI terminal. The Windows Terminal helper reports launch before its best-effort attempt to raise a window; that report is not proof of focus. The launched terminal is user-owned, not a managed F37 PTY. | Inline launch/ready/fallback tests |
| N15 Repository watch coverage | Native `repository_watcher.rs`, `lib.rs` | On open/reopen discover current metadata paths and attach missing watches. Attachment does not itself prove event delivery or renderer refresh acceptance (F04). | Native watcher tests; `watcher-worktree-reopen` checks native notification and the rendered lock state |
| N16 Incoming link admission and automatic-fetch guard | Native `incoming_repository_links.rs`; renderer projection F45 | Receiving performs no Git or filesystem action. Ignore unrelated arguments; canonicalize valid requests, reduce invalid ones to one non-sensitive rejection payload, and deduplicate pending payloads. Queue at most eight entries. A further distinct arrival latches overflow without replacing an entry. Acknowledgement removes only the named ID; clearing overflow does not acknowledge queued requests. The guard stays set while either remains and fails closed on a poisoned lock. | Inline native tests for ordered and concurrent admission, stale acknowledgement, redaction and overflow; renderer `incoming-repository-links.spec.ts` |
| N17 Worker-scoped Git inspection | Core `git_cancellation.rs`, `no_lazy_fetch.rs`, callers such as `working_tree_summary.rs` | Enter a synchronous scope -> run nested reads -> restore previous scope on return or unwind. `inspect_within` retains the enclosing cancellation token and earlier deadline; independent threads do not inherit thread-local state. For an explicitly parallel recap the caller captures the cancellation context and establishes fetch-free policy on the worker separately. Neither policy changes the process environment. | `nested_read_keeps_the_outer_cancellation_and_earlier_deadline`, `no_lazy_fetch_scopes_are_reentrant_and_restore_behavior_after_unwinding`, parallel recap tests |
| N18 Offline exchange publication | Core `exchange_files.rs`, `bundle_exchange.rs`, `patch_exchange.rs`, `mail_patch.rs`, `source_zip.rs` | Generating or checking bytes does not publish an export. An exclusive file creation, successful sync, imported object, new recovery reference, scratch cleanup and renderer refresh have different outcomes. See [offline exchange outcomes](#offline-exchange-outcomes-f21f22f22an18). | Real-Git export/import and recovery-ref refusal fixtures in `bundle_exchange.rs`, selected export refusal in `patch_exchange.rs`, and renderer `bundle-exchange.spec.ts` |
| N19 Discard recovery receipts (Linux) | Core `discard.rs`: `read_recovery_state`, `recover_discarded_changes_with_hooks`, `update_recovery_record` | No marker/binding → captured; valid bound marker → restored; old empty unbound marker → legacy restored, not proof of capture identity. Before reversing a legacy restore, preflight the working files and bind its capture fingerprint. A pending publication, orphan binding or conflicting fingerprints is not authorization. Preserve an independent copy before mutation; update and verify both records independently afterward. A receipt failure after mutation is not a request to repeat the write. | Inline tests `legacy_recovery_state_is_bound_before_discarding_again`, `recovery_marker_publication_never_overwrites_an_existing_marker`, `discard_partial_failure_keeps_both_captures_and_recovers_completed_files`; `discard-recovery.spec.ts` |
| N20 WSL update authorization handoff | Native `update_authorization_terminal.rs`; outer installation F57 | Set up private channel → launch terminal → connect helper → dispatch package path → wait for reply. Only an X11 launch/connect failure may fall back to the configured terminal. No fallback on setup, dispatch or reply failure. Reaping a terminal launcher or hearing that the authorization agent registered is not an installer exit. Once dispatch may have occurred, inspect the package outcome instead of launching a second installer. | Inline native `application_update_terminal_fallback_cannot_replay_a_dispatched_installer`, `application_update_terminal_progress_is_not_an_installer_result` and `application_update_terminal_reply_distinguishes_agent_launch_and_exit`; these are protocol tests, not an interactive install |
| N21 Browser and file-manager handoff | Native `await_desktop_opener`, `open_with_linux_desktop` and `open_path_in_file_manager` in `apps/desktop/src-tauri/src/lib.rs` | Select the validated URL or registered repository path → spawn its desktop launcher. A monitored launch can fail at spawn, fail or succeed on an early exit, or outlast the observation deadline. In the last case, return handoff success and reap it asynchronously; do not infer a visible window, a loaded URL or eventual success. WSL browser attempts may fall back on early refusal. Linux monitors the file-manager helper; macOS/Windows file-manager paths acknowledge spawn, not exit. This is separate from shell/terminal selection (N14). | Inline native opener tests cover missing, failed, successful and still-running children; `native_file_manager_scenarios.py` checks refusal, explicit retry, exact path and unchanged checkout |

### Offline exchange outcomes (F21/F22/F22a/N18)

| Observable outcome | What changed; what to do next |
|---|---|
| An existing export destination was refused | The file was not opened for replacement. Choose a new destination. This differs from a write or sync failure **after** exclusive creation: the new file may exist and may be incomplete. Inspect it before retrying. |
| Separate mail-patch file export failed after creating its directory | Earlier messages may already have been saved and the current file may be incomplete. Native code does not recursively remove the directory: it cannot assume every entry still belongs to this attempt. |
| Bundle review succeeded | Native code verified the captured bytes and advertised tips against the repository. Review alone did not import the payload or create a recovery ref. Import rechecks the fingerprint, tips and chosen branch against a fresh capture. |
| Bundle object import or tip verification failed | Objects may already exist locally. The import does not intentionally move existing branches or update the working tree. A verified direct commit is required before publishing its new recovery ref. |
| Recovery ref creation failed after object import | Do not describe this as “nothing changed”. The selected object was imported but no new recovery reference was confirmed. Inspect the reported obstruction and prepare a fresh review. The real-Git `recovery_namespace_failure_is_explicit_after_object_import_without_moving_existing_refs` fixture verifies the imported object and unchanged HEAD. |
| Bundle capture cleanup failed | Cleanup happens after the operation and can fail even after success. The error reports the original outcome and capture path; inspect objects and refs rather than assuming rollback. |
| Recovery ref returned, subsequent refresh failed | The recovery ref is the result. Refresh the view; do not reimport to make the row appear. |

### Native module crosswalk

Start here for a Rust source file. Each stem is relative to the column's
crate `src/` directory, without the .rs suffix. These are navigation routes,
not claims that every helper holds mutable state: e.g. a validator can enforce
a transition without owning its lifetime. Both crate roots coordinate many
families; use the [managed roots](#native-process-owned-state) and the operation
under review to disambiguate. Test-only modules are evidence, not owners.

| Start with | Desktop (`apps/desktop/src-tauri`) | Core (`crates/git-core`) |
|---|---|---|
| `F28a` | — | `ci_job_logs` |
| `F28`, `F28a` | — | `github_read_response` |
| `F32a` | — | `gitlab_fork_remote` |
| `F24` | — | `gitlink_range` |
| `F28c` | — | `hosted_pull_filters` |
| `F29f` | — | `hosted_pull_templates` |
| `F29e` | — | `hosting_pr_commits` |
| `F29c` | — | `hosting_cleanup` |
| `F29d` | — | `hosting_reviewers` |
| `F27c` | — | `identity_scope` |
| `F28b` | — | `issue_branch` |
| `F15`, `F16` | — | `rebase_resume_comparison` |
| `F27`, `F28`, `F33` | `workspace_review_commands` | `workspace_hosted_reviews` |
| `F09` | — | `history_search/file_parents` |
| `N11`, `N20`, `F36` | `main` | — |
| `N01`, `N02`, `N04` | `lib` | `lib` |
| `N02` | — | `host_git` |
| `F57` | `application_update_model`, `application_updates`, `application_updates/installer`, `application_updates/transport` | — |
| `N20` | `update_authorization_terminal` | — |
| `F36`, `N02` | `authentication` | `authentication`, `authentication/diagnostics`, `authentication/lfs_configuration`, `git_failure_hints` |
| `F13`, `N02` | — | `commit_cancellation` |
| `N11`, `F44` | `startup_window`, `startup_window/software`, `display_environment`, `wsl_accessibility`, `window_recovery` | — |
| `N13` | `renderer_recovery` | — |
| `N15` | `repository_watcher` | — |
| `N14` | `external_terminal` | — |
| `N03`, `F37` | `terminal_io`, `terminal_output`, `terminal_directory`, `terminal_live` | — |
| `F37` | `terminal_history`, `terminal_history/storage/windows` | — |
| `F37`, `F43` | `terminal_profile_commands` | `configured_tools` |
| `F55` | `windows_launcher` | — |
| `F45`, `N16` | `incoming_repository_links`, `repository_link_commands` | `repository_link_inspection`, `repository_links` |
| `F42`, `N06`, `N10` | `file_tool_commands`, `file_tool_reviews`, `file_tool_runtime` | `file_tools`, `file_tool_model`, `file_tool_process`, `file_tool_snapshots` |
| `F38`, `N09` | `working_file_commands` | `working_file_bytes`, `working_file_edit`, `working_file_edit/stage`, `working_file_edit/windows`, `working_file_text` |
| `F39`, `F40`, `N09` | `editor_draft_recovery` | `draft_recovery`, `draft_recovery_editor`, `draft_recovery_inspection`, `draft_recovery_store` |
| `F18`, `N19` | — | `discard`, `discard_layout` |
| `F17` | — | `mixed_hunk_projection`, `mixed_stash_hunks` |
| `F18`, `N06` | `recovery_commands` | `operation_recovery` |
| `N02`, `N17` | — | `git_cancellation`, `no_lazy_fetch`, `process_pipe` |
| `N04`, `N05` | — | `operation_storage` |
| `N04`, `F61` | — | `no_commit_replay` |
| `F15` | — | `merge_rebase`, `rebase_split` |
| `F16` | — | `rerere_config` |
| `F20`, `N05` | `branch_workflow_commands` | `branch_workflow`, `branch_workflow_finish` |
| `F58` | — | `merge_preview` |
| `F07`, `F58` | — | `branch_comparison` |
| `F19` | — | `local_fast_forward` |
| `F19`, `F61` | `reference_commands` | `original_references`, `reference_actions`, `reference_rename` |
| `F46a` | — | `previous_branch` |
| `F19a` | — | `remote_checkout` |
| `F19` | — | `push_destination` |
| `F15`, `F19` | — | `merge_checkout_guard`, `pull_merge_guard` |
| `F23` | — | `worktree_actions`, `worktree_diagnostics`, `worktree_prune` |
| `F24` | — | `submodule_branch`, `submodule_checkout`, `submodule_deinit`, `submodule_remove`, `submodule_review`, `submodule_sync` |
| `F25` | — | `lfs_checkout`, `lfs_fetch`, `lfs_locks`, `lfs_objects`, `lfs_prune`, `lfs_tracking` |
| `F26` | — | `integrity` |
| `F21`, `N18` | — | `mail_patch`, `mail_patch/delivery`, `mail_patch/kernel_tools` |
| `F22`, `N18` | — | `bundle_exchange`, `exchange_files`, `patch_exchange` |
| `F22a`, `N18` | — | `source_zip` |
| `F16`, `F22a`, `F22b`, `N18` | — | `isolated_git` |
| `F22b`, `N18` | — | `subtree_split` |
| `F10`, `F19` | — | `fetch_options`, `fetch_refspec_scope` |
| `F17` | `stash_commands` | `stash_file_restore`, `stash_options`, `stash_overlap` |
| `F27`, `F18` | `repository_file_commands` | `repository_files` |
| `F12` | — | `ignore_rules`, `index_rename`, `unstaged_moves` |
| `F06`, `F12` | — | `working_tree_summary` |
| `F05` | — | `history_walk` |
| `F08` | — | `history_search` |
| `F07` | — | `commit_notes` |
| `F27` | — | `content_search`, `file_move` |
| `F10` | — | `backfill` |
| `F07`, `F27` | — | `revision_reports`, `porcelain_reports` |
| `F07` | — | `file_comparison`, `file_statistics`, `commit_file_moves` |
| `F41` | — | `file_content`, `file_media` |
| `F13` | — | `commit_template` |
| `F28`, `F29`, `F29a`, `F28a` | `hosting_commands` | `hosting`, `hosting_issue`, `hosting_threads`, `hosting_writes`, `hosted_suggestion_apply`, `ci` |
| `F30` | `hosted_repository_commands` | `hosted_repositories`, `hosted_clone` |
| `F31`, `N07` | `fork_commands` | `hosted_forks`, `hosted_fork_request` |
| `F32` | `fork_remote_commands` | `hosted_fork_remote` |
| `F33`, `N12` | `gitlab_commands`, `gitlab_note_commands` | `gitlab_projects`, `gitlab_project_locator`, `gitlab_https`, `gitlab_merge_requests`, `gitlab_note` |
| `F34` | `gitlab_clone_commands` | `gitlab_clone` |
| `F35`, `N08` | `gitlab_fork_commands`, `gitlab_fork_recovery`, `gitlab_fork_reviews`, `gitlab_fork_submission` | `gitlab_forks`, `gitlab_fork_dispatch`, `gitlab_fork_https`, `gitlab_fork_journal`, `gitlab_fork_journal_io`, `gitlab_fork_plan`, `gitlab_fork_reconcile`, `gitlab_fork_record` |

### Native process-owned state

To audit a new IPC lifecycle, start at the Tauri builder's `.manage(...)`
registrations in `apps/desktop/src-tauri/src/lib.rs`. State registered there
survives a renderer reload, but **registration is not persistence**. The map
below distinguishes the process owner from any disk record or Git fact it uses.

| Managed root | Look here for the actual lifetime |
|---|---|
| `ApplicationUpdates` | F57: the runtime, persisted preferences, verified package and installation receipt have different retirement rules. |
| `MailDeliveryReviewState` | F21/N06: one pending Unix mail review across repositories. Preparing another replaces it. The five-minute cleanup removes only the token that scheduled it. |
| `AuthenticationState` | F36/N02: a request ID owns one waiting reply channel, not the Git operation outcome. |
| `EditorState` / `RecoveryState` | F38–F40/N09: live editor contexts differ from the Linux recovery store and its persisted copies. |
| `GitLabAccounts` | F33: connecting reservations, registered sessions and a session's current operation are distinct. Disconnecting an account is not undoing a provider write. |
| `GitLabForkReviews` / `GitLabClonePlans` | F34/F35/N06/N08: preparatory slots and one-use reviews are not saved provider outcomes. |
| `FileToolState` | F42/N10: Linux launch reviews and running sessions are separate; an unsupported platform's placeholder does not imply a launch is possible. |
| `AppState` | Repository sessions, reviews, work, watchers and the incoming-link inbox are indexed below. |

| Within `AppState` | Lifecycle boundary |
|---|---|
| `repositories`, `repository_watchers` | N01/N15: canonical-root session reuse versus metadata watch attachment; neither is the active renderer tab. |
| `incoming_links`, `active_operations`, `terminals` | N16, F11/N01, F37/N03 respectively: pending external requests, cancellable work, and PTY sessions. |
| `discard_plans`, `reset_plans`, `discard_recoveries` | F18/N06: a fresh preview replaces its repository's prior plan of that kind. A recovery identity is not a preview token. |
| `hosted_write_plans`, `hosted_fork_reviews`, `hosted_fork_remote_plans`, `hosted_clone_plans` | F29–F32: prepared writes, provider fork requests, local remote changes and clone destinations have different owners. |
| `branch_workflow_plans` | F20/N05: an in-memory preparation is distinct from an on-disk finish journal. |
| `next_id`, `next_terminal_id` | Identity allocation, not an operation phase or completion count. |

Within each `RepositorySession`, the path and operation lock identify the
checkout and serialize protected work. Page limits and the history cursor
have independent lifetimes: history grows its limit by the number of commits
returned, while status increases its limit only after a successful larger
read. Changing checkpoint visibility builds a snapshot and replacement cursor
before installing the new setting; the failed read is not a successful toggle.

Two link policies are deliberately separate. A pending inbox guard forces
fetch-free reads **and** pauses automatic fetch across sessions. Opening a
link also sets both flags for that repository. Once the global guard clears,
explicit Resume clears only its automatic-fetch pause, not its fetch-free
read policy. Ordinary manual Fetch is a separate user action.
`checkpoint_visibility_obeys_repository_read_policy` tests both sources of
the read guard; `repository-links.spec.ts` covers the user-visible distinction.

For example, discard/reset can reject a replaced preview as stale without
any clock expiring. In contrast, mail delivery checks an expiry and hosted
writes consume their plan before dispatch. A single generic “expired → retry”
handler would lose both the cause and the safe next action.

### Terminal admission and I/O

Pinning and shell liveness are independent. A new tab is unpinned; pinning
records display metadata for the canonical checkout path, not a native
session ID. Unpinning leaves the current tab alone. Hiding or switching
repositories is not closing. Explicit close forgets a pin after native
close succeeds, or immediately for a dormant ordinary tab. Panel destruction may
release live sessions, never the saved layout. A shell title can contain
commands; never seed the name editor or saved layout from that title.
A pinned tab may have an explicit display name alongside its generated
fallback. Save only after normalization and a successful layout write.
It follows the pin through profile repair, detach and reconnect, including
history and end prompts. Returning to automatic naming removes the override
and allows subsequent shell title events. Neither action writes to the PTY.
New background and ordinary tabs skip fallback labels already in the
panel, including dormant pins. Long profile names truncate before the
number so the saved label still distinguishes jobs in end prompts.

On restart, consult only the active checkout after its status scan. A
visible saved panel can load without moving focus; hidden panels load on
request. A manually opened panel follows repository navigation unless
the destination has a hidden pinned layout. In that case leave it hidden:
neither create a panel nor reconnect a background job until requested.
An already attached hidden client stays attached.
Restore pinned tabs in order as dormant tabs. The selected pin
or first remaining pin is active. No output, command, argument vector,
environment or PTY handle is fed into a restored terminal. **Start new shell** requests a fresh
native session in the current checkout using the current matching profile
or, for a system-shell pin, the system shell. A missing profile cannot
silently select a default. On a dormant tab with a missing profile, an
explicit replacement changes only the profile and generated label. It
preserves pin identity, folder and retention, and does not start a PTY.
A background pin must first be confirmed missing. A failed layout save
leaves the original choice in place. The stored path is not a launch authority.

On Linux (including WSL), pinning and subsequent PTY output schedule
coalesced reads of the registered child’s working directory. Native code
holds the original process directory handle, matches the repository and
session, and reports only paths within the checkout. The renderer ignores
stale pin responses. Unavailable observations (including other platforms)
leave the last known folder unchanged. No prompt or escape sequence is
parsed for paths. On explicit restart a saved subfolder must still be a
canonical directory inside the checkout; refusal leaves the pin intact.
**Start at repository root** is a separate choice. Profile arguments
always use the checkout root, independent of the selected working directory.
See `terminal-pins.spec.ts` in the renderer unit and browser suites.

**Saved output (F37).** Pinning is independent of retaining output. A
pin can opt into 100 or 500 rows. Only an explicit enable creates the
native record. Pin metadata holds the limit, never the text. Dormant tabs
do not read output until **Terminal history** is opened. A fresh live tab
with retention enabled reads its prior snapshot once, then coalesces
parsed buffer changes. Each ordinary save combines the original snapshot
with the current screen and scrollback, not with the last save. Keep a
contiguous suffix of whole rows (at most 4,000 styled runs and 64,000
UTF-8 text bytes). Show truncation even if no complete row fits. The
read-only view uses text bindings, never xterm input, markup or link
targets. Selecting a different terminal, minimizing or hiding the panel,
or switching away from its checkout queues a checkpoint for the outgoing
pin without waiting for the periodic save or blocking activation.
Other pins keep their own save schedules. This checkpoint covers only
parsed output and does not guarantee durability if the process exits
before native storage completes. On window blur, pending parsed output
queues a checkpoint even if the initial read or a prior write is in flight.
Repeated blur events
share a queued checkpoint; clearing retention cancels it before dispatch.
Reopening the history view queues a save of that pin's pending
parsed output after any in-flight write, then reads native storage. A failed
save leaves the previous snapshot readable with a warning. The next
explicit history open or live detach retries the parsed display even
when the shell has been silent. Only fresh output schedules another
periodic attempt. If the initial snapshot could not be read, explicitly
opening history retries that read inside the checkout queue before
saving parsed output. Detach also retries a missing baseline once in
that queue, using the display frozen before terminal disposal. Never
substitute an empty snapshot or enable
storage on retry. Clearing during recovery cancels the pending save.
A successful write clears that pin's warning. Dormant pins
only read; opening history never enables retention. Closing a repository
freezes pending parsed output for its opted-in pins before panel disposal.
While the app is running, a reopened panel queues history operations behind
that final save by checkout path, even if its native repository ID changed.
Other checkouts do not share the queue. This is not a shutdown durability
guarantee.

The main window uses a registered checkout and pin ID. Unix stores
bounded records in private application data outside the checkout. Native
Windows uses the same content validation, consent, size and pin limits.
It protects the serialized output with user-scoped DPAPI before writing
even a temporary file. The checkout and pin hashes bind each record.
Hold the directory chain without delete sharing and reject reparse points;
serialize checkout access with an exclusive sibling lock. Refuse failures
rather than falling back to plain text. This does not enable tmux.
Clearing cancels observers and queues deletion
behind pending writes. A write cannot recreate an absent record. Failed
deletion keeps the pin available to retry. Before awaiting deletion the
panel replaces each affected numeric limit with `clear-pending` and
persists that layout. Only numeric limits start observers. Even after
restart, pending pins offer deletion retry instead of resuming storage
or loading old output. If layout storage fails too, report the failure:
the in-memory stop alone cannot guarantee persistence across restart.
Clearing the checkout disables
all its observers, not another checkout's. Explicit close of a live tab
first requires successful PTY cleanup. If output deletion or layout removal
then fails, keep a dormant pin and offer retry, even for the last tab.
Retry finishes storage cleanup without ending the job or closing the PTY
again. Close-all stops on this retained tab. See `terminal_history.rs`,
`terminal-history.spec.ts`, `terminal-history-journal.spec.ts` and the packaged terminal-profile restart suite.

**Background pin (F37/N03).** Explicit new background tab → check
availability → persist a fresh pin → create one detached server → attach
its PTY client. No create on restore or retry. A registered canonical
checkout, native application data path and pin ID determine the private
server and socket. Neither renderer state nor a saved program is an
executable authority on reconnect. A failed client open can leave a
recoverable job, so keep its identity. Only the selected, visible pin is
probed. A pending probe follows the same dormant tab, pin and background
session across history setting changes. Use the current settings when
attaching; discard replies for closed or replaced tabs. While the history
view is open, show the result without attaching underneath it. A running,
detached session may attach automatically once without focus. If its
initial running result arrives after the pin is deselected or the panel
is hidden, minimized or inactive, probe again on return before attaching.
The same applies if visibility changes during listener registration before
automatic attach is dispatched. Explicit detach stays manual; a busy or
unavailable server requires an explicit retry. Missing
offers only a fresh ordinary shell. A profile change does not replace a
running job. The registry refuses concurrent clients for the same pin.

PTY exit is not proof of job exit. Detach tears down the client and
preserves the pin. If the client exits while history is being enabled,
apply the confirmed choice to that same pin without observing the disposed
terminal. An unexpected disconnect probes the backend without
restarting it. An explicit end targets the exact session, then closes
the PTY, then forgets saved output and the pin. For an unverifiable
dormant session only, confirmed Forget removes output and the pin without
ending the job. Failed cleanup keeps the recovery identity and requires
confirmation again. Close-all never substitutes Forget; it snapshots this
checkout's tabs and stops at the first refusal. An attached unpin first
selects end-on-disconnect; repinning saves the recovery identity before
restoring the longer lifetime. If a native lifetime change fails with the
pin still saved, keep the recovery identity but warn that quitting may
stop the job. Do not offer detach until the existing client confirms
background mode. Retry sets the lifetime only; it never starts a shell.
Live history, only when separately
enabled, samples the attached screen and merges overlapping rows.
Compare against the last successfully saved display of this attachment,
not the start of accumulated history. Skip unchanged leading rows on an
in-place update or a longer suffix-to-prefix overlap on scroll. A failed
save does not advance this display. Do not persist a second snapshot.
A detach or unexpected disconnect freezes the last pending parsed display
before disposing the client. The journal orders that save after prior
writes and before a subsequent clear or reattach read. This cannot recover
unparsed bytes or intervening output while detached. See `terminal_live.rs`,
`terminal-pins.spec.ts` and `native_terminal_live_scenarios.py`.

Desktop default, configured and live PTYs use one bounded native FIFO per
session (32 × 8192 bytes). Before mount or under a slow consumer, a full
FIFO blocks only its producer. One outstanding read per mounted screen
checks the session and open request. The renderer overlaps reads with
xterm parsing while at most 1 MiB and fewer than 32 batches are pending.
One last read can add up to 256 KiB (1.25 MiB hard limit). Only xterm parse
callbacks return credit. After each response, an inactive, hidden or
minimized screen waits until fewer than two batches remain before reading
again. A switch never discards pending output. The visible active screen
uses the full window. Bulk writes wait at most one 24 ms timer interval
before submission; small arrivals (<1 KiB) flush the queue immediately in
order. Writes use 32 KiB views so parsing can yield between slices; the
last slice acknowledges the batch. Idle, exit and native interruption drain all pending writes. Closing
a screen cancels its timer and wakes any blocked reader. If an intentional
detach or close cancels a read, the close result owns the retry UI.

The leading byte identifies idle (0), data (1),
reaped EOF (2), or interruption (3). Final batches can carry data too.
Read failure or a missing reply disables input and offers close, never
synthetic exit or replay. Explicit close drops the receiver, even on cleanup
failure; the process handle remains retryable. Abandoned streams expire
after 60–120 seconds. Renderer dismissal releases its own screen.

Only legacy event callers need both subscriptions ready before open.
Registration failure admits no open; retry must not duplicate listeners.

While open is pending, buffer early events by session ID only when they
carry this open request's correlation ID. Other sessions cannot fill this
buffer. Identifying the session does not make xterm ready: retain arrival
order through mount and
drain before live delivery. In particular, output A before the open reply,
output B between reply and mount, then exit must reach the owning tab as A,
B, exit exactly once. Hidden tabs still receive their own output; settled
non-owners ignore it. The native 8 KiB chunk size and xterm scrollback do
not establish an aggregate byte bound for the owner's pending output.

Input is serialized per session. A rejected write invalidates the queued suffix;
starting close also invalidates pre-close input, even if close is refused.
Only fresh input can resume. If native open succeeds but xterm mount fails,
the panel retains the session ID for cleanup. A failed cleanup blocks new opens
until **Retry closing terminal** succeeds. `terminal-lifecycle.spec.ts` exercises
held writes, refused close and failed startup cleanup.

### Linux draft recovery: publication and inspection (N09/F39/F40)

`RecoveryDraftStore` writes recovery storage, **not the working file**. A
new sequence goes into an exclusively created `.next` entry. After syncing
it, the store rechecks the directory, original record, pending identity and
contents before renaming it to `.json` and syncing the directory. An
interruption can leave either or both copies. Presence of `.next` alone
means neither “committed” nor “safe to delete.”

| Evidence for one draft ID | What the store can do |
|---|---|
| Valid committed copy, no pending copy | Read it; an identical same-sequence save is idempotent. A different same/older sequence must not replace it. |
| Valid pending copy alone, or a newer valid pending copy with the same binding | Load the pending copy as pending evidence. A subsequent persist refuses to overwrite an unfinished snapshot. |
| Both valid, same binding, committed sequence newer (or equal and identical) | Prefer the committed copy when loading. That preference does not authorize removal of the pending copy. |
| Conflicting bindings, different contents at the same sequence, or unreadable data | Do not pick a winner by filename or modification time. Preserve the evidence for inspection. |

A draft ID and path alone are not discard authority: sequence-based deletion
rechecks the reviewed sequence. Storage limits refuse further saves rather
than evicting an unrelated draft. See the interruption, conflict, stale
discard and limit cases in `draft_recovery_store.rs`.

### What crash recovery can restore

The Linux N13 policy decides whether to reload the renderer or exit the process;
it does not flush drafts or certify operation outcomes.

| Evidence before failure | Renderer reload | Process exit and restart |
|---|---|---|
| Commit draft held in renderer memory | A tab switch can preserve it, but a reload creates a new renderer; do not promise restoration. | No recovery guarantee for memory-only edits. |
| Working-file recovery snapshot | Inspect native recovery evidence (F39/F40); the admitted write and latest unsent text are not acknowledgements. | Inspect the persisted inventory. An unsent edit has no native receipt, and the outcome of an in-flight snapshot is unknown until reconciled. |
| Native mutation already dispatched | Losing the renderer reply does not undo the command. Reconcile against native state; do not redispatch. | Inspect Git and any operation-specific durable evidence. Where evidence is insufficient, the outcome remains unknown, not safe to replay. |
| App-managed terminal (F37) | A crash need not run panel destruction. A native PTY may outlive its renderer; reload proves neither close nor reattachment nor shell-command completion. | Handle/child survival is not established by the renderer recovery tests. Do not replay input or treat the user-owned external terminal (N14) as a managed session. |

## Delivery and tooling protocols

These are inventoried, not migration targets in the renderer refactor. The
installer/package-transition files must not be modified by this task.

| ID / family | Owner | States and transitions | Relevant coverage |
|---|---|---|---|
| D01 Build receipts/cache | `tools/build-linux-package.sh`, `tools/package-build-receipt.mjs` | Refuse writer-lock contention even across separate Cargo targets: renderer and notice outputs are shared. Under the lock, local/Jammy Debian builds go from owned pending attempt to verified outputs and an atomic completed receipt. Jammy AppImage rebuilds and checks its artifact without a Debian receipt or build input ID. Optional Jammy link diagnostics require a fresh private directory; AppImage attribution requires exact packaging replay and does not confer signature status. | `tools/package-deb.test.mjs`, `tools/qualify-appimage-notices.test.mjs` |
| D02 Installer/package manager | `install.sh`, `tools/manage-linux-package.sh` | Validate -> select source/download/local -> verify -> fresh/legacy/already-present transaction -> install/uninstall -> inspect/cleanup. | Installer/package tests |
| D03 APT guard parser | `tools/guard-linux-package-transition.sh` | Version header -> config frame -> terminator -> allowed action records -> required app action -> accept, otherwise refuse. | Package-transition tests |
| D04 Validation resource ownership | `tools/run-validation.mjs`, `owned-command.mjs`, native harness | Started evidence -> owned child -> exit/abort -> graceful/forced cleanup -> reaped/pipes closed -> one report. Focused installed qualification has a separate plan and receipt below. | Owned-command/validation/native harness tests |
| D05 CI/release | `.github/workflows/ci.yml`, `release.yml`, `publish-signed-debian.yml` | Validate tag/version/ancestry -> build once with pinned trust -> qualify unchanged package -> sign offline -> verify exact assets read-only -> protected publication. Ordinary CI does not publish. | Workflow definitions and package tests; no live CI audit implied |
| D06 IPC generation | `tools/generate-ipc.mjs`, Rust exporter, contracts | Rust schema -> Specta -> AST adapter -> generated bindings -> freshness/type checks; request/event lifetime remains caller-owned. A bridge rejection alone does not prove a mutation never ran. | `contracts:check`, generator tests, unit `ipc-contract.spec.ts` |

For a **local Debian** build, distinguish three outcomes:

1. **Full package hit:** No pending attempt; source checksum, workspace, Cargo
   target, build configuration and output digests match. Skip Tauri; the outer
   package task still verifies the archive. The receipt hashes the executable
   and selected Debian archive. Its loose renderer entries are `index.html`
   and the license file, not every deferred JS chunk; it does not certify a
   separately served `dist` tree.
2. **Backend reuse on a package miss:** With no pending attempt, matching backend
   identity, configuration and executable digest skip only the explicit desktop
   clean. Tauri still builds the package.
3. **Conservative rebuild:** Missing or mismatched evidence does not authorize
   reuse. A live pending owner refuses a competitor; a dead owner permits a
   new attempt, not reuse. Configuration includes the compiled publisher-key
   fingerprint and explicit Rust overrides; timestamps alone are insufficient.

The local core checksum includes the private Git hex adapter. Both crates
consume the input ID so a backdated adapter edit invalidates compiled
dependents. A renderer-only edit still permits native library reuse.

An output digest identifies the package bytes, not an immutable source tree.
Task supplies the starting source checksum; the wrapper rechecks itself, not
every input, before recording completion. The writer lock excludes competing
packagers, not editor saves. Use quiescent sources or a fixed snapshot when
attributing a package or comparing build time to a particular source revision.

For a detached validation run (D04), hand off its run directory, command and
source mode. Successful `start` means the directory was claimed and
`preparing.json` published; `started.json` records child admission. `status`
prefers the terminal result; otherwise it checks owner identity and rechecks
for a result before declaring stopped-without-result. An unverified owner or
advisory progress is not a verdict. `status` can succeed while describing a
failed run: use `wait` on the existing directory for the exit code rather than
starting duplicate work. Live mode observes working files. `--guard-source`
compares endpoints, not intermediate or ignored edits; `--snapshot REF`
resolves a commit before detachment.

Focused installed qualification is **not** a detached Nx run.
`tools/run-focused-installed-acceptance.mjs PLAN PACKAGE.deb NEW_OUTPUT_DIR`
preflights the runner, target distribution, package and installed identity
before allocating evidence. It freezes `focused-plan.json` in a new directory;
`progress.json` is advisory. An ordinary lane failure can leave later lanes
eligible to run; a signal, spawn error or exit code ≥128 stops dispatch.
Even zero exits are insufficient: final `run.json` needs every planned lane
to succeed, verified lane reports covering the requested scenarios, and the
unchanged package digest. A pass qualifies only that plan.

An eligible upstream `dev` renderer CI shard (D05) may reuse a prior pass
without executing browser cases. The runner still resolves its plan: the
tree/runtime/image, shard and worker key, case count and plan digest must
match the receipt. A miss runs with Nx cache skipped and retries disabled;
only complete progress with one passing attempt per case qualifies for saving.
Report reuse with the originating run and attempt, not fresh case timings.

## Already-explicit state: preserve, do not rewrite

| Type | Owner | Existing states/role |
|---|---|---|
| `FileToolSessionPhase` | Native `file_tool_commands.rs` | Tool session launch/failure/cleanup phase; separate from child process. |
| `SubmissionPhase` | Native `gitlab_fork_submission.rs` | Submission acknowledgement, rejection and storage uncertainty. |
| `BranchWorkflowFinishPhase` | Core `branch_workflow_finish.rs` | Durable multi-target workflow phases and recovery. |
| `GitLabForkPhase` | Core `gitlab_fork_record.rs` | Durable provider observations, not permission to replay. |
| `HostedForkPhase` | Core `hosted_fork_request.rs` | Awaiting/accepted/metadata/ready/conflict observations. |
| `FileToolProcessState` | Core `file_tool_model.rs` | Running/exited process evidence independent of session phase. |
| `EditorStage` | Native `working_file_commands.rs` | Staging acknowledgement independent of disk-write outcome. |
| `WorkingFileWriteStatus` | Core `working_file_edit.rs` | Confirmed versus uncertain working-file write. |
| `HostingState` | Core `hosting.rs` | Hosting classifications; an enum need not be a temporal machine. |
| `DraftSnapshotState` | Frontend `editor-draft-snapshots.ts` | idle/pending/saving/saved/failed, with serialized generation-bound effects. |
| Dialog/view/action unions | Local frontend owners | Keep existing domain-specific modes and reviewed action identities. |

Independent persisted disclosure preferences (`changesOpen`, section visibility,
branch/tag/stash groups), form fields, pure derived geometry, content kinds and
ordinary user options do not need lifecycle controllers.

## Validation and safe continuation

Choose the cheapest build that answers the question; do not substitute its
result for a different artifact:

| Need | Build or development loop | What it does not prove |
|---|---|---|
| See a renderer edit | `task preview` for live browser feedback; `task dev` for live Tauri development | Development assets are not checked production assets. |
| Iterate on production-mode renderer assets | `pnpm nx run desktop:watch-renderer` writes to `dist/watch/desktop` | The watch loop does not run the production checker or budget reporter. |
| Check production renderer output and size budgets | `pnpm nx run desktop:build` | Emitted bytes are not startup latency or an installer. |
| Run the optimized native executable | `task build` (no bundle) | Does not qualify an installed app. |
| Distribute a Linux package | `task package:deb`, `task package:ubuntu` or `task package:appimage` for the intended flavor; qualify the unchanged artifact (D04 describes focused installed Debian qualification) | A local build does not establish Jammy compatibility. Keep the eligible local launcher linker cache off the Jammy build. |

For fast feedback, preview `pnpm test:changed`, inspect selected and omitted
paths, then use `pnpm test:changed --run`; broad fallback execution requires
`--allow-full`. A `--path` subset does not cover unrelated working edits.
For example, `desktop:e2e:diff-workspace` checks renderer behavior, not native
latency; `contracts:fast-check` checks the adapter, not Rust exporter freshness.
Use focused checks for diagnosis and the broader gates below for integration.

Report an Nx cache hit, reuse of the renderer-unit runner's trusted success
marker, and actual test execution separately. An outer hit skips the runner.
The outer `desktop:renderer-unit-test` inputs and the inner marker must both
include root `angular.json`, which `production-renderer.spec.ts` reads.
`desktop:check` must key on root `rustfmt.toml` because it runs
`cargo fmt --all -- --check`. Reuse keyed to the relevant configuration is
not a fresh renderer test or formatter execution.

Match the measurement to the claim:

| Evidence | Interpretation |
|---|---|
| Source limit | Bytes, mounted rows or a timer bound work or schedule it; none measures elapsed interaction time. |
| Renderer observation | Separate dispatch, reply, publication, visible row and next-frame callback. A watcher can dispatch status before the timer; a frame callback does not measure paint. `expectGraphLayout` probes, polls transient geometry, and reports persistent invalid geometry. The delayed-reply and missing-cell controls in `graph-layout-readiness.spec.ts` test the helper, not a UI deadline. |
| Extracted packaged executable | `tools/run-native-performance-comparison.py` interleaves matched fixtures from digest-pinned baseline/candidate packages. By default it launches extracted bytes, not the installed application. |
| Installed interaction | Use `native_acceptance.py --installed` and retain the receipt with `installedExecutable: true` and verification of the system executable and desktop entry against the package. A package digest alone establishes neither installation nor desktop integration. |
| Developer feedback | Record selected cases, cache state, time to first actionable result and total wall time. Compare matching case IDs with `tools/compare-renderer-case-timings.mjs`; a shorter suite is avoided work, not a faster equivalent build. |
| Build wall time | Record artifact flavor, input identity and cache outcome. Compare cold builds, verified no-change hits, renderer-only edits and native edits separately. Time qualification separately from building. |

For graph timing, separate raw harness `firstGraphMs` from `graphAfterSeedMs`
(excludes fixture seeding) and `graphAfterProcessLaunchMs` (also excludes
prelaunch preparation). Faster seeding or preparation need not shorten the
post-launch wait. Hand off receipt paths, sample counts per cohort and any
missing optional observations; missing is not zero. The runner defaults to
two samples per variant; `tools/compare-native-performance.py` emits p95 only
with at least 30 samples in that cohort. For graphics comparisons, record the
effective compositing mode in both variants before attributing a difference:
distinct launch environments can produce the same policy (N11/F44).

Before each subsequent migration: characterize its acceptance and teardown
predicate, keep old UI accessors as read-only projections, then run the
repository's Nx targets (`desktop:test`, `desktop:check`, `desktop:build`,
`contracts:check`) and the affected renderer specs. There is no configured
standalone lint target; Rust Clippy is part of `desktop:check`.

The implemented Git operation model retains independent operation families in a
collection, with deprecated legacy fields derived from the new representation.
It preserves the replay detector's existing precedence, not every raw marker.
Preserve this compatibility boundary when extending it.
Regenerate, never hand-edit, `libs/contracts/src/native.ts`.

At IPC dispatch (D06), recursive argument validation rejects unsafe numbers
before invoke: no request was sent. A native rejection is passed through;
interpret the native operation's outcome. If native resolves successfully
but recursive response validation rejects an unsafe number, the renderer
cannot accept the reply and the write may already have happened. Reconcile
native state rather than replaying the mutation (`safe-json.ts`, `dispatch.ts`,
`ipc-contract.spec.ts`).

For asynchronous reads, preserve prior payload/guard behavior on failure and
context retirement. Listener connectivity, initialization readiness, pending
inbox guard, and loading phase are separate dimensions. Do not apply a generic
idle/loading/ready/error type to uncertain writes or cancellable searches
without retaining their domain-specific outcomes.

The inventory is comprehensive at the lifecycle-family level of the static
audit, not a proof over all interleavings. Only the ownership migrations above
are implemented. Other overlays and async loaders (including tracked-file search,
history, details, recovery reads and diagnostics) remain with their current
generation/context guards. Their inventory entries identify existing tests and
risks, not a completed migration or new exhaustive characterization. These
domain-specific migrations require separate behavioral coverage; no generic
state wrapper should erase error distinctions, accepted writes, or capabilities.

### Deferred overlay styles

Preferences, Repository Management, and Activity Logs load their content
styles with their deferred components. Selectors are scoped to the component
host, including embedded panels. Shared modal form and shell rules and
launcher/status controls remain in the startup stylesheet. The Preferences
shell still styles loading and failure states when its feature chunk never
arrives. Activity Logs has a non-modal loading/error panel. Closing it while
loading retires the open request without discarding log entries; a late chunk
cannot reopen it or take focus from a different control. Repository Management
also keeps an eager loading/error shell. While
the request owns the modal, Tab stays in the dialog and background Git
shortcuts are ignored, including in the gap before the module renders. Escape
retains drafts and returns focus only to the current request's opener.
The stash action menu also loads on demand. Its root shell owns anchor,
keyboard dismissal and repository/request identity before the chunk loads.
Positioning refits the rendered actions against the original anchor, and a
retired menu or failed chunk cannot submit a stash action.
The branch-drop menu also loads on demand, with a root-styled failure notice.
The drop owns the repository path and ID and the source and target branch
tips. A changed snapshot retires it, and comparison results must match both the
active drop request and its tips; a native comparison detecting newer tips
retires the review even before the snapshot changes. The rendered menu refits
after late comparison text without retaking focus.

Both a direct drop and the merge/rebase chooser send the receiving and source
branch names and tips to native before switching or integrating. The native
repository operation lock serializes app mutations; Git resolves only exact
local refs, checks both tips and the receiving HEAD just before integration,
and integrates the verified source commit rather than a moving source name.
An ordinary checkout does not require this review. If checkout succeeds but a
tip then changes, the app can remain on the new branch without integrating.
This is not a transaction with external Git processes: another process can
still change the receiving HEAD or ref between validation and Git acquiring
its own locks. The integration command continues to rely on Git's checks for
worktrees, local changes, conflicts, and history ancestry.

`deferred-overlay-styles.spec.ts` covers the deferred layout, and
`integration-dialog.spec.ts` covers ownership and the checkout handoff.
`branch_comparison_tests.rs` uses real Git repositories to verify unchanged-tip
integration and refusal of moved tips, detached or different HEAD, and nonlocal
refs with colliding names.

Recovery History owns its deferred layout and retains an eager, dismissible
loading/error shell. Both phases consume workspace keyboard shortcuts and
restore focus only if no newer surface took it. A distinct open request owns
the repository path and ID, capture/ref query state and focus callbacks.
The lazy dialog owns filtering, inline drafts, keyboard handling and confirmation.
The workspace opens repository reads alongside the import. Each opening gets
a distinct dialog even if close and reopen occur before the next render.
Closing invalidates pending reflog and saved-operation capture reads; a stale
success or failure cannot populate or announce errors in a reopened history. A still-open
review from another repository reports the mismatch and refuses mutations.
Escape in a focused inline review cancels it and returns focus to its action
without closing Recovery History or changing its search. Escape outside an
inline review dismisses the history.
The nested discarded-change history remains an independent dialog.
`operation-recovery.spec.ts`, `discard-recovery.spec.ts`, and
`deferred-overlay-styles.spec.ts` cover these boundaries.

### Application update intent, consent and installation receipts

Application updates are application-global, not a repository mutation lifecycle.
`application_update_model.rs` separates offered/verified package state, automatic
consent epochs and accepted installation receipts. Manual actions do not require
automatic consent. Opt-out retires future automatic intent but cannot discard an
already admitted install's actual outcome. A durable prepared receipt precedes
OS invocation; uncertain persistence or installer outcome blocks automatic replay
across restart. If a final native-activity check finds new work before any OS
invocation, the same worker may durably retire its own still-matching prepared
receipt. That leaves the verified package available for a fresh attempt when
idle. If the stored proposal changed or durable retirement cannot be confirmed,
the in-memory updater remains uncertain and blocks replay. A process that
crashes before retirement still leaves a receipt for recovery.
Native installer outcomes and package/version observations, not a download or
renderer acknowledgment, govern installation confirmation. Worker failure after admission becomes
inspectable uncertainty rather than an indefinitely busy UI; late worker failure
cannot overwrite an already confirmed native outcome.

The native controller owns HTTPS sources, pinned publisher trust, opaque offer
IDs, bounded downloaded bytes, signed-version verification and installer paths.
An interrupted or mismatched download cannot retain installable bytes or create
an install receipt. A download retry starts a fresh transfer for the same
reviewed offer. A new accepted check retires that offer and its bytes, and a
late response from an earlier read cannot make a newer offer installable.
Read-only package inspection has output/time limits and owns its decompressor
process group. Linux authorization uses fixed OS programs and the registered
system authentication agent; the app does not collect passwords. On WSL, a
terminal can host the OS agent. `with_terminal_fallback` permits one alternative
to the preferred X11 terminal only if launch or helper connection fails. Agent
registration is progress, not authorization or installer success. Once dispatch
starts, a dispatch failure or lost reply must not launch another terminal.
Debian auth
refusal is distinct from potentially partial installer failure; ambiguous
outcomes remain uncertain. The installed version is rechecked before launch;
the Debian transaction itself refuses a downgrade even if another installer
has since updated the application. Windows self-installation is still disabled
pending a safe restart boundary. Missing publisher trust is fail-closed, not permission
to trust a key supplied in a manifest.

The deferred Updates review captures a request identity and restores only its
own opener. Native state survives presentation closure. Pending install IPC is
one-shot before a status event arrives; out-of-order native responses cannot
replace newer revisions. Preference widgets reflect confirmed native state even
when a write is refused or its response is lost. Browser preview never initiates
an updater request. The manual browser fallback opens only the fixed official
releases page on an explicit action and never converts a missing manifest into
an up-to-date result, requests installation, or changes consent. Browser-open
errors belong to the owning dialog. The native scheduler, not renderer timers
or local storage, owns opt-in automatic checks and safe installation admission.
An unanswered renderer status read is retired after six seconds. It pauses
polling only if no newer native state was accepted while it was pending.
An explicit refresh or accepted native status can resume a paused poller,
and the retired reply can no longer change the view. In particular, an
obsolete deadline cannot freeze a live install blocker when Git finishes
without changing the updater revision. A read timeout never retries an
update operation or changes consent. Rejected status reads use a separate
automatic retry backoff from three to thirty seconds; an explicit refresh
bypasses the delay, and any accepted native status resets it. Reopening the
dialog can retry a failed event subscription.

Installed does not mean the running process has changed version. The shortcut
shows a restart notice only for an installed update whose installed and running
versions differ. Activating the shortcut opens review; it neither installs nor
restarts. If the focused shortcut disappears, focus returns to Main menu unless
the user already moved it.

Coverage: native `application_update` policy, signature/version binding, bounded
transport, real signed inert package metadata and receipt/worker fault tests;
`application-updates.service.spec.ts`; renderer `application-updates.spec.ts`;
and packaged `native_application_updates_scenarios.py`. Production signing-key
provisioning and release publication are separate operations. Platform and exact
artifact acceptance are not implied by fixture-only test results.

### Workspace Center hosted review reads

In the pull request inspector, the captured head scopes both CI requests
and their responses. Each check run must name that head and the combined
status must identify it even on an empty page. Missing or different IDs
withhold the affected section with a warning, not just individual rows.
Check names are not unique on a head. Keep every returned run with its
own conclusion, check ID, suite ID and start time when supplied. Neither
provider ordering nor the name identifies a single current verdict.
GitHub's latest filter can omit earlier attempts within a suite. This is
a snapshot, not an attempt history or a live subscription. **Refresh
inspection** repeats the read from page one with the same selected PR
and expected head. Clear the inspection before reading; replace, never
append, results. A stale head clears the list too, requiring a new list
read and explicit selection. Do not refresh through an open write intent.
The final pull head read still invalidates the entire inspection on drift.
Review events retain their own commit IDs independently of the latest
decision per reviewer. Both views distinguish the inspected head from
another commit and from a missing or malformed ID. A comment on the
new head does not move an earlier approval to that head.
A native refusal during reviewer discovery, preview or submission can
mean the head changed. Retire the matching PR and head inspection and
its list, but preserve draft text bound to the original commit. A newer
head or another PR stays visible. For reviewer requests also clear the
eligibility page and selection. A mismatched reviewer page has the same
effect as a refusal. Refusal is not an uncertain write.

Hosted checks are separate from local refresh. Opening the overview or
selecting repositories starts no provider read. Account discovery is
explicit. A new batch captures only configured selections and their
workspace, remote and account scope. At most two reads run at once;
one GitLab connection cannot serve overlapping reads. Stop retires the
queue and requests cancellation of active operations. A changed scope
hides old results immediately, and late responses cannot repopulate them.
Native commands validate the selected remote and provider identity;
a provider error belongs to its row, not the local overview.

### Local gitlink range

Content inspection shows the parent repository’s before/after gitlink
IDs. For a working side, the nested checkout's HEAD identifies the local
commit, not its uncommitted changes. Only **Show local commit range**
starts history inspection. A page owns the selected comparison, repository
visit and cancellation ID. Reload cancels even if the same file is returned;
navigation, replacement or dismissal retires the old read.

Native Git rechecks the pair before and after each read. A missing checkout,
redirected folder, stale selection or missing commit is not an empty range.
Read the local symmetric difference with side labels, 50 commits per page,
and a shallow-history notice when appropriate. No fetch, initialization,
update, or nested repository navigation is part of the read.
