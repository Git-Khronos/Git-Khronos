import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { ipc } from '@git-khronos/contracts';
import { CancellableOperation } from './cancellable-operation';
import { GitKhronosService, WORKSPACES_KEY, type RepositoryWorkspace } from './git-khronos.service';
import {
  MAX_LAYOUT_REPOSITORIES, MAX_LAYOUT_TEXT, readPortableWorkspaceLayout, reviewPortableWorkspaceMapping,
  type PortableWorkspaceLayout, type PortableWorkspaceMapping, writePortableWorkspaceLayout,
} from './workspace-layout';

interface ExportRow { id: string; path: string; label: string; included: boolean; }
interface Review { name: string; mapping: PortableWorkspaceMapping; layout: PortableWorkspaceLayout; }
interface Binding { scope: string; source?: RepositoryWorkspace; }

@Component({
  selector: 'gk-workspace-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="actions">
      <button type="button" [disabled]="disabled() || !git.activeWorkspace().repositoryPaths.length" (click)="startExport()">Export workspace layout…</button>
      <button type="button" [disabled]="disabled()" (click)="startImport()">Import workspace layout…</button>
    </div>
    @if (phase() !== 'closed') {
      <section aria-label="Portable workspace layout" [attr.aria-busy]="pending()">
        @if (phase() === 'export') {
          <h3>Export workspace layout</h3>
          <p>Choose tabs and review the exact document. Only the labels, tab order and optional preferred tab are shared. Local paths and remote URLs are not copied.</p>
          <ol>@for (row of rows(); track row.id) {
            <li>
              <label><input type="checkbox" [checked]="row.included" [disabled]="pending()" (change)="editRow(row.id, { included: $any($event.target).checked })" /> Include <code>{{ row.path }}</code></label>
              <label>Portable label <input [value]="row.label" [disabled]="!row.included || pending()" maxlength="60" (input)="editRow(row.id, { label: $any($event.target).value })" /></label>
            </li>
          }</ol>
          <label>Preferred tab <select [value]="preferred()" [disabled]="pending()" (change)="preferred.set($any($event.target).value)">
            <option value="">No preference</option>
            @for (row of selectedRows(); track row.id) { <option [value]="row.id">{{ row.label }}</option> }
          </select></label>
          @if (exportText(); as text) {
            <label>Workspace layout preview<textarea readonly rows="8" [value]="text"></textarea></label>
            <button type="button" [disabled]="pending() || disabled()" (click)="copyLayout()">Copy workspace layout</button>
          } @else { <p>Select 1–{{ limit }} tabs and enter short labels without paths or URLs.</p> }
        } @else if (phase() === 'paste') {
          <h3>Import workspace layout</h3>
          <p>Paste a Git Khronos workspace layout. You will choose local folders before saving. Import never opens or clones a repository.</p>
          <label>Workspace layout JSON<textarea rows="8" [attr.maxlength]="textLimit" [value]="sourceText()"
            (input)="sourceText.set($any($event.target).value); error.set('')"></textarea></label>
          <button type="button" [disabled]="!sourceText().trim() || disabled()" (click)="readLayout()">Preview layout</button>
        } @else if (phase() === 'map') {
          <h3>Map local folders</h3>
          <label>New workspace name <input [value]="name()" maxlength="100" [disabled]="pending()" (input)="name.set($any($event.target).value); error.set('')" /></label>
          <ol aria-label="Repository mappings">
            @for (row of layout()?.repositories ?? []; track row.id) {
              <li [attr.aria-label]="row.label + ' (' + row.id + ')'">
                <strong>{{ row.label }}</strong> · {{ row.id }} @if (layout()?.activeId === row.id) { · Preferred tab }
                @if (destinations().get(row.id); as path) { <p><code>{{ path }}</code></p> }
                @else if (destinations().get(row.id) === null) { <p>Omitted by you.</p> }
                @else { <p>No local folder chosen.</p> }
                <button type="button" [disabled]="pending() || disabled() || git.browserPreview()" (click)="choose(row.id)">Choose local folder…</button>
                <button type="button" [disabled]="pending() || disabled() || destinations().get(row.id) === null" (click)="omit(row.id)">Omit</button>
              </li>
            }
          </ol>
          <div class="actions">
            <button type="button" [disabled]="pending() || disabled()" (click)="reviewMapping()">Review mapped workspace</button>
            <button type="button" [disabled]="pending()" (click)="phase.set('paste'); error.set('')">Back to layout</button>
          </div>
        } @else if (review(); as plan) {
          <h3>Review new workspace</h3>
          <p>Save {{ plan.name }} without changing your active workspace or opening, cloning or fetching repositories.</p>
          <ol aria-label="Reviewed local folders">@for (path of plan.mapping.repositoryPaths; track path) {
            <li><code>{{ path }}</code>@if (path === plan.mapping.activeRepositoryPath) { · Preferred tab }</li>
          }</ol>
          @if (plan.mapping.omittedIds.length) {
            <p>Omitted: {{ omittedLabels(plan) }}</p>
          }
          <button type="button" [disabled]="pending() || disabled()" (click)="save()">Save inactive workspace</button>
          <button type="button" [disabled]="pending()" (click)="phase.set('map'); review.set(null); error.set('')">Back to mappings</button>
        }
        @if (pending()) { <p role="status">Waiting for the local operation…</p> }
        @if (error()) { <p role="alert">{{ error() }}</p> }
        <button type="button" (click)="reset()">Close workspace layout</button>
      </section>
    }
    @if (notice()) { <p role="status">{{ notice() }}</p> }
  `,
  styles: `
    :host, label, strong { display: block; }
    section { border: 1px solid var(--inspector-divider); border-radius: 5px; padding: 14px; margin: 8px 0; }
    h3 { font-size: 14px; margin: 0 0 8px; }
    p, label, li, code { font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
    li + li { margin-top: 8px; } li p { margin: 3px 0; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
    input, select, textarea, button { color: var(--text); background: var(--inspector-row); border: 1px solid var(--inspector-divider); box-sizing: border-box; min-height: 32px; padding: 6px 10px; }
    input[type=checkbox] { vertical-align: middle; } textarea { display: block; width: 100%; margin: 4px 0 8px; resize: vertical; }
    input, select { max-width: 100%; }
    button:not([disabled]) { cursor: pointer; } button:disabled { opacity: .5; }
    button + button { margin-inline-start: 4px; }
    [role=alert] { color: var(--danger); } :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  `,
})
export class WorkspaceLayoutComponent implements OnDestroy {
  protected readonly git = inject(GitKhronosService);
  readonly disabled = input(false);
  protected readonly limit = MAX_LAYOUT_REPOSITORIES;
  protected readonly textLimit = MAX_LAYOUT_TEXT;
  protected readonly phase = signal<'closed' | 'export' | 'paste' | 'map' | 'review'>('closed');
  protected readonly rows = signal<ExportRow[]>([]);
  protected readonly selectedRows = computed(() => this.rows().filter(row => row.included));
  protected readonly preferred = signal('');
  protected readonly exportText = computed(() => {
    const rows = this.selectedRows();
    return writePortableWorkspaceLayout({
      repositories: rows.map(({ id, label }) => ({ id, label })),
      activeId: rows.some(row => row.id === this.preferred()) ? this.preferred() : null,
    });
  });
  protected readonly layout = signal<PortableWorkspaceLayout | null>(null);
  protected readonly sourceText = signal('');
  protected readonly destinations = signal(new Map<string, string | null>());
  protected readonly name = signal('');
  protected readonly review = signal<Review | null>(null);
  protected readonly pending = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  private readonly binding = signal<Binding | null>(null);
  private read: CancellableOperation | null = null;

  constructor() {
    effect(() => {
      const owner = this.binding();
      if (owner && !this.owns(owner)) this.reset();
    });
  }

  private owns(owner: Binding): boolean {
    return this.binding() === owner && owner.scope === this.git.activeRepositoryReadScope()
      && (!owner.source || this.git.activeWorkspace() === owner.source);
  }

  protected reset(): void {
    this.binding.set(null);
    const read = this.read;
    this.read = null;
    if (read) void read.cancel();
    this.pending.set(false); this.error.set(''); this.notice.set('');
    this.phase.set('closed'); this.review.set(null); this.layout.set(null);
    this.rows.set([]); this.sourceText.set(''); this.name.set('');
    this.preferred.set(''); this.destinations.set(new Map());
  }

  ngOnDestroy(): void { this.reset(); }

  protected startExport(): void {
    if (this.pending() || this.disabled()) return;
    this.reset();
    const source = this.git.activeWorkspace();
    this.binding.set({ scope: this.git.activeRepositoryReadScope(), source });
    this.rows.set(source.repositoryPaths.map((path, index) => ({
      id: `repo-${index + 1}`, path, label: `Repository ${index + 1}`, included: false,
    })));
    this.phase.set('export');
  }

  protected editRow(id: string, patch: Partial<Pick<ExportRow, 'included' | 'label'>>): void {
    if (this.pending() || this.phase() !== 'export') return;
    this.rows.update(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));
    if (patch.included === false && this.preferred() === id) this.preferred.set('');
    this.notice.set('');
  }

  protected async copyLayout(): Promise<void> {
    const owner = this.binding(), text = this.exportText();
    if (!text || !owner || !this.owns(owner) || this.phase() !== 'export' || this.pending() || this.disabled()) return;
    this.pending.set(true); this.error.set(''); this.notice.set('');
    try {
      await navigator.clipboard.writeText(text);
      if (this.owns(owner)) this.notice.set('Workspace layout copied.');
    } catch {
      if (this.owns(owner)) this.error.set('Could not copy automatically. Copy the workspace layout preview manually.');
    } finally {
      if (this.owns(owner)) this.pending.set(false);
    }
  }

  protected startImport(): void {
    if (this.pending() || this.disabled()) return;
    this.reset();
    this.binding.set({ scope: this.git.activeRepositoryReadScope() });
    this.phase.set('paste');
  }

  protected readLayout(): void {
    const owner = this.binding();
    if (!owner || !this.owns(owner) || this.phase() !== 'paste' || this.disabled()) return;
    const parsed = readPortableWorkspaceLayout(this.sourceText());
    if (!parsed.layout) { this.error.set(parsed.error); return; }
    this.destinations.set(new Map()); this.layout.set(parsed.layout);
    this.review.set(null); this.error.set(''); this.phase.set('map');
  }

  private async resolve(path: string): Promise<string> {
    const read = new CancellableOperation(crypto.randomUUID());
    this.read = read;
    try {
      return await ipc.resolve_workspace_layout_path({ path, operationId: read.id });
    } finally {
      read.finish();
      if (this.read === read) this.read = null;
    }
  }

  protected async choose(id: string): Promise<void> {
    const owner = this.binding();
    if (!owner || !this.owns(owner) || this.phase() !== 'map' || this.pending() || this.disabled()) return;
    const entry = this.layout()?.repositories.find(row => row.id === id);
    if (!entry) return;
    this.pending.set(true); this.error.set('');
    try {
      const selected = await this.git.chooseDirectory('Choose local checkout for ' + entry.label, () => this.owns(owner));
      if (!selected || !this.owns(owner)) return;
      const path = await this.resolve(selected);
      if (!this.owns(owner)) return;
      if ([...this.destinations()].some(([other, target]) => other !== id && target === path)) {
        this.error.set('That checkout is already assigned, including through an alternate path. Choose another or omit this entry.');
        return;
      }
      this.destinations.update(paths => new Map(paths).set(id, path));
    } catch (error) {
      if (this.owns(owner)) this.error.set(this.git.formatError(error));
    } finally {
      if (this.owns(owner)) this.pending.set(false);
    }
  }

  protected omit(id: string): void {
    if (this.phase() !== 'map' || this.pending() || this.disabled()) return;
    this.destinations.update(paths => new Map(paths).set(id, null));
    this.error.set('');
  }

  protected reviewMapping(): void {
    const owner = this.binding(), layout = this.layout(), name = this.name().trim();
    if (!owner || !this.owns(owner) || !layout || this.phase() !== 'map' || this.pending() || this.disabled()) return;
    if (!name || name.length > 100) { this.error.set('Choose a workspace name of up to 100 characters.'); return; }
    const result = reviewPortableWorkspaceMapping(layout, this.destinations());
    if (!result.mapping) { this.error.set(result.error); return; }
    this.review.set({ name, layout, mapping: result.mapping });
    this.error.set(''); this.phase.set('review');
  }

  protected omittedLabels(plan: Review): string {
    return plan.layout.repositories.filter(row => plan.mapping.omittedIds.includes(row.id)).map(row => row.label).join(', ');
  }

  private persistInactive(owner: Binding, review: Review): string | null {
    if (!this.owns(owner) || this.disabled() || this.git.busy()) return 'The workspace visit changed. Review the layout again.';
    const current = this.git.workspaces();
    if (current.some(workspace => workspace.name.toLocaleLowerCase() === review.name.toLocaleLowerCase())) {
      return 'A workspace already has that name. Choose a different name.';
    }
    const next = [...current, {
      id: crypto.randomUUID(),
      name: review.name,
      repositoryPaths: [...review.mapping.repositoryPaths],
      activeRepositoryPath: review.mapping.activeRepositoryPath,
    }];
    try {
      localStorage.setItem(WORKSPACES_KEY, JSON.stringify(next));
    } catch {
      return 'The layout could not be saved to local storage. No workspace was created.';
    }
    // Never call the ordinary create-and-switch flow, which opens saved tabs.
    this.git.workspaces.set(next);
    return null;
  }

  protected async save(): Promise<void> {
    const owner = this.binding(), review = this.review();
    if (!owner || !this.owns(owner) || !review || this.phase() !== 'review' || this.pending() || this.disabled()) return;
    this.pending.set(true); this.error.set('');
    try {
      for (const path of review.mapping.repositoryPaths) {
        const current = await this.resolve(path);
        if (!this.owns(owner) || this.review() !== review) return;
        if (current !== path) {
          this.error.set('A mapped checkout changed. Choose its local folder again.');
          return;
        }
      }
      const error = this.persistInactive(owner, review);
      if (error) { this.error.set(error); return; }
      this.reset();
      this.notice.set('Workspace saved without opening or cloning repositories.');
    } catch (error) {
      if (this.owns(owner)) this.error.set(this.git.formatError(error));
    } finally {
      if (this.owns(owner)) this.pending.set(false);
    }
  }
}
