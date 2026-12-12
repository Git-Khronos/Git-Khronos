# Renderer source messages

The renderer keeps English source messages next to their presentation
boundaries under `apps/desktop/src/app/messages/`. There is no runtime locale
selector or translation download. The first-paint shell imports only its own
catalog; a lazy dialog imports its own catalog rather than an eager index of
all strings.

Use stable keys named for the UI intent, keep complete sentences and
accessible names together, and use typed message functions for data such as
paths, branch names and counts. Keep user-supplied values as text bindings.
Do not put markup, Git flags or behavioral conditions in translator-editable
values. In particular, do not split a rich sentence just to move its visible
fragments; keep the interpolation and accessible reading order intact.
Static literals substituted by Angular into an inline template must remain
author-controlled text, not user input. Runtime data always uses escaped
text and attribute bindings.

## Startup size constraint

For [#53](https://github.com/Git-Khronos/Git-Khronos/issues/53), the initial
Angular-template extraction experiment successfully generated an English
XLIFF catalog, but its final emitted shell and eager workspace assets
totaled 1,422,222 bytes—22,222 bytes over the unchanged 1,400,000-byte
workspace startup budget. The build stats described pre-localization
output, so the existing reporter also correctly rejected the mismatch.
The raw output was measured separately against its startup asset graph.
Moving workspace restoration text to bound TypeScript messages without
the Angular i18n runtime still exceeded the budget by 1,636 bytes.
Neither broad candidate shipped or changed the guard. Local build/extraction
evidence is under `target/local-review/catalog-53-uzuyti/`.

The history search changed-line action now imports its diff parser only
after an explicit request. The checkout visit, selected commit, file, and
diff are rechecked after loading. With that parser out of the eager graph,
the catalog can include first-paint and workspace restoration text, the
launcher, Changes headings and control labels, Changes line summaries,
repository confirmations, and history review actions and warnings.
The production build measured 1,397,971 startup bytes with the same guard.
These are emitted bytes, not a startup timing measurement.

The `25838848` Debian archive (SHA-256
`24a81d11775f4bafc7b8a101547a0a4ca1edce89a797c979c31a01b532bc1fc6`)
passed 22 smoke, 30 Changes recap, and 12 merge-parent replay scenarios
in packaged WebKitGTK, on private Xvfb. The extracted archive, build
receipt, and exact-package reports are retained under
`target/local-review/catalog-followup-53-IAJdQH/candidate-9NpFzx/`.

File, history, and repository reviews can use typed rich parts for code
and emphasized placeholders. The view renders each part with a text
binding and the fixed semantic element; it does not interpret catalog
entries or repository data as HTML. File-operation labels and warnings
and commit readiness, submit text, and primary field labels are also in
the catalog. The production guard measured 1,399,669 startup bytes for
this checkpoint (331 bytes of headroom). The `9baa94b3` archive
(SHA-256 `2c440fd385caf540b61414de290ba4c969286092559a01c15185bd4af799feaf`)
passed 65 packaged scenarios: reviewed discard, remote actions, signed
commit, and merge-parent replay. Its receipt and reports are under
`target/local-review/catalog-followup-53-IAJdQH/review-candidate-suuhhQ/`.

The additional core catalogs cover integration strategy review, tag creation
and remote reference review, upstream tracking, stash modes and overlap
review, and commit policy fields. The Changes catalog also contains file
navigation and filtered selection guidance. Route, payload and accessibility
relationships are still owned by the UI and native state machines. Raw Git
output, ref names, path data, Git flags and project branding are not
translation keys. No new locale is enabled.

The `338ab4b1` Debian archive (SHA-256
`ab32cd0be790129d7f59ee15d9faf806c22785b8eef4625c6f59a7c2a63a3198`)
passed 129 packaged WebKitGTK scenarios on private Xvfb: smoke (22),
Changes line recaps (30), merge/rebase review (5), stash reviews (12),
stash restore (6), signed tags (5), remote reviews (41), and selective
discard (8). Two focused renderer runs passed 142 and 92 cases. The
exact build stayed below the 1,400,000-byte startup limit at 1,398,789
bytes. These are size and functional checks, not WSLg timing evidence.
Archive, build receipt, source identity and reports:
`target/local-review/catalog-followup-53-IAJdQH/core-candidate-oJht9t/`.
