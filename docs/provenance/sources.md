# Informational sources

## Activity log keyboard navigation

The `accessibility` and `tabs` guides from
[Modern Web Guidance 1.0.5](https://www.npmjs.com/package/modern-web-guidance/v/1.0.5)
informed the focusable tab panel and separation of the Clear action from
scope navigation. The drawer retains its own keyboard handling for desktop
WebViews. No guide code was copied.

## Git client workflow audit

Documented product behavior:

- [GitKraken Desktop: large-repository performance troubleshooting](https://help.gitkraken.com/gitkraken-desktop/performance-issues/) and [PR provider coverage](https://help.gitkraken.com/gitkraken-desktop/pull-requests/)
- [Fork: line staging, visual rebase and reflog recovery](https://git-fork.com/)
- [Sublime Merge: key bindings](https://www.sublimemerge.com/docs/key_bindings) and [custom Git commands](https://www.sublimemerge.com/docs/custom_commands)
- [Lazygit: keyboard operation reference](https://github.com/jesseduffield/lazygit/blob/master/docs/keybindings/Keybindings_en.md)
- [Tower: undo and visual conflict resolution](https://www.git-tower.com/features/easy)
- [SmartGit: branching, conflicts and review workflows](https://www.smartgit.dev/)
- [GitHub Desktop: stashing while changing branches](https://docs.github.com/en/desktop/making-changes-in-a-branch/stashing-changes-in-github-desktop)

Qualitative user reports:

- [r/git: choosing a GUI, including responsiveness in large repositories](https://www.reddit.com/r/git/comments/15iy7cp/good_git_gui_apps/)
- [r/AskProgramming: refresh, staging visibility and keyboard access](https://www.reddit.com/r/AskProgramming/comments/s66wzc/what_git_gui_client_do_you_use_looking_for_tips/)
- [desktop/desktop#11531](https://github.com/desktop/desktop/issues/11531) and [desktop/desktop#12528](https://github.com/desktop/desktop/issues/12528): requests for selected-file or partial stash and examples of workarounds

Used to prioritize workflows and define observable comparisons. Reports do
not measure market demand or relative speed. No code, assets or interface
designs were copied.

## GitHub inline review comments

- [GitHub REST API for pull request review comments](https://docs.github.com/en/rest/pulls/comments)
- [GitHub's guide to pull request comments and suggestions](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/commenting-on-a-pull-request)
- [GitHub's guide to applying suggestions](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/incorporating-feedback-in-your-pull-request)
- [GitHub Flavored Markdown fenced code blocks](https://github.github.com/gfm/#fenced-code-blocks)
- [Pyor's documented `suggestion` fence example](https://pyor.review/blog/github-suggested-changes)

Used for the read endpoint, bounded page parameters, the distinction
between comment text, file scope and positions on a particular commit,
replies addressed to an existing top-level comment, and new comments using
`subject_type: file`, added lines on the `RIGHT` side, or removed lines on
the `LEFT` side. The documented `start_line` and `start_side` anchor the
beginning of a multi-line comment. The
[pull request files endpoint](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests-files)
defines the changed-file identity and paging bounds.
Suggestions use a fenced replacement on the reviewed added lines; the app
publishes the comment, not a commit applying it. Incoming standalone
suggestions can link to the comment for apply in the provider's interface.
The single-comment endpoint rechecks these anchors before the independently
implemented local working-file edit. That edit does not use or attempt to
reconstruct GitHub's suggestion application.
No provider source code or interface assets were copied.

## GitHub review conversations

- [GitHub GraphQL public schema](https://docs.github.com/en/graphql/overview/public-schema)
- [GitHub GraphQL pull requests reference](https://docs.github.com/en/graphql/reference/pulls)

Used for cursor paging over `PullRequest.reviewThreads`, node identity,
outdated and resolved state, and the optional first comment identifier.
The same schema defines `viewerCanResolve`, `viewerCanUnresolve` and the
`resolveReviewThread` and `unresolveReviewThread` mutations.
No provider source code or interface assets were copied.

## Extract directory history

- [Git's `git subtree` manual](https://raw.githubusercontent.com/git/git/master/contrib/subtree/git-subtree.adoc)
- [Git reference transactions](https://git-scm.com/docs/git-update-ref)

Used to define directory extraction, the immutable source selection, and
create-only publication. The app delegates to installed Git; no source code
was copied.

## Disposable X.509 acceptance fixture

- [GnuPG batch certificate generation parameters](https://www.gnupg.org/documentation/manuals/gnupg.pdf)

Used to generate a short-lived self-signed certificate in a test-owned agent
and import only the public certificate. No upstream source code or personal
key material was copied.

## Debian package authorization recommendation

- [Ubuntu's pkexec package and polkit role](https://packages.ubuntu.com/en/resolute/pkexec)

Used to identify the system package that provides the existing authorization
launcher. It is optional for Git Khronos and is supplied by the system
package manager; no package assets or source code were copied.

## Offline Debian publisher verification

- [Minisign verification options and authenticated comments](https://jedisct1.github.io/minisign/#trusted-comments)

Used to delegate signature and comment verification to the installed Minisign
CLI. The wrapper independently checks the project's signed filename and
version fields; no source code was copied.

## Reviewed commit rewrite publication

- [Git update-ref compare-and-swap and transaction semantics](https://git-scm.com/docs/git-update-ref)

Used to keep an ancestor edit's ref update pinned to its reviewed branch
and expected object ID. Git's CLI owns the actual ref write; no source code
was copied.

## Linux package build serialization

- [Linux advisory lock semantics](https://man7.org/linux/man-pages/man2/flock.2.html)
- [util-linux flock descriptor mode](https://man7.org/linux/man-pages/man1/flock.1.html)

Used to serialize the two Task build flavors that share generated workspace
files. The owner and receipt flow is independently implemented; no source
code was copied.

## Linux package watcher preflight

- [Tauri CLI 2.12.1 Cargo manifest watcher](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.12.1/crates/tauri-cli/src/interface/rust.rs#L126-L146)
- [Linux inotify initialization errors](https://www.man7.org/linux/man-pages/man2/inotify_init.2.html#ERRORS)

Used to identify what Tauri initializes during packaging and to distinguish
the possible sources of watcher exhaustion. The preflight uses Node's
existing filesystem API; no upstream implementation was copied.

## Reftable repository watchers

- [Git reftable layout and transactions](https://git-scm.com/docs/reftable#_layout)
- [Git initialization reference format](https://git-scm.com/docs/git-init)

Used to identify the directory boundary that contains atomic ref updates.
The watcher uses existing filesystem notifications and lets Git read refs;
it does not parse reftable contents or reuse Git's implementation.

## Reviewed force-push destination configuration

- [Git remote URL inspection](https://git-scm.com/docs/git-remote)
- [Git push leases and multiple destinations](https://git-scm.com/docs/git-push)

Used for complete push-URL enumeration, Git-owned URL rewriting, multiple-URL
fallback behavior and commit-ID lease semantics. The native configuration
fingerprint, redacted labels, request ownership and local-bare regressions are
independently implemented. No external source code was copied. The preflight
does not claim to lock an endpoint or make pushes to multiple servers atomic.

## Selected branch transport

- [Git push refspecs, tag and submodule options, and upstream setup](https://git-scm.com/docs/git-push)

Used to limit an explicit branch operation to the selected ref, disambiguate
local branches from same-named tags, and let Git retain ownership of the
upstream update. The behavior is checked against owned local bare repositories.
No source code was copied.

## Non-pruning foreground and background Fetch

- [Git fetch pruning and FETCH_HEAD options](https://git-scm.com/docs/git-fetch)

Used to prevent ordinary Fetch from deleting stale refs or local tags
through configured pruning and to preserve the user's `FETCH_HEAD` during
background sync. The explicit, separately reviewed branch-pruning flow is
unchanged. No source code was copied.

## Reviewed original-reference deletion

- [Git reference update semantics](https://git-scm.com/docs/git-update-ref)
- [Git reference enumeration and format atoms](https://git-scm.com/docs/git-for-each-ref)
- Existing gitoxide direct-reference read API documentation (the workspace's
  already licensed dependency).

Used for independently implemented canonical-name framing and a hook-aware,
non-dereferencing Git transaction with a locked direct-object lease. Display decorations are not used to
reconstruct reference authority. No external implementation code was copied.

## Local checkout scope

- [Git switch branch guessing and nested checkout options](https://git-scm.com/docs/git-switch)
- [Git checkout ignored-file collision policy](https://git-scm.com/docs/git-checkout)
- [Git merge ignored-file collision policy](https://git-scm.com/docs/git-merge)

These sources informed explicit app checkout options. Git performs the
working-tree mutation and checks collisions; the app does not guess or
rerun a failed switch. No source code was copied.

## Linux worktree path resolution

- [Linux `openat2(2)` manual](https://man7.org/linux/man-pages/man2/openat2.2.html)
- [Linux kernel pathname lookup](https://docs.kernel.org/filesystems/path-lookup.html)

These sources informed an earlier independent Linux file-creation approach.
That implementation was removed after testing showed the selected worktree
root could still be replaced concurrently. Empty-file creation is now refused
outside Windows and in Windows subdirectories; no Linux `openat2` create path
is active. No external source code was copied.

## Windows repository-file boundaries

- [Windows file naming rules and short names](https://learn.microsoft.com/en-us/windows/win32/fileio/naming-a-file)
- [Rust filesystem canonicalization](https://doc.rust-lang.org/std/fs/fn.canonicalize.html)
- [Windows final path names](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-getfinalpathnamebyhandlew)

Used to independently define validation for Windows file names and resolved
paths, including possible short-name aliases for Git metadata. No external
source code or assets were copied. Focused native Windows CI tests cover these
boundaries; broader Windows application qualification remains open.

## Private discard-recovery snapshots

- [Linux renameat2 and no-replace publication](https://man7.org/linux/man-pages/man2/renameat2.2.html)
- [Windows CreateFileW flags and sharing](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew)
- [Rust Windows OpenOptions extensions](https://doc.rust-lang.org/std/os/windows/fs/trait.OpenOptionsExt.html)

Used to independently select no-overwrite publication on Linux and exclusive,
delete-on-close temporary-file behavior for the Windows recovery snapshot.
Unix unlinks its private temporary file before writing. No external code was
copied; Windows runtime qualification remains open.

## Reviewed GitLab cloning

- [GitLab Projects API](https://docs.gitlab.com/api/projects/)
- [Git clone manual](https://git-scm.com/docs/git-clone)
- [Git HTTP backend](https://git-scm.com/docs/git-http-backend)
- [Git credential helpers](https://git-scm.com/docs/gitcredentials)
- [Git TLS configuration](https://git-scm.com/docs/git-config)
- [OpenSSH server configuration](https://man.openbsd.org/sshd_config)
- [OpenSSH client configuration](https://man.openbsd.org/ssh_config)

Used for stable-ID project inspection, documented clone URL fields and literal
branch/depth/submodule options, and an owned verified-HTTPS Git fixture using
public CGI/credential-helper contracts. The normalization, preview ownership and fixtures
are independently written. No proprietary code or assets, external implementation
source or documentation passages were copied. The private loopback SSH fixture uses documented forced commands, explicit
identity files and pinned known hosts without changing host configuration.
Local desktop and exact-package evidence is recorded in the
[reviewed clone specification](../specifications/gitlab-reviewed-clone.md).

## GitLab account and project discovery

- [GitLab REST API](https://docs.gitlab.com/api/rest/)
- [REST API token authentication](https://docs.gitlab.com/api/rest/authentication/)
- [Projects API](https://docs.gitlab.com/api/projects/)
- [GitLab CLI API interface](https://docs.gitlab.com/cli/api/)
- [CLI configuration and environment precedence](https://docs.gitlab.com/cli/configuration/)
- [CLI account status](https://docs.gitlab.com/cli/auth/status/)
- [Canonical CLI MIT license](https://gitlab.com/gitlab-org/cli/-/raw/main/LICENSE)

Used for public response fields, account/instance requirements, bounded discovery
and review of a possible optional transport. The core model and JSON behavioral
fixtures are original project code. No external source code or assets were copied.
No CLI dependency has been adopted or bundled. The concrete HTTPS transport and
owned packaged fixture passed local qualification; live-service acceptance remains
open. See the [catalogue specification](../specifications/gitlab-projects.md).

The owned CLI 1.126.0 HTTPS fixtures also inform the redirect refusal requirement;
they contain no real account credentials or third-party implementation material.

## Read-only GitLab merge requests

- [GitLab merge requests API](https://docs.gitlab.com/api/merge_requests/):
  project-scoped list and detail requests, project-local IID, target project
  identity, and pagination and status fields.

Used for protocol requirements only. No provider source was copied.

## GitLab HTTPS transport

- [reqwest 0.13.5 client configuration](https://docs.rs/reqwest/0.13.5/reqwest/struct.ClientBuilder.html)
- [Response streaming](https://docs.rs/reqwest/0.13.5/reqwest/struct.Response.html)
- [Disabling automatic retries](https://docs.rs/reqwest/0.13.5/reqwest/retry/fn.never.html)
- [reqwest canonical repository](https://github.com/seanmonstar/reqwest)
- [Tokio canonical repository](https://github.com/tokio-rs/tokio)
- [Tokio 1.53.3 runtime shutdown](https://docs.rs/tokio/1.53.3/tokio/runtime/struct.Runtime.html#method.shutdown_background)

Used for public client APIs, verified TLS, redirect refusal, response bounds and
cooperative request cancellation. Transport and fixture implementations are
original. No external example or implementation code copied. Published local
manifests identify reqwest 0.13.5 as MIT OR Apache-2.0 and Tokio 1.53.3 as MIT.
The lockfile adds fifteen packages with known MIT/Apache terms; locked offline
Linux notice collection, behavioral tests and exact-package gates pass as recorded
in the catalogue specification. This does not establish live-service acceptance.

## GitLab catalogue interface candidate

- [Angular deferred loading](https://angular.dev/guide/templates/defer)

Used for public standalone-component deferral and loading/error lifecycle rules.
The catalogue, token-input lifecycle, cancellation guards and original behavioral
fixtures use Khronos's own design tokens and repository dialog. No external source,
assets, screenshots or distinctive vendor wording were copied. Syntax checks alone
do not prove chunk separation, rendering, interaction or native behavior.

## Reviewed local fork remote configuration

- [Git remote manual](https://git-scm.com/docs/git-remote)
- [Git configuration manual](https://git-scm.com/docs/git-config)

Used for remote URL/fetch-refspec behavior, configuration scopes and includes.
The locking/comparison/publication implementation and behavioral fixtures are
original project code. No external source or vendor implementation was copied.

## Generated frontend notices and dialog-plugin terms

Sources: the actual production `dist/apps/desktop/3rdpartylicenses.txt`, installed
package metadata, `pnpm-lock.yaml`, the official
[plugin-dialog 2.9.0 registry metadata](https://registry.npmjs.org/@tauri-apps/plugin-dialog/2.9.0),
and the exact plugins-workspace revision
`f1718bfee399f8ec865f2dad418346c6a0804b05`.

Used to identify the omitted generated notice payload and the dialog package's
SPDX-only published notice. The pinned upstream manifest and MIT/Apache license
blobs were verified by SHA-256 and Git-blob identity before retaining the terms.
No upstream implementation was copied. Policy identities and license-file
provenance are in `packaging/licenses/reviewed-frontend-notices.json`.

## Native Tauri acceptance and typed IPC

Sources:

- https://v2.tauri.app/develop/tests/webdriver/manual-setup/
- https://github.com/specta-rs/tauri-specta/tree/5b60f00167204723d4b46a62efcd58eab0aa68b2
- https://github.com/specta-rs/specta

Used for the public WebDriver setup and the supported Tauri command/event type
generation model. The harness, fixtures, safe-integer validation, generated
adapter, and acceptance scenarios are independently written for Git Khronos.
No external source code, assets, or documentation prose copied.

## Mail-patch exchange

Sources:

- https://git-scm.com/docs/git-format-patch
- https://git-scm.com/docs/git-am
- https://git-scm.com/docs/git-mailsplit
- https://git-scm.com/docs/git-mailinfo

Used for independently implemented configuration-isolated series export,
per-patch review, git am application options and Continue/Skip/Abort control.
Owned real-Git fixtures define safety and refusal behavior. No external source
code, assets or documentation prose copied.

## Offline Git bundle exchange

Sources:

- https://git-scm.com/docs/git-bundle
- https://git-scm.com/docs/gitformat-bundle
- https://git-scm.com/docs/git-fetch
- https://git-scm.com/docs/git-update-ref

Used for independently implemented complete and ancestor-based branch export, prerequisite/header
review, advertised tips, object-only fetch scope and atomic recovery-ref creation.
Verification is not source authentication; pack objects are checked during fetch.
Owned real-Git fixtures define safety and refusal behavior. No external source
code, assets or documentation prose copied.

## Committed source ZIP

- [Git archive manual](https://git-scm.com/docs/git-archive): ZIP format,
  commit comments, path prefixes, attribute handling, and configurable tar
  filters. These define the CLI boundary; no external code was copied.

The archive is made in isolated Git metadata with the original object
database available as a read-only alternate. A real-Git configuration probe
confirmed that a custom `tar.zip.command` in a source repository can replace
the default ZIP writer. The app does not run the export in that configuration.

## Complete diff patch exchange

Sources:

- [Git apply manual: check, index/cached targets, path checks and default all-hunk behavior](https://git-scm.com/docs/git-apply)
- [Git diff manual: binary/full-index output and literal paths](https://git-scm.com/docs/git-diff)

Used to define public diff export, checked import and separate index/worktree
effects. Original owned Git fixtures verify bytes, modes, path/state refusal,
configuration isolation and linked-worktree scope. For committed comparisons,
Git's binary/full-index format is replayed in a private bare repository and
checked against the exact target tree ID. UI, bounds and review
invalidation are independently designed. No external code or manual prose
copied.

## Merge-preserving rebase

Sources:

- [Git rebase manual: rebase-merges, no-rebase-cousins and rebasing merges](https://git-scm.com/docs/git-rebase)

Used for public merge-recreation behavior, Git-owned structural instructions,
cousin ancestry and the need to reapply manual merge resolutions. Original
owned repositories verify topology, conflicts and protected refs. Review,
bounded metadata and preflight design are independent. No external source
implementation or documentation prose copied.

## Explicit replay destination

Sources:

- [Git rebase manual: onto, empty commits and operation controls](https://git-scm.com/docs/git-rebase)

Used for the distinction between the replay boundary and destination parent,
public interactive onto invocation and native interrupted replay behavior.
Original owned Git fixtures verify result trees/parents, captured destination
and preserved refs. UI scope and recovery guards are independently designed.
No external source code or manual prose copied.

## Whole-history root editing

Sources:

- [Git rebase manual: root and empty commits](https://git-scm.com/docs/git-rebase)

Used for inclusive actual-root replay, combined `--root --onto` parent
semantics, unchanged-tree commit semantics and native Edit/Continue/Abort. Complete linear-history limits, unrelated-ref
isolation, explicit review and recovery guards are independently designed.
Behavior is checked against owned real-Git repositories; no external source
code or documentation prose copied.

## Guided commit splitting

Sources:

- [Git rebase manual: splitting commits](https://git-scm.com/docs/git-rebase)
- [Git reset manual](https://git-scm.com/docs/git-reset)
- [Git repository layout](https://git-scm.com/docs/gitrepository-layout)

Used for clean Edit stops, documented mixed reset, detached commit creation and
native Continue/Abort. Original owned Git probes established that split-created
untracked files can block Abort; the interface exposes preservation/staging/move
guidance instead of forcing a reset. Independent application metadata guards
uncertain resets and complete-tree recovery without fabricating Git's state.
No external implementation or documentation prose copied.
## Selected-range history editing

Sources:

- [Git rebase manual](https://git-scm.com/docs/git-rebase)
- [Git rev-list manual](https://git-scm.com/docs/git-rev-list)

Used for inclusive starting-commit review, unchanged-parent base, all later
descendants, intentional empty commits and remote-tracking ancestry exclusion.
Original owned Git fixtures verify exact trees/messages/parents, protected old
history and no unrelated ref updates under configured automatic ref rewriting.
Remote reachability is explicitly a local recorded observation, not a remote
publication check. No external source code or documentation prose copied.
## Explicit commit policy options

Sources:

- [Git commit manual](https://git-scm.com/docs/git-commit)
- [Git hooks manual](https://git-scm.com/docs/githooks)

Used for committer sign-off trailers, unchanged-tree permission, staged-content
scope, explicit author overrides, command-scoped committer identity, amend
semantics and hook execution. The interface and disposable actual-
Git fixtures were independently written. No source code or manual prose copied.

## In-app Git learning reference and registration review

Sources:

- [Official Git manual index](https://git-scm.com/docs)
- [Git worktree manual](https://git-scm.com/docs/git-worktree)
- [Official Git LFS command manuals](https://github.com/git-lfs/git-lfs/tree/main/docs/man)

The learning catalog links command-specific manuals and provides independently
written workflow explanations, precautions and application-scope distinctions.
No documentation text, implementation or graphical assets were copied.
Registration review uses documented NUL-delimited porcelain output, lock/prune
reasons, dry-run mode and explicit `--expire=now`. Original real-Git fixtures
exercise missing and locked registrations, dirty/detached worktrees, literal
paths, unborn repositories and respect for the configured bare-repository policy.
Single-registration removal uses the manual's `worktree remove` semantics, not
global prune. Original fixtures prove that only the selected registration is
removed, with HEAD and metadata preserved, and cover refusal of main, existing,
locked, stale, unknown and relative inputs.

## Submodule state review

Sources: [git-submodule](https://git-scm.com/docs/git-submodule),
[gitmodules](https://git-scm.com/docs/gitmodules),
[git-status porcelain v2](https://git-scm.com/docs/git-status),
[git-ls-files](https://git-scm.com/docs/git-ls-files),
[git-config](https://git-scm.com/docs/git-config).

Used for gitlink modes, conflict stages, submodule status flags, declared and
registered URLs, `set-branch` remote-HEAD/same-name/specific-branch semantics,
the `sync` subcommand's scope, `update --no-fetch --checkout`, and single-path
`update --remote --recursive` behavior. The app independently uses the
porcelain flags to refuse updating a dirty selected checkout before fetching.
Also used for non-forced `deinit` and gitlink removal with
[git-rm](https://git-scm.com/docs/git-rm). Original fixtures; no
third-party implementation copied.

## Clone history limits and interruption

Sources: [git-clone](https://git-scm.com/docs/git-clone),
[git-rev-parse](https://git-scm.com/docs/git-rev-parse).

Used for `--depth`, `--branch`/`--single-branch`, `--recurse-submodules`
(with `submodule.active`), local-path versus `file://` transport behavior and
`--is-shallow-repository`; [git-daemon](https://git-scm.com/docs/git-daemon)
and `protocol.allow` in [git-config](https://git-scm.com/docs/git-config) for
the submodule fixture. The partial destination left
by a stopped process was observed with real Git; original fixtures, no
third-party implementation copied.

The batch review reuses these options per destination. The clone manual
describes `--no-local` as opting into ordinary transport for a local path.
An owned fixture confirmed that Git's local copy ignores `--depth`, while
transport honors the reviewed limit.

## Shallow-history deepening

Sources: [git-fetch](https://git-scm.com/docs/git-fetch) (`--deepen`,
`--unshallow`), [git-rev-parse](https://git-scm.com/docs/git-rev-parse) and
[gitrepository-layout](https://git-scm.com/docs/gitrepository-layout) (the
`shallow` file), and [Git's shallow history notes](https://git-scm.com/docs/shallow)
for marking real boundaries rather than ordinary roots or legacy grafts.
Behavior confirmed with original real-Git fixtures; no
third-party implementation copied.

An independent mixed-tip fixture on Git 2.56.1 observed that scoped
`--deepen` could fetch a newly advertised branch without extending an
unchanged tracking tip. The [Git 2.56.1 transport implementation](https://github.com/git/git/blob/v2.56.1/transport.c)
explains why equal tips can be omitted. It was consulted for diagnosis
only. Git Khronos verifies its local shallow-boundary read and uses only
the documented Git command to perform any follow-up.

## Bisect CLI compatibility

[Git 2.40 release notes](https://raw.githubusercontent.com/git/git/v2.40.0/Documentation/RelNotes/2.40.0.txt)
document the transition from a scripted bisect command to a built-in.
Owned Git 2.39.5 and 2.56.1 fixtures verified that ordinary terms must
remain positional for the older implementation and that option-shaped
terms require the explicit separator on the newer implementation. No
source code was copied.

## Repository states on open

Sources: [git-rev-parse](https://git-scm.com/docs/git-rev-parse),
[git-config `safe.bareRepository` and `safe.directory`](https://git-scm.com/docs/git-config),
[gitrepository-layout](https://git-scm.com/docs/gitrepository-layout) and
[repository format extensions](https://git-scm.com/docs/gitrepository-layout#_git_repository_format_versions).
Used for bare/unborn/detached semantics, the refusal messages classified on
open and explicit `GIT_DIR` access to bare repositories
([git environment variables](https://git-scm.com/docs/git#_the_git_repository));
original fixtures and wording.

## Linked-worktree move

Source: [Git worktree manual](https://git-scm.com/docs/git-worktree).

Used for linked versus main worktrees, move restrictions, lock protection and
Git-owned registration updates and external-move repair. Real-Git fixtures also
established that targeted repair may rewrite other broken links, requiring a
preflight refusal to preserve this interface's focused scope.
The interface and behavioral fixtures were
independently implemented. No external implementation or assets copied.

## Explicit branch fetch and prune scope

Sources:

- [Git fetch manual](https://git-scm.com/docs/git-fetch)
- [Git repository layout](https://git-scm.com/docs/gitrepository-layout)

Used for explicit literal and wildcard branch refspec destinations, empty `--refmap` isolation,
disabled tag following/tag pruning, per-remote transactions and cancellation
scope. The interface and local bare-remote behavioral fixtures are original.
No source code, assets or proprietary text copied.

## Explicit pull strategy and local refusal semantics

Sources:

- [Git pull manual](https://git-scm.com/docs/git-pull)
- [Git 2.34 pull manual](https://git-scm.com/docs/git-pull/2.34.0)
- Installed Git's public `git pull -h` command reference
- [Git branch manual](https://git-scm.com/docs/git-branch)

Used for explicit `--no-rebase`, `--rebase`, `--ff` and `--ff-only`, per-command
overrides, upstreams, occupied branches and partial fetch/integration effects.
The Git pull and fetch manuals also informed the per-invocation `--no-prune`
override; an owned bare-remote fixture verified tag and tracking-ref retention.
The [Git rebase manual](https://git-scm.com/docs/git-rebase) documents
`rebase.updateRefs`; independent Pull fixtures verified the targeted
command-level override and continuation after a conflict.
Independent disposable local bare-remote observations establish merge-parent,
replayed-commit, conflict-abort and stale/gone-upstream contracts. Real rebase
progress may delimit an error with a carriage return, not only a newline.
UI hints and sanitized error guidance were written independently; no manual
prose or third-party implementation copied. Minimum-version execution remains
unqualified despite using its documented options.

## Interactive fixup and retained-predecessor safety

Sources:

- [Git rebase manual](https://git-scm.com/docs/git-rebase)
- [Git update-ref manual](https://git-scm.com/docs/git-update-ref)

Used for explicit fixup versus squash message behavior, preceding retained
commits, linear replay and interruption/abort. Original disposable fixtures
verify message/tree contracts, preflight refusal before side effects and a
protected original source tip. UI and validation are independently designed;
no upstream source, manual prose or proprietary interface copied.

## Complete, bounded interactive rebase metadata

Sources:

- [Git log manual](https://git-scm.com/docs/git-log)
- [Git pretty formats](https://git-scm.com/docs/pretty-formats)
- [Git worktree manual](https://git-scm.com/docs/git-worktree)

Used for bounded history traversal, structured metadata fields, message
encoding and linked-worktree occupancy. Complete-plan refusal and metadata
validation are independent application policy. Original disposable fixtures
verify actual Git output and refusal without mutation; no source or manual
prose copied.

## Intentional interactive rebase editing

Source:

- [Git rebase manual](https://git-scm.com/docs/git-rebase)

Used for the `edit` todo action, amendment, continuation and abort.
Independent fixtures qualify successful intentional stops, subsequent
reword/fixup, multiple stops, hook refusal and restoration. An observed
automatic commit of staged changes on Continue motivates the application's
explicit-amend policy; no implementation or manual prose copied.

## Reviewed autosquash preview

Source:

- [Git rebase manual](https://git-scm.com/docs/git-rebase)

Used for fixup!/squash! subject markers and combining actions. Matching and
preview policies are independently designed, with stricter unique-target and
all-Pick requirements than Git's broader matcher. Original pure, renderer and
real-Git fixtures qualify stable grouping and resulting trees/messages. No
upstream implementation or documentation prose copied.

## Conflict resolution safeguards

Sources:

- [Git checkout](https://git-scm.com/docs/git-checkout)
- [Git index inspection](https://git-scm.com/docs/git-ls-files)
- [Git object reading](https://git-scm.com/docs/git-cat-file)
- [Git object hashing](https://git-scm.com/docs/git-hash-object)

Used for explicit ours/theirs stage meanings during merge and rebase, missing
stage/deletion semantics, bounded object previews and working-content leases.
The state checks, temporary-file save, interface and actual-Git fixtures were
independently implemented. No source code, assets or proprietary wording copied.

The [Git rerere manual](https://git-scm.com/docs/git-rerere) informs the Merge
guide's distinction between reusing a resolution in the working file and
staging it through `rerere.autoupdate`. In a disposable Git 2.56.1 repository
with `rerere.enabled=true` and no existing cache, each of `git rerere status`,
`remaining`, and `diff` initialized `rr-cache`. Their output therefore does
not make them suitable as strictly read-only probes.

The [Git configuration manual](https://git-scm.com/docs/git-config) defines
repository-local and worktree precedence and the `--file` parsing and update
options used in the reviewed setting. Git prepares the new value against a
private copy; the application verifies the rest of the configuration is unchanged.

## Selected index edits and new files

Sources:

- [Git apply](https://git-scm.com/docs/git-apply)
- [Git diff](https://git-scm.com/docs/git-diff)
- [Git configuration](https://git-scm.com/docs/git-config)
- [Git attributes](https://git-scm.com/docs/gitattributes)
- [Git environment and literal pathspecs](https://git-scm.com/docs/git)

Used for index-only patch application, recalculated hunk counts, partial
new-file unstage headers, effective file-mode policy, literal selected paths
and native expected-preview checks. Real Git fixtures qualify index contents,
unchanged working bytes, CRLF attributes and unborn repositories.
Implementation and tests are original; no external code or assets copied.

## Durable reset recovery

Sources:

- [Git reset](https://git-scm.com/docs/git-reset)
- [Git stash](https://git-scm.com/docs/git-stash)
- [Git update-ref](https://git-scm.com/docs/git-update-ref)
- [Git log](https://git-scm.com/docs/git-log)

Used for soft/mixed/hard reset scope, non-destructive `stash create` snapshots,
index-restoring apply, owned expected-object reference transactions, and excluding
internal snapshot refs from ordinary graph tips/decorations. Requirements and
tests were independently written; no external source code or proprietary UI was copied.
The same manuals and [Git branch](https://git-scm.com/docs/git-branch) define
the branch-deletion and stash-drop checkpoints (deleted-branch reflog removal,
stash entry structure and index shifting).

## Selective stash and reference lifecycle

Sources:

- [Git stash](https://git-scm.com/docs/git-stash)
- [Git tag](https://git-scm.com/docs/git-tag)
- [Git push](https://git-scm.com/docs/git-push)
- [Git update-ref](https://git-scm.com/docs/git-update-ref)
- [Git remote](https://git-scm.com/docs/git-remote)

Used for selective-path stash behavior, staged-state restoration, stash bases,
signed tag handling, exact-object reference leases and separate push URLs.
The implementation and behavioral fixtures are original; no source code copied.

## Whole-repository history investigation

Sources:

- [Git log](https://git-scm.com/docs/git-log)
- [Git revision selection](https://git-scm.com/docs/gitrevisions)
- [Git blame porcelain](https://git-scm.com/docs/git-blame)
- [Git merge-base](https://git-scm.com/docs/git-merge-base)
- [Git diff-tree](https://git-scm.com/docs/git-diff-tree)

Used for argument-array queries, pinned commit/ref ranges, NUL-delimited
metadata and rename paths, historical blame filenames, parent lookup, and
explicit direct-tree versus unique-merge-base comparisons. Implementation and
tests were written independently; no third-party code or assets were copied.

## Merge commit inspection

- [Git 2.39 diff formatting](https://git-scm.com/docs/git-log/2.39.0#_diff_formatting)

Used for the first-parent comparison of a merge result in the commit
inspector. The command integration and real-repository regression tests
are original; no source code copied.

## Standard Git authentication

Sources:

- [Git credential documentation](https://git-scm.com/docs/gitcredentials)
- [Git environment documentation](https://git-scm.com/docs/git)
- [OpenSSH client manual](https://man.openbsd.org/ssh.1)
- [OpenSSH configuration manual](https://man.openbsd.org/ssh_config.5)
- [OpenSSH server configuration manual](https://man.openbsd.org/sshd_config.5)
- [libcurl error categories](https://curl.se/libcurl/c/libcurl-errors.html)

The server manual informed only the disposable loopback `sshd` test fixture.

Used for Git askpass/helper ownership, SSH askpass behavior and strict host-key
verification. The operation bridge, protocol and interface are independent
implementations; no upstream source code or assets were copied.

The libcurl reference distinguishes connection, TLS and certificate failures;
it does not define a stable Git stderr protocol. Transport classification is an
independent best-effort implementation, tested against owned Git/HTTPS fixtures.
Repository names and quoted URLs alone are not evidence of a TLS failure.

## Desktop interface behavior

Sources:

- [Git log documentation](https://git-scm.com/docs/git-log)
- [Git status documentation](https://git-scm.com/docs/git-status)
- [Git branch documentation](https://git-scm.com/docs/git-branch)
- [Git tag documentation](https://git-scm.com/docs/git-tag)
- [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/)
- [WAI-ARIA Authoring Practices window splitter pattern](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/)
- [WAI-ARIA Authoring Practices tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)

Used for:

- High-level toolbar, panel, graph, and status-bar behavior.
- The default Branch/Tag, Graph, and Commit Message column set plus optional metadata columns.
- App-wide UI customization for commit-graph date and time presentation.
- Visible remote-fetch recency in the repository chrome.
- Command-palette discovery for repositories, branches, tags, stashes, working-directory state, changed-file diffs, history, and blame.
- Keyboard access to commit, stash, reference, and repository-tab action menus through standard context-menu keys and directional navigation.
- Focusable repository-panel, stacked reference-section, terminal-panel, and commit-graph column splitters with exposed bounds, current values, and directional keyboard resizing.
- Roving focus, wrapped directional navigation, and explicit tab-to-panel relationships for repository terminals.
- Project-defined interface zoom presets: 100%, 110%, 125%, 140%, 150%, 175%, and 200%.
- Project-defined shortcut behavior for fullscreen mode, opening the current repository folder, and opening repositories.
- Platform-specific Command/Option and Ctrl/Alt shortcut terminology.
- The product-neutral workflow for comparing a selected commit with current working-directory changes.
- The project-defined branch-menu workflow for assigning an upstream remote branch.
- Revealing the nearest containing branch when inspecting an otherwise unlabeled commit.
- One-step undo and redo for successful local and remote-tracking branch checkouts.
- The project-defined option to reduce the commit graph column's horizontal footprint.
- Local initials or stable per-author color markers, plus icon headers for narrow graph columns.
- Scroll markers for checked-out tips, selections, working changes, and search results.
- Separate execution and default-selection controls for Git pull strategies.
- Persistent repository-tab reordering through drag-and-drop.
- Repository-tab utilities for terminal and folder access, favorites, display names, and scoped batch closing.
- Hover previews for annotated tags without eagerly loading annotation content.
- Global appearance selection that persists independently of repository state.
- Project-defined diff/editor preferences for text size, tab width, and long-line wrapping.

No source code, assets, or product-specific visual implementation were copied.

## Tracked-file discovery

Source:

- [Git `ls-files` documentation](https://git-scm.com/docs/git-ls-files)

Used for:

- Repository-wide tracked-file search with NUL-delimited path handling.
- Capped, case-insensitive pathspec queries that feed file-history and blame actions.

No source code was copied.

## Git remote management

Source:

- [Git remote documentation](https://git-scm.com/docs/git-remote)

Used for:

- Adding named remotes with fetch URLs.
- Reading effective fetch and push URLs.
- Updating a remote URL and removing a remote configuration.
- Warning that removing a remote also removes its remote-tracking branches.

No source code was copied.

## Git LFS repository actions

Sources:

- [Git LFS command documentation](https://github.com/git-lfs/git-lfs/blob/main/docs/man/git-lfs.adoc)
- [Git LFS install documentation](https://github.com/git-lfs/git-lfs/blob/main/docs/man/git-lfs-install.adoc)
- [Git LFS track documentation](https://github.com/git-lfs/git-lfs/blob/main/docs/man/git-lfs-track.adoc)
- [Git LFS untrack documentation](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/man/git-lfs-untrack.adoc)
- [Git LFS ls-files manual](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/man/git-lfs-ls-files.adoc)
- [Git LFS fetch manual](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/man/git-lfs-fetch.adoc)
- [Git LFS configuration manual](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/man/git-lfs-config.adoc)
- [Git LFS checkout manual](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/man/git-lfs-checkout.adoc)
- [Git LFS environment manual](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/man/git-lfs-env.adoc)
- [Git LFS pointer manual](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/man/git-lfs-pointer.adoc)
- [Git LFS pointer specification](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/spec.md)
- [Git LFS ls-files command](https://github.com/git-lfs/git-lfs/blob/v3.7.1/commands/command_ls_files.go)
- [Git LFS 3.7.1 track command](https://github.com/git-lfs/git-lfs/blob/v3.7.1/commands/command_track.go)
- [Git LFS 3.7.1 untrack command](https://github.com/git-lfs/git-lfs/blob/v3.7.1/commands/command_untrack.go)
- [Git hooks path configuration](https://git-scm.com/docs/git-config#Documentation/git-config.txt-corehooksPath)
- [Git check-attr documentation](https://git-scm.com/docs/git-check-attr)
- [Git 2.34 check-attr manual](https://github.com/git/git/blob/v2.34.0/Documentation/git-check-attr.txt)
- [Git LFS prune documentation](https://github.com/git-lfs/git-lfs/blob/main/docs/man/git-lfs-prune.adoc)
- [Git cat-file documentation](https://git-scm.com/docs/git-cat-file)
- [Git rev-parse documentation](https://git-scm.com/docs/git-rev-parse)
- [Git partial clone documentation](https://git-scm.com/docs/partial-clone)
- [Git LFS lock manual](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/man/git-lfs-lock.adoc)
- [Git LFS locks manual](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/man/git-lfs-locks.adoc)
- [Git LFS unlock manual](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/man/git-lfs-unlock.adoc)
- [Git LFS file locking API](https://github.com/git-lfs/git-lfs/blob/v3.7.1/docs/api/locking.md)

Used for:

- Showing repository-scoped LFS actions only when LFS tracking is configured.
- Existing-repository endpoint credential review uses the Git LFS configuration
  manual's documented endpoint keys, working/index/HEAD `.lfsconfig` selection,
  bare-repository behavior, and ordinary Git configuration overrides. Git itself
  parses configuration; the preflight, bounds, and cancellation lifecycle are
  independently implemented. Owned loopback fixtures verify refusal before any
  connection and preserve safe overrides. No upstream implementation was copied.
- Initializing repository-local Git LFS filters and hooks.
- Adding ordinary or lockable tracking patterns through `.gitattributes`.
- Counting current checkout entries from the bounded structured listing, not
  from display lines. Owned fixtures exercised literal newline filenames and
  the checkout flag with Git LFS 3.3.0, 3.4.1 and 3.7.1. No implementation was
  copied.
- Pulling objects required by the current checkout through the documented Git LFS CLI.
- Reviewed single-file cache fetch at pinned committed HEAD, configured remote
  selection, include/exclude override semantics, disabled recent/history
  expansion and remote autodetection/search-all fallback, and explicitly separate
  non-hydrating transfer/retry/cancellation.
- Reviewed removal of unreferenced cached objects: pointer format and size limit,
  documented local media storage layout, object-database enumeration including
  unreachable objects and alternates, and shallow/partial-clone detection.
  Implementation and local bare-remote fixtures are original.
- Retaining CRLF pointer references during cleanup. An original fixture asks
  `git lfs pointer --check --no-strict` to validate its noncanonical pointer,
  stores it as an unreachable Git blob, and checks that a previously reviewed
  removal is refused without deleting cache data or changing HEAD/index bytes.
  This behavior was independently verified with Git LFS 3.7.1; no upstream code
  was copied or adapted.
- Retaining original pointer content hidden by Git replacement refs. An original
  local Git 2.53 fixture writes both blobs and a replacement ref, verifies the
  changed ordinary `cat-file` output, and checks cleanup against raw stored
  objects with replacement presentation disabled. No external implementation
  was copied or adapted.
- Clone-configuration safety checks were independently exercised with local Git
  2.53, using NUL-framed `config --get-regexp` output and `config --type=bool`
  as a separate oracle for disabled promisor values. Original fixtures distinguish
  the partial-clone extension's remote name from booleans and require failed
  configuration queries to refuse cleanup. No external source code was reused.
- Independent local single-pointer hydration, narrower than CLI checkout:
  existing matching index/working pointer only, configured cache from the
  supported environment output, SHA-256/size verification of an exclusive
  temporary copy, unchanged index/ref leases, permission preservation and
  cancellation before replacement. No upstream implementation copied.
- Listing, locking, unlocking and explicitly reviewed force-unlocking LFS file
  locks, with ownership, tracked-path and changed-lock checks. The lock-server
  test fixture is original.
- Requiring explicit confirmation before pruning local LFS objects, explaining
  retention/fetch-exclude scope, shared-storage risk and lack of reflog protection.
  Original local-file fixtures exposed incomplete verbose candidate output and
  verification that did not establish remote-copy existence; no experimental
  candidate parser or deletion executor was retained.
- Listing the documented JSON pattern records without flattening their sources.
- Literal-file effective-attribute inspection with NUL-delimited Git output,
  comparing working and index views while retaining external-source precedence.
  This invokes Git without requiring LFS or reading/hydrating file contents.
- Local object diagnostics through stable ls-files JSON. Canonical MIT-licensed
  command code was an informational reference for size-only checkout/cache flags,
  index-plus-HEAD scope and zero-size omissions, not copied or adapted.
  Canonical working pointers are recognized independently from the public spec;
  extended/different pointer-like content is explicitly not classified as hydrated.
- Reviewed root-rule removal with attributes/index/HEAD state checks, without
  claiming history conversion or restoring lockable file permissions.
- Isolating implicit pattern-command hook installation in a command-local
  private directory. Real CLI tests exposed the shared-hook side effect;
  canonical MIT-licensed command sources confirmed it and the long-line rewrite
  limitation. They were used only as informational behavior references, not
  copied or adapted into this repository.

No source code, assets, wording, or visual implementation were copied.

## Partial patch application

Source:

- [Git apply documentation](https://git-scm.com/docs/git-apply)

Used for:

- Applying selected working-tree patch lines to the index.
- Reversing selected patches for unstage and discard operations.
- Recounting edited hunk line counts after line selection.
- Restoring and reapplying repository-local discard recovery patches.

No source code was copied.

## Sparse checkout

Sources:

- [Git sparse-checkout documentation](https://git-scm.com/docs/git-sparse-checkout)
- [Git 2.34 sparse-checkout documentation](https://git-scm.com/docs/git-sparse-checkout/2.34.0.html)
- [Git clone documentation](https://git-scm.com/docs/git-clone) and
  [partial clone design](https://git-scm.com/docs/partial-clone)

Used for:

- Reading repository-local sparse checkout, cone-mode, and sparse-index state.
- Setting directory selections through standard input, reapplying the current selection, and restoring the complete working tree.
- Providing repository-scoped preferences and conditional toolbar actions for an enabled sparse checkout.
- Warning that restoring a full working tree can require substantial time and disk space.
- Disclosing modified or unmerged paths that Git leaves outside a new selection.
- Deferring the first checkout until cone rules are in place and optionally
  deferring file-content downloads. Disposable Git 2.39.5 and 2.56.1 fixtures
  verify the selected worktree and missing blob directly.

No source code, assets, wording, or visual implementation were copied.

## Repository favorites

Source:

- Project-defined repository navigation requirements.

Used for:

- Defining the functional expectation that repository management can pin frequently used repositories.
- Providing platform-specific shortcuts for the first nine favorites.

No source code, assets, wording, or visual implementation were copied.

## Repository maintenance

Sources:

- [Git maintenance documentation](https://git-scm.com/docs/git-maintenance)
- [Git fsck documentation](https://git-scm.com/docs/git-fsck)

Used for:

- Defining a keyboard-accessible repository-maintenance capability.
- Defining keyboard-accessible repository creation, tab, staging, and stash workflows.
- Running only explicit commit-graph and pack-refs tasks after a complete passing
  integrity check, rather than the configured repository-maintenance strategy.
- Confirming that explicit `--task` options exclude tasks enabled by configuration.
- Keeping maintenance serialized with other repository operations while the UI remains responsive.

No source code, assets, wording collections, or visual implementation were copied.

## Responsive terminal input

Sources:

- [Tauri asynchronous commands](https://v2.tauri.app/develop/calling-rust/)
- [Tokio asynchronous mutex behavior](https://docs.rs/tokio/latest/tokio/sync/struct.Mutex.html)
- [Linux readiness polling](https://man7.org/linux/man-pages/man2/poll.2.html)
- [Linux file status flags](https://man7.org/linux/man-pages/man2/F_GETFL.2const.html)

Used for keeping blocking PTY writes off the UI thread and awaiting a per-terminal
writer without holding the shared session registry or occupying a blocking worker
while queued. Frontend input is sequenced per tab and queued suffixes are cancelled
after a failed write or close request. The IPC contract is unchanged. Tests use a
controlled blocked writer and an owned stopped shell with a full PTY input buffer.
Explicit close also runs on the blocking pool. Per-child ownership is retained
through status, signal, or wait failures, so an explicit retry can still reap the
same child. EOF and explicit close serialize process cleanup without holding the
shared registry; a separate lifecycle guard announces exit only once, after both
output handling and reaping complete. Independent fault-injection and native
event fixtures verify these boundaries.
Unix PTY streams use owned duplicate descriptors with nonblocking I/O and bounded
readiness polling. Closing a session sets a shared cancellation flag, allowing
pending writes to settle even if reaping the shell does not release the PTY's
blocked system call. Buffered output is drained before treating a hangup as EOF.
The non-Unix stream implementation retains the portable-pty backend; the new
cancellation regression and native acceptance evidence are Linux-specific.
No upstream code was copied or adapted.

## Renderer terminal startup ownership

Sources:

- [Angular render callbacks](https://angular.dev/api/core/afterNextRender)
- [xterm.js terminal lifecycle API](https://xtermjs.org/docs/api/terminal/classes/terminal/)
- [Tauri content security policy](https://v2.tauri.app/security/csp/)
- [CSP style-src-attr directive](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/style-src-attr)

Used for independently ordering screen creation after the Angular host render
and disposing acquired terminal resources when setup or mounting fails. Native
session cleanup remains part of the startup transaction. A failed native close
retains its session ID for an explicit cleanup retry before another startup is
allowed. Renderer disposal failures do not skip native cleanup or other resource
disposals. In packaged builds, terminal-generated style elements receive the
Tauri style nonce before attachment. The policy permits inline style attributes
throughout the app for terminal true-color rendering while still requiring
nonces for inline style elements; it does not relax the script policy. No
upstream implementation code was copied or adapted.

## Authentication interface delivery

Source: [Angular deferred loading](https://angular.dev/guide/templates/defer).

Used for independently deferring the authentication component immediately after
the first view render, with explicit load-failure feedback and pending-request
reconciliation. This keeps the existing initial-bundle hard limit while preserving
credential masking, per-request submission ownership, and cancellation feedback.
No framework implementation code was copied or adapted.

## Browser drag-and-drop verification

Source:

- [Playwright pointer and drag actions](https://playwright.dev/docs/input#dragging-manually)

Used for:

- Driving branch-drop menu tests with hit-tested pointer actions and repeated
  target movement so browsers deliver the required `dragover` event.
- Retaining menu placement, keyboard navigation, and focus-return assertions.

The tests use standard documented APIs. No third-party implementation was copied.

## Commit bisection

Source:

- [Git bisect documentation](https://git-scm.com/docs/git-bisect)
- [Git merge-base](https://git-scm.com/docs/git-merge-base),
  [git rev-list](https://git-scm.com/docs/git-rev-list), and
  [git ls-tree](https://git-scm.com/docs/git-ls-tree) plumbing documentation
- [Upstream Git 2.53 bisection source](https://github.com/git/git/blob/v2.53.0/bisect.c),
  consulted to distinguish the merge-base check from the first-parent walk.

Used for:

- Starting a binary search from explicit known-bad and known-good revisions.
- Classifying candidates with Git's documented good, bad, skip and
  alternate terms. Owned Git fixtures verified the bounded terms-file
  layout and exact ref names on supported Git versions.
- Starting with Git's documented no-checkout option when the user needs
  to keep their existing index and working files in place.
- Passing the documented first-parent mode for integration searches.
  Owned merge histories verified the session marker and the selected
  candidates on two supported Git versions.
- Reporting the exact `BISECT_HEAD` ref in no-checkout mode and supplying
  a reviewed revision explicitly to good, bad, or skip.
- Presenting Git's first matching commit. Owned Git fixtures verified that
  the terminal replay-log record matches the exact bad/new ref for both
  default terms and a custom term.
- Explaining when skipped revisions prevent a unique result. Owned Git
  fixtures verified the terminal list of possible commits and the vote
  ref recorded by the command even when Git returns exit code 2.
- Checking possible switch destinations without copying Git's bisect
  algorithm. Owned Git fixtures showed that ordinary start and voting
  can replace ignored files; bounded ancestry and tree listings support
  refusing these writes before recording a bisect change. The
  full-history path probe can establish that unrelated ignored roots
  never appeared, even beyond the individual-tree scan limit.
- Restoring the original branch and commit with Git's reset operation.

No source code was copied.

## Protected force push

Source:

- [Git push documentation](https://git-scm.com/docs/git-push)

Used for:

- Publishing rewritten branch history with `--force-with-lease`.
- Preserving remote work by rejecting a push when the upstream reference differs from the locally observed remote-tracking reference.

No source code was copied.

## Merge continuation and recovery

Source:

- [Git merge documentation](https://git-scm.com/docs/git-merge)

Used for:

- Detecting an active merge through Git repository metadata.
- Continuing a resolved merge and aborting a conflicted merge through documented commands.
- Restoring the pre-merge state when the user aborts.

No source code was copied.

## Cherry-pick and revert recovery

Sources:

- [Git cherry-pick documentation](https://git-scm.com/docs/git-cherry-pick)
- [Git revert documentation](https://git-scm.com/docs/git-revert)

Used for:

- Detecting interrupted cherry-pick and revert operations.
- Continuing, skipping, or aborting the active operation through documented commands.
- Restoring the original repository state when an operation is aborted.
- Selecting a 1-based mainline parent to apply or reverse a single merge's
  difference relative to that parent, without copying implementation code.
- Explaining how reverting a merge retains ancestry and affects later merges.
- Applying selected changes with documented `--no-commit` and later explicit
  commits using the current identity.
- Reverting an explicit list with `--no-walk=unsorted` and native sequencer
  Continue/Skip/Abort, preserving documented inverse-commit semantics.
- Owned first/later hook-refusal fixtures identify retained sequencer state
  without REVERT_HEAD and qualify explicit staged commit before Continue;
  no Git implementation code was inspected or copied.
- Owned black-box fixtures of single/multiple no-commit conflicts, Continue and
  `git reset --merge` informed an independent restart-safe application journal;
  no proprietary implementation was inspected or copied.

No source code was copied.

## Reflog recovery

Source:

- [Git reflog documentation](https://git-scm.com/docs/git-reflog)
- [Git branch documentation](https://git-scm.com/docs/git-branch)

Used for:

- Reading local reference movement history through Git's documented reflog interface.
- Identifying prior commit positions with reflog selectors.
- Preserving a selected commit by creating a normal branch without moving the current branch.

No source code was copied.

## Commit signing

Source:

- [Git commit documentation](https://git-scm.com/docs/git-commit)
- [Git config documentation](https://git-scm.com/docs/git-config)
- [Git pretty formats documentation](https://git-scm.com/docs/pretty-formats)
- [Git signature object format](https://git-scm.com/docs/gitformat-signature)
- [Git 2.34 SSH trust configuration](https://git-scm.com/docs/git-config/2.34.0)
- [Git hooks manual](https://git-scm.com/docs/githooks)
- [Git 2.34 signing configuration documentation](https://raw.githubusercontent.com/git/git/v2.34.0/Documentation/config/gpg.txt)
- [GnuPG configuration options](https://www.gnupg.org/documentation/manuals/gnupg/GPG-Configuration-Options.html)
- [GnuPG agent trust configuration](https://www.gnupg.org/documentation/manuals/gnupg/Agent-Configuration.html)
- [GPGSM certificate-checking options](https://www.gnupg.org/documentation/manuals/gnupg/Certificate-Options.html)
- [GPGSM configuration options](https://www.gnupg.org/documentation/manuals/gnupg/Configuration-Options.html)
- [OpenSSL certificate request command](https://docs.openssl.org/3.5/man1/openssl-req/)
- [OpenSSL PKCS#12 command](https://docs.openssl.org/3.5/man1/openssl-pkcs12/)

Used for:

- Requesting a cryptographic commit signature through Git's documented `--gpg-sign` option.
- Delegating key selection, signing format, signer invocation, and credentials to the user's existing Git configuration.
- Reading effective repository identity, automatic-signing, signing-format, and signing-key configuration.
- Updating repository-local `user.name` and `user.email` values through Git's documented configuration interface.
- Reading Git's documented signature status, signer, key, fingerprint, and trust placeholders for one inspected commit.
- Resolving the effective OpenPGP, SSH, or X.509 signer program without invoking it.
- Distinguishing stored commit-signature headers from absent signatures when
  verification lacks configuration, using bounded independent header parsing.
- Qualifying SSH allowed-signers/revocation behavior through ephemeral local
  test keys without touching user keys or trust stores.
- Explaining the exact verification-hook opt-out and always-run prepare hook.
- Resolving legacy and format-specific OpenPGP program aliases in effective
  configuration order with bounded, literal settings and explicit failures.
- Qualifying OpenPGP signing/verification using generated disposable keys,
  isolated signing/public-verification homes and home-scoped agent cleanup.
- Qualifying offline X.509 signing/tamper rejection and explicit distrust through
  generated disposable certificate/key/trust fixtures. Offline checking options
  are fixture-only; production trust and revocation configuration are untouched.

No source code was copied.

## Keyboard-accessible tag creation

Sources:

- [Git tag documentation](https://git-scm.com/docs/git-tag)
- Project-defined command-palette requirements.

Used for:

- Creating either a lightweight tag or an annotated tag with a message at an explicitly selected commit or the current HEAD.
- Making tag creation available through the application command palette.

No source code, assets, wording collections, or visual implementation were copied.

## Reference visibility controls

Source:

- Project-defined graph visibility requirements.

Used for:

- Defining the product-neutral behavior of hiding references from the commit graph without changing Git data.
- Applying or removing Solo Mode for individual branches and complete remote locations.

No source code, assets, wording collections, or visual implementation were copied.

## Hosted review-request navigation

Sources:

- [GitHub documentation about remote repositories](https://docs.github.com/en/get-started/git-basics/about-remote-repositories)
- [GitHub pull-request documentation](https://docs.github.com/en/pull-requests/reference/pull-requests)
- [GitLab merge-request documentation](https://docs.gitlab.com/user/project/merge_requests/)
- [GitLab Projects API fields](https://docs.gitlab.com/api/projects/)
- [Bitbucket Cloud remote URL documentation](https://support.atlassian.com/bitbucket-cloud/docs/change-the-remote-url-to-your-repository/)
- [Bitbucket Cloud pull-request URL example](https://support.atlassian.com/bitbucket-cloud/kb/how-to-locally-fetch-and-checkout-a-pull-request/)

Used for:

- Recognizing documented GitHub, GitLab, and Bitbucket Cloud HTTPS and SSH repository remote forms.
- Providing an explicit link from a repository remote to its pull-request or merge-request page.
- Treating hosted review requests as a hosting workflow without inspecting or copying any hosting-client implementation.

No source code, assets, wording collections, or visual implementation were copied.

## Isolated worktree sessions

Source:

- [Git worktree documentation](https://git-scm.com/docs/git-worktree)

Used for:

- Creating a linked working tree for a new branch or an existing branch.
- Opening the linked worktree as a repository workspace with an optional repository terminal.
- Keeping terminal handoff tool-neutral so users can run any locally available command.

No source code, assets, wording collections, or visual implementation were copied.

## Configured commit-template preparation

Sources:

- https://git-scm.com/docs/git-commit
- https://git-scm.com/docs/git-config
- https://git-scm.com/docs/git-stripspace

Used for effective template path configuration and Git-owned comment/whitespace
preparation. Independently implemented bounded UTF-8 loading, visible failures,
non-mutating retry and confirmation before draft replacement. Original disposable
fixtures compare behavior with Git, including literal paths, custom comment
characters, exact limits and preserved repository state. No code copied.

## Explicit repository integrity inspection

Source: [Git fsck manual](https://git-scm.com/docs/git-fsck).

Used for object/connectivity inspection scope and the distinction between
diagnostic findings, normal dangling objects and repair. Git owns verification;
bounded streaming, cancellation, conservative promisor refusal and the interface
are original implementations. No external code or documentation prose copied.

## Minimum Git version qualification

Sources: [Git source releases](https://github.com/git/git/tags),
[Git 2.36 worktree manual](https://git-scm.com/docs/git-worktree/2.36.0) and
[Git 2.35 am manual](https://git-scm.com/docs/git-am/2.35.0).

Used for building disposable Git 2.34, 2.39 and 2.43 binaries and running the
native fixture suite against each. Version-specific findings and the 2.39
baseline are recorded in compatibility notes. No code copied.

## Linux system packaging

Sources:

- [Tauri 2 bundle configuration reference](https://v2.tauri.app/reference/config/#bundleconfig)
- [Debian package archives policy](https://www.debian.org/doc/debian-policy/ch-archive.html)
- [Debian copyright format 1.0](https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/)
- [Desktop Entry Specification](https://specifications.freedesktop.org/desktop-entry-spec/latest/)

Used for:

- Building a Debian package with explicit runtime dependencies and standard
  installation paths.
- Installing the executable, desktop launcher, icons, manual, changelog,
  copyright statement and third-party notices system-wide.
- Validating package metadata and desktop-menu registration independently of
  any other Git client.

No source code, assets, or product wording were copied.

## Conditional Ubuntu release baseline

Sources:

- [Jammy Git packages](https://packages.ubuntu.com/jammy-updates/git)
- [Jammy WebKitGTK 4.1 runtime](https://packages.ubuntu.com/jammy-updates/libwebkit2gtk-4.1-0)
- [Noble WebDriver package and runtime dependency](https://packages.ubuntu.com/noble/webkit2gtk-driver)
- [Resolute WebDriver package and runtime dependency](https://packages.ubuntu.com/resolute/webkitgtk-webdriver)
- [Resolute WebDriver executable path](https://packages.ubuntu.com/resolute/amd64/webkitgtk-webdriver/filelist)
- [Jammy D-Bus executable paths](https://packages.ubuntu.com/jammy/amd64/dbus/filelist)
- [Resolute D-Bus dependency split](https://packages.ubuntu.com/resolute/dbus)
- [Git's Linux installation guidance](https://git-scm.com/install/linux)
- [Git stable PPA and maintenance boundary](https://launchpad.net/~git-core/+archive/ubuntu/ppa)

Used to distinguish the Jammy glibc 2.35/WebKitGTK baseline from its insufficient
stock Git 2.34, retain Git >=2.39 as a separately supplied prerequisite, and
explicitly provision that prerequisite only in disposable CI. Cross-release
support depends on exact-artifact acceptance, not package availability alone.
WebDriver provisioning uses each release's package name while retaining the
same executable name and a version-matched WebKitGTK 4.1 runtime.
The common `dbus` package supplies the native harness commands directly on
Jammy and through package dependencies on newer releases.
No source code copied.

## Debian 12 and 13 package qualification

Sources:

- [Bookworm Git 1:2.39.5](https://packages.debian.org/bookworm/amd64/git)
- [Bookworm glibc 2.36](https://packages.debian.org/bookworm/amd64/libc6)
- [Bookworm WebKitGTK 4.1 runtime](https://packages.debian.org/bookworm/amd64/libwebkit2gtk-4.1-0)
- [Bookworm OpenSSL 3 runtime](https://packages.debian.org/bookworm/amd64/libssl3)
- [Bookworm WebDriver package](https://packages.debian.org/bookworm/amd64/webkit2gtk-driver)
- [Bookworm WebDriver executable](https://packages.debian.org/bookworm/amd64/webkit2gtk-driver/filelist)
- [Bookworm D-Bus daemon commands](https://packages.debian.org/bookworm/amd64/dbus-daemon/filelist)
- [Bookworm D-Bus client commands](https://packages.debian.org/bookworm/amd64/dbus-bin/filelist)
- [Trixie Git 1:2.47.3](https://packages.debian.org/trixie/amd64/git)
- [Trixie glibc 2.41](https://packages.debian.org/trixie/amd64/libc6)
- [Trixie WebKitGTK 4.1 runtime](https://packages.debian.org/trixie/amd64/libwebkit2gtk-4.1-0)
- [Trixie OpenSSL 3 t64 runtime](https://packages.debian.org/trixie/amd64/libssl3t64)
- [Trixie WebDriver package](https://packages.debian.org/trixie/amd64/webkitgtk-webdriver)
- [Trixie WebDriver executable](https://packages.debian.org/trixie/amd64/webkitgtk-webdriver/filelist)
- [Trixie D-Bus daemon commands](https://packages.debian.org/trixie/amd64/dbus-daemon/filelist)
- [Trixie D-Bus client commands](https://packages.debian.org/trixie/amd64/dbus-bin/filelist)

Used to identify distribution-provided versions of Git, glibc, WebKitGTK,
OpenSSL, WebDriver and D-Bus for exact-artifact CI qualification. CI must still
install and exercise the same Jammy-built package on both releases before
Debian compatibility is claimed. No source code copied.

## Desktop CI checkout identity

- [Git configuration scopes and safe.directory](https://git-scm.com/docs/git-config#Documentation/git-config.txt-safedirectory)
- [GitHub Actions checkout configuration](https://github.com/actions/checkout#usage)

Used to scope the package identity helper's HEAD read to the exact Actions
checkout mounted in the container. The helper does not alter a persistent
configuration or trust a wider directory. No source code copied.

## Native startup window placement

- [Tauri monitor work-area API](https://docs.rs/tauri/latest/tauri/window/struct.Monitor.html)
- [Tauri window position API](https://docs.rs/tauri/latest/tauri/webview/struct.WebviewWindow.html#method.set_position)
- [GTK window positioning](https://docs.gtk.org/gtk3/method.Window.move.html)
- [GDK window frame extents](https://docs.gtk.org/gdk3/method.Window.get_frame_extents.html)
- [WSLg's Weston RAIL shell startup placement](https://github.com/microsoft/weston-mirror/blob/04d436c7d9a0cd55fa64b6612c7fa678d6fcd077/rdprail-shell/shell.c#L4102-L4181)

Used to request a centered position within the monitor's physical work
area and to account for the decorated X11 frame once the window is mapped.
GTK Wayland does not support setting the position of a top-level window;
the cited WSLg compositor build randomizes the initial position.
No source code copied.

## Native window title updates

Source:

- [Tauri 2 window API](https://v2.tauri.app/reference/javascript/api/namespacewindow/)

Used for:

- Updating the native desktop window title through the documented `setTitle`
  capability when the active repository, branch, or working state changes.
- Keeping browser-preview document titles useful without invoking native APIs.

No source code, assets, wording collections, or visual implementation were copied.

## Untracked diff statistics

Sources:

- [Git attributes documentation](https://git-scm.com/docs/gitattributes)
- [Git configuration documentation](https://git-scm.com/docs/git-config)
- [Git diff driver behavior](https://github.com/git/git/blob/master/userdiff.c)
- [Git diff size classification](https://github.com/git/git/blob/master/diff.c)

Used for:

- Resolving typed effective diff attributes with gitoxide, including inherited
  rules and index fallbacks, verified against the Git CLI.
- Using read-only Git index metadata for attribute paths so sparse trees and
  executable attribute files retain their effective rules without checkout.
- Respecting explicit text/binary settings, automatic driver settings, and the
  configured size threshold while computing untracked additions.
- Deriving behavioral tests against local Git without executing diff converters
  or changing the application user's index.

The implementation is independently written. No upstream source code was copied
or adapted.

## Selected-file stash boundaries

Sources:

- [Git stash documentation](https://git-scm.com/docs/git-stash)
- [Git 2.53 stash command behavior](https://github.com/git/git/blob/v2.53.0/builtin/stash.c)

Used for independently implementing complete rename selection, literal NUL-framed
path scopes, and explicit index-restoration options. Disposable CLI fixtures
verify staged deletion validation and Git's keep-index capture/reapply behavior.
Git's staged-only reverse patch does not honor the selected path scope; an
isolated index containing only selected staged changes avoids changing other
staged files. The real index remains locked until its selected entries are
published. Ordinary and keep-index selected stashes retain Git's full staged-tree
parent; restoring that index can conflict with staged changes that were left in
place. Tests distinguish this existing Git behavior from rollback or
data-preservation failures.

No upstream implementation was copied or adapted.

## Inherited Git environment boundaries

Source: [Git command and environment documentation](https://git-scm.com/docs/git).

Used for interpreting repository-routing and pathspec environment variables.
Internal Git commands clear inherited `GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`,
and `GIT_INDEX_FILE`, the legacy `GIT_CONFIG` file selector, plus the four
`GIT_*_PATHSPECS` flags, before applying their explicit repository and path
selections. Scoped internal alternate indexes and explicit bare-repository
access are applied afterward. Normal Git configuration
and authentication environment are retained, including `GIT_CONFIG_SYSTEM`,
`GIT_CONFIG_GLOBAL`, and `GIT_CONFIG_COUNT` policy. Independently written isolated
process tests verify these boundaries. Child-process integration tests exercise
real identity reads, commits, local identity writes, and push-review fingerprints
with a conflicting inherited config file; they preserve the outside config and
valid system/global/count policy. The in-process attribute engine explicitly
sets its selected working directory after opening, so inherited `GIT_WORK_TREE`
cannot substitute another repository's attribute files. No source code was
copied or adapted.

## Commit-history record framing

Sources: [Git pretty-format documentation](https://git-scm.com/docs/pretty-formats)
and [Git log options](https://git-scm.com/docs/git-log).

Used for the documented literal-byte placeholders and `tformat` terminator
semantics. History transport uses eight NUL-terminated fields followed by Git's
record newline, instead of field/record separators that valid commit text can
contain. The decoder rejects incomplete records, invalid object IDs, and duplicate
commit records rather than silently dropping them. Ordinary control-character
messages are compared with independent per-field Git queries. Malformed raw NUL
commit fixtures separately check that message data cannot forge records or
metadata. Output is explicitly UTF-8 even when `i18n.logOutputEncoding` requests
UTF-16; configured output encoding cannot introduce NULs into the field stream.
Signature, notes, and color presentation are disabled for this transport.
No upstream source code was copied or adapted.

## Stash-list record framing and recovery labels

Source: [Git stash documentation](https://git-scm.com/docs/git-stash), including
its documented Git log options and newest-first reflog selectors.

Stash transport independently uses three NUL-terminated fields and validates
the complete ordinal selector sequence and full object IDs. Repeated object IDs
remain valid when their stash selectors differ. Unicode/control-character
labels, configured output encoding, exact-target stash actions, and restoration
after deletion are checked with owned Git repositories. Deletion recovery uses
an explicitly UTF-8, bounded display-label preview; the full stash object remains
protected by its unchanged object ID. No upstream implementation was copied and
no new dependencies were introduced.

## Selected stash application and partial pop outcomes

Source: [Git stash documentation](https://git-scm.com/docs/git-stash), specifically
immutable stash-like commit arguments for apply, pop retaining a stash on
conflict, and the `stash.index` configuration behavior.

Selected apply/pop commands independently validate the captured selector/object
pair, then apply the immutable object ID. Pop revalidates before removal and
reports an explicit applied-but-not-removed outcome when removal fails. Owned
merge-driver fixtures renumber the stash stack during application to check that
the applied contents remain those selected and neither entry is removed on the
changed-stack path. No upstream source code was copied.

Owned Git fixtures verified that a collision during untracked restoration
can make native Apply fail after tracked changes are already present. The
app independently checks saved untracked paths before selected Apply or Pop,
using Git's literal tree and untracked path listings.
The owned fixtures also showed Apply could successfully overwrite an
ignored path matching a tracked addition, both on the stash base and after
an unrelated commit. The guarded tracked-delta scan reuses the independently
tested branch-from-stash path comparison.

The branch-from-stash check uses the documented stash base, working tree and
index layout and [checkout's ignored-file refusal](https://git-scm.com/docs/git-checkout).
Owned repositories verified the separate saved-untracked tree, Git's
overwrite behavior for an indexed addition, and a late obstruction created
by a checkout hook. The app retains the stash even after restoring it.

## Immutable stash preview transport

Sources: [Git show documentation](https://git-scm.com/docs/git-show) for explicit
UTF-8 output, notes suppression, and signature presentation; and
[Git stash documentation](https://git-scm.com/docs/git-stash) for stash object
structure and including saved untracked files.

Preview messages, file lists, statistics, and patches independently use one
selected immutable object ID, not a later interpretation of a stash ordinal.
Optional notes, colour, external diff/text conversion, and signature-verifier
presentation are suppressed. Existing bounded complete-header inspection detects
signature presence without invoking a verifier, so a signed object is not
misrepresented as unsigned. Owned Git fixtures cover Unicode, stack renumbering,
signature-helper suppression, message limits, and incomplete headers. No external
implementation was copied or new dependency added.

## Commit preview and file-history metadata

Sources: [Git show documentation](https://git-scm.com/docs/git-show) and
[Git pretty formats](https://git-scm.com/docs/pretty-formats).

Ordinary commit previews explicitly request UTF-8 and suppress notes, colour,
and additional signature presentation while retaining verification through the
documented signature placeholders. Incomplete or unknown verification metadata
is rejected rather than treated as unsigned. Legacy file history independently
uses five NUL-terminated fields and a record newline, rejecting incomplete,
duplicate, or invalid object-ID records. Search and paginated file history also
explicitly request UTF-8. Owned fixtures exercise control characters, Unicode,
configured UTF-16 output, and real SSH signature verification. No external code
was copied and no dependency was added.

Legacy file-history reads additionally use the project's bounded, deadline-aware
history process runner with a 2 MiB per-pipe cap. The native command runs outside
the UI thread. Owned fixtures verify an oversized subject is refused without a
partial list and that unrelated controls respond while Git is deliberately held
open. Exact-boundary and stderr-overflow checks exercise the shared collector;
an owned shell-alias fixture checks cancellation remains active after Git exits
while a descendant still holds a pipe. No external process-runner implementation
was used.

## Bounded blame investigation

Source: [Git blame documentation](https://git-scm.com/docs/git-blame), including
line ranges, line-porcelain metadata, encoding, and boundary configuration; and
[Git pathname quoting](https://git-scm.com/docs/git-config#Documentation/git-config.txt-corequotePath).

Blame pages independently request 100 lines plus one lookahead line from a pinned
commit, with explicit UTF-8 metadata and no text conversion. Both the legacy and
paged commands run outside the UI thread with bounded pipes and a deadline.
The decoder requires complete source/attribution records and consecutive final
line numbers instead of inventing missing text or epoch timestamps. Empty-file
range failures are checked against the actual empty blob, not stderr wording.
Owned fixtures cover Unicode, renamed paths, CRLF data, malformed output, text
converter suppression, large files, and pending-read responsiveness. The original
UI provides bounded pages, line jumps, explicit local errors/retry, preserved
loaded pages, and horizontal source scrolling. No upstream code or assets were
copied; no new dependency was introduced.
The independent path decoder removes exactly one enclosing quote pair, supports
Git's C control escapes and octal bytes, and rejects malformed/NUL paths. Literal
argv validation preserves valid spaces and control characters without weakening
the separate validators used by mutation workflows.

## Native WebDriver session transport

Sources: [Tauri manual WebDriver setup](https://tauri.app/develop/tests/webdriver/manual-setup/)
and [Tauri driver request routing](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri-driver/src/server.rs).

The Linux harness independently routes session creation through Tauri and
subsequent commands directly to the native WebKit driver owning that session.
Readiness probes check the native HTTP endpoint and the proxy listener
separately, without sending a warm-up HTTP request through the proxy.
This removes an intermediary HTTP hop after repeated lost replies at unrelated
operations; it does not establish the underlying cause of those lost replies.
The packaged application and native bridge remain unchanged. Mutation replies
are never recovered by replay or fallback; owned unit tests assert endpoint
selection and exactly one attempted mutation on connection loss. No upstream
source code was copied or adapted, and no dependency was introduced.

## Directory-relative LFS removal

Sources:

- rustix filesystem API: <https://docs.rs/rustix/1.1.5/rustix/fs/index.html>
- openat: <https://docs.rs/rustix/1.1.5/rustix/fs/fn.openat.html>
- unlinkat: <https://docs.rs/rustix/1.1.5/rustix/fs/fn.unlinkat.html>

Used for directory-handle-relative filesystem operations and no-follow flags.
The requirement was independently derived from a disposable native regression
that swaps an LFS cache directory after inventory and requires an outside
sentinel to survive. No implementation source code copied.

## Namespace-relative reference names

Source: [Git for-each-ref documentation](https://git-scm.com/docs/git-for-each-ref).

Used for distinguishing ambiguity-dependent `refname:short` display values from
namespace-relative branch, remote-tracking, tag, and upstream names. Original
fixtures create branches and tags with the same names under both ambiguity
settings and verify exact action scope. No source code was copied.

## Build-output isolation

Source: [Nx output configuration](https://nx.dev/docs/guides/tasks--caching/configure-outputs).

Used for binding cached build artifacts to the selected output directory instead
of a shared release path. Original tests separately qualify development checks,
fresh development builds, cache restoration, and the production asset guard.
No external implementation code was copied.

## Menu keyboard exit

Source: [WAI menu and menubar pattern](https://www.w3.org/WAI/ARIA/apg/patterns/menubar/).

Used for the requirement that Tab and Shift+Tab leave transient menus rather
than cycling through their items. Original browser regressions compare normal
focus order against menu dismissal, including the document boundary. A native
WebKit fixture uses real keyboard input against the packaged application.
No implementation code was copied.

## Clone URL review

Sources:

- [Git ls-remote documentation](https://git-scm.com/docs/git-ls-remote/2.28.0)
- [Git configuration conditional includes](https://git-scm.com/docs/git-config/2.39.0#_conditional_includes)

Used for delegating URL expansion to Git without contacting the remote and for
scoping conditional includes to the clone destination. Disposable local-only
probes distinguish launching-repository settings from destination and remote-URL
conditions. Original integration tests isolate global and system configuration
in subprocesses; native acceptance exercises the existing packaged clone command.
No implementation source code was copied or adapted.

## Transport-time credential URL refusal

Source: [Git 2.39 configuration documentation](https://git-scm.com/docs/git-config/2.39.0#Documentation/git-config.txt-transfercredentialsInUrl).

Used for enforcing Git's password-in-URL refusal during the actual transport,
including rewrites copied from clone templates after preflight. Original local-only
regressions require HTTP and SSH password refusal despite configured `allow`,
preserve a safe template's rewrite and files, and classify the diagnostic without
returning its URL. This safeguard supplements existing validation; it does not
claim to cover HTTP username-only template URLs or replace push-URL preflight.
No implementation code was copied or adapted.

## Debian package-name transition

Sources:

- [Debian package relationships policy](https://www.debian.org/doc/debian-policy/ch-relationships.html)
- [APT transaction hook protocol](https://manpages.debian.org/bookworm/apt/apt.conf.5.en.html)
- [APT removal refusal](https://manpages.ubuntu.com/manpages/noble/man8/apt-get.8.html)
- [APT's official hook configuration implementation](https://github.com/Debian/apt/blob/main/apt-pkg/deb/dpkgpm.cc)

Used for exact legacy-package replacement fields, the documented version-2
action stream, and per-command protocol selection. The guard is independently
implemented, never parses translated simulation output, and does not execute
configuration values. No upstream implementation code was copied or adapted.
Private fakeroot/dpkg regressions, protocol/mocked-installer checks, and real
isolated APT transactions passed. These cover user decline, legacy-only
replacement, refusal of an unrelated transitive removal before dpkg mutation,
and preservation of existing hooks' protocols. They use private configuration,
databases, roots, logs, and fixture packages; no host packages are installed or
removed. Rebuilt-artifact acceptance remains a separate gate.

## Interruptible Unix child-output reads

Sources: existing Rustix 1.1.5 API declarations and
[fcntl_getfl](https://docs.rs/rustix/1.1.5/rustix/fs/fn.fcntl_getfl.html) /
[fcntl_setfl](https://docs.rs/rustix/1.1.5/rustix/fs/fn.fcntl_setfl.html)
documentation.

Used for preserving the owned read descriptor's flags while enabling
nonblocking reads. The independently written stop-aware adapter lets the
capture, history, and LFS-scan workers join on requested termination even when an original
fixture helper retains inherited writers outside Git's process group. Normal
EOF remains distinct from requested termination. No upstream implementation
was copied, and no dependency was added. Linux regression proof does not
qualify Windows or other reader implementations.

## Distribution notice coverage audit

Sources: locked offline `cargo metadata --filter-platform x86_64-unknown-linux-gnu`
from this checkout, the actual preserved Debian payload, and Mozilla's
[MPL 2.0 FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/) (particularly Q8).

Used to distinguish declared dependency-license metadata, source-availability
notices, and actual release-payload coverage. Workspace normal-dependency
closures, even with proc-macro subtrees excluded, are not represented as exact
linked-artifact SBOMs or a legal compliance approval. The current package
verifier's notice-presence checks do not prove complete upstream attribution.
No third-party implementation or additional asset was copied by this audit.

The project-authored selectors source-availability notice also uses Mozilla's
[MPL 2.0 terms](https://www.mozilla.org/en-US/MPL/2.0/) (sections 3.1–3.4),
the published crate's recorded VCS metadata and MPL headers, and the exact
[upstream source revision](https://github.com/servo/stylo/tree/34d25f741765a0bdb894f8271852e633299352d8/selectors).
These define the source retrieval information, not an overall legal opinion.
No implementation was copied into the notice or collector output.

Linux notice generation uses the target triple exposed by Tauri's
[beforeBundleCommand hook](https://v2.tauri.app/reference/config/#beforebundlecommand),
also confirmed in the installed CLI schema. No host-architecture inference or
third-party implementation was used for the packaging hook.

The packaged-versus-build-directory executable comparison also consulted the
locked `tauri-utils 2.10.1` crate's `src/platform.rs` in the local Cargo registry.
It defines Tauri's patchable bundle-type marker. Independent byte comparison
found only the expected `UNK` to `DEB` marker substitution in this candidate;
packaged and unbundled executable hashes are therefore recorded separately.
No upstream implementation was copied or modified for that inspection.

## Isolated committed merge preview

Source: [Git merge-tree manual](https://git-scm.com/docs/git-merge-tree), consulted
2026-10-31. Used for default merge behavior, NUL-delimited conflict paths,
exit-status interpretation, rename handling, unrelated-history refusal, and the
fact that merge-tree writes merge objects while leaving index/working files alone.
The implementation reads the selected repository through Git alternates
and writes only private temporary data. The [Git 2.39 merge-tree manual](https://git-scm.com/docs/git-merge-tree/2.39.0)
and [attributes documentation](https://git-scm.com/docs/gitattributes)
define the earlier invocation and relative-path rules. An owned fixture
showed that supplying only a scratch index did not activate the old
command's nested rules, but providing only the committed regular
`.gitattributes` files in an isolated working directory did.
No upstream implementation was copied.

The local-merge ignored-file safeguard also used the
[Git merge](https://git-scm.com/docs/git-merge),
[merge-tree](https://git-scm.com/docs/git-merge-tree),
[ls-files](https://git-scm.com/docs/git-ls-files), and
[diff-tree](https://git-scm.com/docs/git-diff-tree) manuals for option semantics.
Independent real-Git fixtures established the difference between the
fast-forward and divergent checkout paths and exercised directory renames.
The `ls-files --directory` fallback uses Git's documented trailing-slash
summary; a mixed-directory fixture checks that individual ignored paths
are still covered when an unrelated generated directory is summarized.
The Git merge manual's `branch.<name>.mergeOptions` and fast-forward
documentation informed the receiving-branch check; a real merge verified
that `--no-ff` still creates the configured two-parent commit.
No upstream code was copied.

The preceding feature comparison consulted public GitKraken documentation for
[conflict prevention](https://help.gitkraken.com/gitkraken-desktop/conflict-prevention/).
It supplied only the abstract capability of detecting conflicts before a merge.
No proprietary package contents, code, assets, wording, layout or internal
implementation details were used.

Committed attribute lookup uses Git's documented
[`--attr-source`](https://git-scm.com/docs/git/2.43.0)
option. This feature requires Git 2.43+ explicitly rather than allowing an older
Git to silently ignore attributes through an unrecognized environment variable.

## Initial checkout in local rebase

The public [Git rebase manual](https://git-scm.com/docs/git-rebase) and
[diff-tree manual](https://git-scm.com/docs/git-diff-tree) informed the
initial checkout and raw tree-path inspection. Separate, owned Git fixtures
demonstrated overwrite during local rebase and verified the new refusal.
The same rebase manual describes Abort and the limits of `ORIG_HEAD`.
Owned merge- and apply-backend fixtures identified the original tip and
active markers and reproduced ignored-file loss during Abort.
The Rebase Skip and Merge Abort safeguards use the documented operation
behavior in the [rebase](https://git-scm.com/docs/git-rebase) and
[merge](https://git-scm.com/docs/git-merge) manuals, including Merge Abort's
autostash restore. Independent fixtures observed what the reset and stash
restore actually wrote against an index that excluded the ignored path.
For Rebase Abort the same experiments established the stash's original
base and the distinct metadata under the merge and apply backends.
The [Git am manual](https://git-scm.com/docs/git-am) and owned mail-patch
fixtures established standalone Skip and Abort semantics and confirmed
that Abort consults `ORIG_HEAD`, unlike Abort Rebase.
The [Git bisect manual](https://git-scm.com/docs/git-bisect) defines Reset
and `--no-checkout`. Owned fixtures verified the original-branch and
detached start markers and the exact Git ref check for no-checkout mode
with both files and reftable storage.
[Git cherry-pick](https://git-scm.com/docs/git-cherry-pick) and
[Git revert](https://git-scm.com/docs/git-revert) define Skip and Abort.
Owned multi-step fixtures showed how the native sequencer restores its
saved original commit instead of the mutable `ORIG_HEAD`.
No upstream code was copied.

## Fast-forward Pull and ignored files

The public [Git merge](https://git-scm.com/docs/git-merge),
[git-config](https://git-scm.com/docs/git-config) and
[Git command](https://git-scm.com/docs/git) manuals defined merge options,
checkout refusal and the command-only configuration override. Owned
repositories on Git 2.39.5 and 2.53.0 verified the fast-forward behavior.
No upstream code was copied.

## Workspace, identity, hosted collaboration and agent capabilities

Public workflow references (capability discovery only):

- https://help.gitkraken.com/gitkraken-desktop/gitkraken-launchpad/
- https://help.gitkraken.com/gitkraken-desktop/profiles/
- https://help.gitkraken.com/gitkraken-desktop/pull-requests/

Implementation behavior references:

- https://git-scm.com/docs/git-status (local status and tracking state)
- https://git-scm.com/docs/git-config (repository commit identity)
- https://cli.github.com/manual/gh_api (authenticated explicit GET requests)
- https://docs.github.com/en/rest/pulls/pulls (pull metadata and changed files)
- https://docs.github.com/en/rest/pulls/reviews (review decisions)
- https://docs.github.com/en/rest/checks/runs (commit-scoped check runs)
- https://docs.github.com/en/rest/issues/issues (issues include pull requests;
  the adapter filters those records from its issue list)
- https://docs.github.com/en/rest/actions/workflow-runs (workflow state)
- https://learn.chatgpt.com/docs/codex/cli (interactive `codex` launch)
- https://code.claude.com/docs/en/cli-reference (interactive `claude` launch)
- https://geminicli.com/docs/ (interactive Gemini CLI)
- https://opencode.ai/docs/cli/ (interactive `opencode` launch)

Used for neutral requirements, request/response field semantics and documented
program invocation. No external source code, screenshots, UI strings or assets
were copied. No proprietary package contents were inspected. No new dependency
was added; optional external CLIs are installed and authenticated separately by
the user, and are not redistributed with Khronos.

## Hosted pagination, decisions and status contexts

- https://docs.github.com/en/rest/pulls/reviews (chronological paginated review
  events and their state/commit fields)
- https://docs.github.com/en/rest/commits/statuses (combined provider state and
  latest commit-status contexts)
- https://docs.github.com/en/rest/checks/runs (latest check runs and pagination)
- https://docs.github.com/en/rest/pulls/pulls (PR state filters and file pages)
- https://docs.github.com/en/rest/issues/issues (state filters; PR records remain
  distinct from issues when paging)

Requirements and original behavioral fixtures derive from public response
semantics. No provider source code or proprietary implementation was used.

## Workflow run jobs and steps

- https://docs.github.com/en/rest/actions/workflow-runs (run attempts)
- https://docs.github.com/en/rest/actions/workflow-jobs (jobs, steps, pagination)
- https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs
  (job log pages opened in the browser)

Used for read-only job/step metadata and link validation. No source code, UI
text or assets copied.

## Additional public capability discovery

- https://help.gitkraken.com/gitkraken-desktop/linking/
- https://help.gitkraken.com/gitkraken-desktop/pull-requests-filter-syntax/
- https://help.gitkraken.com/gitkraken-desktop/gkd-gitkraken-ai/

Used only to expand neutral, currently unfinished requirements: Git object links
with local-copy selection and clone fallback; provider-specific review search;
configurable assistance for messages, explanations, conflicts and commit grouping.
No implementation, visual design, assets, examples or documentation prose copied.

The former coding-agent launcher and the assisted requirements discovered from
these sources have since been removed from the active product scope. These
references remain here to record historical provenance.

Further public guides used for the unfinished inventory:

- https://help.gitkraken.com/gitkraken-desktop/profiles/ (separate identities,
  integrations, preferences and tabs; optional explicit Git identity sync)
- https://help.gitkraken.com/gitkraken-desktop/fork/ (existing/new forks and
  reviewed remote attachment)
- https://help.gitkraken.com/gitkraken-desktop/workspaces/ (local/shared groups,
  conversion and multi-repository actions)

These are capability references only, not implementation or visual references.

- https://help.gitkraken.com/gitkraken-desktop/diff/ (comparison modes, change
  navigation, combined selections, history/blame and external tools)
- https://help.gitkraken.com/gitkraken-desktop/editing-files/ (working-file edits,
  distinct save/stage choices, Markdown preview and encoding behavior)
- https://help.gitkraken.com/gitkraken-desktop/tags/ (tag movement, commit
  navigation, branch creation and local/remote transfer)
- https://help.gitkraken.com/gitkraken-desktop/adding-and-removing/ (local file
  creation, deletion and filtering)
- https://help.gitkraken.com/gitkraken-desktop/stashing/ (partial stash and
  individual-file restoration)
- https://help.gitkraken.com/gitkraken-desktop/submodules/ (explicit and optional
  automatic submodule workflows)

Used to refine remaining behavioral acceptance cases. Public Git manuals remain
the implementation authority for Git effects. No example code was copied.

## Reviewed hosted submissions

Primary behavior and invocation references:

- https://docs.github.com/en/rest/pulls/pulls (creation fields, fork head
  coordinates, merge methods and expected-head SHA)
- https://docs.github.com/en/rest/pulls/reviews (explicit submitted review events
  and reviewed commit ID)
- https://docs.github.com/en/rest/branches/branches (published branch commit IDs)
- https://docs.github.com/en/rest/users/users (authenticated account identity)
- https://cli.github.com/manual/gh_api (explicit methods and JSON stdin)
- https://cli.github.com/manual/gh_auth_token (selected CLI account token)
- https://cli.github.com/manual/gh_help_environment (per-process authentication
  precedence and diagnostic controls)

Used for original request/response handling and owned offline acceptance fixtures.
No external implementation, example code, documentation prose or assets copied.
No new dependency was added. The optional CLI is not redistributed.

## Feature, release and hotfix workflow specification

Capability reference:
https://help.gitkraken.com/gitkraken-desktop/git-flow/

Git behavior references:

- https://git-scm.com/docs/git-merge
- https://git-scm.com/docs/git-update-ref
- https://git-scm.com/docs/git-check-ref-format
- https://git-scm.com/docs/git-worktree
- https://git-scm.com/docs/git-tag

Used to define neutral branch transitions and independently designed previews,
partial-result reporting and recovery acceptance cases in
`docs/specifications/branch-workflows.md`. This is a specification, not
implementation or qualification evidence. No proprietary internals, source,
assets or documentation prose were copied; no dependency was added.


## Configurable branch workflows

Sources:

- [Public feature/release/hotfix capability guide](https://help.gitkraken.com/gitkraken-desktop/git-flow/)
- [Git configuration](https://git-scm.com/docs/git-config)
- [Git checkout](https://git-scm.com/docs/git-checkout)
- [Git ref validation](https://git-scm.com/docs/git-check-ref-format)
- [Git conditional ref transactions](https://git-scm.com/docs/git-update-ref)
- [Git reference-transaction hooks](https://git-scm.com/docs/githooks#_reference_transaction)
- [Git merge](https://git-scm.com/docs/git-merge)
- [Git annotated and signed tags](https://git-scm.com/docs/git-tag)
- [Git worktree occupancy](https://git-scm.com/docs/git-worktree)
- [Rust standard file locking](https://doc.rust-lang.org/std/fs/struct.File.html#method.try_lock)
- [Linux flock descriptor ownership](https://man7.org/linux/man-pages/man2/flock.2.html)

Used for a neutral capability specification and an original Rust workflow engine.
Owned Git repositories verify configuration scope, literal names, conditional
refs, integration ancestry, partial completion, cancellation before/after a transaction
commits, and durable recovery. Standard
library file locks serialize linked-worktree actions. No vendor implementation,
package contents, assets, interface composition or external source code was used.
Desktop/native acceptance remains a separate open requirement in the specification.


## Hosted repository discovery and fork requirements

Primary informational sources:

- [GitHub authenticated repository listing and metadata](https://docs.github.com/en/rest/repos/repos)
- [GitHub fork operations](https://docs.github.com/en/rest/repos/forks)
- [Git clone](https://git-scm.com/docs/git-clone)
- [Git remote configuration](https://git-scm.com/docs/git-remote)

The [public fork capability guide](https://help.gitkraken.com/gitkraken-desktop/fork/)
is a capability reference only. These sources inform neutral requirements in
`docs/specifications/hosted-repositories.md`. The initial discovery adapter uses
public REST fields and independently written owned fixtures. No example code,
proprietary package contents, assets or documentation prose were copied. No
third-party dependency was introduced.

### Reviewed fork requests and readiness

Additional public authorities:

- [GitHub user/owner metadata](https://docs.github.com/en/rest/users/users)
- [GitHub Git reference reads](https://docs.github.com/en/rest/git/refs)
- [GitHub Git commit-object reads](https://docs.github.com/en/rest/git/commits)

The official fork API defines destination organization, requested name, branch
scope and asynchronous creation. Owner identity, a branch reference and its
commit object inform the independent reconciliation checks. Durable private
records, non-replay behavior, local serialization and archive recovery are
project designs. All response fixtures and code are original. No vendor package
internals, copied examples, external code, assets or dependencies were introduced.

### Reviewed desktop catalogue and clone

The same official repository API and Git clone manual define the independent
desktop handoff: bounded account-visible pages, fresh repository metadata, a
selected SSH/HTTPS URL, explicit local destination and branch/history/submodule
options. Native review tokens, cancellation handling and the original interface
are project designs. No external implementation or assets were reused, and no
dependency was added. Behavioral evidence uses owned API responses and local
Git repositories; live provider writes are outside this checkpoint.


## Non-text comparison requirements

Sources:

- https://help.gitkraken.com/gitkraken-desktop/current/ (public 12.1.2 extensionless-image correction)
- https://help.gitkraken.com/gitkraken-desktop/diff/

Used for: identifying content-based image detection and existing comparison
contexts as independently implementable requirements. The neutral specification
is in `docs/specifications/non-text-diffs.md`. No product implementation, assets,
screenshots, distinctive interface composition or substantial text was reused.
Implementation will use public Git plumbing and file-format specifications.


## Read-only selected file content

Sources:

- https://git-scm.com/docs/git (literal pathspecs, optional locks and no-lazy-fetch)
- https://git-scm.com/docs/git-ls-tree
- https://git-scm.com/docs/git-ls-files
- https://git-scm.com/docs/git-cat-file

Used for: an independent selected-file reader that distinguishes Git tree/index
identities from working bytes and performs no implicit object fetch. Existing
project process cancellation and Unix file-descriptor conventions are reused.
The new fixture bytes, local upload-helper control and reader are project-created;
no third-party source code, asset or new dependency was added.


## Exact comparison sides

The [Git merge-base manual](https://git-scm.com/docs/git-merge-base) defines
the common-ancestor semantics for the named revision picker. The app keeps
direct-tip comparison separate and does not pick an arbitrary merge base in
the case of multiple best ancestors. No external implementation was used.

Sources:

- https://git-scm.com/docs/git-cat-file
- https://git-scm.com/docs/git-stash (saved working tree and parent relationships)

Used for: independently selecting commit parents, HEAD/index/working-copy and
stash layers without treating shallow boundaries or missing objects as absent
files. Owned repositories cover SHA-1/SHA-256, literal rename paths, root and
merge commits, stash layers, missing objects, cancellation and unchanged Git
state. No external implementation, assets or new dependency were introduced.


## Selected raster metadata and Git LFS pointer identification

- https://docs.rs/imagesize/0.15.0/imagesize/ (public licensed library API)
- https://github.com/git-lfs/git-lfs/blob/main/docs/spec.md (public pointer format)

Used for independent content-based presentation and canonical pointer recognition.
The original pointer parser never invokes an LFS filter, fetches an object or
materializes a working file. SVG previews are separately validated as bounded
UTF-8 XML in the SVG namespace and rendered only through an image element.
The [MDN SVG-as-image guide](https://developer.mozilla.org/en-US/docs/Web/SVG/Guides/SVG_as_an_image)
documents that scripts are disabled and external resources cannot load in this
context. The MIT-licensed `quick-xml` parser is used only for structural
validation; no third-party implementation or image asset was copied. Fixture
provenance is recorded in third-party-code.md and assets.md.


## Independent repository links specification

- https://help.gitkraken.com/gitkraken-desktop/linking/ (public capability scope only; inspected 2026-11-01)
- https://www.rfc-editor.org/rfc/rfc3986 (URI components and percent encoding)
- https://git-scm.com/docs/git-check-ref-format (public ref-name validation)
- https://v2.tauri.app/plugin/deep-linking/ (platform delivery and lifecycle constraints)

Used for the unfinished G28 specification in `docs/specifications/repository-links.md`.
The proposed scheme and interaction design are independent. No vendor URL format,
source, assets or documentation prose was copied. No plugin has been added.


## Read-only repository-link verification

- https://git-scm.com/docs/git-remote (effective first fetch URL and insteadOf expansion)
- https://git-scm.com/docs/git-rev-parse (full-ref commit resolution)
- https://git-scm.com/docs/git-cat-file (local object type verification)

Used for independently implemented known-path matching and local target checks.
No vendor implementation, proprietary URL grammar or third-party source was copied.


## Composed fetch-free Git reads

- https://git-scm.com/docs/git (`--no-lazy-fetch` and `GIT_NO_LAZY_FETCH` equivalence)
- https://git-scm.com/docs/git/2.39.0 (`GIT_ALLOW_PROTOCOL` overrides configured protocols)

Used for a project-created, thread-scoped inspection policy and its independently
written local-promisor tests. Explicit fetch remains a separate user operation.
No external implementation was copied.


## Git SSH repository address semantics

- https://git-scm.com/docs/git-clone (Git URL syntax and SCP path semantics)

Used for independent explicit-user SCP address validation, preserving relative,
absolute, home-relative and literal-percent paths without converting them into
absolute SSH URLs. No parser implementation or vendor source was copied.

## Independent working-file editor core

- [Public file-editing capability guide](https://help.gitkraken.com/gitkraken-desktop/editing-files/)
- [Rust string UTF-16 APIs](https://doc.rust-lang.org/std/string/struct.String.html#method.from_utf16)
- [encoding_rs public codec API](https://docs.rs/crate/encoding_rs/0.8.42)
- [rustix filesystem API](https://docs.rs/rustix/1.1.5/rustix/fs/)
- [Atomic rename behavior](https://man7.org/linux/man-pages/man2/rename.2.html)
- [Filesystem synchronization](https://man7.org/linux/man-pages/man2/fsync.2.html)

Used for neutral capability requirements, public APIs, byte interpretation and
filesystem commit/durability semantics. Private edit state, bounded preconditions,
metadata handling and behavioral fixtures are original. No proprietary code,
assets, text collection, visual layout or implementation material was inspected.

### Editor repository context and native identifiers

Sources inspected 2026-11-01:

- https://git-scm.com/docs/git-rev-parse
- https://git-scm.com/docs/git-symbolic-ref
- https://docs.rs/getrandom/0.3.4/getrandom/fn.fill.html

Used for Git-directory/common-directory, object-format, symbolic/detached HEAD
behavior and the existing dependency's public random-byte API. The private
context/session design is original; no external implementation was copied.

### Inert Markdown draft preview

Sources inspected 2026-11-01:

- https://marked.js.org/using_pro#lexer
- https://marked.js.org/license
- https://github.com/markedjs/marked/security/advisories/GHSA-6v9c-7cg6-27q7
- https://angular.dev/ecosystem/web-workers

Used for the licensed public token API, notice obligations, known affected
versions and worker integration. The bounded tree, inactive HTML/links/images,
draft lifecycle and presentation are independent designs. No external code or
visual assets were transcribed.


## Original incoming-link queue and platform transport

- [Tauri deep linking](https://v2.tauri.app/plugin/deep-linking/)
- [Tauri single instance](https://v2.tauri.app/plugin/single-instance/)
- [Canonical plugin workspace](https://github.com/tauri-apps/plugins-workspace)
- [Tauri driver release history](https://v3.tauri.app/release/tauri-driver/)
  (`tauri:options.args` supplies separate application arguments)
- [D-Bus daemon configuration](https://dbus.freedesktop.org/doc/dbus-daemon.1.html)

Used for public SDK configuration/lifecycle and an isolated native acceptance bus.
The bounded FIFO, redaction, explicit acknowledgement, review UI and read policies
are original designs. No proprietary implementation or assets were inspected.


Linux scheme association uses the public
[Desktop Entry specification](https://specifications.freedesktop.org/desktop-entry/latest/exec-variables.html)
for `%U` argument expansion and MIME declarations. The project-owned desktop entry
advertises only `x-scheme-handler/git-khronos`; no proprietary scheme is registered.
The acceptance harness rebases this entry solely inside owned XDG fixtures and
uses GIO to test association routing without replacing host defaults.

## Independently configured tools: initial requirements

Sources inspected 2026-11-01:

- https://help.gitkraken.com/gitkraken-desktop/preferences/
- https://git-scm.com/docs/git-difftool
- https://git-scm.com/docs/git-mergetool

Used for neutral editor/terminal/agent/diff/merge capabilities, documented file
roles and process-result interpretation. The versioned profile, closed argument
placeholders and execution design are original. Only the profile/argument model
is introduced at this stage; no execution or complete integration is claimed.
No external implementation or assets were copied and no dependency was added.

## Working-file window-close review

- Tauri public window API: https://v2.tauri.app/reference/javascript/api/namespacewindow/
- Inspected 2026-11-01 for close-request prevention, listener ownership and the
  documented destruction permission. Used to design original draft review and
  asynchronous listener cleanup. No third-party implementation or assets copied.

## Owned X11 window-close acceptance

- ICCCM: https://xorg.freedesktop.org/releases/current/doc/xorg-docs/icccm/icccm.html
- Xlib API: https://xorg.freedesktop.org/archive/current/doc/libX11/libX11/libX11.html
- EWMH application properties: https://specifications.freedesktop.org/wm/latest/ar01s05.html

Inspected 2026-11-01 for standard WM_PROTOCOLS/WM_DELETE_WINDOW delivery, the Xlib
ABI and PID window binding. The original ctypes helper verifies the exact extracted
fixture executable and exactly one visible, regular PID-bound close-capable
window before sending a normal close request. XGetWindowAttributes and its public
ABI define visibility, InputOutput class and override-redirect handling; the target
is revalidated immediately before delivery. It does not destroy windows or terminate processes. No third-party
implementation, comments or assets were copied. libX11 is a host acceptance-tool
requirement, not a new bundled application dependency. Protocol constants and API
field names are used for the required standard interoperability.

## Owned X11 pointer acceptance

- X.Org libXtst releases: https://xorg.freedesktop.org/releases/individual/lib/
- The installed XTest public ABI header and Debian `libxtst6` copyright metadata.

The public XTEST calls were inspected locally for the original ctypes acceptance
helper. `libXtst` is a host test requirement, not a bundled application
dependency; its installed package identifies permissive X.Org licenses. The
helper limits injection to the harness-owned Xvfb display and checks the
extracted application's PID and visible X window before a right press. No
third-party implementation or assets were copied.

## Owned GTK folder-picker acceptance

- [X.Org Xlib manual](https://www.x.org/releases/current/doc/libX11/libX11/libX11.html)
- [GTK3 chooser keyboard bindings](https://gitlab.gnome.org/GNOME/gtk/-/blob/gtk-3-24/gtk/gtkfilechooserwidget.c)
- [Tauri dialog options](https://v2.tauri.app/reference/javascript/dialog/#opendialogoptions)

Used for the public X11 window/focus contracts and GTK3 keyboard shortcuts.
The native dialog's documented `defaultPath` option provides the saved-path
starting hint.
The harness drives the real chooser on the fixture display rather than
replacing the native dialog. No upstream code or assets were copied and
no application dependency was added.

## Linux package cache completion

- Task up-to-date checks: https://taskfile.dev/docs/guide/up-to-date
- Inspected 2026-11-01 for declared source/output checks, per-task checksum scope
  and programmatic status checks. Used to design original target-specific build
  completion receipts after reproducing hard-kill and cross-target stale reuse.
  No upstream implementation copied; no new dependency introduced.

## Complete renderer acceptance partitions

- [Playwright sharding](https://playwright.dev/docs/test-sharding)

Used for the standard shard argument and complete-suite partition semantics.
CI runs four partitions serially with one worker and zero retries, retaining
separate artifacts and restarting the browser/server for each invocation.
Collection identities are checked locally for disjoint full coverage.
Partitioning does not alter assertions, individual test timeouts or application behavior; no
external code copied.

The aggregate checks-job budget is 120 minutes: the earlier unpartitioned CI
checks job took 87 minutes 27 seconds, leaving insufficient margin under its
90-minute budget for four fresh server startups and expanded acceptance.

## Deferred provider panel failure

- Angular deferred views: https://angular.dev/guide/templates/defer
- Angular deferred-load error: https://angular.dev/errors/NG0750
- Upstream retry discussion: https://github.com/angular/angular/issues/52800

Inspected 2026-11-01 after an owned failed-download browser regression showed
that recreating the deferred view cannot retry its failed dependency. The
GitLab panel reports the failure, preserves drafts, offers the existing manual
URL form and explains saving work before restarting. It does not reload the
application or promise an unsupported in-place retry. No source code copied.

## Linux native HTTPS runtime dependency

- Tauri Debian bundle dependencies: https://v2.tauri.app/reference/config/#debconfig
- Debian OpenSSL 3 package: https://packages.debian.org/en/bookworm/libs/libssl3
- Debian time64 package files: https://packages.debian.org/trixie/amd64/libssl3t64/filelist

Inspected 2026-11-01 for explicit runtime dependency declaration. The native HTTPS
transport links libssl.so.3 and libcrypto.so.3. Debian's libssl3 supplies both; the
local libssl3t64 package also declares a versioned libssl3 provision. The Deb
configuration now declares libssl3, and the GitLab packaged acceptance checks the
actual control dependency and ELF libraries before launching. No code copied or
system package modified. Other Linux distributions and platforms require their
own package qualification.

## Public provider workflow scope

- Public GitLab integration capabilities: https://help.gitkraken.com/gitkraken-desktop/gitlab-gitkraken-desktop/
- Public self-managed integration capabilities: https://help.gitkraken.com/gitkraken-desktop/gitlab-self-hosted/
- GitLab project API: https://docs.gitlab.com/api/projects/

Refreshed 2026-11-01 to keep the neutral parity scope broader than project
discovery: clone/remote, review-request and issue workflows remain requirements.
The documented project lookup and transport URL fields inform future independent
clone inspection. No competitor code, UI composition, assets or wording copied.

## GitLab fork workflow (in progress)

Sources inspected 2026-11-02:

- https://docs.gitlab.com/api/project_forks/
- https://docs.gitlab.com/api/namespaces/
- https://docs.gitlab.com/api/projects/
- https://docs.gitlab.com/api/project_import_export/

Used for public fork/namespace endpoints, stable identity and asynchronous import-state
requirements. Original projection, authority, recovery and fixture design is recorded
in [the candidate specification](../specifications/gitlab-fork-workflow.md). No proprietary
implementation, assets, UI composition or substantial documentation was copied. The
read/native/browser and namespace-preflight slices have local evidence. The closed
POST port and data-only record model also have local qualification. The Linux journal
is original project code using existing descriptor-relative storage techniques and
the existing rustix dependency. Its ten filesystem cases and expanded 27-case HTTPS
suite, including journal/transport composition, pass with strict workspace Clippy and
contract checks.
The complete creation/reconciliation/remote workflow is not implemented. The public create request fields and asynchronous outcome behavior
were refreshed on the same date for the original
[dispatch and recovery specification](../specifications/gitlab-fork-dispatch.md); that
specification now records both the implemented submission/recovery slice and the
remaining ancestry, branch-scope and remote-attachment requirements. Its current
qualification does not complete the broader workflow.

The projects API was refreshed on 2026-11-02 for its boolean `empty_repo` field.
The registered fork plan retains that explicit fact separately from the default
branch; absent/null metadata remains unknown. Its six cases are included in the
completed source gates. No external implementation or example code was copied.

## Saved GitLab fork reconciliation (2026-11-02)

Sources:

- https://docs.gitlab.com/api/projects/
- https://docs.gitlab.com/api/project_forks/
- https://docs.gitlab.com/user/reserved_names/

Used for the public single-project lookup by ID or encoded namespace/project path,
upstream/import metadata, and the distinction between display names and URL slugs.
The new read route encodes namespace separators once and admits documented slug
characters, with explicit rejection of traversal, nested percent encoding, query
and resource-route aliases. Known IDs retain priority over destination paths.
These protocol facts informed original requirements and fixtures. No vendor source,
assets, example implementation or substantial documentation was copied.

## Fork branch-scope requirements refresh (2026-11-02)

Sources:

- [GitLab project forks API](https://docs.gitlab.com/api/project_forks/)
- [GitLab fork workflow](https://docs.gitlab.com/user/project/repository/forking_workflow/)

The public API describes an optional string field `branches`, with an empty value
meaning all branches. The workflow documents both the complete repository branch
set and a default-branch-only option; the latter omits tags. These are requirements
for a future scope selector, with a fresh native review of the resolved default
branch. The pages reviewed do not establish a multi-branch expression grammar.
No comma, wildcard, pattern or regular-expression semantics have been assumed.
The present implementation still requests all branches; scope selection is not
claimed complete. Only functional documentation was consulted, without vendor
implementation, assets or copied interface wording.

## WSLg taskbar shortcut identity

Sources:

- [Application User Model IDs](https://learn.microsoft.com/windows/win32/shell/appids)
- [System.AppUserModel.ID](https://learn.microsoft.com/windows/win32/properties/props-system-appusermodel-id)
- [IShellLinkW](https://learn.microsoft.com/windows/win32/api/shobjidl_core/nn-shobjidl_core-ishelllinkw)
- [IPropertyStore](https://learn.microsoft.com/windows/win32/api/propsys/nn-propsys-ipropertystore)
- [microsoft/wslg#229](https://github.com/microsoft/wslg/issues/229) (taskbar grouping)
- [microsoft/wslg#1530](https://github.com/microsoft/wslg/issues/1530) (split launcher path)
- [WSLDVCPlugin/utils.cpp](https://github.com/microsoft/wslg/blob/main/WSLDVCPlugin/utils.cpp) (MIT; read to confirm which shortcut properties WSLg sets)

Used for: property keys, COM interface contracts (including IShellLinkW
SetPath/SetArguments for split-path repair) and the observed defects.
No source code copied.

## Worktree-aware branch navigation

Source: https://git-scm.com/docs/git-worktree

Used for the behavioral requirement that a local branch already checked out
in another worktree must not be forcibly checked out again. The application
offers explicit navigation to the existing checkout and rechecks registration
data before opening it. Git remains authoritative for actual checkout commands.
The documented NUL-delimited porcelain format preserves embedded whitespace
in worktree snapshot paths.
No source code or third-party interface text copied.

## Native navigation click refusal handling

Source: https://www.w3.org/TR/webdriver2/#element-click

Used for the independently implemented WebDriver navigation helper's handling
of structured stale-element errors. Only explicitly selected navigation controls
can reacquire their target after that refusal. Missing or obscured controls,
transport loss and other errors remain failures. Write/submit helpers are not
globally retried, and native clicks are not replaced with injected JavaScript.
The cited WebDriver 2 text is a working draft. No implementation code copied.
## WSLg invisible-window troubleshooting

Sources:

- https://github.com/microsoft/wslg/issues/1456
- https://github.com/microsoft/WSL/issues/41903

Used for: distinguishing WSLg shared-memory transport errors and copy-mode
invisible windows from application/WebKit rendering failures. The README gives
an explicitly disruptive, user-run restart recovery step, not an automatic
system change or a guarantee of permanent repair. Local diagnosis independently
observed the shared-memory I/O error, disabled graphics redirection, copy-mode
window title and rendered X11 app pixels. No external source code copied.

## Requested application update modes and trust boundaries

Sources:

- https://v2.tauri.app/plugin/updater/
- https://docs.rs/tauri-plugin-updater/2.14.1/tauri_plugin_updater/
- https://github.com/tauri-apps/plugins-workspace/tree/v2/plugins/updater

Used for planned capability/platform and signature-verification requirements,
including current Debian/RPM support and reviewing Linux privilege fallbacks.
The upstream plugin is Apache-2.0 OR MIT; the desktop manifest pins 2.14.1
using native TLS. The initial desktop Cargo check passed. The six added packages
have declared MIT/Apache-2.0-compatible license choices and canonical repositories
verified through Cargo metadata; existing locked packages were not upgraded.
Full dependency/notice qualification and runtime integration are pending. No source code or interface text copied. The separate functional specification
records the user's manual/opt-in automatic-update requirement, not a completed
or published update system.

## Local-only unstaged line counts

Source: https://git-scm.com/docs/git/2.45.0

Used for the documented no-lazy-fetch environment guard. The implementation
adds independently tested command-level transport refusal as a fallback for
older supported Git. Policies are scoped to this optional read and never
persistently rewrite user configuration. No external source code copied.


## OS authorization for application updates

- https://www.freedesktop.org/software/polkit/docs/latest/pkexec.1.html
- https://manpages.debian.org/trixie/dpkg/dpkg.1.en.html
- https://manpages.debian.org/bookworm/dpkg/dpkg.1.en.html

Used for the documented authorization-refusal statuses, program-status
passthrough, disabling the textual authentication-agent fallback, and dpkg's
restricted exit-status range. Only the fixed Debian installer maps 126/127 to a
pre-execution refusal; other ambiguous outcomes remain unconfirmed. Dpkg's
documented downgrade policy defines the transaction-level refusal option.
Independently implemented behavior; no upstream source code or documentation text copied.

## Tracked-file search during merge conflicts

- [Git 2.39 `ls-files` manual](https://git-scm.com/docs/git-ls-files/2.39.0)

Used to select Git's documented deduplicated cached-path listing while
preserving unmerged index entries and NUL-delimited filenames. No source
code copied.


## Signed Debian release publication

- [GitHub workflow run API](https://docs.github.com/en/rest/actions/workflow-runs#get-a-workflow-run)
  and [download-artifact action](https://github.com/actions/download-artifact/blob/v4/README.md):
  used to select artifacts from a specific successful workflow attempt and
  transfer the verified asset bundle.
- [GitHub deployment environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
  and [GitHub CLI release creation](https://cli.github.com/manual/gh_release_create):
  used for the separate, protected publication job and release asset upload.

No source code copied.


## Exact local branch integration

- [Git revision selection](https://git-scm.com/docs/gitrevisions) documents
  shorthand ref resolution, including tags taking precedence over local heads.
- [Git show-ref](https://git-scm.com/docs/git-show-ref) specifies exact-match
  local ref lookup. [Git merge](https://git-scm.com/docs/git-merge) and
  [Git rebase](https://git-scm.com/docs/git-rebase) define integration
  operands and the native behavior preserved for each strategy.

Used for local-branch resolution, pinning the reviewed source commit, and
real-Git behavioral tests. No source code copied.

The toolbar and compact branch pickers use Git's documented
`refs/heads/` and `refs/remotes/` namespaces for exact lookup against
the loaded repository catalog. Grouping, matching and keyboard behavior
are application choices; the picker does not implement Git's general
revision parser or copy its implementation.

The previous-local-branch lookup uses
[Git check-ref-format](https://git-scm.com/docs/git-check-ref-format) for
`@{-1}` expansion and verifies the exact local heads ref with
`show-ref --verify`. A detached checkout may resolve to an object ID;
the app does not use one as a branch. The review and checkout handoff use
project-owned logic. No external source code copied.


## Parallel renderer validation in GitHub Actions

- [GitHub Actions matrices](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/run-job-variations)
  and [workflow dependencies](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idneeds)
  document independent jobs, fail-fast settings, and dependencies.
- [Playwright sharding](https://playwright.dev/docs/test-sharding) documents
  running a single suite across multiple machines.

Used for CI scheduling and the required aggregate check. No source code copied.

The installed package workflow also uses GitHub's documented
[status functions](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#status-check-functions)
and [step outcomes](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#steps-context)
to collect independent diagnostics without relaxing publisher gating.


## Staged and unstaged line recaps

[Git diff](https://git-scm.com/docs/git-diff) defines the working-tree
and staged comparison bases, the empty-tree behavior before the first commit,
binary numstat markers, and NUL-terminated rename records. Used to implement
separate index and working-file totals with one native read. No source copied.


## Exact historical file paths

Sources: [Git log](https://git-scm.com/docs/git-log) and
[Git diff](https://git-scm.com/docs/git-diff) documentation.

Owned Git fixtures verified NUL-separated pretty-format fields and
name/status records across create, rename and delete commits. The
reader consumes paths according to each status record rather than
recognizing arbitrary filename or author text as a delimiter.
No source code was copied.

## Workspace clone queue

- [Git clone manual](https://git-scm.com/docs/git-clone): source and
  destination semantics, default checkout and submodule options. The
  queue, review, and stop behavior are independent application design.

## Exact tag preview

[Git for-each-ref](https://git-scm.com/docs/git-for-each-ref) documents
literal and slash-delimited prefix matches, full ref names, and peeled
object fields. These defined the exact-match check; no source code was
copied.

## Local renderer progress

- [Playwright Reporter API](https://playwright.dev/docs/api/class-reporter)
- [Playwright reporter configuration](https://playwright.dev/docs/test-reporters)

Used to bind an optional local progress snapshot to actual reporter events,
not Nx console output. No documentation examples or upstream code were copied.

## AppImage artifact preflight

[AppImage Type 2 format draft](https://github.com/AppImage/AppImageSpec/blob/master/draft.md#type-2-image-format)
defines the ELF container and its Type 2 marker at byte eight. The local
gate checks that marker and the expected amd64 ELF runtime header.
The [Type 2 runtime](https://github.com/AppImage/type2-runtime/blob/main/src/runtime/runtime.c)
establishes the payload offset at the end of the section table or final
section, whichever is later. The [Linux SquashFS layout](https://github.com/torvalds/linux/blob/master/fs/squashfs/squashfs_fs.h)
defines the superblock's format and byte-count field. The gate checks those
bounds without running or extracting the payload. No upstream code was copied.

[Tauri AppImage packaging](https://v2.tauri.app/distribute/appimage/)
documents extra-file mapping. The AppImage build uses it to include original
Ubuntu package notices from the build system and the project's license and
generated dependency notices. The notice contents are not altered.

The Tauri GTK deployment plugin's
[selection logic](https://github.com/tauri-apps/tauri/blob/9319e539f34237035cb4693bed9246660bc0a926/crates/tauri-bundler/src/bundle/linux/appimage/linuxdeploy-plugin-gtk.sh#L250-L263)
and [directory operations](https://github.com/tauri-apps/tauri/blob/9319e539f34237035cb4693bed9246660bc0a926/crates/tauri-bundler/src/bundle/linux/appimage/linuxdeploy-plugin-gtk.sh#L55-L79)
informed which Jammy input directories and payload paths to reconcile.
The plugin in the historical build matched Git blob
`cbc460bcdc3931b00ef39d6612aa9de0099e6974` in Tauri CLI 2.12.1 and
2.12.6. The owner planner and final archive check are independent
implementations. No plugin code was copied.


## Base commit in mail-patch review

The [Linux kernel patch submission guide](https://docs.kernel.org/process/submitting-patches.html)
informed the requirement to show the exact base alongside the reviewed series.
The base comes from the stored parent of the first selected commit. It is
review metadata; the existing archival export format is unchanged. The separate
submission mailbox format uses Git’s standard subject numbering, reroll
version, and base footer. The kernel guide and [Git format-patch manual](https://git-scm.com/docs/git-format-patch)
also informed the optional `RFC PATCH` subject prefix and the cover-letter
link to an earlier revision instead of threading multiple series together.
The guide's commentary section informed including single-patch revision notes
after Git's patch divider, without editing the commit message.
The [kernel submission checklist](https://docs.kernel.org/process/submit-checklist.html)
is linked directly rather than reproduced. No upstream code or text was copied.


## Linux kernel checkpatch

The [kernel checkpatch documentation](https://docs.kernel.org/dev-tools/checkpatch.html)
informed the explicit trusted-checkout action and the per-patch invocation.
The application runs the user's existing checkout script with Perl; it does not
bundle any kernel script or copy its implementation.

## Linux graphics compatibility launch action

The [freedesktop.org desktop entry specification](https://specifications.freedesktop.org/desktop-entry/latest/extra-actions.html)
defines optional launcher actions. It informed the separate, process-scoped
graphics action in the Debian desktop entry. The regular launcher and URI
registration are unchanged. No external implementation or assets were copied.

## Local text search and revision reports

Git's [grep](https://git-scm.com/docs/git-grep),
[describe](https://git-scm.com/docs/git-describe), and
[shortlog](https://git-scm.com/docs/git-shortlog) interfaces define the
literal text, tagged revision and author-count workflows. UI, validation,
output handling and fixtures were independently implemented; no code copied.

Git's [garbage collection](https://git-scm.com/docs/git-gc) and
[backfill](https://git-scm.com/docs/git-backfill) manuals define the
non-pruning collection options and reachable promised-blob download scope.

The [Git notes manual](https://git-scm.com/docs/git-notes) defines the
notes reference and fanout object layout used for local annotations. Tests
read independently created annotations with Git and edit Git-created notes.

The [Git mv manual](https://git-scm.com/docs/git-mv) defines working-file
movement plus staging. Khronos independently preserves the prior index blob,
moves without replacement, and refuses unverifiable targets.


## History simulation and Scalar inspection

The [Git history manual](https://git-scm.com/docs/git-history) defines
dry-run and ref-update modes. The [Scalar manual](https://git-scm.com/docs/scalar)
describes the local enlistment list. A disposable global Git config and
`scalar list` verified registration lookup behavior. No upstream code copied.
## Working-file selection

The [freedesktop.org File Manager interface](https://wiki.freedesktop.org/Specifications/file-manager-interface/)
defines `ShowItems` for selecting an exact file on Linux. Microsoft's
[`SHParseDisplayName`](https://learn.microsoft.com/en-us/windows/win32/api/shlobj_core/nf-shlobj_core-shparsedisplayname)
and [`SHOpenFolderAndSelectItems`](https://learn.microsoft.com/en-us/windows/win32/api/shlobj_core/nf-shlobj_core-shopenfolderandselectitems)
define the Windows shell operation. The Windows bindings use an existing
locked version of [windows-sys (MIT OR Apache-2.0)](https://github.com/microsoft/windows-rs).
The application independently validates the checkout and path before invoking
those interfaces; no source code or assets were copied.
## GitHub repository pull-request templates

[GitHub's template placement documentation](https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/creating-a-pull-request-template-for-your-repository)
defines the supported repository locations and the default-branch source. The
official REST [branch](https://docs.github.com/en/rest/branches/branches#get-a-branch),
[tree](https://docs.github.com/en/rest/git/trees#get-a-tree) and
[blob](https://docs.github.com/en/rest/git/blobs#get-a-blob) contracts inform the
bounded repository-scoped read. Preview and edit ownership were implemented
independently; no provider code or templates were copied.

## Exact GitHub pull-request filters

GitHub's [pull-request list contract](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests)
defines repository, state, candidate ordering, pagination and record fields.
GitHub's [branch search documentation](https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests#search-by-branch-name)
describes prefix matching for head search. Exact include and exclude matching
therefore uses the literal fields from the repository's pull-request list
instead of the search grammar. No provider implementation code was reused.

## Reviewed GitLab fork remotes

The [GitLab Projects API](https://docs.gitlab.com/api/projects/#get-a-single-project)
defines the upstream project, project and namespace identities, advertised Git
URLs, and the connected user's project/group access. The independent
attachment reuses verified API reads and the application's local Git config
lock; it does not submit a provider write or pass provider tokens to Git.

## Local branch from a GitHub issue

Git's [update-ref documentation](https://git-scm.com/docs/git-update-ref)
defines the create-only reference transaction and old-object verification.
The application independently scopes the local action to the reviewed issue,
remote, checkout and local base. No external implementation was copied.


## GitHub Actions job log preview

- [GitHub REST workflow jobs](https://docs.github.com/en/rest/actions/workflow-jobs):
  attempt-specific membership, Actions read access, and the short-lived
  plain-text log download response.
- [GitHub-hosted runner communication requirements](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#communication-requirements-for-github-hosted-runners):
  documented log service and blob storage HTTPS hosts.

Used for wire behavior and destination constraints. No code or implementation
material copied.

## Scoped Git identity review

- [Git config](https://git-scm.com/docs/git-config): global write target
  selection, configuration origin and scope, and explicit file editing.
- [Git var 2.43](https://git-scm.com/docs/git-var/2.43.0) and
  [Git var 2.39](https://git-scm.com/docs/git-var/2.39.0): Git's author and
  committer identity, and availability of global config path reporting.
  Older Git installations without path reporting use the documented
  environment and fallback paths.

Used for configuration behavior only; no external implementation reused.

## Git LFS retention verification refusal

- [Git LFS prune](https://github.com/git-lfs/git-lfs/blob/main/docs/man/git-lfs-prune.adoc):
  verification and retention behavior of the advanced action.
- [Git LFS 3.7.1 command](https://github.com/git-lfs/git-lfs/blob/v3.7.1/commands/command_prune.go):
  checked that the observed standalone verification refusal occurs before
  deletion. The compatibility diagnostic is recognized, but the app
  provides its own explanation and does not reuse implementation code.

## GitHub reviewer requests

- [Review request endpoints](https://docs.github.com/en/rest/pulls/review-requests?apiVersion=2022-11-28):
  adding, reading back, and validating the reviewed recipient set.
- [Repository collaborators](https://docs.github.com/en/rest/collaborators/collaborators?apiVersion=2022-11-28)
  and [repository teams](https://docs.github.com/en/rest/repos/repos?apiVersion=2022-11-28#list-repository-teams):
  discoverable recipients, permissions, and pagination.

Used for wire behavior and account/permission boundaries. No implementation
code reused.

## GitHub pull-request revision commits

The [REST list limit](https://docs.github.com/en/rest/pulls/pulls#list-commits-on-a-pull-request)
informed the choice of a paged [pull request connection](https://docs.github.com/en/graphql/reference/pulls)
with [commit fields](https://docs.github.com/en/graphql/reference/commits).
Used for provider semantics only. No external code copied.

## Selected workspace review summaries

The [GitHub pull list](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests),
[GitLab project lookup](https://docs.gitlab.com/api/projects/) and
[GitLab project merge requests](https://docs.gitlab.com/api/merge_requests/#list-project-merge-requests)
define public query parameters and response fields for the read-only
summary and local fixtures. No implementation code was copied.

## Provider read recovery

- [GitHub REST authentication and SSO](https://docs.github.com/en/rest/authentication/authenticating-to-the-rest-api)
- [GitHub REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)
- [GitHub CLI API response headers](https://cli.github.com/manual/gh_api)
- [GitLab rate-limit response headers](https://docs.gitlab.com/administration/settings/user_and_ip_rate_limits/)

Used for status and response-header semantics and controlled fixture
expectations. No provider implementation or response body was copied.

## GitHub pull request state transitions

The documented [update pull request operation](https://docs.github.com/en/rest/pulls/pulls#update-a-pull-request)
defines the REST path, state parameter and response. Close and reopen
submit only the requested state. The API does not expose a conditional
head parameter for this change. Local fixtures exercise the contract
without contacting a provider or reproducing upstream code.

## Read-only review dependencies

[GitHub stack API](https://docs.github.com/en/rest/pulls/stacks#get-a-pull-request-stack)
and [stack creation](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/creating-stacked-pull-requests)
inform the difference between confirmed membership and a suggested chain.
[GitLab merge request dependencies](https://docs.gitlab.com/api/merge_requests/#retrieve-merge-request-dependencies)
define blocker direction and visibility gaps. The offline prototype uses
original fixtures and matching logic; no provider code or sample data copied.

## GitLab merge request notes

The [GitLab Notes API](https://docs.gitlab.com/api/notes/#create-a-merge-request-note)
defines the top-level comment endpoint, note identity and body parameter.
The write flow rejects slash commands and treats non-note results as
unconfirmed. Independent implementation and owned HTTPS fixtures; no
upstream code copied.

## GitHub issue editing

[Issue fields and update inputs](https://docs.github.com/en/graphql/reference/issues#updateissueinput)
define the node identity, permission and supported text fields. Neither
this mutation nor the [conditional REST request guidance](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api)
provides an expected issue revision for an atomic edit. Local examples
exercise the read, review and acknowledgment contracts independently.

## Windows Terminal profile handoff from WSL

- [Microsoft: Windows Terminal command-line arguments](https://learn.microsoft.com/en-us/windows/terminal/command-line-arguments)

Used for the `new-tab --profile` arguments with an explicit WSL command.
No implementation code copied.

## Optional background terminals

- The local tmux 3.6 manual (tmux(1)), and observed behavior of new,
  attach, list, set-option and end commands on disposable private sockets.
- The installed xterm.js public TypeScript buffer and cell declarations.

Used for process lifetime, command arguments, socket isolation and
read-only formatted terminal snapshots. No external code was copied;
tmux is a separately installed optional program, not bundled.

## Linux RPM dependency and launcher checks

- [RPM boolean dependencies](https://rpm.org/docs/latest/manual/boolean_dependencies)
- [Fedora Cloud images and verification](https://www.fedoraproject.org/cloud/download/)

Used for the Git version and executable requirement and to select a
disposable Fedora 44 x86-64 guest. Checked actual dependency tags and
solver behavior with RPM and DNF. No external code was copied.

## Windows terminal output storage (#104)

- [CryptProtectData](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata)
- [CryptUnprotectData](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptunprotectdata)
- [CreateFileW](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew)

Used for user-scoped data protection, optional entropy, returned-buffer
ownership, directory handles and Windows sharing flags. Independent Rust
implementation with the existing windows-sys bindings. No examples copied.

## Windows desktop library test harness

- [Tauri issue 13419](https://github.com/tauri-apps/tauri/issues/13419)
- [Windows common controls](https://learn.microsoft.com/en-us/windows/win32/controls/cookbook-overview)
- [MSVC manifest dependencies](https://learn.microsoft.com/en-us/cpp/build/reference/manifestdependency-specify-manifest-dependencies)
- [MSVC manifest embedding](https://learn.microsoft.com/en-us/cpp/build/reference/manifest-create-side-by-side-assembly-manifest)

Used to diagnose the Windows library test loader and specify the standard
common-controls assembly for that test executable only. No code copied.

## Windows working-file save candidate (#99)

Microsoft Learn: [handle-based updates](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-setfileinformationbyhandle),
[rename record](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-file_rename_info),
[file streams](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-file_stream_info),
[extended attributes](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/ns-ntifs-_file_ea_information),
[handle queries](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/nf-ntifs-ntqueryinformationfile)
and [security descriptors](https://learn.microsoft.com/en-us/windows/win32/api/securitybaseapi/nf-securitybaseapi-getkernelobjectsecurity)
informed the metadata refusal rules and prepared-file protocol. Original Rust
implementation using the existing windows-sys 0.61.2 bindings; no code copied.
The Windows save boundary uses the documented [drive type](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-getdrivetypew)
and [volume information](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-getvolumeinformationbyhandlew)
queries to limit support to local fixed NTFS drives.

### AppImage launcher identity (#94)

The [Tauri mirror](https://github.com/tauri-apps/binary-releases/releases/tag/apprun-old)
points to the [AppImageKit continuous release](https://github.com/AppImage/AppImageKit/releases/tag/continuous).
Its [amd64 AppRun asset](https://api.github.com/repos/AppImage/AppImageKit/releases/assets/98605518)
matched the mirror and historical packaged launcher byte for byte.
Both the release target and tag pointed at
[5735cc5b](https://github.com/AppImage/AppImageKit/commit/5735cc5bed206497cddfbd2a75e1982c2606c35d)
when checked. This identifies the release record and relevant notice,
not a reproducible build from that revision. The upstream release is
marked obsolete. Treat the observed hash as a tripwire for change, not
a recommendation to acquire or distribute the old launcher.

### Offline AppImage runtime (#94)

The [linuxdeploy AppImage plugin](https://github.com/linuxdeploy/linuxdeploy-plugin-appimage)
and [appimagetool](https://github.com/AppImage/appimagetool) describe local
runtime selection. The Jammy qualification set both `LDAI_RUNTIME_FILE` and
`APPIMAGETOOL_RUNTIME_FILE` to the same verified
[x86-64 runtime](https://api.github.com/repos/AppImage/type2-runtime/releases/assets/657374641)
(SHA-256 `617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46`).
The first 944,632 bytes of the experimental image differed from that input
only in the 16-byte `.digest_md5` field. This comparison identifies the
runtime input, not a publisher signature on the final image.

### AppImage library attribution (#94)

The [Jammy archive](https://archive.ubuntu.com/ubuntu/) and
[Ubuntu snapshot](https://snapshot.ubuntu.com/ubuntu/20261120T000000Z/)
package indexes supplied binary archive paths and checksums for
`packaging/linux/appimage-library-archives.sha256`. The snapshot supplied
the older Kerberos revision used by the Jammy builder. The extra GCC base
package supplies the copyright file referenced by libatomic1. The
[offline check](../linux-acceptance.md#reconcile-the-bundled-jammy-libraries-94)
compares local archive contents and ELF metadata; no upstream implementation
or package payload is included in the repository.

For the 2026-12-14 refresh, the signed
[Jammy security index](https://archive.ubuntu.com/ubuntu/dists/jammy-security/InRelease)
authenticated the main amd64 Packages file (SHA-256
`a77e1d9f24e2e852f24fffbc1c340262eeca51f0103b69351520223339e898a7`).
Verified all three bundled Pango library archives and the separate
`gir1.2-pango-1.0` package at `1.50.6+ds-2ubuntu1.1` against those
records. The latter supplies six typelibs, not another native library.
The [AppImage review](../linux-acceptance.md#appimage-023-review) records
the exact artifact; do not use a moving index to infer older versions.

### Debian startup objects (#8)

For `tools/jammy-startup-pins.json` verify the Ubuntu archive signature
on [Jammy security InRelease](https://archive.ubuntu.com/ubuntu/dists/jammy-security/InRelease)
and use its SHA-256 values for the main amd64 Packages and Sources indexes.
Retain the signed snapshot; the live indexes change. Verify the exact
binary package archives against Packages. Match `Scrt1.o` in libc6-dev
and `crtbeginS.o` in libgcc-11-dev to the linker inputs by SHA-256.
Resolve the latter's documentation link to the same revision of gcc-11-base.
For each source version check the source descriptor and all its members
against Sources and the descriptor's SHA-256 list. Compare the original
`debian/copyright` with the binary package's copyright file. The pins
identify these inputs, not a corresponding-source or licensing verdict.

For the [Jammy GCC refresh](../linux-acceptance.md#jammy-gcc-package-refresh-94),
the December 14, 2026 14:12:38 UTC security InRelease (SHA-256
`b308327dcf21b136d326d3ce7d729cf5022f39970cb8ce1be7607c5e9753ece7`)
verified with the Ubuntu archive keyring. Its main amd64 and source
indexes authenticated the GCC 11 startup inputs and the binary packages
for [libatomic1](https://archive.ubuntu.com/ubuntu/pool/main/g/gcc-12/libatomic1_12.3.0-1ubuntu1~22.04.5_amd64.deb)
and [gcc-12-base](https://archive.ubuntu.com/ubuntu/pool/main/g/gcc-12/gcc-12-base_12.3.0-1ubuntu1~22.04.5_amd64.deb).
The library and the copyright file reached through its documentation
link matched the builder. No executable files were added to the repository.

### AppImage link replay

The Jammy builder used `linuxdeploy-07333c6-x86_64.AppImage` from the
[linuxdeploy project](https://github.com/linuxdeploy/linuxdeploy)
(SHA-256 `bd9521cd5ff3ca351fecb78cd9b236a4e37b3621014ac05cac0c2d767ffa0474`).
Its `usr/bin/patchelf` reported 0.19.1, SHA-256
`2967f749b3c3e584cc413e6859c31a0c0a2e533db5dc1f8f32f94da3822e348a`.
Observed on our own executable: setting the bundle kind to APP and using
that tool to set the runpath to `$ORIGIN/../lib` reproduced the packaged
file exactly. Jammy's 0.14.3 did not. No builder binary or upstream
implementation was added to the repository.

### AppImage static inputs

The [Type 2 runtime source archive](https://codeload.github.com/AppImage/type2-runtime/tar.gz/fedfad51acc2860b2916a1eef32ba4a500ff31ef)
retained for this review has SHA-256
`e27ea3c837e9c660e1a9a2993b673ae93bbb53077330efba8654031e302d4e8e`.
All 23 files matched the [revision's Git tree](https://api.github.com/repos/AppImage/type2-runtime/git/trees/fedfad51acc2860b2916a1eef32ba4a500ff31ef?recursive=1)
by blob ID and executable bit. The license, libfuse patch, dependency
script, runtime build script, Makefile and workflow also matched the
prior review inputs. Private evidence: `target/local-review/runtime-relink-94-EG69AL/`.
This verifies the source snapshot, not a relink of the distributed binary.

The [x86-64 build job](https://github.com/AppImage/type2-runtime/actions/runs/39320578745/job/118293253809)
at `fedfad51acc2860b2916a1eef32ba4a500ff31ef` identifies Alpine package
versions, archive checks and linker inputs. Matched libfuse and
squashfuse archive SHA-256 values against the [dependency script](https://github.com/AppImage/type2-runtime/blob/fedfad51acc2860b2916a1eef32ba4a500ff31ef/scripts/common/install-dependencies.sh)
and the other four source archives against the SHA-512 entries in
[Alpine 3.21 recipes](https://github.com/alpinelinux/aports/tree/8f01bd5af18e4f66b7df105bdd7cab10de2ee1fa)
for the observed versions. The offline review also checks the remaining
recipe inputs and the [libfuse mount patch](https://github.com/AppImage/type2-runtime/blob/fedfad51acc2860b2916a1eef32ba4a500ff31ef/patches/libfuse/mount.c.diff)
against pinned original and resulting file digests. Only hashes and
references were added, not upstream patch or recipe code. These are
source checks, not binary reproducibility claims.

The [runtime build workflow](https://github.com/AppImage/type2-runtime/blob/fedfad51acc2860b2916a1eef32ba4a500ff31ef/.github/workflows/build.yaml),
the [build environment](https://github.com/AppImage/type2-runtime/blob/fedfad51acc2860b2916a1eef32ba4a500ff31ef/scripts/docker/Dockerfile)
and the x86-64 job log above supplied the compiler, linker and packaging
parameters for the [isolated relink check](../linux-acceptance.md#relink-the-type-2-runtime-with-modified-libfuse-94).
The check builds separate objects locally and compares two links. No
upstream implementation, object files or patched sources were vendored.

The [paired debug asset](https://api.github.com/repos/AppImage/type2-runtime/releases/assets/657374685)
(SHA-256 `193dd7abf4af95a5cb930ff9b7989524bf625049b1274ad03c702aba77326cc3`)
matches both the runtime build ID `ef655b05ac26feebfd3bc24ec7ccb30389cefc33`
and its debug-link CRC32 `101f03b8`. Symbol metadata shows 242 distinct
addresses of defined, nonempty `mi_` functions within the runtime's
text section. This corroborates the build's mimalloc link independently
of package installation. See [retained notices](third-party-code.md#static-inputs-of-the-pinned-x86-64-type-2-runtime).

The same debug asset contains two `crtstuff.c` file records. The four
local functions following the first record start at 0x2b130, 0x2b160,
0x2b1a0 and 0x2b200. The second record precedes `__FRAME_END__`.
The runtime's compiler comment identifies Alpine GCC 14.2.0 and the
upstream job installed gcc 14.2.0-r4. In the separate local relink, the
map attributes 0x105 bytes of text to `crtbeginS.o` with the same four
relative function offsets (0, 0x30, 0x70, 0xd0), and four bytes of
`.eh_frame` to `crtendS.o`. This corroborates startup object attribution,
not an exact relink or use of every archive loaded by the linker.

Reviewed the [Alpine GCC recipe](https://github.com/alpinelinux/aports/blob/8f01bd5af18e4f66b7df105bdd7cab10de2ee1fa/main/gcc/APKBUILD)
and [GCC 14.2.0 release](https://gcc.gnu.org/pub/gcc/releases/gcc-14.2.0/).
The two license files and
[startup source](https://github.com/gcc-mirror/gcc/blob/04696df09633baf97cdbbdd6e9929b9d472161d3/libgcc/crtstuff.c)
were also compared with the GCC release revision. No compiler
implementation was imported.

## Windows installer input identification

[Microsoft SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool)
defines the verification policy, multiple-signature and timestamp checks
and warning exit status used in the read-only Windows identity check.
[Get-AuthenticodeSignature](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.security/get-authenticodesignature)
documents the preference for catalog signatures when both types exist;
the release check requires an embedded signature result.

- [NSIS licensing](https://nsis.sourceforge.io/License) and the
  [NSIS 3.13 archive](https://github.com/tauri-apps/binary-releases/releases/tag/nsis-3.13):
  compare the four DLLs in `Plugins/x86-unicode/` (NSISdl, nsDialogs,
  StartMenu, System) and the wizard bitmap with the extracted installer.
- [nsis-tauri-utils 0.5.3](https://github.com/tauri-apps/nsis-tauri-utils/releases/tag/nsis_tauri_utils-v0.5.3):
  compare the release DLL and check the [plugin manifest](https://github.com/tauri-apps/nsis-tauri-utils/blob/13d9edd27b69310e108d6fbd49f90992f8a05390/crates/nsis-tauri-utils/Cargo.toml)
  against its [workspace license](https://github.com/tauri-apps/nsis-tauri-utils/blob/13d9edd27b69310e108d6fbd49f90992f8a05390/Cargo.toml).

Asset IDs, release SHA-256 values, extracted input hashes and notice
hashes are recorded in [the Windows manifest](../../packaging/windows/nsis-inputs.json).

## Mac distribution qualification

- [Apple: packaging Mac software](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution)
- [Apple: notarizing macOS software](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)
- [GitHub: hosted runner architectures](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)

Used for the proposed disk image checks and the distinction between
native architecture preflights and installed first-launch acceptance.
No implementation or assets copied.

## Intel macOS terminal test fixture

The disposable Intel runner builds a tmux fixture only when none of the
application's supported locations contains an executable. Upstream inputs:

- [tmux 3.8a](https://github.com/tmux/tmux/releases/tag/3.8a), ISC-style
  terms in COPYING and individual source notices.
- [libevent 2.1.13](https://github.com/libevent/libevent/releases/tag/release-2.1.13-stable),
  BSD-3-Clause and the additional notices in LICENSE.

The workflow checks the upstream release archive digests before extraction
and uses the static libevent core. Sources and their licenses stay on the
temporary runner. No fixture code or binaries are included in Git Khronos
or published as artifacts. The fixture tests session behavior, not Unicode
rendering; it uses the host's character-width support instead of utf8proc.

## Windows installed workflow (#63)

- [NSIS command line](https://nsis.sourceforge.io/Docs/Chapter3.html):
  silent install and uninstall options for the disposable runner.
- [Tauri Windows installer guidance](https://v2.tauri.app/distribute/windows-installer/)
  and [installer template](https://github.com/tauri-apps/tauri/blob/f5702eddfb05dd99207091e3e2ff562f322f93d7/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi):
  expected per-user location, uninstall registration and shortcut behavior.
  The probe checks observable results. No installer code copied.

## macOS Rust notice review (#93)

For the [native diagnostic](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49314582408),
the 13 missing packages mapped to four revisions of the same upstream project.
For each archive we checked SHA-256 against Cargo.lock, then matched
`Cargo.toml.orig` to the Git blob at the path and revision recorded in
`.cargo_vcs_info.json`.

| Packages | Upstream revision |
| --- | --- |
| block2 0.6.2 | [b4167b58](https://github.com/madsmtm/objc2/tree/b4167b582b2f75f9a1be75495c41b765344fd03c) |
| dispatch2 0.3.1, objc2 0.6.4 | [8852b424](https://github.com/madsmtm/objc2/tree/8852b424193ca41602281b3d7540d7c8ed51e49a) |
| objc2-encode 4.1.0, objc2-exception-helper 0.1.1 | [8d214f54](https://github.com/madsmtm/objc2/tree/8d214f5477365ffcbcbb7de058c86ed9a518efb7) |
| objc2-{app-kit, core-foundation, core-graphics, foundation, io-surface, osa-kit, quartz-core, web-kit} 0.3.2 | [7b1abfd7](https://github.com/madsmtm/objc2/tree/7b1abfd750a2cacaea71d6a56ecfb83cb7de560b) |

All four trees share the same [license overview](https://github.com/madsmtm/objc2/blob/7b1abfd750a2cacaea71d6a56ecfb83cb7de560b/LICENSE.md)
(Git blob `540ae4c81adb5f64a9f61e222b688880da24300e`). It identifies license
options and raises an Apple SDK question. [Upstream issue 826](https://github.com/madsmtm/objc2/issues/826)
and the [later addition of license texts](https://github.com/madsmtm/objc2/commit/ee9a7ada2131f5944b8750428e265c15632f2a19)
help explain the gap. We did not substitute those later files for notices
from the locked revisions or infer permission to redistribute SDK material.

A separate check of objc2 0.6.5 (archive SHA-256
`08849bbd4767dfae9457696856ae1c84fe4e0281bbe4a7abff2d0e06fb7981f8`,
verified against the Cargo index) also found no packaged license files.
Its [source revision](https://github.com/madsmtm/objc2/tree/d7d2fa23ceaa5e6096c923b081040e5d81b3b9df)
has the same overview blob. Updating that crate alone would not resolve
the missing notices. No dependency versions changed for this check.

### Historical attribution check (#93)

The four MIT-only packages are block2, objc2, objc2-encode and
objc2-foundation. The other nine declare Zlib OR Apache-2.0 OR MIT.
We rechecked the 13 locked archives and their corresponding source
subtrees for license, copying, copyright, notice and authors files.
The only filename matches were two `copying.rs` modules in
objc2-foundation, not notices. Each repository root had the overview
above. We verified these additional files by Git blob and SHA-256:

| objc2 repository file | Git blob | SHA-256 |
| --- | --- | --- |
| [Earlier MIT notice, Steven Sheldon](https://github.com/madsmtm/objc2/blob/757cd841d0293341dbefd9b99d7548dec244ffde/LICENSE.txt) | `e9ab3babc0d8602b83dccde8a462f8f3dc1e52ad` | `e353f37b12aefbb9f9b29490e837cfee05d9bda70804b3562839a3285c1df1e5` |
| [Later MIT notice, Mads Marquart](https://github.com/madsmtm/objc2/blob/ee9a7ada2131f5944b8750428e265c15632f2a19/LICENSE-MIT.txt) | `ce8c4c17fd88f6cf5f3720c08fa685434e3cbcbb` | `f6a2e783669a0dd7a2c3b8a4f76db40ae49033e66e1bdc30f3aa25fe5577b070` |

GitHub comparisons put all four locked revisions after the
[removal of LICENSE.txt](https://github.com/madsmtm/objc2/commit/cfb199226661ec6e4939fcd7cd7531b3c5453076)
and before the later notice. The earlier blob also matches
[rust-objc](https://github.com/SSheldon/rust-objc/blob/c8696b0cd1932fdf1b5b22c03af86f32a934f42f/LICENSE.txt).
The same filename search found no notices in
[rust-block](https://github.com/SSheldon/rust-block/tree/642ea4a4a5853a21b55b05c34832a5f1bb1af61c),
[rust-objc-foundation](https://github.com/SSheldon/rust-objc-foundation/tree/15f9ebec1190889e48a4bc2d36601e61d303071f),
[rust-objc-id](https://github.com/SSheldon/rust-objc-id/tree/6527cdf28fef2b155c67c1681f548ecfd794003c)
or [rust-objc-exception](https://github.com/SSheldon/rust-objc-exception/tree/c86ad3a52984461fc5c63980d12e8ceed847854c)
at those revisions. A filename search cannot rule out embedded notices.

The maintainer [confirmed the license declarations](https://github.com/madsmtm/objc2/issues/826#issuecomment-6103078978)
but [flagged other contributors](https://github.com/madsmtm/objc2/issues/826#issuecomment-6107377999).
The [later clarification request](https://github.com/madsmtm/objc2/issues/901#issuecomment-7397611056)
points back to that discussion. The separate [packaged notice request](https://github.com/madsmtm/objc2/issues/836#issuecomment-4755524851)
was declined. Neither supplies version-specific notices.
Ancestry alone does not establish which attribution applies to each
release. Neither historical file was substituted for a release notice.
Keep packaging blocked pending a reviewed per-package attribution record
and a separate SDK review. Local comparison receipts:
`target/local-review/objc2-review-93-v1Hlxq/`.

## macOS identity fixture (#93)

- [Apple code signing guidance](https://developer.apple.com/library/archive/technotes/tn2206/_index.html)
  and [distribution guidance](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution):
  signature verification, bundle identity and disk image review.
- [CMake 4.2.3](https://github.com/Kitware/CMake/releases/tag/v4.2.3),
  [BSD 3-Clause and accompanying notices](https://cmake.org/licensing/).
  The isolated Mac runner verifies the release asset digest before mounting
  the universal DMG read-only. It uses public signing and bundle metadata
  to exercise native tools. No fixture is launched, installed, included in
  the product or uploaded as a workflow artifact.
- [KeePassXC 2.8.0-1 x86-64 disk image](https://github.com/keepassxreboot/keepassxc/releases/tag/2.8.0)
  ([GPL v2 or v3 and accompanying notices](https://github.com/keepassxreboot/keepassxc/blob/2.8.0/COPYING)):
  exploratory input only. Native signature inspection failed, so it was
  not retained as a positive fixture.
  No mounting, execution, linking, code reuse or redistribution.
- [MacVim release 184](https://github.com/macvim-dev/macvim/releases/tag/release-184)
  ([Vim license](https://github.com/macvim-dev/macvim/blob/release-184/LICENSE)):
  checksum-pinned disk image for native signature and ticket validation.
  Only the outer image is checked, without mounting or redistribution.

## Windows private candidate delivery (#63)

- [GitHub workflow artifact access](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts)
  and [Actions artifact metadata](https://docs.github.com/en/rest/actions/artifacts):
  public-repository visibility, archive digest and expiration checks.
- [OpenSSL CMS](https://docs.openssl.org/3.5/man1/openssl-cms/):
  binary authenticated encryption with AES-256-GCM and a temporary recipient
  certificate. Only the installed command-line tool is used. No upstream
  code or new application dependency is included.
