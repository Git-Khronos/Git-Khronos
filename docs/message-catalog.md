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

The remaining source strings include rich Git review paragraphs, file
confirmation details, and extended Changes and commit-form copy. No new
locale is enabled.
