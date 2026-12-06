import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, CSP_NONCE, ElementRef, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { foldAll, unfoldAll } from '@codemirror/language';
import { openSearchPanel } from '@codemirror/search';
import type { EditorView } from '@codemirror/view';
import type { FileMediaComparison } from '@git-khronos/contracts';
import { IconComponent } from './icon.component';
import type { FileMediaSelection } from './file-media.component';
import { fieldAt, fieldPath } from './json-preview-document';
import { createJsonEditor, foldLevelTwo, revealJson } from './json-preview-editor';
import { changedJsonFields, sideDocument, type JsonSide } from './json-preview-changes';
import { jsonPlaces, trackPlace } from './json-preview-place';

@Component({
  selector: 'gk-json-preview',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section [attr.aria-label]="label()">
      <header>
        <strong>JSON</strong>
        <div class="modes" role="group" aria-label="JSON presentation">
          <button type="button" [disabled]="document().formatted === null" [attr.aria-pressed]="!original()" (click)="original.set(false)">Formatted</button>
          <button type="button" [attr.aria-pressed]="original()" (click)="original.set(true)">Original</button>
        </div>
        <div class="actions" role="group" aria-label="JSON actions">
          <button type="button" (click)="fold()">Fold all</button>
          @if (document().root) { <button type="button" title="Keep the first two levels open" (click)="foldLevel()">Fold to level 2</button> }
          <button type="button" (click)="unfold()">Unfold all</button>
          <button type="button" aria-label="Find in JSON" title="Find in JSON" (click)="find()"><gk-icon name="search" [size]="14" /></button>
          <button type="button" aria-label="Copy original JSON source" title="Copy original JSON source" (click)="copyOriginal()"><gk-icon name="copy" [size]="14" /></button>
        </div>
      </header>
      @if (document().notice; as notice) { <p>{{ notice }}
        @if (document().error; as error) { <button type="button" (click)="goError()">Go to line {{ error.line }}, column {{ error.column }}</button> }
      </p> }
      @if (document().root) {
        <div class="review">
          @if (!reviewEnabled()) { <button type="button" (click)="reviewEnabled.set(true)">Compare JSON fields</button> }
          @else if (review(); as result) {
            @if (result.changes.length) {
              <button type="button" (click)="navigate(-1)" aria-label="Previous JSON change">Previous</button>
              <button type="button" (click)="navigate(1)" aria-label="Next JSON change">Next</button>
              <span role="status">{{ changeLabel() }}</span>
            } @else if (!result.notice) { <span>No field changes</span> }
            @if (result.notice) { <span>{{ result.notice }}</span> }
          }
        </div>
      }
      <div #host class="code" (keydown)="editorKey($event)"></div>
      @if (path(); as path) {
        <div class="path"><span aria-label="JSON path">{{ path.label }}</span>
          <button type="button" [disabled]="path.pointer === null" (click)="copyPointer()"
            [title]="path.pointer === null ? 'Duplicate key: this path has no unique pointer' : 'Copy JSON Pointer'">Copy pointer</button>
          @if (path.pointer === null) { <small>Duplicate key</small> }
        </div>
      }
      <footer><span>Read-only</span><span>{{ lines() }} {{ lines() === 1 ? 'line' : 'lines' }}</span><span role="status">{{ copyStatus() }}</span></footer>
    </section>
  `,
  styles: `
    :host,section,.code{display:block;min-width:0}section{border:1px solid var(--inspector-divider);border-radius:4px;overflow:hidden}
    header,footer,.modes,.actions{display:flex;align-items:center}header,footer{background:var(--panel);padding:4px 8px;gap:8px;flex-wrap:wrap}
    header{border-bottom:1px solid var(--divider)}strong{font:600 var(--font-size-caption) var(--font-mono);color:var(--teal)}
    .modes{border:1px solid var(--divider);border-radius:3px}.actions{margin-inline-start:auto;gap:2px;flex-wrap:wrap}
    button{display:inline-flex;align-items:center;justify-content:center;min-height:26px;min-width:26px;padding:2px 6px;border:0;background:transparent;color:var(--inspector-text);font:inherit;font-size:12px;cursor:pointer}
    button[aria-pressed=true]{background:var(--surface-raised);color:var(--text);box-shadow:inset 0 -2px var(--accent)}button:hover:not(:disabled){background:var(--row-hover)}
    button:disabled{opacity:.5;cursor:default}button:focus-visible{outline:2px solid var(--focus-ring);outline-offset:-2px}
    p{margin:0;padding:6px 8px;font-size:12px;background:var(--inspector-row)}footer{border-top:1px solid var(--divider);font-size:12px;color:var(--graph-row-muted)}
    footer span:last-child{margin-inline-start:auto}
    .path,.review{display:flex;align-items:center;flex-wrap:wrap;gap:4px;padding:3px 8px;background:var(--panel);font-size:12px;color:var(--inspector-text);overflow-wrap:anywhere}
    .review{border-bottom:1px solid var(--divider)}.path{border-top:1px solid var(--divider)}.path span{font-family:var(--font-mono)}.path button{margin-inline-start:auto}
  `,
})
export class JsonPreviewComponent {
  readonly comparison = input.required<FileMediaComparison>();
  readonly selection = input.required<FileMediaSelection>();
  readonly side = input.required<JsonSide>();
  readonly label = input.required<string>();
  private readonly media = computed(() => this.comparison()[this.side()]);
  private readonly places = computed(() => jsonPlaces(this.selection(), this.media(), this.side()));
  protected readonly document = computed(() => sideDocument(this.media()));
  protected readonly original = linkedSignal(() => this.document().formatted === null || this.places().mode === 'original');
  protected readonly reviewEnabled = linkedSignal(() => {
    const data = this.comparison();
    return (data.before.jsonText?.length ?? 0) + (data.after.jsonText?.length ?? 0) <= 512 * 1024;
  });
  protected readonly review = computed(() => this.reviewEnabled() ? changedJsonFields(this.comparison()) : null);
  private readonly index = linkedSignal(() => { this.review(); return -1; });
  private readonly cursor = signal(0);
  protected readonly path = computed(() => {
    const root = this.document().root;
    return root ? fieldPath(fieldAt(root, this.cursor(), this.original() ? 'original' : 'formatted')) : null;
  });
  protected readonly changeLabel = computed(() => {
    const changes = this.review()?.changes ?? [], i = this.index(), change = changes[i];
    if (!change) return `${changes.length} field ${changes.length === 1 ? 'change' : 'changes'}`;
    return `${i + 1} of ${changes.length} · ${change.kind}: ${fieldPath(change.field).label}${change.detail ? ' · ' + change.detail : ''}`;
  });
  protected readonly lines = signal(0);
  protected readonly copyStatus = signal('');
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private readonly nonce = inject(CSP_NONCE, { optional: true });
  private editor?: EditorView;
  private copyGeneration = 0;

  constructor() {
    afterRenderEffect(cleanup => {
      const mode = this.original() ? 'original' : 'formatted', places = this.places();
      const editor = createJsonEditor(this.host().nativeElement, this.document(), mode, this.label(), this.nonce,
        places[mode], this.review()?.changes ?? [], this.side(), pos => this.cursor.set(pos));
      const capture = trackPlace(editor, places[mode]);
      this.editor = editor;
      places.mode = mode;
      this.lines.set(editor.state.doc.lines);
      this.copyStatus.set('');
      cleanup(() => { ++this.copyGeneration; places[mode] = capture(); editor.destroy(); this.editor = undefined; });
    });
  }
  protected fold(): void { if (this.editor) foldAll(this.editor); }
  protected foldLevel(): void {
    const root = this.document().root;
    if (this.editor && root) foldLevelTwo(this.editor, root, this.original() ? 'original' : 'formatted');
  }
  protected unfold(): void { if (this.editor) unfoldAll(this.editor); }
  protected find(): void { if (this.editor) openSearchPanel(this.editor); }
  protected editorKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || (event.key !== 'Tab' && event.key !== 'Escape')) event.stopPropagation();
  }
  protected navigate(direction: number): void {
    const changes = this.review()?.changes;
    if (!this.editor || !changes?.length) return;
    const i = this.index(), next = (i < 0 ? direction > 0 ? 0 : changes.length - 1 : (i + direction + changes.length) % changes.length);
    this.index.set(next);
    const field = changes[next][this.side()];
    if (field) revealJson(this.editor, field[this.original() ? 'original' : 'formatted'].from);
  }
  protected goError(): void {
    const error = this.document().error;
    if (error && this.editor) revealJson(this.editor, error.from, error.to);
  }
  protected copyPointer(): void {
    const value = this.path()?.pointer;
    if (value != null) void this.copy(value, 'JSON Pointer copied.');
  }
  protected copyOriginal(): void { void this.copy(this.media().jsonText!, 'Original source copied.'); }
  private async copy(text: string, success: string): Promise<void> {
    const request = ++this.copyGeneration;
    this.copyStatus.set('');
    let message = success;
    try { await navigator.clipboard.writeText(text); }
    catch { message = 'Clipboard unavailable.'; }
    if (request === this.copyGeneration) this.copyStatus.set(message);
  }
}
