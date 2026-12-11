# Independently implemented desktop Git capabilities

This is a capability inventory and acceptance plan, not a claim of complete
parity with any product. Requirements come from public Git/provider manuals and
high-level published workflows. Proprietary packages, executable internals,
source maps, UI assets and internal identifiers are excluded.

The active full-parity requirements and completion audit are tracked in
[git-feature-parity.md](git-feature-parity.md). The rows below are implementation
pointers and must not be interpreted as a reduced definition of the objective.
Basic local Git and file workflows take priority over hosted file management.
Existing hosted collaboration is retained but outside the current work; AI and
coding-agent functionality is outside the product scope.

## Main capability map

| Capability | Khronos implementation | Acceptance / remaining scope |
| --- | --- | --- |
| Repository lifecycle | Open, initialize, clone; recent/favorite paths; tabs and named local workspaces | Existing renderer and packaged native suites |
| Visual history | Commit graph, branches/tags/HEAD, search, comparisons, file history and blame | Existing graph, history-search and inspection suites |
| Commit preparation | File/hunk/line stage and unstage; ignore rules; commit templates, signing and policy | Existing staging, commit, signing and recovery suites |
| Repository file management | Native-filtered, paged tracked/untracked/ignored file view; root-level empty-file creation on Windows; opening; Windows-only staged deletion of clean committed files; capture-backed discard on Linux, including eligible nested whole files on x86-64 | Repository file commands reject path escapes, Git metadata, nested repositories and symbolic-link parent traversal. Creation is refused outside Windows and in subdirectories; new root `.gitignore` creation is refused outside Linux. Tracked deletion refuses index flags that can hide local changes and is disabled outside Windows after a confirmed Linux parent-replacement race. Focused Windows CI covers source-level repository-file, file-content, ignore and discard boundaries; a passing source job alone does not qualify the package or the full Windows application. Linux discard uses descriptor-relative renames. Guarded whole-file discard and recovery on Linux x86-64 also support regular nested untracked files and regular nested tracked files whose parent still exists. Unsupported nested paths block bulk preview; conflicts, gitlinks, and nested repositories remain non-blocking exclusions. Verified linked worktrees on the same mount have per-checkout recovery; reviewed nested hunk discard is supported on Linux x86-64, but nested individual-line discard is unsupported; see the [nested discard specification](specifications/nested-discard.md). Other operating systems refuse discard. Ignored previews are read-only. Windows reparse-point previews are refused and in-app editing is unsupported |
| Branch and remote operations | Create, rename, delete, checkout, tracking, fetch, pull, push, publish and lease-protected forced push | Existing reference and transport suites |
| History editing | Merge, rebase, interactive rebase including merges and commit splitting, cherry-pick, revert, resets | Existing history suites; recovery previews for destructive actions |
| Conflict handling | Three-way resolution and submodule conflict workflows; committed merge preview without modifying the checkout | Merge-preview tests cover stale refs, attributes, binary/rename conflicts, cancellation and dirty-state preservation |
| Recovery | Reflog, branch recovery, saved discards, reset recovery, undo/redo where supported | Discarded-change captures show affected paths when inspectable. Apply/removal check the reviewed fingerprint when available; toolbar replay checks the original capture. Recovered-state markers are bound to capture content, with legacy markers warned and bound before replay. Discard and recovery retain an independent safety copy during mutation, which may remain after failure. Captures over 64 MiB or unavailable for inspection lack a review fingerprint and are explicitly marked. Replacement between verification and unlink remains unqualified. Existing recovery suites |
| Large/nested repositories | LFS, sparse checkout, submodules and worktree lifecycle/move/repair | Existing LFS, submodule and worktree suites |
| Offline exchange | Binary/text patches, mail patch series and Git bundles | Existing exchange suites |
| Repository overview | Workspace center summarizes open repositories, dirty/conflicted state and tracking divergence; explicit local refresh and selected fetch/pull/open with per-repository outcomes | Workspace-center renderer coverage; no implicit network fetch; closed/unopened workspace repositories excluded |
| Saved commit identities | Named local identity templates; create/edit/delete; explicit per-repository application preview | New profile parser and renderer tests; authentication accounts, signing keys and global Git config are separate |
| Hosted collaboration | GitHub PR/issue/workflow lists, PR descriptions, file patches, review decisions and head-commit checks and read-only workflow-run attempt jobs/steps with GitHub log links through documented REST APIs and installed `gh` | New offline API fixture and renderer tests; explicit loads, paging/state filters, current review decisions, legacy statuses, cancellation and stale head checks; no live account qualification yet |
| Hosted write operations | Reviewed GitHub PR creation, fork/draft support, review-level comments/approvals/change requests, merge/squash/rebase; account/commit-bound one-use previews and uncertain outcomes | Source checks, all 1247 renderer cases and 305 owned Linux native scenarios pass for package `9a5a8c0badec`; live-provider and other-platform qualification remain outstanding. Inline threads/suggestions, templates/reviewer metadata, issue writes, close/reopen and branch cleanup remain unfinished |
| Terminal and external tools | System shell and configured terminal profiles; reviewed editor, comparison and merge programs | Saved legacy agent profiles are available as terminal profiles without automatically starting them |
| Original UX | Khronos components, theme tokens, original wording, keyboard controls and existing icon system | Focus/compact-window regression coverage; no proprietary assets introduced |

## Remaining capability work

1. Qualify integrated Gitflow feature-rebase convenience and the remaining
   signing, platform and failure cases identified in the parity inventory.
2. Extend workspace overview to unopened repositories with bounded background
   scans and clear freshness/error reporting; implement bulk clone/locate/remove,
   local-to-shared group conversion and hosted data aggregation.
3. Extend identity templates to isolated account contexts and preference sets
   without silently changing credentials or global Git configuration.
4. After core workflows, finish qualifying hosted pagination, state filters,
   per-reviewer decisions, commit statuses and real-account behavior.
5. Extend hosted review actions, issue-tracker integrations and provider
   coverage; complete deep-link qualification.
6. Qualify final packaged artifacts and each supported operating system after
   source and renderer gates. Previous package qualification does not transfer
   to a package containing these additions.
7. Keep submodule updates explicit. Pull updates the parent repository's
   recorded submodule revisions without recursively fetching or checking out
   its submodules; those actions keep their own review.

## Behavioral rules

- A view never treats unavailable data as a clean repository or passing CI.
- Linux mixed bulk-discard requests that include nested files are refused as a
  whole. Users can then explicitly select eligible root files, request a fresh
  native preview, review its exact paths and confirm separately; blocked paths
  are never silently omitted.
- Remote data loads only after an explicit action and is tied to repository,
  remote fetch destination, section and (for PR inspection) expected head SHA.
- Provider text and patches are plain text, never executable HTML. Provider URLs
  used by the new adapter are constructed from validated repository coordinates
  and numeric identifiers.
- Profiles store only label/name/email, have bounded validated storage, and do
  not apply when selected, edited, deleted or when a workspace changes.
- Configured terminal programs start only after an explicit terminal action.
  Migration of legacy profiles does not start them or change the default.

Public references and implementation provenance are recorded in
[provenance/sources.md](provenance/sources.md) and
[provenance/compatibility.md](provenance/compatibility.md).

## Git command workflows

See the [feature reference](feature-reference.md#search-tracked-file-contents)
for tracked-content search (`grep`), tagged commit descriptions (`describe`),
contributor counts (`shortlog`), reviewed collection (`gc`), partial-clone
downloads (`backfill`), local commit annotations (`notes`), and guarded
tracked-file moves (`mv` semantics). These are scoped workflows, not general
CLI flag coverage. Search the command palette for **git grep** or **git
shortlog** to open those reports without starting a scan.

### How much of Git does that cover?

Using the 46 entries under **Main Porcelain Commands** in the local Git
2.56.1 `git help -a`, **43/46 (93.5%)** have at least one corresponding
desktop workflow in this source tree. Count a command once, even if it is
available on only one platform or the app implements its behavior without
running that exact executable. Do not count terminal access, plumbing used
internally, or every option of a supported command.

| Main porcelain group | Commands with a corresponding UI workflow |
| --- | --- |
| Repository, branches and remotes | `init`, `clone`, `branch`, `checkout`, `switch`, `fetch`, `pull`, `push`, `tag`, `worktree`, `submodule`, `sparse-checkout` |
| Files and commits | `status`, `add`, `commit`, `diff`, `show`, `restore`, `clean`, `rm`, `mv`, `stash` |
| History and reports | `log`, `grep`, `describe`, `shortlog`, `notes`, `bisect`, `cherry-pick`, `merge`, `rebase`, `reset`, `revert`, `range-diff`, `history` |
| Exchange and maintenance | `am`, `archive`, `bundle`, `format-patch`, `maintenance`, `backfill`, `gc`, `scalar` |

Only the standalone interfaces `citool`, `gitk` and `gui` are not counted.
The `history` entry covers a drop simulation, not an applied rewrite;
`scalar` covers listing user registrations, not changing them.
This is **breadth, not feature parity**:
for example, `clean` is capture-backed removal of eligible untracked files,
not an unrestricted bulk clean; `gc` does not prune; and `mv` is a root-file
rename on supported Linux builds. Ancillary commands such as `blame` and
`reflog` are useful features but are outside this denominator.
