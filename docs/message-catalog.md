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

The first checkpoint covers first-paint messages and the repository
confirmation view. Workspace restoration, the Changes panel and the rest of
the core Git dialogs need follow-up; this is not full translation coverage.
