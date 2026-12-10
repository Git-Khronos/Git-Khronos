import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ipc } from '@git-khronos/contracts';
import { open, save } from '@tauri-apps/plugin-dialog';
import type { PatchReview, PatchTarget } from '@git-khronos/contracts';
import { GitKhronosService, type ActivityReporter } from './git-khronos.service';
import { GitHelpComponent } from './git-help.component';
import { BundleExchangePanelComponent } from './bundle-exchange-panel.component';
import { MailPatchPanelComponent } from './mail-patch-panel.component';
import { SubtreeSplitPanelComponent } from './subtree-split-panel.component';

interface PanelOwner {
  repositoryId: string;
  visit: string;
  generation: number;
}

type CheckedPatch = PatchReview & { owner: PanelOwner };

@Component({
  selector: 'gk-patch-exchange-panel',
  imports: [FormsModule, GitHelpComponent, BundleExchangePanelComponent, MailPatchPanelComponent, SubtreeSplitPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details #panel class="form-disclosure">
      <summary>Patch exchange</summary>
      <p>Exchange complete tracked diffs, including binary changes. No commits, authors, signatures or
        references are imported. LFS diffs exchange pointers, not the LFS object cache. Mail patches
        and bundles use different Git workflows.</p>
      @if (error()) { <p role="alert" tabindex="-1">{{ error() }}</p> }
      @if (notice()) { <p role="status">{{ notice() }}</p> }
      <fieldset [disabled]="disabled() || pending()">
        <legend>Export tracked changes</legend>
        <label for="patch-export-scope">Diff source</label>
        <select id="patch-export-scope" [ngModel]="staged()" (ngModelChange)="setExportScope($event)">
          <option [ngValue]="false">Unstaged: working files compared with index</option>
          <option [ngValue]="true">Staged: index compared with HEAD</option>
        </select>
        <label><input type="checkbox" [ngModel]="allFiles()" (ngModelChange)="allFiles.set($event)" />All tracked changes in this scope</label>
        @if (!allFiles()) {
          <div class="actions" role="group" aria-label="Patch selection controls">
            <button type="button" [attr.aria-disabled]="!canSelectListed()"
              (click)="selectListedPaths()">Select listed files</button>
            <button type="button" [attr.aria-disabled]="!selected().length" (click)="clearSelection()">Clear selection</button>
            <small aria-live="polite">{{ selected().length - stalePaths().length }} of {{ exportFiles().length }} listed files selected</small>
          </div>
          <div class="paths" aria-label="Patch export file selection">
            @for (file of exportFiles(); track file.path) {
              <label><input type="checkbox" [checked]="selected().includes(file.path)" (change)="toggle(file.path)" />{{ file.path }}</label>
            }
            @if (!exportFiles().length) { <p>No selectable tracked changes. Renames and copies require all tracked changes.</p> }
          </div>
          @if (stalePaths().length) {
            <div class="unavailable-paths">
              <p>These paths no longer match the selected diff scope:</p>
              <ul aria-label="Unavailable selected paths">@for (path of stalePaths(); track path) { <li>{{ path }}</li> }</ul>
              <button type="button" (click)="removeUnavailablePaths()">Remove unavailable paths</button>
            </div>
          }
        }
        <p>Untracked files are excluded; stage new files first. Renames are exported as deletion/addition.
          Choose a new filename outside the repository; existing files are never overwritten.</p>
        @if (exportIssue(); as issue) { <p class="export-scope-notice">{{ issue }}</p> }
        <button type="button" [disabled]="!!exportIssue()" (click)="exportPatch()">Save diff patch…</button>
      </fieldset>
      <fieldset [disabled]="disabled() || pending()">
        <legend>Import a diff patch</legend>
        <label for="patch-import-target">Apply to</label>
        <select id="patch-import-target" [ngModel]="target()" (ngModelChange)="setTarget($event)">
          <option value="worktree">Working files only; leave index unchanged</option>
          <option value="index">Index only; leave working files unchanged</option>
          <option value="both">Index and working files</option>
        </select>
        <p>Requires a fully clean repository, including untracked files, with no active operation or
          hidden/sparse entries. Git checks the complete patch before showing a review. No three-way
          fallback, partial hunks, whitespace fixing or unsafe-path override is used.</p>
        <button type="button" (click)="reviewPatch()">Choose and check patch…</button>
      </fieldset>
      @for (checked of visibleReviews(); track checked) {
        <section #reviewRegion role="region" aria-label="Patch import review" tabindex="-1">
          <strong>Review before applying</strong>
          <p>File: {{ checked.request.file }}<br />{{ checked.request.patch.length }} bytes;
            base {{ checked.request.headOid }}. Target: {{ targetLabel(checked.request.target) }}.</p>
          <ul aria-label="Complete patch paths">
            @for (file of checked.files; track file.path) {
              <li>{{ file.path }}: {{ file.added === null ? 'Binary change' : '+' + file.added + ' / -' + file.deleted }}</li>
            }
          </ul>
          @if (checked.summary) { <pre aria-label="Patch creations deletions and modes">{{ checked.summary }}</pre> }
          <p>Index-only import can make working files appear to reverse the staged patch. Inspect both
            views before staging anything. Review validity is checked again against the exact file,
            HEAD, branch and index. No commit or reference will move. Keep the source patch for recovery.</p>
          <div class="actions">
            <button type="button" [disabled]="disabled() || pending()" (click)="cancelReview(checked)">Cancel patch review</button>
            <button type="button" [disabled]="disabled() || pending()" (click)="apply(checked)">Apply reviewed patch</button>
          </div>
        </section>
      }
      <p>Limits: complete 4 MiB patch and 2000 distinct paths. Symlinks, submodules, extended rename/copy
        records and non-UTF-8 paths require local Git. Ordinary file additions, deletions, executable
        modes and binary data are supported.</p>
      <gk-git-help topic="patch" label="Learn about diff patches and apply…" [disabled]="pending() || disabled()" />
    </details>
    <gk-mail-patch-panel [repositoryId]="repositoryId()" [disabled]="disabled() || pending()" />
    <gk-bundle-exchange-panel [repositoryId]="repositoryId()" [disabled]="disabled() || pending()" />
    <gk-subtree-split-panel [repositoryId]="repositoryId()" [disabled]="disabled() || pending()" />
  `,
  styles: [`
    :host { display: block; margin-top: 16px; }
    p, label, li { font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
    fieldset, section { min-width: 0; margin: 12px 0; padding: 10px; border: 1px solid var(--inspector-divider); }
    label { display: block; margin: 8px 0; } label:has(input) { display: flex; align-items: center; gap: 8px; min-height: 28px; }
    select { box-sizing: border-box; width: 100%; min-height: 32px; color: var(--text); background: var(--inspector-row); }
    .paths, ul { max-height: 200px; overflow: auto; } ul { padding-left: 20px; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; }
    button { min-height: 28px; padding: 6px 8px; color: var(--text); background: var(--inspector-row); cursor: pointer; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .actions small { align-self: center; color: var(--muted); }
    .export-scope-notice, .unavailable-paths { color: var(--muted); }
    button[aria-disabled='true'] { opacity: .5; cursor: default; }
    button:disabled, fieldset:disabled { opacity: .5; cursor: default; }
    button:focus-visible, input:focus-visible, select:focus-visible, summary:focus-visible, section:focus-visible {
      outline: 2px solid var(--accent); outline-offset: 2px;
    }
    [role=alert] { color: var(--danger); }
  `],
})
export class PatchExchangePanelComponent {
  readonly git = inject(GitKhronosService);
  readonly repositoryId = input.required<string>();
  readonly disabled = input(false);
  readonly pending = signal(false);
  readonly staged = signal(false);
  readonly allFiles = signal(true);
  readonly selected = signal<string[]>([]);
  readonly exportFiles = computed(() => this.filesInScope(this.staged()).filter(file => this.isSelectable(file)));
  private readonly exportPaths = computed(() => new Set(this.exportFiles().map(file => file.path)));
  readonly stalePaths = computed(() => this.selected().filter(path => !this.exportPaths().has(path)));
  readonly canSelectListed = computed(() => !!this.exportPaths().size
    && (!!this.stalePaths().length || this.selected().length !== this.exportPaths().size));
  readonly exportIssue = computed(() => this.scopeIssue(this.staged(), this.allFiles(), this.selected()));
  readonly target = signal<PatchTarget>('worktree');
  private readonly review = signal<CheckedPatch | null>(null);
  readonly visibleReviews = computed(() => {
    const checked = this.review();
    return checked && this.current(checked.owner) ? [checked] : [];
  });
  readonly error = signal('');
  readonly notice = signal('');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly reviewRegion = viewChild<ElementRef<HTMLElement>>('reviewRegion');
  private generation = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.generation++);
    effect(() => {
      this.repositoryId();
      this.git.activeRepositoryReadScope();
      this.generation++;
      this.review.set(null);
      this.selected.set([]);
      this.error.set('');
      this.notice.set('');
    });
  }

  private filesInScope(staged: boolean) {
    if (this.repositoryId() !== this.git.activeRepositoryId()) return [];
    return (this.git.repository()?.status.entries ?? []).filter(file =>
      !file.conflicted && !['?', '!'].includes(file.indexStatus)
      && (staged ? file.indexStatus !== ' ' : file.worktreeStatus !== ' '));
  }

  private isSelectable(file: { indexStatus: string; worktreeStatus: string }): boolean {
    return !['R', 'C'].includes(file.indexStatus) && !['R', 'C'].includes(file.worktreeStatus);
  }

  private scopeIssue(staged: boolean, allFiles: boolean, paths: readonly string[]): string {
    const status = this.repositoryId() === this.git.activeRepositoryId() ? this.git.repository()?.status : null;
    if (!status) return 'Select a repository to export tracked changes.';
    if (status.conflicted) return 'Resolve conflicts before exporting a diff patch.';
    if (status.entriesTruncated) return 'Export needs a complete status. The current file list is truncated.';
    const files = this.filesInScope(staged);
    if (allFiles) return files.length ? '' : 'There are no tracked changes in this diff scope.';
    if (!paths.length) return 'Select at least one tracked path to export.';
    const selectable = new Set(files.filter(file => this.isSelectable(file)).map(file => file.path));
    return paths.some(path => !selectable.has(path)) ? 'Review the unavailable selected paths before exporting.' : '';
  }

  setExportScope(staged: boolean): void { this.staged.set(staged); this.selected.set([]); }
  setTarget(target: PatchTarget): void {
    this.generation++;
    this.target.set(target);
    this.review.set(null);
  }
  toggle(path: string): void {
    if (this.disabled() || this.pending() || !this.exportPaths().has(path)) return;
    this.selected.update(paths => paths.includes(path) ? paths.filter(file => file !== path) : [...paths, path]);
  }
  selectListedPaths(): void {
    if (!this.disabled() && !this.pending() && this.canSelectListed()) this.selected.set([...this.exportPaths()]);
  }
  clearSelection(): void {
    if (!this.disabled() && !this.pending() && this.selected().length) this.selected.set([]);
  }
  removeUnavailablePaths(): void {
    if (!this.disabled() && !this.pending()) this.selected.update(paths => paths.filter(path => this.exportPaths().has(path)));
  }
  targetLabel(target: PatchTarget): string {
    return target === 'worktree' ? 'working files only' : target === 'index' ? 'index only' : 'index and working files';
  }
  cancelReview(checked: CheckedPatch): void {
    if (this.review() !== checked || !this.current(checked.owner)) return;
    this.review.set(null);
    this.panel()?.nativeElement.querySelector<HTMLSelectElement>('#patch-import-target')?.focus();
  }

  private current({ repositoryId, visit, generation }: PanelOwner): boolean {
    return repositoryId === this.repositoryId() && repositoryId === this.git.activeRepositoryId()
      && visit === this.git.activeRepositoryReadScope() && generation === this.generation;
  }

  private async run(label: string, action: (owner: PanelOwner, report: ActivityReporter) => Promise<void>): Promise<void> {
    if (this.disabled() || this.pending() || !this.git.requireRecoveryRepository(this.repositoryId())) return;
    const repositoryId = this.repositoryId();
    const owner = { repositoryId, generation: this.generation, visit: this.git.activeRepositoryReadScope() };
    this.pending.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const result = await this.git.run(label, report => action(owner, report), repositoryId, null, true, true,
        { announceFailure: () => this.current(owner) });
      if (result !== 'success' && this.current(owner)) {
        this.error.set(this.git.error() ?? 'Patch exchange did not complete. Review the repository before retrying.');
        setTimeout(() => { if (this.current(owner)) this.panel()?.nativeElement.querySelector<HTMLElement>('[role=alert]')?.focus(); });
      }
    } finally { this.pending.set(false); }
  }

  async exportPatch(): Promise<void> {
    const staged = this.staged();
    const allFiles = this.allFiles();
    const paths = allFiles ? [] : [...this.selected()];
    if (this.scopeIssue(staged, allFiles, paths)) return;
    await this.run('Exporting complete diff patch…', async (owner, report) => {
      const destination = await save({ title: 'Save a new diff patch outside the repository',
        filters: [{ name: 'Diff patch', extensions: ['patch', 'diff'] }] });
      const stillOwnsDestination = this.current(owner);
      // A null result authorizes nothing, even if Escape also closed Preferences.
      if (!destination) {
        if (stillOwnsDestination) this.notice.set('Export cancelled. No file was written.');
        report('Patch export cancelled');
        return;
      }
      if (!stillOwnsDestination) {
        throw new Error('Repository changed while choosing the patch destination. No export started.');
      }
      const issue = this.scopeIssue(staged, allFiles, paths);
      if (issue) throw new Error(`${issue} No patch was exported.`);
      const bytes = await ipc.export_diff_patch({ repoId: owner.repositoryId, staged, paths, destination });
      report('Complete diff patch exported');
      if (this.current(owner)) this.notice.set(`Saved ${bytes} bytes to ${destination}. Repository files and references unchanged.`);
    });
  }

  async reviewPatch(): Promise<void> {
    if (this.disabled() || this.pending()) return;
    const target = this.target();
    this.review.set(null);
    await this.run('Checking complete diff patch…', async (owner, report) => {
      if (!this.current(owner)) return;
      const file = await open({ title: 'Choose a diff patch to check', directory: false, multiple: false,
        filters: [{ name: 'Diff patch', extensions: ['patch', 'diff'] }] });
      if (!file) {
        if (this.current(owner)) this.notice.set('Import selection cancelled. No changes made.');
        report('Patch selection cancelled');
        return;
      }
      if (!this.current(owner)) throw new Error('Repository changed while choosing the patch file. No review started.');
      if (typeof file !== 'string') throw new Error('The file chooser returned multiple paths. Choose one patch; no review started.');
      const review = await ipc.review_diff_patch({ repoId: owner.repositoryId, file, target });
      report('Patch checked; no changes applied');
      if (this.current(owner)) {
        const checked = { ...review, owner };
        this.review.set(checked);
        setTimeout(() => { if (this.review() === checked && this.current(owner)) this.reviewRegion()?.nativeElement.focus(); });
      }
    });
  }

  async apply(checked: CheckedPatch): Promise<void> {
    const { owner, request } = checked;
    if (this.review() !== checked || !this.current(owner) || this.disabled() || this.pending()) return;
    this.pending.set(true);
    this.error.set('');
    this.review.set(null);
    try {
      const success = await this.git.importDiffPatch(owner.repositoryId, request, () => this.current(owner));
      if (!this.current(owner)) return;
      if (success) this.notice.set(`Patch applied to ${this.targetLabel(request.target)}. Inspect the changes before committing.`);
      else {
        this.error.set(this.git.error() ?? 'Patch import failed. Inspect changes and prepare a fresh review; do not repeat blindly.');
        setTimeout(() => { if (this.current(owner)) this.panel()?.nativeElement.querySelector<HTMLElement>('[role=alert]')?.focus(); });
      }
    } finally { this.pending.set(false); }
  }
}
