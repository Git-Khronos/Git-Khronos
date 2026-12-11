# Nested file and hunk discard

A user must be able to discard unstaged changes to an ordinary tracked file
inside a repository subdirectory. The operation restores the reviewed index
version, not HEAD. It does not unstage anything, and the discarded working
content must be recoverable through Discard Recovery.

The Linux x86-64 Git core now permits whole-file discard and recovery for
tracked nested files when the index contains a regular file and the working
copy is either regular or deleted with all parent directories intact.
On WSL2, the extracted Debian package passed UI checks for single-file and
bulk discard and Undo with the updated chooser
(`discard-subset-1795445805185205289`). It also passed deletion, Undo and Redo
(`discard-deletion-1795445796825116566`). Both reports use package SHA-256
`4e447edcacd8bc254349fa98b78c8d9b2d80556b6436579e89b333674f3b9b3f`.
The later portable package
`ef5a72e1db985a29edd22a3d2dcd450676ae75ffaabd6aa6921d08908054c026`
passed additional offline Ubuntu 26.04 checks using synthetic contents
at the CTI-reported paths. The four nested data paths totaled 68,584,155
bytes and recovered byte-for-byte after restart. Both bulk and single-file
discard restored the index version of
`API/clients/ng-cti-client/package-lock.json`; single-file discard left
the other nested working edit alone, and Undo restored the lockfile's
exact unstaged bytes. These tests did not modify or copy content from CTI.
The release gate now requires both of these path-specific regressions. The
same archive passed them on Ubuntu 24.04; combining those two reruns with
the unchanged evidence passed all 49 checks again. See
`target/local-review/jammy-shared-webkit.A2fc6Y/cti-path-release-gate.XFaUGl/verified.json`.
Regular nested untracked files use the same confined rename and recovery
checks. Raw files remain capped at 64 MiB each; the larger bounded capture
budgets account for encoded snapshots and the Git patch. Nested symlinks
and individual-line discard remain unsupported. If a bulk request
is blocked, the chooser lists eligible paths returned by native preview,
including eligible nested tracked files. It requires a fresh preview of
the user's selection before any changes are made.
The path filter only changes which eligible files are shown. The chooser
reports any selected files outside the filter; those selections remain
included in the fresh preview unless explicitly cleared.
**Select shown files** adds the matching eligible files to the selection
without clearing any hidden selections or preparing a preview.
If every path in a whole-worktree request is blocked, the review lists the
blockers and offers a fresh eligibility check. It cannot be confirmed and
does not generate a recovery capture. A direct single-file refusal remains
an error, including its specific size limit when applicable.
Capture serialization streams JSON into a bounded header and enforces
the header and total capture budgets while writing. It does not allocate
a separate full JSON document or a second full encoded header.
Preview also stops collecting snapshots once their data alone would
exceed the header budget, and tells the user to review a smaller selection.
The nested eligibility pass inspects opened-file metadata without reading
or encoding the contents. The guarded snapshot still captures and checks the
actual bytes separately before the review can be confirmed.
The reader accepts both the original v1 format and compact v2. New
captures keep v1 when it fits. Otherwise, v2 writes a single JSON line
without the outer Base64 layer; each file snapshot remains Base64.
The v2 header can use up to 192 MiB, within the existing 256 MiB total
capture limit and 64 MiB per-file limit. Older builds cannot Undo v2
captures; keep the capture and reopen it with a build that supports v2.
Existing captures are not rewritten.
When a Git operation is in progress, the working-tree row and both bulk
discard controls remain focusable, announce that they are unavailable, and
do not start a second operation. A packaged regression holds an owned
`git add`, exercises Enter on all three controls, and verifies unchanged
working bytes and no recovery capture. The older package fails the bulk
control focus guard. Both receipts and the tested Debian archive are under
`target/local-review/dev-discard-focus.JNd5dY`.

Native code remains responsible for the reviewed target and the mutation;
the renderer must not infer that a path is writable from its spelling.

On Linux x86-64, a whole hunk in an eligible nested tracked text file
can be discarded from the unstaged diff. Native code requires the exact
displayed patch and one eligible file; it reverses only the selected hunk
in the captured working bytes, using the same confined writer and durable
recovery as whole-file discard. Other hunks and staged content are unchanged.
After restart, use Recovery History to recover the original working bytes.
An unreviewed hunk, stale patch, or changed prepared checkout or index is
refused rather than reselecting a hunk from the new diff.

## Native implementation boundary

The `DiscardBoundary` holds the worktree root and Git metadata descriptors.
Nested paths must qualify in both directions before a capture is issued.
Keep existing root captures readable and apply the same native ownership model
in preview, confirmation, and recovery. Do not fall back to an unguarded pathname-based
Git invocation if that model cannot establish write authority.

For a `.git` file, verify both ends before accepting external recovery storage.
A linked checkout must point to a registration under the common Git directory's
`worktrees/`, and its `gitdir` backlink must point to this checkout's `.git`.
Absolute and relative links are supported. A separate Git directory must name
this checkout in its own `core.worktree` setting. Refuse unverifiable or
symlinked links, overlapping worktree and metadata roots, and external storage
on another mount: preserving the original file requires a rename, not a copy.
Recovery belongs in the individual checkout's Git directory, not its shared
common directory. This layout support is covered by native tests, not by the
historical package receipts below.

The implementation must also distinguish a pre-write refusal from an
uncertain result after an attempted write. In the latter case keep the
capture, refresh status, and require a new user decision instead of
automatically retrying.

On Linux the mutation helper uses
[Landlock](https://docs.kernel.org/userspace-api/landlock.html) write authority
granted to the worktree root, not independently to the selected parent. The
helper operates on directory descriptors and installs its restrictions
before attempting the rename. If the required policy cannot be installed,
it does not attempt the rename. For external Git directories, two Landlock
layers restrict renames outside the worktree to the held private recovery
directory while it remains under the verified Git directory. No rename
authority is granted to sibling metadata or to the selected file's parent
independently of its location. Recovery capture preparation is separate.
An opt-in Linux test exercises the actual rename helper with a parent moved
outside the root, testing both move directions. Landlock alone does not verify
the destination identity, stage, or capture; those checks still belong to
the operation.

## Acceptance cases

- Given a tracked nested file with different HEAD, index, and working bytes,
  review and confirm discard. Only the working bytes become the reviewed
  index bytes; the index, HEAD, and unrelated files remain unchanged.
- Recover the discarded working bytes from the capture without changing the
  index. Cover literal names with spaces and non-ASCII characters.
- Restore a deleted nested file from the index when its parent still exists;
  Undo should remove it again, and Redo should restore it again. The core
  regression and the packaged deletion scenario cover this case.
- If the checkout, index, or reviewed file changes before confirmation,
  refuse the old review. Preserve external changes and any existing captures.
- A missing or substituted ancestor, symbolic link, or nested repository
  must not redirect a write. Validate containment at the mutation boundary,
  not only during preview: a retained parent directory descriptor alone
  does not prove that the parent is still under the selected worktree.
- Keep bulk review explicit about which paths are included. No partial
  mutation on a rejected preview, and no automatic retry of an uncertain
  mutation.

Verify on disposable real Git repositories, then through the packaged desktop
UI. Do not broaden eligibility beyond the tested file types and platforms.

### Published 0.1.7 regression check

The public Debian package built at `53f39a6` (SHA-256
`6331e0e4dbd33a6f145f31b97a6ae5ac037ae872535e078c94427020c03215b4`)
passed the extracted `discard-subset`, `discard-deletion`, and
`discard-large` profiles on WSL2 (16 scenarios total). The large profile
uses synthetic bytes with the four original CTI paths and sizes; bulk
discard and recovery across an app restart preserved the index, HEAD, and
a separate staged-only file. The subset and deletion profiles also verify
ordinary tracked nested paths, a nested lockfile and deletion Undo/Redo.
This evidence does not exercise the user's checkout or other platforms.

The extended `discard-large` profile also passed on that package with the
6,144,331-byte mobile fixture tracked and its three siblings untracked.
Discard restored the tracked index bytes, removed only the three untracked
files, and Undo restored all four working copies. The installed release gate
now requires this mixed-batch evidence. A separate exploratory run with the
55,277,605-byte enterprise fixture tracked was refused: keeping both full
snapshots of that file exceeded the original encoded capture-header
budget, even though each snapshot was below the per-file limit. The
compact format targets this case; the earlier package evidence does not
qualify it.

For an individual file whose two snapshots alone exceed the header budget,
the preview names that file and explains that discarding it separately would
not help. For an aggregate-only refusal, it still recommends reviewing a
smaller selection. Neither refusal changes any working files.

An opt-in native regression now verifies the 55,277,605-byte tracked
fixture with v2: Discard restores the index bytes and Undo restores the
exact pre-discard bytes without changing the index or HEAD. This is
native-core evidence, not installed-package qualification.

For a package built with v2 support, run the opt-in desktop profile
against that exact archive:

```sh
pnpm nx run desktop:native-discard-large-compact --output-style=stream -- --package "$archive"
```

It tracks the CTI-sized enterprise fixture, leaves its three siblings
untracked, and verifies the real bulk-discard review and Undo. The
existing `discard-large` profile remains compatible with older packages.

The extracted Debian package built from `cc6a74a` (SHA-256
`9706ebc26ead446ba32a19a97b8903cae49b1bc96eeb601dfd6d906885b88ebc`)
passed all six scenarios in this profile on local WSL2. The mixed batch
covered 68,584,155 working bytes across four files. Bulk Discard restored
the 55,277,605-byte tracked fixture to its index contents and removed the
untracked siblings. Undo restored all four working hashes; the staged-only
file, index entries, and HEAD remained unchanged. The restart scenario
in this run covers the separate all-untracked batch, not the mixed batch.

A second run pinned to the same archive SHA-256 extended the mixed case:
Redo re-discarded the four paths, then a full app restart left one
outstanding capture. Recovery from that saved capture restored all four
original hashes and preserved the staged file, index and HEAD. All seven
scenarios passed.

Current Ubuntu 24.04 release qualification now requires the installed
`discard-large-compact` suite in place of `discard-large`, not in addition
to it. The release report requires both mixed-batch scenarios for the
same installed package, including recovery after restart. The old suite
remains runnable for historical packages.
The legacy suite was rerun successfully against the public v0.1.8 Debian
archive (SHA-256
`3429ae0d7ee0bb2c0c69bec169b0e6e797a90dc8bf3054ce49d1134f7b717a67`).
Its reports remain useful for that release but cannot satisfy the compact
check in the current release plan.
