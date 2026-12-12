# History investigation

Use the history search button, **Ctrl/Cmd+F**, or **Search Commits** in the
command palette. The focused message field performs case-insensitive literal
substring matching against the entire commit message, including its body.
Advanced filters are disclosed separately: author name/email, hexadecimal
commit-ID prefix, inclusive author calendar dates, repository-relative literal
path, and a single ref or `A..B` range. Empty scope searches all local refs and
HEAD, independently of graph loading and visibility. Remote-tracking refs are
local snapshots; this does not fetch remote history.

An optional changed-line filter (`diffText`, trimmed; blank means off) requires
an explicit single ref or `A..B` scope. It matches a literal, case-sensitive,
single-line string on lines added or removed by a commit (Git `-G` semantics,
so a moved line matches even when its occurrence count is unchanged). Regex
metacharacters are escaped, and external diff and textconv are disabled.
Repositories configured as partial clones (`extensions.partialClone` or
`remote.*.promisor`) refuse the filter with `historyDiffSearchUnsupported`,
because Git before 2.44 cannot be told not to fetch missing objects; metadata
search still works there. It composes with the other filters and the optional path. Limits:
merge commits are not diffed and never match; binary files are skipped; a
scan of a large history can hit the 15-second limit, which is reported as
incomplete rather than as no matches. A literal path filter keeps Git's
path-limited history walk but checks the full, rename-aware diff of each
candidate, accepting matching changes only for the requested file or directory.
Either side of a rename can be in scope; unchanged text in a rename does not match.

Each changed-line result also offers an explicit "Go to changed line" action
(keyboard focusable; ordinary selection never runs it). It asks native code for
the first added or removed line of that one commit containing the submitted text
(optionally limited to the literal path filter), reading the commit's raw
`-z` file list and a zero-context patch with external diff, textconv and lazy
fetch disabled. Files follow Git's diff order, lines their order; context lines
never match. The result is a typed path, optional previous path (renames) and
old or new line, or none. The inspector then opens that commit and file and
scrolls the existing diff to the containing hunk (hunk-level, not line-level).
A late reply from a replaced search, checkout or selection is ignored. If no
location is found, the search stays open with guidance. If the file or changed
line is unavailable in the loaded diff, the commit stays open with an explanation.

Default scope excludes the reserved `refs/git-khronos/recovery/*` namespace,
so protected recovery captures and their synthetic index/worktree commits do
not appear solely because an internal recovery ref retains them. Explicit OID
or range queries can still inspect those objects. Objects also reachable from
a user-visible ref remain part of ordinary history.

Each search continuation examines at most 200 history records and returns
matching commits. **Continue searching older history** advances the pinned
query, even when the current page has no matches. Changed-line search first
takes a page of commit IDs from the pinned scope (and literal path, if set),
then checks just those commits' diffs. The cursor advances by commits
examined, not by matches. The two Git reads share the same page deadline. Only a completed search can
report no matches; timeout, cancellation, and output-limit failures are
explicitly incomplete. Returned results and the last successful cursor survive
a failure so that retry does not lose or duplicate a page.

Ref tips are resolved to object IDs at search start. New commits, moved refs,
and graph filters do not alter subsequent pages. Restart search to include new
history. These pins are read cursors, not persistent recovery refs: externally
pruned objects produce a visible Git failure. Searches see only locally
available history, including the shallow boundary if the repository is shallow.

The graph labels **Shallow boundary** on commits where Git stops following
parents because of the clone's depth. It does not label an ordinary initial
commit or a legacy graft as shallow. Right-click that commit and choose
**Review history depth…** to open the fetch review. Nothing is downloaded
until you select a depth option and confirm; the marker follows the new
boundary after a successful deepen and disappears after unshallowing.
The marker also follows external Git changes, including through a linked
checkout when its shared history changes without moving any ref.
An unborn repository with no commit refs has an empty local history.

Selecting a result opens commit details even when that commit has never been
loaded into the graph. The graph is not replaced or silently enlarged.
The inline graph field remains a separately labelled **Filter loaded graph**
shortcut, not evidence of whole-repository search completeness.

## File history and blame

Use **Find File History or Blame** (**Ctrl/Cmd+Shift+H**) and enter the
repository-relative path to look up a deleted or renamed file. Choose
**File history for exact path** even if the name is absent at HEAD.
This looks at history reachable from the current checkout, not every
branch. Deletion entries are marked **Deleted**; select the entry to
open the removal diff. Choose an older entry to inspect the file as it
existed then.

From a file's diff, choose **History** and use **Load older file history**.
To find the same repository-relative path on another branch or tag, or to
start from a particular commit, expand **Starting point** and select
**Search from revision**. This reads local Git history without fetching,
switching branches, or changing files. Continuation pages stay pinned to the
commit resolved on the first page, even if the ref moves. **Reload file
history** resolves the selected ref again. **Use diff revision** restores the
default starting point.

Pages contain 100 entries and follow Git's documented single-path `--follow`
rename traversal. Historical entries retain the path at that commit and the
previous rename path; opening an entry uses those paths, not the current name.
Git rename identification is similarity-based, so unrelated replacements and
ambiguous merge-path histories cannot promise identity continuity.

Git's rename traversal needs the prefix preceding a page boundary. The native
query replays that prefix under the same timeout/output limits instead of using
`--skip`, which can suppress earlier rename transitions. Very deep or expensive
histories can therefore hit an explicit limit; no truncated prefix is presented
as a complete history. Non-UTF-8 historical filenames fail explicitly.

Blame commit IDs open the blamed commit at its porcelain-reported historical
filename. **Parent** opens that commit's first parent and resolves renamed paths
against that parent. Root commits report that no parent exists. For merge
commits this action means **first parent**, not an inferred originating parent.

## Comparisons and limits

**Compare two revisions** in history search offers:

- **Direct tips:** base tree versus target tree.
- **Merge base:** the unique common-ancestor tree versus target tree.

Unrelated histories and multiple merge bases fail rather than choosing an
arbitrary ancestor. The inspector identifies the comparison mode and shows the
resolved object IDs.

Native commands use argument arrays, literal pathspecs, and validated ref/OID,
date, and repository-relative-path input. No shell interpolation, external diff
driver, or text-conversion helper is used for history queries. Git 2.39 or newer
is the application's supported baseline; these commands require no newer Git
options. Search subprocesses have a 15-second time limit and separate 16-MiB
stdout/stderr limits. Ref discovery is limited to 4,096 tips and a bounded
resolution window; choose a single ref/range for larger ref sets. Cancellation
terminates and reaps the operation's actual process tree. This is a read-only
operation and does not mutate repository state.

Browser preview intentionally reports native investigation unavailable, rather
than substituting loaded mock rows. Renderer fixtures exercise interactions,
while Rust fixtures execute real Git for older commits, hidden branches,
pagination, rename continuity, comparisons, and cancellation.
