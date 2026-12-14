import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { type HostedCommitRevision, type HostedPullCommitPage } from '@git-khronos/contracts';
import { load_hosted_pull_commits } from '@git-khronos/contracts/deferred-hosting';
import { GitKhronosService } from './git-khronos.service';
import { CancellableOperation } from './cancellable-operation';

type LoadedPage = { cursor: string | null; result: HostedPullCommitPage };

function revisionKey(revision: HostedCommitRevision): string {
  return JSON.stringify([revision.repository, revision.repositoryNodeId, revision.pullNodeId, revision.number, revision.baseOid, revision.headOid]);
}

@Component({
  selector: 'gk-hosted-pull-commits',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details #commitList (toggle)="!commitList.open && reset()">
      <summary>Commits in this pull request</summary>
      <p>Compared from <code>{{ revision().baseOid }}</code> to <code>{{ revision().headOid }}</code>.</p>
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (operation()) { <p role="status">Reading commits for this revision…</p> }
      @if (current(); as page) {
        <p>{{ page.total }} commits · Page {{ index() + 1 }} · Account: {{ page.account }}</p>
        <ol aria-label="Commits for the inspected revision">
          @for (commit of page.commits; track commit.oid) {
            <li><button type="button" [disabled]="disabled() || !!operation()" (click)="open(commit.oid)">{{ commit.headline || 'Untitled commit' }}</button>
              <p><code>{{ commit.oid }}</code>@if (commit.author) { · {{ commit.author }} } · {{ commit.committedAt }}</p>
            </li>
          } @empty { <li>No commits in this revision.</li> }
        </ol>
        <button type="button" [disabled]="disabled() || !!operation() || index() === 0" (click)="load(index() - 1)">Previous commits page</button>
        <button type="button" [disabled]="disabled() || !!operation() || !page.nextCursor" (click)="load(index() + 1)">Next commits page</button>
      } @else if (!stale()) {
        <button type="button" [disabled]="disabled() || !!operation()" (click)="load(0)">Load pull request commits</button>
      }
    </details>
  `,
  styles: [`
    details { margin: 12px 0; border-top: 1px solid var(--inspector-divider); padding-top: 10px; }
    summary { cursor: pointer; } ol { padding-inline-start: 22px; }
    li { margin: 6px 0; } code, button { overflow-wrap: anywhere; }
    button { margin: 2px 6px 2px 0; color: var(--text); background: var(--inspector-row); border: 1px solid var(--inspector-divider); }
    button:focus-visible { outline: 2px solid var(--accent); } button:disabled { opacity: .5; }
    [role=alert] { color: var(--danger); }
  `],
})
export class HostedPullCommitsComponent implements OnDestroy {
  private readonly git = inject(GitKhronosService);
  readonly remote = input.required<string>();
  readonly inspectionStale = output<string>();
  readonly revision = input.required<HostedCommitRevision>();
  readonly disabled = input(false);
  readonly operation = signal<CancellableOperation | null>(null);
  readonly index = signal(0);
  readonly error = signal('');
  readonly stale = signal(false);
  private readonly pages = signal<LoadedPage[]>([]);
  private readonly pageOwner = signal<string | null>(null);
  private readonly owner = computed(() => JSON.stringify([this.git.activeCheckoutScope(), this.remote(),
    this.git.repository()?.remotes.find(item => item.name === this.remote())?.fetchUrl ?? null, revisionKey(this.revision())]));
  readonly current = computed(() => this.pageOwner() === this.owner() ? this.pages()[this.index()]?.result ?? null : null);
  private destroyed = false;

  constructor() {
    effect(() => { this.owner(); untracked(() => this.reset()); });
  }

  reset(): void {
    const operation = this.operation();
    this.operation.set(null);
    if (operation) void operation.cancel();
    this.pages.set([]); this.index.set(0); this.pageOwner.set(null);
    this.error.set(''); this.stale.set(false);
  }

  private invalidRevision(message = 'This pull-request revision, repository or GitHub account changed. Reload the pull request before viewing commits.'): void {
    this.pages.set([]);
    this.pageOwner.set(null);
    this.stale.set(true);
    this.error.set(message);
    this.inspectionStale.emit(message);
  }

  async load(index: number): Promise<void> {
    const repoId = this.git.activeRepositoryId(), scope = this.owner();
    if (!repoId || this.destroyed || this.disabled() || this.operation() || this.stale() || this.git.browserPreview() || index < 0) return;
    const pages = this.pageOwner() === scope ? this.pages() : [];
    const current = this.current();
    if ((!pages.length && index !== 0) || index > pages.length
      || (pages.length && Math.abs(index - this.index()) !== 1)) return;
    const cursor = index < pages.length ? pages[index].cursor : current?.nextCursor ?? null;
    if (index !== 0 && !cursor) return;
    const operation = new CancellableOperation(crypto.randomUUID());
    this.operation.set(operation); this.error.set('');
    const owns = () => !this.destroyed && this.owner() === scope && this.operation() === operation;
    try {
      const result = await load_hosted_pull_commits({ repoId, remote: this.remote(), operationId: operation.id,
        query: { revision: this.revision(), cursor, expectedAccountId: current?.accountId ?? null, expectedTotal: current?.total ?? null } });
      if (!owns()) return;
      const changed = revisionKey(result.revision) !== revisionKey(this.revision())
        || (current && (result.accountId !== current.accountId || result.total !== current.total));
      const other = new Set(pages.flatMap((page, i) => i === index ? [] : page.result.commits.map(commit => commit.oid)));
      const previous = pages[index]?.result;
      const count = pages.slice(0, index).reduce((sum, page) => sum + page.result.commits.length, result.commits.length);
      const inconsistent = result.commits.some(commit => other.has(commit.oid))
        || (previous && (previous.nextCursor !== result.nextCursor
          || JSON.stringify(previous.commits.map(commit => commit.oid)) !== JSON.stringify(result.commits.map(commit => commit.oid))))
        || (result.nextCursor ? count >= result.total : count !== result.total);
      if (changed || inconsistent) { this.invalidRevision(); return; }
      const updated = [...pages];
      updated[index] = { cursor, result };
      this.pages.set(updated); this.index.set(index); this.pageOwner.set(scope);
    } catch (error) {
      if (!owns()) return;
      if (error && typeof error === 'object' && 'kind' in error && error.kind === 'staleHostedPullRevision') this.invalidRevision(this.git.formatError(error));
      else this.error.set(this.git.formatError(error));
    } finally {
      operation.finish();
      if (this.operation() === operation) this.operation.set(null);
    }
  }

  open(oid: string): void {
    if (this.disabled() || this.operation()) return;
    const commit = this.current()?.commits.find(commit => commit.oid === oid);
    if (commit) void this.git.openExternalUrl(commit.url);
  }

  ngOnDestroy(): void { this.destroyed = true; this.reset(); }
}
