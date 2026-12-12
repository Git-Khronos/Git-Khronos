import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ipc, type FileMediaComparison, type GitlinkRangePage } from '@git-khronos/contracts';
import type { FileMediaSelection } from './file-media.component';
import { CancellableOperation } from './cancellable-operation';
import { GitKhronosService } from './git-khronos.service';

@Component({
  selector: 'gk-gitlink-range',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-label="Local submodule range">
      <h4>Submodule commits</h4>
      <p>Before <code>{{ comparison().before.oid }}</code></p>
      <p>After <code>{{ comparison().after.oid }}</code></p>
      <p>Only commits unique to either side. Does not fetch or move the submodule.</p>
      @if (pending()) {
        <p role="status">Reading local history…</p>
        <button type="button" (click)="stop()">Cancel range</button>
      } @else if (current(); as result) {
        @if (result.data.shallow) { <p role="status">Shallow checkout: history beyond the local boundary is not included.</p> }
        <p>Page {{ result.page + 1 }}</p>
        <ol>
          @for (commit of result.data.commits; track commit.oid) {
            <li><strong>{{ commit.added ? 'After only' : 'Before only' }}</strong>
              <code>{{ commit.oid }}</code> · {{ commit.subject || 'Untitled commit' }}</li>
          } @empty { <li>No distinct commits on this page.</li> }
        </ol>
        <button type="button" [disabled]="!result.page" (click)="load(result.page - 1)">Previous commits</button>
        <button type="button" [disabled]="!result.data.more" (click)="load(result.page + 1)">Next commits</button>
      } @else {
        @if (error()) { <p role="alert">{{ error() }}</p> }
        <button type="button" (click)="load(0)">Show local commit range</button>
      }
    </section>
  `,
  styles: `
    section { border: 1px solid var(--inspector-divider); padding: 12px; margin-block: 10px; overflow-wrap: anywhere; }
    h4, p { margin: 0 0 6px; } li { margin-block: 8px; } strong { margin-right: 8px; }
    button { font: inherit; margin-right: 6px; padding: 7px; color: var(--text); background: var(--inspector-row); border: 1px solid var(--inspector-divider); }
    [role=alert] { color: var(--danger); }
  `,
})
export class GitlinkRangeComponent {
  readonly selection = input.required<FileMediaSelection>();
  readonly comparison = input.required<FileMediaComparison>();
  private readonly git = inject(GitKhronosService);
  private readonly owner = computed(() => ({
    selection: this.selection(), comparison: this.comparison(), visit: this.git.activeRepositoryReadScope(),
  }));
  private readonly result = signal<{ owner: ReturnType<GitlinkRangeComponent['owner']>; data: GitlinkRangePage; page: number } | null>(null);
  readonly current = computed(() => this.result()?.owner === this.owner() ? this.result() : null);
  readonly pending = signal<CancellableOperation | null>(null);
  readonly error = signal('');

  constructor() {
    effect(cleanup => {
      this.owner();
      cleanup(() => untracked(() => this.stop()));
    });
  }

  stop(): void {
    const read = this.pending();
    this.pending.set(null);
    this.result.set(null);
    this.error.set('');
    if (read) void read.cancel();
  }

  async load(page: number): Promise<void> {
    const owner = this.owner();
    const { selection, comparison } = owner;
    const old = comparison.before.oid, next = comparison.after.oid;
    if (this.pending() || !old || !next || selection.repoId !== this.git.activeRepositoryId()) return;
    const read = new CancellableOperation(crypto.randomUUID());
    this.pending.set(read);
    this.result.set(null);
    this.error.set('');
    const owns = () => this.pending() === read && this.owner() === owner;
    try {
      const data = await ipc.inspect_gitlink_range({ ...selection, beforeOid: old, afterOid: next, page, operationId: read.id });
      if (owns()) this.result.set({ owner, page, data });
    } catch (error) {
      if (owns()) this.error.set(this.git.formatError(error));
    } finally {
      read.finish();
      if (this.pending() === read) this.pending.set(null);
    }
  }
}
