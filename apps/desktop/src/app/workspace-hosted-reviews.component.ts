import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ipc, type GitLabConnection, type HostedAccount, type RepositorySnapshot,
  type WorkspaceReviewSummary } from '@git-khronos/contracts';
import { workspace_github_review_account, workspace_github_reviews, workspace_gitlab_reviews } from '@git-khronos/contracts/deferred-hosting';
import { GitKhronosService } from './git-khronos.service';
import { CancellableOperation } from './cancellable-operation';

type Account = { kind: 'github'; account: HostedAccount } | { kind: 'gitlab'; connection: GitLabConnection };
type Draft = { remote: string; account: string };
type Target = { id: string; path: string; remote: { name: string; expectedFetchUrl: string }; owner: Account };
type Result = { target: Target; status: 'pending' | 'reading' | 'done' | 'failed' | 'cancelled';
  summary?: WorkspaceReviewSummary; error?: string };
type Batch = { scope: string; selections: Target[]; active: Map<CancellableOperation, Target> };

const WORKSPACE_REVIEW_LIMIT = 12;
const REVIEW_READ_CONCURRENCY = 2;

@Component({
  selector: 'gk-workspace-hosted-reviews',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-label="Hosted reviews for selected repositories">
      @if (selected().length === 0) {
        <p>Select open repositories below before choosing which hosted reviews to load.</p>
      } @else {
        <p>Choose an account and fetch remote for each repository you want to check. Only configured rows are queried, at most two at a time. This does not fetch Git objects.</p>
        <div class="tools">
          <button type="button" [disabled]="disabled() || !!discovery() || reading()" (click)="identifyGithub()">Identify current GitHub CLI account</button>
          <button type="button" [disabled]="disabled() || !!discovery() || reading()" (click)="readGitlabConnections()">List connected GitLab accounts</button>
        </div>
        @if (accountError()) { <p role="alert">{{ accountError() }}</p> }
        @if (discovery()) { <p role="status">Identifying the selected account…</p> }
        @if (selected().length > selectionLimit) {
          <p role="alert">Select at most {{ selectionLimit }} repositories per hosted check. Local overview remains available.</p>
        } @else {
          <ul class="targets" aria-label="Hosted review selections">
            @for (repo of selected(); track repo.id) {
              <li><strong>{{ repo.name }}</strong><p><code>{{ repo.path }}</code></p>
                <div class="tools"><label>Fetch remote for {{ repo.name }}
                  <select [disabled]="disabled() || reading()" [value]="drafts()[repo.id]?.remote ?? ''"
                          (change)="change(repo.id, 'remote', $any($event.target).value)">
                    <option value="">Choose…</option>
                    @for (remote of repo.remotes; track remote.name) { <option [value]="remote.name">{{ remote.name }}</option> }
                  </select>
                </label><label>Hosted account for {{ repo.name }}
                  <select [disabled]="disabled() || reading()" [value]="drafts()[repo.id]?.account ?? ''"
                          (change)="change(repo.id, 'account', $any($event.target).value)">
                    <option value="">Choose…</option>
                    @for (account of accounts(); track account.key) { <option [value]="account.key">{{ account.title }}</option> }
                  </select>
                </label></div>
              </li>
            }
          </ul>
        }
        <div class="tools">
          <button type="button" [disabled]="disabled() || reading() || !!discovery() || !targets().length" (click)="load()">Load selected hosted reviews ({{ targets().length }})</button>
          @if (reading()) { <button type="button" (click)="stop()">Stop loading hosted reviews</button> }
        </div>
        @if (reading()) { <p role="status">Loading hosted reviews… Local repository information remains available.</p> }
        @if (results().length) {
          <ul class="targets" aria-label="Hosted review results">
            @for (result of results(); track result.target.id) {
              <li><p><code>{{ result.target.path }}</code> · {{ result.target.remote.name }}</p>
                @if (result.summary; as summary) {
                  <p>{{ summary.repository }} · {{ summary.account }} on {{ summary.origin }}</p>
                  @if (summary.entries.length) {
                    <ul>@for (review of summary.entries; track review.number) {
                      <li><button type="button" [disabled]="disabled()" (click)="open(result, review.url)">#{{ review.number }} {{ review.title }}</button>
                        @if (review.draft) { <span> · Draft</span> } <small>{{ review.sourceBranch }} → {{ review.targetBranch }}</small>
                      </li>
                    }</ul>
                    @if (summary.more) { <p>Showing only the latest five open reviews.</p> }
                  } @else { <p>No open reviews reported for this account.</p> }
                } @else if (result.error) {
                  <p role="alert">{{ result.error }}</p>
                } @else { <p>{{ result.status === 'cancelled' ? 'Stopped' : result.status === 'pending' ? 'Waiting' : 'Reading…' }}</p> }
              </li>
            }
          </ul>
        }
      }
    </section>
  `,
  styles: [`
    section { border: 1px solid var(--inspector-divider); padding: 10px; }
    .tools { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; }
    label { display: grid; gap: 4px; min-width: 0; }
    button, select { background: var(--inspector-row); color: var(--text); border: 1px solid var(--inspector-divider); padding: 4px 8px; min-height: 28px; }
    .targets { padding-inline-start: 18px; } li { margin-block: 4px; }
    p, code, button { overflow-wrap: anywhere; } [role=alert] { color: var(--danger); }
  `],
})
export class WorkspaceHostedReviewsComponent implements OnDestroy {
  private readonly git = inject(GitKhronosService);
  readonly selected = input.required<readonly RepositorySnapshot[]>();
  readonly workspaceId = input.required<string>();
  readonly disabled = input(false);
  readonly selectionLimit = WORKSPACE_REVIEW_LIMIT;
  readonly drafts = signal<Record<string, Draft>>({});
  private readonly github = signal<HostedAccount | null>(null);
  private readonly gitlab = signal<GitLabConnection[]>([]);
  readonly accounts = computed(() => {
    const github = this.github();
    const rows: { key: string; title: string; owner: Account }[] = this.gitlab().map(connection => ({
      key: 'gl:' + connection.connectionId, title: `GitLab · ${connection.account.login} · ${connection.account.origin}`,
      owner: { kind: 'gitlab', connection },
    }));
    if (github) rows.unshift({ key: 'gh:' + github.id, title: `GitHub · ${github.login}`, owner: { kind: 'github', account: github } });
    return rows;
  });
  readonly targets = computed((): Target[] => {
    const repos = this.selected();
    if (repos.length > WORKSPACE_REVIEW_LIMIT) return [];
    return repos.flatMap(repo => {
      const draft = this.drafts()[repo.id];
      const remote = repo.remotes.find(remote => remote.name === draft?.remote);
      const account = this.accounts().find(row => row.key === draft?.account);
      return remote && account ? [{ id: repo.id, path: repo.path, owner: account.owner,
        remote: { name: remote.name, expectedFetchUrl: remote.fetchUrl } }] : [];
    });
  });
  private readonly scope = computed(() => JSON.stringify([this.workspaceId(), this.git.activeWorkspaceId(),
    this.targets().map(row => [row.id, row.path, row.remote.name, row.remote.expectedFetchUrl, this.accountKey(row.owner)])]));
  private readonly outcomes = signal<{ scope: string; rows: Result[] } | null>(null);
  readonly results = computed(() => this.outcomes()?.scope === this.scope() ? this.outcomes()!.rows : []);
  readonly reading = signal(false);
  readonly discovery = signal<CancellableOperation | null>(null);
  readonly accountError = signal('');
  private batch: Batch | null = null;
  private destroyed = false;

  constructor() {
    effect(() => { const scope = this.scope(); untracked(() => {
      if (this.batch && this.batch.scope !== scope) this.stop();
      if (this.outcomes()?.scope !== scope) this.outcomes.set(null);
    }); });
  }

  private accountKey(owner: Account): string {
    return owner.kind === 'github' ? 'gh:' + owner.account.id : 'gl:' + owner.connection.connectionId;
  }

  change(id: string, key: 'remote' | 'account', value: string): void {
    if (this.reading() || this.disabled() || !this.selected().some(repo => repo.id === id)) return;
    this.drafts.update(drafts => ({ ...drafts, [id]: { ...(drafts[id] ?? { remote: '', account: '' }), [key]: value } }));
  }

  async identifyGithub(): Promise<void> {
    if (this.disabled() || this.discovery() || this.reading() || this.git.browserPreview() || !this.selected().length) return;
    const operation = new CancellableOperation(crypto.randomUUID());
    this.discovery.set(operation); this.accountError.set('');
    const current = () => !this.destroyed && this.discovery() === operation && this.workspaceId() === this.git.activeWorkspaceId();
    try {
      const account = await workspace_github_review_account({ operationId: operation.id });
      if (current()) this.github.set(account);
    } catch (error) {
      if (current()) { this.github.set(null); this.accountError.set(this.git.formatError(error)); }
    } finally { operation.finish(); if (this.discovery() === operation) this.discovery.set(null); }
  }

  async readGitlabConnections(): Promise<void> {
    if (this.disabled() || this.discovery() || this.reading() || this.git.browserPreview() || !this.selected().length) return;
    const operation = new CancellableOperation(crypto.randomUUID());
    this.discovery.set(operation); this.accountError.set('');
    const current = () => !this.destroyed && this.discovery() === operation && this.workspaceId() === this.git.activeWorkspaceId();
    try {
      const connections = await ipc.gitlab_connections();
      if (current()) {
        this.gitlab.set(connections);
        if (!connections.length) this.accountError.set('No GitLab accounts are connected. Connect one in the hosted repository browser.');
      }
    } catch (error) {
      if (current()) { this.gitlab.set([]); this.accountError.set(this.git.formatError(error)); }
    } finally { operation.finish(); if (this.discovery() === operation) this.discovery.set(null); }
  }

  load(): void {
    if (this.reading() || this.disabled() || this.discovery() || this.git.browserPreview()
      || this.workspaceId() !== this.git.activeWorkspaceId() || !this.targets().length) return;
    const selections = this.targets();
    const run: Batch = { scope: this.scope(), selections: [...selections], active: new Map() };
    this.batch = run;
    this.outcomes.set({ scope: run.scope, rows: selections.map(target => ({ target, status: 'pending' })) });
    this.reading.set(true); this.pump(run);
  }

  private pump(run: Batch): void {
    if (!this.owns(run)) return;
    while (run.active.size < REVIEW_READ_CONCURRENCY) {
      // A GitLab connection grants only one active lease. GitHub has a
      // separate token snapshot per call and can occupy both global slots.
      const blocked = new Set([...run.active.values()].flatMap(row => row.owner.kind === 'gitlab' ? [this.accountKey(row.owner)] : []));
      const i = run.selections.findIndex(row => row.owner.kind === 'github' || !blocked.has(this.accountKey(row.owner)));
      if (i < 0) break;
      const [target] = run.selections.splice(i, 1);
      const operation = new CancellableOperation(crypto.randomUUID());
      run.active.set(operation, target);
      this.publish(run, { target, status: 'reading' });
      void this.read(run, target, operation);
    }
    if (!run.active.size && !run.selections.length) { this.batch = null; this.reading.set(false); }
  }

  private async read(run: Batch, target: Target, operation: CancellableOperation): Promise<void> {
    const args = { repoId: target.id, remote: target.remote, operationId: operation.id };
    try {
      const summary = target.owner.kind === 'github'
        ? await workspace_github_reviews({ ...args, expectedAccount: target.owner.account })
        : await workspace_gitlab_reviews({ ...args,
            connectionId: target.owner.connection.connectionId, expectedAccount: target.owner.connection.account });
      const expected = target.owner.kind === 'github'
        ? { id: target.owner.account.id, origin: 'https://github.com' } : target.owner.connection.account;
      if (summary.accountId !== expected.id || summary.origin !== expected.origin || summary.provider.toLowerCase() !== target.owner.kind) {
        this.publish(run, { target, status: 'failed', error: 'The result belongs to a different hosted account.' });
      } else {
        this.publish(run, { target, status: 'done', summary });
      }
    } catch (error) {
      this.publish(run, { target, status: 'failed', error: this.git.formatError(error) });
    } finally {
      operation.finish(); run.active.delete(operation);
      if (this.owns(run)) this.pump(run);
      else if (this.batch === run && run.active.size === 0) { this.batch = null; this.reading.set(false); }
    }
  }

  private owns(run: Batch): boolean {
    return !this.destroyed && this.batch === run && this.scope() === run.scope && run.selections !== STOPPED;
  }

  private publish(run: Batch, result: Result): void {
    if (!this.owns(run)) return;
    this.outcomes.update(value => value?.scope === run.scope
      ? { scope: run.scope, rows: value.rows.map(row => row.target === result.target ? result : row) } : value);
  }

  stop(): void {
    const run = this.batch;
    if (!run || run.selections === STOPPED) return;
    run.selections = STOPPED;
    this.outcomes.update(value => value?.scope === run.scope ? { scope: run.scope, rows: value.rows.map(row =>
      row.status === 'pending' || row.status === 'reading' ? { ...row, status: 'cancelled' } : row) } : value);
    for (const operation of run.active.keys()) void operation.cancel();
    if (!run.active.size) { this.batch = null; this.reading.set(false); }
  }

  open(result: Result, url: string): void {
    if (!this.disabled() && this.results().includes(result) && result.summary?.entries.some(entry => entry.url === url)) {
      void this.git.openExternalUrl(url);
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    const discovery = this.discovery();
    this.discovery.set(null);
    if (discovery) void discovery.cancel();
    this.stop();
  }
}

const STOPPED: Target[] = [];
