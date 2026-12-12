import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { ipc } from '@git-khronos/contracts';
import type { FileHistoryCursor, HistoryDiffLocation, FileHistoryPage, HistoricalFileEntry, HistoryCursor, HistoryQuery, HistorySearchPage } from '@git-khronos/contracts';
import { CancellableOperation } from './cancellable-operation';
import { GitKhronosService } from './git-khronos.service';

interface HistoryReadOperation {
  read: CancellableOperation;
  dismissed: boolean;
  generation: number;
  scope: string;
}

interface FileHistoryTarget {
  scope: string;
  sourceRevision: string;
  revision: string;
  path: string;
}

export const emptyHistoryQuery = (): HistoryQuery => ({
  message: '', author: '', oid: '', since: '', until: '', path: '', scope: '', diffText: '',
});

export type HistoryQueryProblem = { field: 'diffText' | 'scope'; message: string };

// Changed-line search is literal, single-line and bounded by an explicit ref or range.
export function validateHistoryQuery(query: HistoryQuery): HistoryQueryProblem | null {
  const diffText = query.diffText ?? '';
  if (!diffText.trim()) return null;
  if (/[\r\n]/.test(diffText)) {
    return { field: 'diffText', message: 'Changed-line text must be a single line. Search one line at a time.' };
  }
  if (!(query.scope ?? '').trim()) {
    return { field: 'scope', message: 'Changed-line search needs a ref or A..B range. Enter one under "Ref or A..B range" to bound the search.' };
  }
  return null;
}

const requestQuery = (query: HistoryQuery): HistoryQuery => ({ ...query, diffText: query.diffText?.trim() ? query.diffText : null });

const searchPrompt = 'Enter filters and search all repository refs, independently of graph visibility.';

@Injectable({ providedIn: 'root' })
export class HistorySearchService {
  private readonly git = inject(GitKhronosService);
  readonly entries = signal<HistorySearchPage['entries']>([]);
  readonly cursor = signal<HistoryCursor | null>(null);
  readonly complete = signal(false);
  readonly busy = signal(false);
  readonly cancelling = signal(false);
  readonly cancellationRequested = signal(false);
  readonly error = signal<string | null>(null);
  readonly status = signal(searchPrompt);
  // Changed-line text of the query that produced the current results, not of the form.
  readonly activeDiffText = signal('');
  readonly locatingOid = signal<string | null>(null);
  private locateRequest = 0;
  private locateOperation: CancellableOperation | null = null;
  readonly files = signal<HistoricalFileEntry[]>([]);
  readonly fileCursor = signal<FileHistoryCursor | null>(null);
  readonly fileComplete = signal(false);
  readonly fileBusy = signal(false);
  readonly fileCancelling = signal(false);
  readonly fileCancellationRequested = signal(false);
  readonly fileError = signal<string | null>(null);
  private query = emptyHistoryQuery();
  private readonly fileTarget = signal<FileHistoryTarget | null>(null);
  private pendingFileTarget: FileHistoryTarget | null = null;
  private operation: HistoryReadOperation | null = null;
  private fileOperation: HistoryReadOperation | null = null;
  private generation = 0;
  private fileGeneration = 0;

  constructor() {
    // The first operation can start immediately after a lazy injection.
    // Reset on a different checkout, not on the effect's initial run.
    let scope = this.git.activeRepositoryReadScope();
    effect(() => {
      const current = this.git.activeRepositoryReadScope();
      if (current === scope) return;
      scope = current;
      untracked(() => void this.reset());
    });
  }

  private message(error: unknown): string {
    return typeof error === 'object' && error && 'message' in error
      ? String(error.message) : String(error);
  }

  async reset(): Promise<void> {
    this.generation++;
    this.fileGeneration++;
    const cancellation = Promise.all([this.cancel(), this.cancelFile()]);
    this.clearSearch(); this.clearFileSearch(); this.fileTarget.set(null);
    this.pendingFileTarget = null;
    this.query = emptyHistoryQuery();
    this.status.set(searchPrompt);
    await cancellation;
  }

  private clearSearch(): void {
    this.operation = null; this.busy.set(false); this.cancelling.set(false); this.cancellationRequested.set(false);
    this.entries.set([]); this.cursor.set(null); this.complete.set(false); this.error.set(null);
    this.activeDiffText.set('');
    this.cancelLocate();
  }

  private clearFileSearch(): void {
    this.fileOperation = null; this.fileBusy.set(false); this.fileCancelling.set(false); this.fileCancellationRequested.set(false);
    this.files.set([]); this.fileCursor.set(null); this.fileComplete.set(false); this.fileError.set(null);
  }

  async search(query: HistoryQuery): Promise<void> {
    if (validateHistoryQuery(query)) return;
    const generation = ++this.generation;
    const scope = this.git.activeRepositoryReadScope();
    const submitted = requestQuery(query);
    await this.cancel();
    // A later search or repository reset owns the continuation now.
    if (generation !== this.generation || scope !== this.git.activeRepositoryReadScope()) return;
    this.clearSearch();
    this.query = submitted;
    this.activeDiffText.set(submitted.diffText ?? '');
    await this.next();
  }

  async next(): Promise<void> {
    const repo = this.git.repository();
    if (!repo || this.busy() || this.complete()) return;
    const generation = this.generation;
    const scope = this.git.activeRepositoryReadScope();
    const operation: HistoryReadOperation = {
      read: new CancellableOperation(`history-${crypto.randomUUID()}`), dismissed: false, generation, scope,
    };
    this.operation = operation;
    this.busy.set(true); this.cancellationRequested.set(false); this.error.set(null); this.status.set('Searching a bounded history page…');
    try {
      // Preview is deliberately not a loaded-row fallback: native search must own results.
      if (this.git.browserPreview()) throw new Error('Whole-repository search requires the native desktop app.');
      const page = await ipc.search_repository_history({
        repoId: repo.id, query: this.query, cursor: this.cursor(), operationId: operation.read.id,
      });
      if (generation !== this.generation || scope !== this.git.activeRepositoryReadScope()) return;
      if (operation.dismissed) {
        this.dismissSearchPage();
        return;
      }
      this.entries.update(entries => [...entries, ...page.entries]);
      this.cursor.set(page.cursor); this.complete.set(page.complete);
      this.status.set(`${this.entries().length} results${page.complete
        ? ' · search complete for locally available history at the pinned refs'
        : ' so far · more history remains (continue searching)'}`);
    } catch (error) {
      if (generation === this.generation && scope === this.git.activeRepositoryReadScope()) {
        if (operation.dismissed) {
          this.dismissSearchPage();
        } else {
          this.error.set(this.message(error));
          this.status.set('Search incomplete. Previously returned results are retained; retry or narrow filters.');
        }
      }
    } finally {
      operation.read.finish();
      if (this.operation === operation) {
        this.operation = null; this.busy.set(false); this.cancelling.set(false);
      }
    }
  }

  /**
   * Resolves the first changed line of one result for the submitted search only.
   * Returns 'stale' when a newer search, reset or repository switch took over.
   */
  async locateChangedLine(oid: string): Promise<HistoryDiffLocation | null | 'stale'> {
    const repo = this.git.repository();
    const text = this.query.diffText;
    if (!repo || !text || this.git.browserPreview()) {
      throw new Error('Locating a changed line requires the native desktop app and a submitted changed-line search.');
    }
    const generation = this.generation;
    const scope = this.git.activeRepositoryReadScope();
    const request = ++this.locateRequest;
    const read = new CancellableOperation(`history-locate-${crypto.randomUUID()}`);
    this.locateOperation = read;
    this.locatingOid.set(oid);
    try {
      const location = await ipc.locate_history_diff_match({
        repoId: repo.id, oid, path: this.query.path || null, diffText: text, operationId: read.id,
      });
      const current = request === this.locateRequest && generation === this.generation
        && scope === this.git.activeRepositoryReadScope() && this.query.diffText === text;
      return current ? location : 'stale';
    } catch (error) {
      if (request !== this.locateRequest || generation !== this.generation || scope !== this.git.activeRepositoryReadScope()) return 'stale';
      throw new Error(this.message(error), { cause: error });
    } finally {
      read.finish();
      if (request === this.locateRequest) { this.locatingOid.set(null); this.locateOperation = null; }
    }
  }

  cancelLocate(): void {
    this.locateRequest++;
    this.locatingOid.set(null);
    const read = this.locateOperation;
    this.locateOperation = null;
    if (read) void read.cancel();
  }

  private dismissSearchPage(): void {
    this.error.set('The current page was discarded after cancellation was requested.');
    this.status.set('Search incomplete. Previously returned results are retained; retry or narrow filters.');
  }

  async cancel(): Promise<void> {
    const operation = this.operation;
    if (!operation) return;
    operation.dismissed = true;
    this.cancellationRequested.set(true); this.cancelling.set(true);
    const current = () => operation === this.operation && operation.generation === this.generation
      && operation.scope === this.git.activeRepositoryReadScope();
    if (current()) this.status.set('Stopping repository search…');
    const result = await operation.read.cancel();
    if (!operation.read.settled && (result === 'unacknowledged' || typeof result === 'object')) {
      const detail = result === 'unacknowledged'
        ? 'Cancellation was not acknowledged.'
        : `Could not confirm cancellation: ${this.message(result.error)}.`;
      this.git.reportBackgroundOperationWarning(operation.read.id, `${detail} The repository search may still be running.`);
      if (current()) {
        this.status.set('Cancellation not confirmed. Retry, or wait for the search to finish.');
      }
    }
    if (operation === this.operation && result !== 'accepted') this.cancelling.set(false);
  }

  openFile(revision: string, path: string): Promise<void> {
    return this.startFile(revision, path, revision);
  }

  private async startFile(sourceRevision: string, path: string, revision: string): Promise<void> {
    const generation = ++this.fileGeneration;
    const scope = this.git.activeRepositoryReadScope();
    const target = { scope, sourceRevision, revision, path };
    // Old rows must not be presented or resumed while a replacement awaits cancellation.
    this.fileTarget.set(null);
    this.pendingFileTarget = target;
    await this.cancelFile();
    if (generation !== this.fileGeneration || scope !== this.git.activeRepositoryReadScope()) return;
    this.pendingFileTarget = null;
    this.clearFileSearch();
    if (!this.git.repository()) return;
    this.fileTarget.set(target);
    await this.nextFile();
  }

  private ownsFile(target: FileHistoryTarget | null, revision: string, path: string): target is FileHistoryTarget {
    return !!target && target.scope === this.git.activeRepositoryReadScope()
      && target.sourceRevision === revision && target.path === path;
  }

  matchesFile(revision: string, path: string): boolean {
    return this.fileNavigationOwner(revision, path) !== null;
  }

  fileNavigationOwner(revision: string, path: string): FileHistoryTarget | null {
    const target = this.fileTarget();
    return this.ownsFile(target, revision, path) ? target : null;
  }

  fileStartingPoint(revision: string, path: string): string | null {
    const target = this.fileTarget();
    return this.ownsFile(target, revision, path) ? target.revision : null;
  }

  async changeFileStartingPoint(sourceRevision: string, path: string, input: string): Promise<void> {
    const target = this.fileTarget();
    const revision = input.trim();
    if (!revision || !this.ownsFile(target, sourceRevision, path)
      || (this.fileBusy() && !this.fileCancellationRequested())) return;
    await this.startFile(sourceRevision, path, revision);
  }

  async reloadFile(sourceRevision: string, path: string): Promise<void> {
    const revision = this.fileStartingPoint(sourceRevision, path);
    if (revision !== null) await this.changeFileStartingPoint(sourceRevision, path, revision);
  }

  async resumeFile(revision: string, path: string): Promise<void> {
    if (!this.matchesFile(revision, path) && !this.ownsFile(this.pendingFileTarget, revision, path)) {
      await this.openFile(revision, path);
    }
  }

  async nextFile(): Promise<void> {
    const repo = this.git.repository();
    const target = this.fileTarget();
    const scope = this.git.activeRepositoryReadScope();
    if (!repo || !target || target.scope !== scope || this.fileBusy() || this.fileComplete()) return;
    const generation = this.fileGeneration;
    const operation: HistoryReadOperation = {
      read: new CancellableOperation(`file-history-${crypto.randomUUID()}`), dismissed: false, generation, scope,
    };
    this.fileOperation = operation; this.fileBusy.set(true); this.fileCancellationRequested.set(false); this.fileError.set(null);
    try {
      if (this.git.browserPreview()) throw new Error('Paginated file history requires the native desktop app.');
      const page = await ipc.inspect_file_history_page({
        repoId: repo.id, revision: target.revision, path: target.path, cursor: this.fileCursor(), operationId: operation.read.id,
      });
      if (generation !== this.fileGeneration || scope !== this.git.activeRepositoryReadScope()) return;
      if (operation.dismissed) {
        this.fileError.set('File history stopped. Retry to load this page.');
        return;
      }
      this.files.update(entries => [...entries, ...page.entries]);
      this.fileCursor.set(page.cursor); this.fileComplete.set(page.complete);
    } catch (error) {
      if (generation === this.fileGeneration && scope === this.git.activeRepositoryReadScope()
        && target === this.fileTarget()) this.fileError.set(operation.dismissed
          ? 'File history stopped. Retry to load this page.'
          : this.message(error));
    } finally {
      operation.read.finish();
      if (this.fileOperation === operation) {
        this.fileOperation = null; this.fileBusy.set(false); this.fileCancelling.set(false);
      }
    }
  }

  async cancelFile(): Promise<void> {
    const operation = this.fileOperation;
    if (!operation) return;
    operation.dismissed = true;
    this.fileCancellationRequested.set(true); this.fileCancelling.set(true);
    const result = await operation.read.cancel();
    if (!operation.read.settled && (result === 'unacknowledged' || typeof result === 'object')) {
      const detail = result === 'unacknowledged'
        ? 'Cancellation was not acknowledged.'
        : `Could not confirm cancellation: ${this.message(result.error)}.`;
      this.git.reportBackgroundOperationWarning(operation.read.id, `${detail} The file history may still be running.`);
    }
    if (operation === this.fileOperation && result !== 'accepted') this.fileCancelling.set(false);
  }

  compare(base: string, target: string, mode: 'direct' | 'mergeBase'): Promise<boolean> {
    return this.git.compareCommits(base, target, mode);
  }

  cancelComparison(): void {
    this.git.cancelHistoryComparison();
  }
}
