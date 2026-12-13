import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { ipc, type HistoricalFileParent, type HistoricalFileEntry } from '@git-khronos/contracts';
import { CancellableOperation } from './cancellable-operation';
import type { FileContentDialogRequest } from './file-content-dialog.component';
import { GitKhronosService } from './git-khronos.service';
import { HistorySearchService } from './history-search.service';

export interface HistoricalVersionOpen {
  viewerRevision: string;
  viewerPath: string;
  request: FileContentDialogRequest;
}

interface ParentLookup {
  owner: object;
  repoId: string;
  scope: string;
  oid: string;
  path: string;
  read: CancellableOperation;
}

@Component({
  selector: 'gk-file-history',
  imports: [DatePipe, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="file-insight-panel history-insight" aria-label="File history" [attr.aria-busy]="!owned() || history.fileBusy()">
      <header><div><strong>File History</strong><small>{{ path() }} · renamed paths followed</small></div>
        <b>{{ owned() ? history.files().length : 0 }} {{ owned() && history.files().length === 1 ? 'commit' : 'commits' }}{{ owned() && history.fileComplete() ? ' · complete' : ' · incomplete' }}</b></header>
      <div class="history-feedback">
        <div class="history-search-actions">
          <button class="copy-history-search-path" type="button" (click)="copySearchPath()">Copy searched path</button>
          @if (workingFile() && !git.browserPreview()) {
            <button type="button" [disabled]="!owned() || revealBusy()"
              (click)="revealWorkingFile()">Reveal working file in file manager</button>
          }

        </div>
        <details class="history-start">
          <summary [title]="startingPoint() ?? ''">Starting point: {{ alternateStart() ? startingPoint() : 'Diff revision' }}</summary>
          <form (submit)="$event.preventDefault(); applyStartingPoint()">
            <label>
              <span>Branch, tag or commit</span>
              <input type="text" autocomplete="off" spellcheck="false" placeholder="e.g. release/1.0"
                aria-describedby="file-history-ref-note" [value]="draft()" (input)="draft.set($any($event.target).value)">
            </label>
            <small id="file-history-ref-note">Searches local history without switching branches or fetching.</small>
            <div class="history-start-actions">
              <button type="submit" [attr.aria-disabled]="!canChangeStart() || !draft().trim() ? 'true' : null">Search from revision</button>
              <button type="button" [attr.aria-disabled]="!canChangeStart() || !alternateStart() ? 'true' : null"
                (click)="useDiffRevision()">Use diff revision</button>
            </div>
          </form>
        </details>
        @if (!owned() || history.fileBusy()) {
          <small role="status">{{ owned() && history.fileCancelling() ? 'Stopping file history…' : owned() && history.fileCancellationRequested() ? 'Cancellation not confirmed. Retry, or wait for the read to finish.' : 'Reading file history…' }}</small>
        }
        @if (owned() && history.fileError()) { <p role="alert">{{ history.fileError() }}</p> }
        <div class="copy-feedback" role="status" aria-atomic="true">{{ copyAnnouncement() }}</div>
        @if (revealError()) { <p role="alert">{{ revealError() }}</p> }
      </div>
      <div class="history-list" tabindex="0" aria-label="File history commits">
        @if (navigationOwner() && !hasDiffRevisionRow()) {
          <div class="parent-anchor" [attr.data-history-oid]="revision()">
            <strong>Diff revision · <code>{{ revision().slice(0, 12) }}</code></strong>
            <small>Inspect the selected revision even if rename-following history omits it.</small>
            <ng-container *ngTemplateOutlet="parentControl; context: { oid: revision(), path: path() }" />
          </div>
        }
        @for (entry of entries(); track entry.oid) {
          <article class="history-entry" [attr.data-history-oid]="entry.oid">
            <span class="history-avatar" [style.--author-color]="authorColor()(entry.authorName, entry.authorEmail)">{{ initials()(entry.authorName) }}</span>
            <div>
              <button class="history-subject" type="button" [title]="entry.subject" (click)="navigate.emit(entry)">{{ entry.subject }}</button>
              <small>{{ entry.path }} · @if (entry.status === 'D') { Deleted · } {{ entry.authorName }} · {{ entry.authoredAt | date: 'MMM d, y, HH:mm' }}</small>
              @if (entry.previousPath && entry.previousPath !== entry.path) {
                <button class="copy-history-previous-path" type="button" [attr.aria-label]="'Copy previous path: ' + entry.previousPath"
                  [title]="'Copy previous path: ' + entry.previousPath"
                  (click)="copyEntryValue(entry.oid, entry.previousPath, 'previous path')">Previous path: {{ entry.previousPath }}</button>
              }
              @if (entry.status !== 'D') {
                <button #revisionAction class="history-version" type="button" (click)="openVersion(entry, revisionAction)"
                  [title]="'Open read-only ' + entry.oid + ':' + entry.path">Open historical version</button>
              } @else {
                <small>Absent at this revision. To read earlier contents, choose a parent version.</small>
              }
              <ng-container *ngTemplateOutlet="parentControl; context: { oid: entry.oid, path: entry.path }" />
            </div>
            <button class="copy-history-path" type="button" [attr.aria-label]="'Copy path: ' + entry.path" [title]="'Copy path: ' + entry.path"
              (click)="copyEntryValue(entry.oid, entry.path, 'file path')">Copy path</button>
            <button class="copy-history-commit" type="button"
              [attr.aria-label]="'Copy commit ID: ' + entry.oid.slice(0, 8)" title="Copy full commit ID"
              (click)="copyEntryValue(entry.oid, entry.path, 'commit ID')"><code>{{ entry.oid.slice(0, 8) }}</code></button>
          </article>
        } @empty {
          @if (owned() && history.fileComplete()) { <div class="file-insight-empty">No history was found for this file at the selected revision.</div> }
        }
      </div>
      <footer>
        <button #retryButton type="button" [attr.aria-disabled]="canLoadMore() ? null : 'true'" (click)="loadMore()">{{ owned() && history.fileComplete() ? 'All available file history loaded' : owned() && history.fileError() ? 'Retry file history page' : 'Load older file history' }}</button>
        <button #reloadButton type="button" [attr.aria-disabled]="canChangeStart() ? null : 'true'" title="Read history again from the selected starting point" (click)="reload()">Reload file history</button>
        @if (owned() && history.fileBusy()) {
          <button #cancelButton type="button" [attr.aria-disabled]="history.fileCancelling() ? 'true' : null"
            (click)="!history.fileCancelling() && history.cancelFile()">{{ history.fileCancelling() ? 'Stopping…' : history.fileCancellationRequested() ? 'Retry cancellation' : 'Cancel file history' }}</button>
        }
      </footer>
      <ng-template #parentControl let-oid="oid" let-file="path">
        <div class="parent-controls">
          <button type="button" class="history-parents" [attr.aria-expanded]="shownParents(oid, file)"
            (click)="toggleParents(oid, file)">Parent versions</button>
          @if (shownParents(oid, file)) {
            @if (parentError()) { <p role="alert">{{ parentError() }}</p> }
            @else if (parentResults(); as parents) {
              @for (parent of parents; track $index) {
                <div class="parent-version">
                  @if (parent.state.kind === 'present') {
                    <button #parentAction type="button" (click)="openParent(parent, parentAction)"
                      [title]="parent.oid">Open parent {{ $index + 1 }} · {{ parent.state.path }}</button>
                  } @else {
                    <small>Parent {{ $index + 1 }} · <code>{{ parent.oid.slice(0, 12) }}</code> ·
                      {{ parent.state.kind === 'absent' ? 'File absent' : 'Commit not available locally' }}</small>
                  }
                </div>
              } @empty { <small>This commit has no parents.</small> }
            } @else { <small role="status">Finding parent versions…</small> }
          }
        </div>
      </ng-template>
    </section>
  `,
  styles: `
    :host { display: contents; }
    .history-insight { grid-template-rows: 46px auto minmax(0, 1fr) auto; background: var(--surface); color: var(--text); font-size: var(--font-size-body); }
    .history-insight > header { background: var(--surface-raised); border-color: var(--border); }
    .history-insight > header strong { color: var(--text); }
    .history-insight > header b { background: var(--surface); color: var(--muted); }
    .history-entry { border-color: var(--border); }
    .history-entry { grid-template-columns: 29px minmax(0, 1fr) max-content 78px; }
    .history-entry:hover { background: var(--surface-hover); }
    .history-entry small, .file-insight-empty { color: var(--muted); }
    .history-feedback { padding: 8px 14px; }
    .copy-feedback { color: var(--text); overflow-wrap: anywhere; }
    .copy-feedback:not(:empty) { margin-top: 6px; }
    .history-search-actions { margin-bottom: 4px; }
    .copy-history-search-path { min-height: 26px; padding: 2px 7px; border: 1px solid var(--border); border-radius: 3px; background: var(--surface); color: var(--text); cursor: pointer; }
    .copy-history-search-path:hover { background: var(--surface-hover); }
    .history-start { color: var(--muted); }
    .history-start summary { cursor: pointer; overflow-wrap: anywhere; }
    .history-start form { display: grid; gap: 6px; margin: 8px 0; }
    .history-start label { display: grid; gap: 4px; color: var(--text); }
    .history-start input { min-width: 0; padding: 5px 8px; background: var(--surface); color: var(--text); border: 1px solid var(--border); font: inherit; }
    button { font: inherit; }
    .history-entry button { padding: 0; border: 0; background: transparent; color: var(--text); text-align: left; font-weight: 600; cursor: pointer; }
    .history-entry button:hover { color: var(--accent); }
    .history-entry :is(.history-subject, .copy-history-previous-path) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .history-entry .copy-history-previous-path { min-height: 24px; color: var(--muted); font-size: var(--font-size-caption); }
    .history-entry .history-version { min-height: 28px; }
    .history-entry .copy-history-previous-path:hover { color: var(--accent); }
    .history-entry :is(.copy-history-path, .copy-history-commit) { min-height: 28px; padding: 4px 8px; border: 1px solid var(--border); border-radius: 3px; background: var(--surface); color: var(--text); font-size: var(--font-size-caption); white-space: nowrap; }
    .history-entry :is(.copy-history-path, .copy-history-commit):hover { background: var(--surface-hover); }
    .history-entry .copy-history-commit { text-align: center; }
    p { margin: 6px 0 0; color: var(--danger); overflow-wrap: anywhere; }
    .history-start-actions, footer { display: flex; flex-wrap: wrap; gap: 8px; }
    .parent-anchor { display: grid; gap: 4px; padding: 8px 14px; border-bottom: 1px solid var(--border); }
    .parent-anchor small, .parent-version small { color: var(--muted); }
    .parent-controls { display: grid; justify-items: start; gap: 4px; margin-block: 4px; min-width: 0; }
    .parent-controls button { min-height: 28px; max-width: 100%; padding: 3px 6px; border: 1px solid var(--border); border-radius: 3px; background: var(--surface); color: var(--text); cursor: pointer; overflow-wrap: anywhere; }
    .parent-version { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
    footer { padding: 8px 14px; border-top: 1px solid var(--border); }
    .history-start button, footer button { min-height: 28px; padding: 4px 8px; background: var(--surface); color: var(--text); border: 1px solid var(--border); cursor: pointer; }
    button:disabled, button[aria-disabled=true] { opacity: .5; cursor: default; }
    button:focus-visible, summary:focus-visible, input:focus-visible, .history-list:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  `,
})
export class FileHistoryComponent {
  readonly history = inject(HistorySearchService);
  readonly git = inject(GitKhronosService);
  readonly path = input.required<string>();
  readonly workingFile = input(false);
  readonly revision = input.required<string>();
  readonly authorColor = input.required<(name: string, email: string) => string>();
  readonly initials = input.required<(name: string) => string>();
  readonly navigate = output<{ oid: string; path: string; previousPath?: string | null; status?: string | null }>();
  readonly versionOpen = output<HistoricalVersionOpen>();
  readonly navigationOwner = computed(() => this.history.fileNavigationOwner(this.revision(), this.path()));
  readonly owned = computed(() => this.navigationOwner() !== null);
  readonly entries = computed(() => this.owned() ? this.history.files() : []);
  readonly matchesDiffRevision = (entry: { oid: string; path: string }) =>
    entry.oid === this.revision() && entry.path === this.path();
  readonly hasDiffRevisionRow = computed(() => this.entries().some(this.matchesDiffRevision));
  private readonly parentLookup = signal<ParentLookup | null>(null);
  readonly parentResults = signal<HistoricalFileParent[] | null>(null);
  readonly parentError = signal('');
  readonly startingPoint = computed(() => this.history.fileStartingPoint(this.revision(), this.path()));
  readonly alternateStart = computed(() => this.startingPoint() !== null && this.startingPoint() !== this.revision());
  readonly canChangeStart = computed(() => this.owned() && (!this.history.fileBusy() || this.history.fileCancellationRequested()));
  readonly canLoadMore = computed(() => this.owned() && !this.history.fileBusy() && !this.history.fileComplete());
  private readonly copyContext = computed(() => ({
    revision: this.revision(), path: this.path(), start: this.startingPoint(),
  }));
  readonly revealBusy = linkedSignal({ source: this.copyContext, computation: () => false });
  readonly revealError = linkedSignal({ source: this.copyContext, computation: () => '' });
  readonly copyAnnouncement = linkedSignal({ source: this.copyContext, computation: (): string => '' });
  readonly draft = linkedSignal({ source: () => [this.revision(), this.path()], computation: (): string => '' });
  private readonly injector = inject(Injector);
  private readonly retryButton = viewChild.required<ElementRef<HTMLButtonElement>>('retryButton');
  private readonly reloadButton = viewChild.required<ElementRef<HTMLButtonElement>>('reloadButton');
  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancelButton');
  private wasBusy = false;
  private copyGeneration = 0;

  async revealWorkingFile(): Promise<void> {
    const owner = this.navigationOwner(), repoId = this.git.activeRepositoryId(), path = this.path();
    if (!this.workingFile() || !owner || !repoId || this.git.browserPreview() || this.revealBusy()) return;
    const scope = this.git.activeRepositoryReadScope();
    const current = () => this.navigationOwner() === owner && this.path() === path
      && this.git.activeRepositoryReadScope() === scope;
    this.revealBusy.set(true); this.revealError.set('');
    try {
      await ipc.reveal_working_file({ repoId, path });
    } catch (error) {
      if (current()) this.revealError.set(this.git.formatError(error));
    } finally {
      if (current()) this.revealBusy.set(false);
    }
  }

  private ownsParentLookup(lookup: ParentLookup): boolean {
    return lookup === this.parentLookup() && lookup.owner === this.navigationOwner()
      && lookup.scope === this.git.activeRepositoryReadScope();
  }

  shownParents(oid: string, file: string): boolean {
    const lookup = this.parentLookup();
    return !!lookup && lookup.oid === oid && lookup.path === file && this.ownsParentLookup(lookup);
  }

  private retireParentLookup(): void {
    const lookup = this.parentLookup();
    this.parentLookup.set(null);
    if (lookup && !lookup.read.settled) void lookup.read.cancel();
  }

  async toggleParents(oid: string, path: string): Promise<void> {
    const wasOpen = this.shownParents(oid, path);
    this.retireParentLookup();
    const owner = this.navigationOwner(), repoId = this.git.activeRepositoryId();
    if (wasOpen || !owner || !repoId || (!this.matchesDiffRevision({ oid, path })
      && !this.entries().some(entry => entry.oid === oid && entry.path === path))) return;
    const lookup: ParentLookup = {
      owner, repoId, scope: this.git.activeRepositoryReadScope(), oid, path,
      read: new CancellableOperation(`file-parents-${crypto.randomUUID()}`),
    };
    this.parentResults.set(null);
    this.parentError.set('');
    this.parentLookup.set(lookup);
    try {
      if (this.git.browserPreview()) throw new Error('Parent versions require the native desktop app.');
      const parents = await ipc.inspect_file_history_parents({ repoId, oid, path, operationId: lookup.read.id });
      if (this.ownsParentLookup(lookup)) this.parentResults.set(parents);
    } catch (error) {
      if (this.ownsParentLookup(lookup)) this.parentError.set(this.git.formatError(error));
    } finally { lookup.read.finish(); }
  }

  openParent(parent: HistoricalFileParent, returnFocus: HTMLElement): void {
    const lookup = this.parentLookup();
    if (lookup && this.ownsParentLookup(lookup) && this.parentResults()?.includes(parent)
      && parent.state.kind === 'present') {
      this.emitVersion(lookup.repoId, lookup.scope, parent.oid, parent.state.path, returnFocus);
    }
  }

  openVersion(entry: HistoricalFileEntry, returnFocus: HTMLElement): void {
    const repoId = this.git.activeRepositoryId();
    if (!repoId || !this.navigationOwner() || !this.entries().includes(entry) || entry.status === 'D') return;
    this.emitVersion(repoId, this.git.activeRepositoryReadScope(), entry.oid, entry.path, returnFocus);
  }

  private emitVersion(repoId: string, scope: string, oid: string, path: string, returnFocus: HTMLElement): void {
    this.versionOpen.emit({
      viewerRevision: this.revision(), viewerPath: this.path(),
      request: {
        selection: { repoId, request: { context: { kind: 'revision', oid }, path, previousPath: null } },
        returnFocus, editing: signal(false), readOnly: true, historyScope: scope,
      },
    });
  }

  // Keep the active control focusable while a read is pending. A disabled
  // native button would drop keyboard focus before the next page arrives.
  loadMore(): void {
    if (this.canLoadMore()) void this.history.nextFile();
  }

  reload(): void {
    if (!this.canChangeStart()) return;
    // Cancel before replacing the read owner. A reply can settle before the
    // next render runs the ownership effect.
    this.retireParentLookup();
    void this.history.reloadFile(this.revision(), this.path());
  }

  applyStartingPoint(): void {
    if (!this.canChangeStart() || !this.draft().trim()) return;
    this.retireParentLookup();
    void this.history.changeFileStartingPoint(this.revision(), this.path(), this.draft());
  }

  useDiffRevision(): void {
    if (!this.canChangeStart() || !this.alternateStart()) return;
    this.retireParentLookup();
    this.draft.set('');
    void this.history.changeFileStartingPoint(this.revision(), this.path(), this.revision());
  }

  copySearchPath(): Promise<void> {
    return this.copyValue(this.path(), 'searched path', () => true);
  }

  copyEntryValue(oid: string, path: string, kind: 'file path' | 'previous path' | 'commit ID'): Promise<void> {
    const hasEntry = () => this.owned() && this.entries().some(entry => entry.oid === oid
      && (kind === 'previous path' ? entry.previousPath === path && entry.path !== path : entry.path === path));
    return this.copyValue(kind === 'commit ID' ? oid : path, kind, hasEntry);
  }

  private async copyValue(value: string, kind: string, available: () => boolean): Promise<void> {
    const context = this.copyContext();
    if (!available()) return;
    const generation = ++this.copyGeneration;
    const current = () => generation === this.copyGeneration && this.copyContext() === context && available();
    this.copyAnnouncement.set('');
    try {
      await navigator.clipboard.writeText(value);
      if (current()) this.copyAnnouncement.set(`Copied ${kind}: ${value}`);
    } catch {
      if (current()) this.copyAnnouncement.set(`Could not copy ${kind}: ${value}. Clipboard access is unavailable.`);
    }
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => this.retireParentLookup());
    effect(() => {
      const lookup = this.parentLookup();
      if (lookup && !this.ownsParentLookup(lookup)) this.retireParentLookup();
    });
    effect(() => {
      const busy = this.owned() && this.history.fileBusy();
      const cancel = this.cancelButton()?.nativeElement;
      if (this.wasBusy && !busy && this.owned() && cancel && document.activeElement === cancel) {
        const context = this.copyContext();
        afterNextRender(() => {
          if (cancel.isConnected || document.activeElement !== document.body ||
            this.copyContext() !== context || !this.owned() || this.history.fileBusy()) return;
          const button = (this.canLoadMore() ? this.retryButton() : this.reloadButton()).nativeElement;
          if (button.getClientRects().length) button.focus();
        }, { injector: this.injector });
      }
      this.wasBusy = busy;
    });
  }
}
