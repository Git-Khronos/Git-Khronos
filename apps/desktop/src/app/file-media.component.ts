import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { isTauri } from '@tauri-apps/api/core';
import { ipc, type FileComparisonRequest, type FileMediaComparison, type FileMediaSide, type LfsFetchPreview } from '@git-khronos/contracts';
import { CancellableOperation } from './cancellable-operation';
import { GitKhronosService } from './git-khronos.service';
import { MarkdownPreviewComponent } from './markdown-preview.component';
import { GitlinkRangeComponent } from './gitlink-range.component';
import { JsonPreviewComponent } from './json-preview.component';

export interface FileMediaSelection { repoId: string; request: FileComparisonRequest; }

interface MediaOperation {
  read: CancellableOperation;
  dismissed: boolean;
  interrupt?: () => void;
}

interface LfsReviewTarget {
  selection: FileMediaSelection;
  side: FileMediaSide;
  scope: string;
  remote: string;
}

@Component({
  selector: 'gk-file-media',
  imports: [GitlinkRangeComponent, MarkdownPreviewComponent, JsonPreviewComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-label="Selected file content" [attr.aria-busy]="busy()">
      <header>
        <div><h3>{{ singleRevision() ? 'Revision content' : 'Content comparison' }}</h3><p>Original file bytes · read only</p></div>
        <button type="button" (click)="requestReload()" [disabled]="busy() || !selection()">Reload content</button>
      </header>
      @if (busy()) {
        <div class="notice" role="status">
          {{ cancellationRequested() ? 'Waiting for the content read to stop.' : singleRevision() ? 'Reading revision content…' : 'Reading selected sides…' }}
          <button #cancelControl type="button" (click)="cancel()" [attr.aria-disabled]="cancelling() || cancellationAccepted() ? 'true' : null">
            {{ cancelling() ? 'Requesting cancellation…' : cancellationAccepted() ? 'Cancellation requested' : cancellationRequested() ? 'Retry cancellation' : 'Cancel content load' }}
          </button>
        </div>
      }
      @if (error()) { <div class="notice error" role="alert">{{ error() }} @if (!busy()) { <button #retryControl type="button" (click)="requestReload()">Retry content load</button> }</div> }
      @if (content(); as comparison) {
        @if (comparison.before.state === 'submodule' && comparison.after.state === 'submodule'
            && comparison.before.oid && comparison.after.oid && comparison.before.oid !== comparison.after.oid) {
          @if (selection(); as selected) {
            <gk-gitlink-range [selection]="selected" [comparison]="comparison" />
          }
        }
        <div class="controls">
          @if (!singleRevision()) { <div role="group" aria-label="Content sides">
            @for (option of views; track option.value) {
              <button type="button" [attr.aria-pressed]="view() === option.value" (click)="preferredView.set(option.value)">{{ option.label }}</button>
            }
          </div> }
          @if (hasImage()) {
            <div role="group" aria-label="Image scale">
              <button type="button" [attr.aria-pressed]="zoom() === null" (click)="zoom.set(null)">Fit images</button>
              <button type="button" [attr.aria-pressed]="zoom() === 1" (click)="zoom.set(1)">Actual size</button>
              <button type="button" aria-label="Zoom images out" [disabled]="zoom() !== null && zoom()! <= .25" (click)="changeZoom(-1)">−</button>
              <output aria-label="Image zoom">{{ zoom() === null ? 'Fit' : zoom()! * 100 + '%' }}</output>
              <button type="button" aria-label="Zoom images in" [disabled]="zoom() !== null && zoom()! >= 8" (click)="changeZoom(1)">+</button>
            </div>
          }
        </div>
        <div class="sides" [class.single]="view() !== 'both'">
          @for (entry of visibleSides(); track entry.side) {
            <article [attr.aria-label]="entry.position + ' content'" [class.json-side]="entry.side.jsonText != null">
              <ng-template #metadata>
              <dl>
                <div><dt>Type</dt><dd>{{ typeLabel(entry.side) }}</dd></div>
                <div><dt>Bytes</dt><dd>{{ entry.side.size === null ? 'Unknown' : entry.side.size }}</dd></div>
                @if (entry.side.oid) { <div><dt>Git object</dt><dd><code>{{ entry.side.oid }}</code></dd></div> }
                @if (entry.side.raster; as raster) { <div><dt>Encoded size</dt><dd>{{ raster.width }} × {{ raster.height }} px</dd></div> }
              </dl>
              </ng-template>
              @if (entry.side.jsonText != null) {
                <details class="file-info"><summary><strong>{{ entry.position }} · {{ entry.side.label }}</strong> · {{ entry.side.path }}</summary>
                  <ng-container [ngTemplateOutlet]="metadata" />
                </details>
              } @else {
                <h4>{{ entry.position }} · {{ entry.side.label }}</h4>
                <p class="path">{{ entry.side.path }}</p>
                <ng-container [ngTemplateOutlet]="metadata" />
              }
              @if (entry.side.message) { <p class="notice">{{ entry.side.message }}</p> }
              @if (entry.side.lfs; as pointer) {
                <p>Referenced LFS object: {{ pointer.size }} bytes</p><code class="identity">{{ pointer.sha256 }}</code>
                @if (safeImage(entry.side)) { <p>This preview uses the verified local LFS object. No content was downloaded or written to the working file.</p> }
                @if (pointer.availability; as availability) {
                  <dl aria-label="Git LFS availability">
                    <div><dt>Local cache</dt><dd>
                      @switch (availability.cache) {
                        @case ('presentBySize') { Found in the primary cache; size matches, hash not verified. }
                        @case ('verified') { Verified local object: size and SHA-256 match. }
                        @case ('missing') { Not found in the primary local cache. }
                        @case ('sizeMismatch') { Cached file does not match the declared size. }
                        @case ('hashMismatch') { Cached content does not match the pointer hash. }
                        @default { Primary local cache could not be checked. }
                      }
                    </dd></div>
                    <div><dt>Git LFS</dt><dd>
                      @switch (availability.tool) {
                        @case ('available') { Available }
                        @case ('unavailable') { Not available on PATH. Install Git LFS and reload content. }
                        @default { Availability could not be checked. }
                      }
                    </dd></div>
                    <div><dt>Remote</dt><dd>Opening file details does not contact the remote.</dd></div>
                  </dl>
                  @if (canReviewLfs(entry.side)) {
                    <div class="notice">
                      <label>LFS fetch remote
                        <select #remote (change)="retireLfsReview(entry.side)" [disabled]="git.busy()">
                          @for (destination of lfsRemotes(); track destination.name) {
                            <option [value]="destination.name">{{ destination.name }}</option>
                          }
                        </select>
                      </label>
                      <button type="button" [disabled]="git.busy() || !!lfsReview()" (click)="reviewLfs(entry.side, remote.value)">Review LFS fetch</button>
                      @if (lfsReview(); as review) {
                        @if (review.target.side === entry.side && ownsLfsTarget(review.target)) {
                          @if (review.preview; as preview) {
                            <p>Download this object from {{ preview.remote }} for {{ preview.file }} at committed HEAD <code>{{ preview.head }}</code>. Working files, index and references stay unchanged.</p>
                            <p>Git LFS may initialize its local cache and format metadata. It does not hydrate this file.</p>
                            <button type="button" [disabled]="git.busy()" (click)="confirmLfs()">Fetch reviewed LFS object</button>
                            <button type="button" [disabled]="git.busy()" (click)="retireLfsReview(entry.side)">Back</button>
                          } @else { <p role="status">Reviewing committed HEAD…</p> }
                        }
                      }
                    </div>
                  }
                  @if (lfsOutcome(); as outcome) {
                    @if (outcome.target.side === entry.side && ownsLfsTarget(outcome.target)) {
                      <p role="status">{{ outcome.message }}</p>
                    }
                  }
                }
              }
              @if (safeImage(entry.side); as url) {
                @if (imageErrors()[entry.position]) {
                  <p class="notice error" role="alert">{{ imageErrors()[entry.position] }}</p>
                } @else {
                  @if (!imageSizes()[entry.position]) { <p role="status">Decoding {{ entry.position.toLowerCase() }} image…</p> }
                  <div class="image-area" tabindex="0" role="region" [attr.aria-label]="entry.position + ' image preview'" [class.fit]="zoom() === null">
                    <img [src]="url" [alt]="entry.position + ': ' + entry.side.path" decoding="async"
                      [style.width.px]="zoom() !== null && imageSizes()[entry.position] ? imageSizes()[entry.position]!.width * zoom()! : null"
                      (load)="loaded(entry.position, entry.side, $event)" (error)="failed(entry.position, entry.side)" />
                  </div>
                  @if (imageSizes()[entry.position]; as size) { <p class="caption">Displayed orientation: {{ size.width }} × {{ size.height }} px</p> }
                }
              } @else if (entry.side.state === 'text') {
                @if (entry.side.jsonText != null) {
                  @defer (on immediate) {
                    <gk-json-preview [comparison]="comparison" [selection]="selection()!" [side]="entry.position === 'Before' ? 'before' : 'after'" [label]="entry.position + ' JSON preview'" />
                  } @placeholder { <p role="status">Opening JSON preview…</p> }
                  @error { <p>JSON viewer unavailable. Original source:</p><pre class="source-fallback">{{ entry.side.jsonText }}</pre> }
                } @else if (entry.side.markdownText !== null && entry.side.markdownText !== undefined) {
                  <gk-markdown-preview [text]="entry.side.markdownText" [label]="entry.position + ' Markdown preview'" scope="Rendered from the selected file content." />
                }
                @if (entry.side.jsonText == null) {
                  <p class="notice">{{ singleRevision() ? 'Revision text is shown above when available.' : showWorkingText() && entry.position === 'After' ? 'Working text is shown above when available.' : 'Text content is available in the Diff view.' }}</p>
                }
              } @else if (entry.side.state === 'binary') {
                <p class="notice">Binary content. No image preview is available for this format.</p>
              } @else if (entry.side.state === 'absent') {
                <p class="notice">File is absent on this side.</p>
              } @else if (entry.side.state === 'symbolicLink') {
                <p class="notice">Symbolic link. Its target is not opened for preview.</p>
              } @else if (entry.side.state === 'submodule') {
                <p class="notice">Submodule reference, not a file blob.</p>
              } @else if (entry.side.state === 'unmerged') {
                <p class="notice">Unresolved index entries. Use conflict resolution to select a side.</p>
              } @else if (entry.side.state === 'raster' || entry.side.state === 'svg') {
                <p class="notice error" role="alert">Image response is invalid. Reload content to try again.</p>
              }
            </article>
          }
        </div>
      }
    </section>
  `,
  styles: `
    :host{display:block;min-width:0;min-height:0;overflow:auto;flex:1;grid-column:1 / -1}section{padding:16px;min-width:0;color:var(--text)}
    header,.controls,.controls>div{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header{justify-content:space-between;margin-bottom:16px}
    h3{font-size:15px;margin:0}h4{font-size:13px;margin:0 0 8px}p{font-size:13px;line-height:1.5;overflow-wrap:anywhere;margin:6px 0}
    button{font:inherit;font-size:12px;min-height:32px;padding:6px 10px;color:var(--text);background:var(--inspector-row);border:1px solid var(--inspector-divider);cursor:pointer}
    button[aria-pressed=true]{border-color:var(--accent);box-shadow:inset 0 -2px var(--accent)}button:disabled,button[aria-disabled=true]{opacity:.5;cursor:default}
    button:focus-visible,[tabindex]:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.controls{justify-content:space-between;margin-bottom:12px}
    output{font-size:12px;min-width:4ch;text-align:center}.sides{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.sides.single{grid-template-columns:minmax(0,1fr)}
    article{min-width:0;padding:12px;border:1px solid var(--inspector-divider)}.path,code{overflow-wrap:anywhere}code{font-size:11px}.identity{display:block}
    dl{margin:10px 0;font-size:12px}dl>div{display:flex;gap:12px;margin:6px 0}dt{flex:0 0 80px;color:var(--muted)}dd{margin:0;min-width:0;overflow-wrap:anywhere}
    .notice{padding:10px;background:var(--inspector-row);font-size:13px;line-height:1.5;overflow-wrap:anywhere}.error{color:var(--danger)}
    .image-area{min-height:100px;max-height:60vh;overflow:auto;background:repeating-conic-gradient(var(--inspector-row) 0% 25%,var(--inspector-divider) 0% 50%) 0 0/16px 16px;padding:12px;box-sizing:border-box}
    img{display:block;max-width:none;height:auto}.fit{display:flex;align-items:center;justify-content:center}.fit img{max-width:100%;max-height:50vh;object-fit:contain}
    .source-fallback{white-space:pre-wrap;overflow-wrap:anywhere}
    article.json-side{border:0;padding:0}.file-info{margin-bottom:5px}.file-info summary{font-size:12px;line-height:24px;color:var(--inspector-text);overflow-wrap:anywhere;cursor:pointer}
    .file-info summary:focus-visible{outline:2px solid var(--focus-ring)}
    .caption{font-size:12px;color:var(--muted)}@container (max-width:620px){.sides{grid-template-columns:minmax(0,1fr)}}
    :host{container-type:inline-size}@media(max-width:620px){.sides{grid-template-columns:minmax(0,1fr)}}
  `,
})
export class FileMediaComponent {
  protected readonly git = inject(GitKhronosService);
  private readonly injector = inject(Injector);
  private readonly cancelControl = viewChild<ElementRef<HTMLButtonElement>>('cancelControl');
  private readonly retryControl = viewChild<ElementRef<HTMLButtonElement>>('retryControl');
  readonly selection = input<FileMediaSelection | null>(null);
  readonly singleRevision = computed(() => this.selection()?.request.context.kind === 'revision');
  readonly showWorkingText = input(false);
  readonly reloadRequested = output<void>();
  private readonly gitlinkRange = viewChild(GitlinkRangeComponent);
  readonly content = signal<FileMediaComparison | null>(null);
  readonly busy = signal(false);
  readonly cancelling = signal(false);
  readonly cancellationRequested = signal(false);
  readonly cancellationAccepted = signal(false);
  readonly error = signal('');
  readonly preferredView = signal<'both' | 'before' | 'after' | null>(null);
  readonly view = computed(() => {
    if (this.singleRevision()) return 'after';
    const preference = this.preferredView(), data = this.content();
    if (preference || this.selection()?.request.context.kind !== 'commit' || !data) return preference ?? 'both';
    if (data.after.jsonText != null && (data.before.jsonText != null || data.before.state === 'absent')) return 'after';
    if (data.before.jsonText != null && data.after.state === 'absent') return 'before';
    return 'both';
  });
  readonly zoom = signal<number | null>(null);
  readonly imageErrors = signal<Record<string, string>>({});
  readonly imageSizes = signal<Record<string, { width: number; height: number }>>({});
  readonly views = [{ value: 'both', label: 'Both sides' }, { value: 'before', label: 'Before only' }, { value: 'after', label: 'After only' }] as const;
  readonly visibleSides = computed(() => {
    const data = this.content();
    return data ? [
      ...(this.view() !== 'after' ? [{ position: 'Before', side: data.before }] : []),
      ...(this.view() !== 'before' ? [{ position: 'After', side: data.after }] : []),
    ] : [];
  });
  readonly hasImage = computed(() => !!this.content() && [this.content()!.before, this.content()!.after].some(side => side.state === 'raster' || side.state === 'svg'));
  readonly lfsRemotes = computed(() => this.git.repository()?.remotes ?? []);
  readonly lfsReview = signal<{ target: LfsReviewTarget; preview: LfsFetchPreview | null } | null>(null);
  readonly lfsOutcome = signal<{ target: LfsReviewTarget; message: string } | null>(null);
  private generation = 0;
  private operation: MediaOperation | null = null;

  constructor() {
    effect(cleanup => {
      const selected = this.selection();
      untracked(() => { this.preferredView.set(null); this.zoom.set(null); void this.load(selected); });
      cleanup(() => this.stop());
    });
    effect(() => {
      const review = this.lfsReview();
      if (review && !this.ownsLfsTarget(review.target)) this.lfsReview.set(null);
      const outcome = this.lfsOutcome();
      if (outcome && !this.ownsLfsTarget(outcome.target)) this.lfsOutcome.set(null);
    });
  }
  canReviewLfs(side: FileMediaSide): boolean {
    const pointer = side.lfs;
    return pointer?.availability?.tool === 'available'
      && ['missing', 'sizeMismatch', 'unknown'].includes(pointer.availability.cache)
      && Number.isSafeInteger(Number(pointer.size)) && this.lfsRemotes().length > 0;
  }
  ownsLfsTarget(target: LfsReviewTarget): boolean {
    return target.scope === this.git.activeCheckoutScope() && target.selection === this.selection()
      && target.selection.repoId === this.git.activeRepositoryId()
      && this.visibleSides().some(entry => entry.side === target.side);
  }
  retireLfsReview(side: FileMediaSide): void {
    if (this.lfsReview()?.target.side === side) this.lfsReview.set(null);
    if (this.lfsOutcome()?.target.side === side) this.lfsOutcome.set(null);
  }
  async reviewLfs(side: FileMediaSide, remote: string): Promise<void> {
    const selection = this.selection(), pointer = side.lfs;
    if (!selection || !pointer || !this.canReviewLfs(side) || this.lfsReview() || this.git.busy()
        || !this.lfsRemotes().some(destination => destination.name === remote)) return;
    const target = { selection, side, scope: this.git.activeCheckoutScope(), remote };
    if (!this.ownsLfsTarget(target)) return;
    const pending = { target, preview: null };
    this.lfsReview.set(pending);
    this.lfsOutcome.set(null);
    let admitted = false;
    try {
      const expectedSize = Number(pointer.size);
      const preview = await ipc.lfs_fetch_preview({
        repoId: selection.repoId, file: side.path, remote, expectedOid: pointer.sha256, expectedSize,
      });
      if (this.lfsReview() !== pending || !this.ownsLfsTarget(target)) return;
      if (preview.file !== side.path || preview.remote !== remote || preview.head !== this.git.repository()?.headOid
          || preview.oid !== pointer.sha256 || preview.size !== expectedSize) {
        this.lfsOutcome.set({ target, message: 'File, remote or committed HEAD changed; review again. No transfer started.' });
        return;
      }
      admitted = true;
      this.lfsReview.set({ target, preview });
    } catch (error) {
      if (this.lfsReview() === pending && this.ownsLfsTarget(target)) {
        this.lfsOutcome.set({ target, message: this.git.formatError(error) });
      }
    } finally {
      if (!admitted && this.lfsReview() === pending) this.lfsReview.set(null);
    }
  }
  async confirmLfs(): Promise<void> {
    const review = this.lfsReview(), repository = this.git.repository();
    if (!review?.preview || !repository || this.git.busy() || !this.ownsLfsTarget(review.target)) return;
    this.lfsReview.set(null);
    let failureKind: unknown = null;
    const preview = review.preview;
    const operationId = crypto.randomUUID();
    // A selected LFS fetch changes only the cache. Do not refresh or clear
    // comparison state as if this transfer had changed the checkout.
    const result = await this.git.run(`Fetching LFS object for ${preview.file}…`, async report => {
      try {
        await ipc.lfs_fetch_object({ repoId: repository.id, preview, operationId });
        report('Reviewed LFS object fetched into local storage; working files were not hydrated');
      } catch (error) {
        if (typeof error === 'object' && error && 'kind' in error) failureKind = error.kind;
        throw error;
      }
    }, repository.id, operationId, false, false);
    if (!this.ownsLfsTarget(review.target)) return;
    this.lfsOutcome.set({
      target: review.target,
      message: result === 'success' ? 'Object downloaded. Reload content to check the local cache.'
        : failureKind === 'lfsAccessDenied' ? 'Git LFS reported that the reviewed remote denied access.'
        : result === 'cancelled' ? 'Fetch cancelled; remote availability was not established.'
        : 'Fetch failed; remote availability was not established. See the Git operation error.',
    });
  }
  private stop(): void {
    for (const url of this.rasterUrls.values()) URL.revokeObjectURL(url);
    this.rasterUrls.clear();
    this.lfsReview.set(null);
    this.lfsOutcome.set(null);
    this.generation++;
    const operation = this.operation;
    this.operation = null;
    if (!operation) return;
    operation.dismissed = true;
    operation.interrupt?.();
    void operation.read.cancel().then(result => {
      if (operation.read.settled || result === 'accepted' || result === 'finished') return;
      const detail = result === 'unacknowledged'
        ? 'Cancellation was not acknowledged.'
        : `Cancellation failed: ${this.git.formatError(result.error)}.`;
      const message = `${detail} A previous content read may still be running.`;
      this.git.reportBackgroundOperationWarning(operation.read.id, message);
    });
  }
  async cancel(): Promise<void> {
    const operation = this.operation;
    if (!operation || this.cancelling() || operation.read.accepted) return;
    operation.dismissed = true;
    operation.interrupt?.();
    this.cancellationRequested.set(true);
    this.cancelling.set(true);
    this.error.set('');
    const result = await operation.read.cancel();
    if (this.operation !== operation) return;
    this.cancelling.set(false);
    if (result === 'accepted') this.cancellationAccepted.set(true);
    else if (result !== 'finished') {
      const detail = result === 'unacknowledged'
        ? 'Cancellation was not acknowledged.'
        : `Could not request cancellation: ${this.git.formatError(result.error)}.`;
      this.error.set(`${detail} The content read may still be running; retry cancellation or wait.`);
    }
  }
  reload(): void { void this.load(this.selection()); }
  requestReload(): void { this.reload(); this.reloadRequested.emit(); }
  private async load(selected: FileMediaSelection | null): Promise<void> {
    this.gitlinkRange()?.stop();
    this.stop();
    this.content.set(null); this.error.set(''); this.imageErrors.set({}); this.imageSizes.set({});
    this.cancelling.set(false); this.cancellationRequested.set(false); this.cancellationAccepted.set(false);
    if (!selected) { this.busy.set(false); return; }
    const generation = this.generation;
    const operation: MediaOperation = { read: new CancellableOperation(`media-${crypto.randomUUID()}`), dismissed: false };
    this.operation = operation;
    this.busy.set(true);
    try {
      const args = { ...selected, operationId: operation.read.id };
      const binary = isTauri();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const interrupted = new Promise<never>((_, reject) => {
        if (binary) {
          operation.interrupt = () => reject(new Error('Content load dismissed.'));
          timer = setTimeout(() => reject(new Error('Image transfer timed out.')), 15_000);
        }
      });
      const read = async () => {
        const content = await ipc.inspect_file_media({ ...args, binary });
        const frames = await Promise.all([content.before, content.after].map(async (side, index) => {
          if (!binary || operation.dismissed || side.state !== 'raster' || side.dataUrl) return null;
          const raster = side.raster;
          if (!raster || !/^image\/(?:png|jpeg|gif|webp|bmp|x-icon)$/.test(raster.mime)
            || !this.validDimensions(raster)) throw new Error('Invalid image metadata.');
          const bytes = await ipc.read_raster({ ...args, after: index === 1 });
          if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > 8 * 1024 * 1024)
            throw new Error('Incomplete image transfer.');
          return { side, blob: new Blob([bytes], { type: raster.mime }) };
        }));
        return { content, frames };
      };
      const { content, frames } = await Promise.race([read(), interrupted])
        .finally(() => clearTimeout(timer));
      if (generation !== this.generation || operation.dismissed) return;
      for (const frame of frames) {
        if (frame) this.rasterUrls.set(frame.side, URL.createObjectURL(frame.blob));
      }
      this.content.set(content);
    } catch (error: unknown) {
      if (generation === this.generation && !operation.dismissed) {
        void operation.read.cancel();
        for (const url of this.rasterUrls.values()) URL.revokeObjectURL(url);
        this.rasterUrls.clear();
        this.error.set(error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Selected content could not load.');
      }
    } finally {
      operation.read.finish();
      if (this.operation === operation) {
        const restoreFocus = operation.dismissed && document.activeElement === this.cancelControl()?.nativeElement;
        this.busy.set(false); this.operation = null; this.cancelling.set(false);
        if (operation.dismissed) {
          this.error.set('Content load dismissed.');
          if (restoreFocus) afterNextRender(() => {
            if (generation === this.generation && !this.busy() && document.activeElement === document.body) {
              this.retryControl()?.nativeElement.focus({ preventScroll: true });
            }
          }, { injector: this.injector });
        }
      }
    }
  }
  changeZoom(direction: number): void { this.zoom.set(Math.max(.25, Math.min(8, (this.zoom() ?? 1) * (direction > 0 ? 2 : .5)))); }
  typeLabel(side: FileMediaSide): string { return side.raster?.mime ?? ({ absent: 'Absent', text: 'Text', binary: 'Binary', raster: 'Image', svg: 'SVG image', invalidRaster: 'Invalid image', overLimit: 'Preview limit', symbolicLink: 'Symbolic link', submodule: 'Submodule', unmerged: 'Unmerged', unavailable: 'Unavailable', lfsPointer: 'Git LFS pointer' }[side.state]); }
  private readonly imageUrls = new WeakMap<FileMediaSide, string | null>();
  private readonly rasterUrls = new Map<FileMediaSide, string>();
  private validDimensions({ width, height }: { width: number; height: number }): boolean {
    return Number.isInteger(width) && Number.isInteger(height)
      && width > 0 && height > 0 && width <= 16384 && height <= 16384 && width * height <= 40_000_000;
  }
  safeImage(side: FileMediaSide): string | null {
    if (this.rasterUrls.has(side)) return this.rasterUrls.get(side)!;
    if (this.imageUrls.has(side)) return this.imageUrls.get(side)!;
    const url = side.dataUrl;
    const raster = side.raster;
    const safeRaster = side.state === 'raster' && raster && this.validDimensions(raster)
      && url && url.length <= 11_184_920 && /^data:image\/(?:png|jpeg|gif|webp|bmp|x-icon);base64,[A-Za-z0-9+/]*={0,2}$/.test(url)
      && url.startsWith('data:' + raster.mime + ';base64,') ? url : null;
    const safeSvg = side.state === 'svg' && url && url.length <= 5_592_434
      && /^data:image\/svg\+xml;base64,[A-Za-z0-9+/]*={0,2}$/.test(url) ? url : null;
    const safe = safeRaster ?? safeSvg;
    this.imageUrls.set(side, safe);
    return safe;
  }
  private current(side: FileMediaSide): boolean { return this.content()?.before === side || this.content()?.after === side; }
  loaded(position: string, side: FileMediaSide, event: Event): void {
    if (!this.current(side)) return;
    const image = event.target as HTMLImageElement;
    const width = image.naturalWidth, height = image.naturalHeight;
    if (!width || !height || width > 16384 || height > 16384 || width * height > 40_000_000) {
      this.imageErrors.update(errors => ({ ...errors, [position]: 'Decoded image exceeds preview dimensions or has no pixels.' }));
    } else {
      this.imageSizes.update(sizes => ({ ...sizes, [position]: { width, height } }));
    }
  }
  failed(position: string, side: FileMediaSide): void {
    if (this.current(side)) this.imageErrors.update(errors => ({ ...errors, [position]: 'Image decoding failed. Reload content to try again.' }));
  }
}
