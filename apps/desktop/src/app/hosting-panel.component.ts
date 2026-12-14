import { HostedIssueEditorComponent, type IssueEditContext } from './hosted-issue-editor.component';
import { HostedPullCommitsComponent } from './hosted-pull-commits.component';
import { HostedPagerComponent } from './hosted-pager.component';
import { HostedIssueBranchComponent, type HostedIssueBranchContext } from './hosted-issue-branch.component';
import { load_hosted_filtered_pull_page } from '@git-khronos/contracts/deferred-hosting';
import { HostedInlineCommentsComponent } from './hosted-inline-comments.component';
import { HostedReviewThreadsComponent } from './hosted-review-threads.component';
import { HostedWritePanelComponent, type HostedWriteIntent } from './hosted-write-panel.component';
import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { ipc, type HostedCommentSide, type HostedEntry, type HostedReview, type HostedReviewFile, type HostingPage, type HostingSection, type HostingState, type HostedReviewQuery, type HostedPullFilters, type HostedPullFilterScope, type HostedPullMatch } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';

const pullMatchFields = [
  { key: 'author', label: 'Author login', placeholder: 'octocat' },
  { key: 'head', label: 'Source branch', placeholder: 'feature/topic' },
  { key: 'base', label: 'Destination branch', placeholder: 'main' },
] as const;
type PullMatchField = typeof pullMatchFields[number]['key'];
type PullFilterDraft = { text: string } & Record<PullMatchField, HostedPullMatch>;
type PullPageScope = { scope: HostedPullFilterScope; account: string };

@Component({
  selector: 'gk-hosting-panel',
  imports: [HostedIssueEditorComponent, HostedPullCommitsComponent, HostedPagerComponent, HostedWritePanelComponent, HostedInlineCommentsComponent, HostedReviewThreadsComponent, HostedIssueBranchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3>Reviews and checks</h3>
    <p>Loads GitHub data using your installed, authenticated <code>gh</code> CLI. Requests use its current account. Select a remote and load explicitly.</p>
    <div class="tools"><div class="field"><label for="hosting-remote">GitHub remote</label><select id="hosting-remote" [disabled]="busy()" (change)="remote.set($any($event.target).value)">
      <option value="" [selected]="!remote()">Choose a remote</option>@for (item of remotes(); track item.name) { <option [value]="item.name" [selected]="remote() === item.name">{{ item.name }} — {{ item.fetchUrl }}</option> }
    </select></div><div class="field"><label for="hosting-section">Hosted section</label><select id="hosting-section" [value]="section()" [disabled]="busy()" (change)="section.set($any($event.target).value)"><option value="pullRequests">Pull requests</option><option value="issues">Issues</option></select></div>
      <div class="field"><label for="hosting-state">Record state</label><select id="hosting-state" [value]="state()" [disabled]="busy()" (change)="state.set($any($event.target).value)"><option value="open">Open</option><option value="closed">Closed</option><option value="all">All</option></select></div>
      <button type="button" [disabled]="!remote() || busy() || git.busy() || git.browserPreview()" (click)="load()">Load from GitHub</button>
      <button type="button" [disabled]="!remote() || busy() || git.busy() || git.browserPreview()" (click)="openWrite('createPull')">Create pull request</button>
      @if (busy()) { <button type="button" [disabled]="cancelling()" (click)="cancel()">Cancel hosted request</button> }
    </div>
    @if (section() === 'pullRequests') {
      <details class="pull-filters">
        <summary>Filter pull requests across pages</summary>
        <p>Combine filters with the selected record state, then choose Load from GitHub. Author logins and branch names are exact.</p>
        <div class="tools">
          <div class="field"><label for="hosting-pull-text">Title or description text</label><input id="hosting-pull-text" type="search" maxlength="256" [value]="pullDraft().text" (input)="changePullText($any($event.target).value)" /></div>
          @for (field of pullMatchFields; track field.key) {
            <div class="field">
              <label [for]="'hosting-pull-' + field.key">{{ field.label }}</label>
              <input [id]="'hosting-pull-' + field.key" [placeholder]="field.placeholder" [attr.maxlength]="field.key === 'author' ? 96 : 1024"
                [value]="pullDraft()[field.key].value" (input)="changePullMatch(field.key, $any($event.target).value)" />
              <label class="filter-toggle"><input type="checkbox" [checked]="pullDraft()[field.key].exclude"
                (change)="changePullExclusion(field.key, $any($event.target).checked)" /> Exclude matching {{ field.label.toLowerCase() }}</label>
            </div>
          }
        </div>
      </details>
    }
    <p>Repository: {{ git.repository()?.path ?? 'No repository selected' }}</p>
    @if (writeIntent(); as intent) { <gk-hosted-write-panel [remote]="remote()" [intent]="intent" (dismiss)="closeWrite()" (submitted)="invalidateHostedSnapshot()" (unconfirmed)="invalidateHostedSnapshot()"
      (inspectionRefused)="retireRefusedInspection(intent)" /> }
    @if (!remotes().length) { <p>Select a repository with a github.com fetch remote. Other hosting providers remain accessible through repository browser links.</p> }
    @if (error()) { <p role="alert" data-hosted-error tabindex="-1">{{ error() }}</p> }
    @if (busy()) { <p role="status">Loading hosted data…</p> }
    @if (visiblePage(); as page) {
      <p data-hosted-page-status tabindex="-1" role="status">{{ page.entries.length }} records loaded for {{ page.repository }}. Snapshot from the last explicit load.</p>
      @if (visiblePullScope(); as source) {
        <p>Filtered GitHub pull requests for {{ source.scope.repository }} · Account: {{ source.account }}</p>
      } @else {
        <label>Filter this page<input type="search" [value]="query()" (input)="query.set($any($event.target).value)" /></label>
      }
      @if (page.mayHaveMore) { <p>More records may exist. Use the page controls to continue reading.</p> }
      <gk-hosted-pager label="hosted records" [page]="page.page" [more]="page.nextPage !== null" [disabled]="busy() || git.busy()" (pageChange)="load($event, true)" />
      @for (entry of entries(); track entry.number) {
        <article><h4>#{{ entry.number }} {{ entry.title }}</h4><p>{{ entry.state }} · {{ entry.author }} @if (entry.branch) { · {{ entry.branch }} }</p>
          @if (entry.commitOid) { <code>{{ entry.commitOid }}</code> }
          @if (entry.body) { <details><summary>Description</summary><pre>{{ entry.body }}</pre></details> }
          <div class="tools"><button type="button" [disabled]="git.busy()" (click)="open(entry)">Open #{{ entry.number }} on GitHub</button>
          @if (section() === 'pullRequests') { <button type="button" [disabled]="busy() || git.busy()" (click)="inspect(entry)">Inspect #{{ entry.number }}</button> }
          @else {
            @if (entry.issueId) {
              <button type="button" [disabled]="busy() || git.busy() || git.browserPreview() || !!issueEdit()" (click)="openIssueEdit(entry)">Edit issue #{{ entry.number }}…</button>
            }
            <button type="button" [disabled]="busy() || git.busy() || !issueBranchAvailable()" (click)="openIssueBranch(entry)">Review local branch for issue #{{ entry.number }}</button> }</div>
        </article>
      } @empty { <p>{{ visiblePullScope() ? 'No pull requests match on this page.' : page.entries.length ? 'No records match this filter.' : 'No records on this API page.' }}</p> }
    }
    @if (issueEdit(); as context) {
      @if (context.checkoutScope === git.activeCheckoutScope() && context.remote === remote() && section() === 'issues') {
        <gk-hosted-issue-editor [context]="context" (dismiss)="issueEdit.set(null)" />
      }
    }
    @if (visibleIssueBranch(); as selected) {
      @for (context of [selected]; track context) {
        <gk-hosted-issue-branch [context]="context" (dismiss)="issueBranch.set(null)" />
      }
    }
    @if (visibleReview(); as review) {
      <section aria-label="Pull request inspection" data-hosted-review-status tabindex="-1"><h3>Pull request #{{ reviewNumber() }}</h3><p>{{ review.headBranch }} → {{ review.baseBranch }}</p><code>Head commit: {{ review.headOid }}</code>
        <p>This snapshot does not update automatically. Refresh to check the same head commit again.</p>
        <div class="tools">
          <button type="button" [disabled]="busy() || git.busy() || !!writeIntent()" (click)="refreshInspection(review)">Refresh inspection</button>
          <button type="button" [disabled]="busy() || git.busy()" (click)="openWrite('review', review.headOid)">Review pull request</button><button type="button" [disabled]="busy() || git.busy()" (click)="openReviewerRequest(review)">Request reviewers</button><button type="button" [disabled]="busy() || git.busy()" (click)="openWrite('merge', review.headOid)">Merge pull request</button>
          @if (review.cleanupBranch && review.commitRevision) {
            <button type="button" [disabled]="busy() || git.busy() || git.browserPreview()" (click)="openCleanup(review)">Review source branch deletion…</button>
          }
          @if (review.stateAction && review.commitRevision) {
            <button type="button" [disabled]="busy() || git.busy() || git.browserPreview()" (click)="openPullState(review)">{{ review.stateAction === 'close' ? 'Close' : 'Reopen' }} pull request…</button>
          }
        </div>
        @for (warning of review.warnings; track $index) { <p role="alert">{{ warning }}</p> }
        @if (review.sections.reviews) {
          <h4>Latest submitted decisions</h4><p>Latest approval, change request or dismissal per reviewer, after reading every review page. Comment-only reviews do not replace decisions. Provider branch rules still determine merge eligibility.</p>
          <ul aria-label="Latest submitted review decisions">@for (item of review.currentReviews; track item.name) { <li>{{ item.name }} · {{ item.state }} · {{ item.submittedAt }}
            <code class="review-commit">{{ reviewCommitLabel(item.commitOid, review.headOid) }}</code>
          </li> } @empty { <li>No submitted approval or change-request decisions.</li> }</ul>
          <h4>Review history</h4>
          <gk-hosted-pager label="review history" [page]="review.query.reviewsPage" [more]="review.reviewsMayHaveMore" [disabled]="busy() || git.busy()" (pageChange)="reviewPage('reviewsPage', $event)" />
          @for (item of review.reviews; track $index) {
            <article>
              <strong>{{ item.name }} · {{ item.state }}</strong>
              <code class="review-commit">{{ reviewCommitLabel(item.commitOid, review.headOid) }}</code>
              <pre>{{ item.body }}</pre>
            </article>
          } @empty { <p>No review events on this page.</p> }
        }
        @if (review.commitRevision; as revision) {
          <gk-hosted-pull-commits (inspectionStale)="retireStaleInspection(review, $event)"
            [remote]="remote()" [revision]="revision" [disabled]="busy() || git.busy()" />
        }
        <gk-hosted-inline-comments (inspectionStale)="retireStaleInspection(review, $event)"
          [remote]="remote()" [pullNumber]="+reviewNumber()" [headOid]="review.headOid"
          [disabled]="busy() || git.busy()" (reply)="openReply($event, review)" (replyRetired)="retireReply()" />
        <gk-hosted-review-threads (inspectionStale)="retireStaleInspection(review, $event)"
          [remote]="remote()" [pullNumber]="+reviewNumber()" [headOid]="review.headOid"
          [disabled]="busy() || git.busy()" (stateChange)="openThreadState($event, review)" (stateChangeRetired)="retireThreadState()" />
        <h4>Checks at this head commit</h4>
        @if (review.sections.checks) {
          <gk-hosted-pager label="check runs" [page]="review.query.checksPage" [more]="review.checksMayHaveMore" [disabled]="busy() || git.busy()" (pageChange)="reviewPage('checksPage', $event)" />
          @if (review.checks.length) {
            <p>Latest runs returned by GitHub. Earlier attempts may be omitted. Different suites can report different results for the same check.</p>
          }
          @for (item of review.checks; track $index) {
            <p>{{ item.name }} · {{ item.state }}<br><small>{{ item.body || 'Run details unavailable' }}</small></p>
          } @empty { <p>No check runs returned. This does not establish that CI passed.</p> }
        }
        <h4>Commit status contexts</h4>
        @if (review.sections.statuses) {
          <p>Provider combined commit-status state: {{ review.legacyState }}. Check runs and branch rules are separate.</p>
          <gk-hosted-pager label="status contexts" [page]="review.query.statusesPage" [more]="review.statusesMayHaveMore" [disabled]="busy() || git.busy()" (pageChange)="reviewPage('statusesPage', $event)" />
          @for (item of review.legacyStatuses; track $index) { <p>{{ item.name }} · {{ item.state }} · {{ item.body }}</p> } @empty { <p>No commit status contexts on this page.</p> }
        }
        <h4>Changed files</h4>
        @if (review.sections.files) {
          <gk-hosted-pager label="changed files" [page]="review.query.filesPage" [more]="review.filesMayHaveMore" [disabled]="busy() || git.busy()" (pageChange)="reviewPage('filesPage', $event)" />
          @for (file of review.files; track file.path) { <details><summary>{{ file.path }} · {{ file.state }} · +{{ file.additions }} −{{ file.deletions }}</summary>
            @if (file.patch) { <pre>{{ file.patch }}</pre> } @else { <p>No textual patch supplied by the provider. Open GitHub for the complete file.</p> }
            @if (file.commentBlobOid && !git.browserPreview()) {
              @if (file.state !== 'removed') {
                <button type="button" [disabled]="busy() || git.busy()" [attr.aria-label]="'Comment on file ' + file.path"
                  (click)="openFileComment(file, review)">Comment on file</button>
              }
              @if (fileCommentSides().get(file)?.has('RIGHT')) {
                <button type="button" [disabled]="busy() || git.busy()" [attr.aria-label]="'Comment on added line in ' + file.path"
                  (click)="openFileComment(file, review, 'RIGHT')">Comment on added line</button>
                <button type="button" [disabled]="busy() || git.busy()" [attr.aria-label]="'Suggest a change in ' + file.path"
                  (click)="openFileComment(file, review, 'RIGHT', true)">Suggest a change</button>
              }
              @if (fileCommentSides().get(file)?.has('LEFT')) {
                <button type="button" [disabled]="busy() || git.busy()" [attr.aria-label]="'Comment on removed line in ' + file.path"
                  (click)="openFileComment(file, review, 'LEFT')">Comment on removed line</button>
              }
            }
          </details> } @empty { <p>No changed files on this page.</p> }
          @if (review.filesMayHaveMore) { <p>More files may exist. Use Next changed files page to continue.</p> }
        }
        <p>Provider patches may be truncated. Review the complete change on GitHub before deciding.</p>
      </section>
    }
  `,
  styles: [`
    .review-commit { display: block; margin: 4px 0 8px; }
    h3 { font-size: 15px; } h4 { font-size: 14px; margin: 0 0 8px; } p, label, code, pre, summary { font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
    .tools { display: flex; align-items: end; gap: 10px; flex-wrap: wrap; margin: 12px 0; } .field { flex: 1 1 200px; min-width: 0; } label { display: block; }
    input, select { display: block; box-sizing: border-box; width: 100%; margin-top: 4px; } button, input, select { padding: 7px 10px; min-height: 32px; color: var(--text); background: var(--inspector-row); border: 1px solid var(--inspector-divider); }
    button { cursor: pointer; } button:disabled { opacity: .5; cursor: default; } button:focus-visible, input:focus-visible, select:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .pull-filters { border: 1px solid var(--inspector-divider); border-radius: 5px; padding: 8px; }
    .filter-toggle { display: flex; align-items: center; gap: 5px; margin-top: 6px; }
    .filter-toggle input { width: auto; margin: 0; min-height: auto; }
    article, section { border: 1px solid var(--inspector-divider); padding: 14px; margin: 12px 0; border-radius: 5px; } pre { white-space: pre-wrap; max-height: 400px; overflow: auto; } summary { cursor: pointer; padding: 8px 0; } [role=alert] { color: var(--danger); }
  `],
})
export class HostingPanelComponent implements OnDestroy {
  protected reviewCommitLabel(commit: string, head: string): string {
    if (!commit) return 'Review commit unknown';
    return commit === head.toLowerCase() ? 'Review on inspected head' : 'Review on another commit: ' + commit;
  }

  readonly git = inject(GitKhronosService);
  readonly remote = signal('');
  readonly section = signal<HostingSection>('pullRequests');
  readonly state = signal<HostingState>('open');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private selectedReview: HostedEntry | null = null;
  readonly query = signal('');
  protected readonly pullMatchFields = pullMatchFields;
  protected readonly pullDraft = signal<PullFilterDraft>({
    text: '', author: { value: '', exclude: false }, head: { value: '', exclude: false }, base: { value: '', exclude: false },
  });
  private readonly filters = computed<HostedPullFilters | null>(() => {
    if (this.section() !== 'pullRequests') return null;
    const draft = this.pullDraft();
    const rule = (field: HostedPullMatch) => {
      const value = field.value.trim();
      return value ? { value, exclude: field.exclude } : null;
    };
    const result = { text: draft.text.trim(), author: rule(draft.author), head: rule(draft.head), base: rule(draft.base) };
    return result.text || result.author || result.head || result.base ? result : null;
  });

  readonly busy = signal(false);
  readonly cancelling = signal(false);
  readonly error = signal('');
  readonly page = signal<{ key: string; value: HostingPage; pullScope: PullPageScope | null } | null>(null);
  readonly review = signal<{ key: string; value: HostedReview } | null>(null);
  readonly reviewNumber = signal('');
  readonly writeIntent = signal<HostedWriteIntent | null>(null);
  protected readonly issueEdit = signal<IssueEditContext | null>(null);
  protected readonly issueBranch = signal<HostedIssueBranchContext | null>(null);
  private readonly submission = viewChild(HostedWritePanelComponent);
  private writeOpener: HTMLElement | null = null;
  private operation: { id: string; cancelled: boolean } | null = null;
  private destroyed = false;
  readonly remotes = computed(() => (this.git.repository()?.remotes ?? []).filter(remote => /^(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/.test(remote.fetchUrl)));
  private readonly key = computed(() => JSON.stringify([this.git.activeRepositoryReadScope(), this.remote(), this.remotes().find(remote => remote.name === this.remote())?.fetchUrl, this.section(), this.state()]));
  private readonly readKey = computed(() => JSON.stringify([this.key(), this.filters()]));
  private readonly visibleRecord = computed(() => this.page()?.key === this.readKey() ? this.page() : null);
  readonly visiblePage = computed(() => this.visibleRecord()?.value ?? null);
  protected readonly visibleIssueBranch = computed(() => {
    const context = this.issueBranch();
    return context && this.section() === 'issues' && context.readKey === this.readKey()
      && context.checkoutScope === this.git.activeCheckoutScope() && this.visiblePage()?.entries.includes(context.issue)
      ? context : null;
  });
  protected readonly issueBranchAvailable = computed(() => {
    const repo = this.git.repository();
    return !!repo && !repo.bare && !!repo.headOid && repo.branches.some(branch => !branch.remote);
  });

  protected readonly visiblePullScope = computed(() => this.visibleRecord()?.pullScope ?? null);
  readonly visibleReview = computed(() => this.review()?.key === this.readKey() ? this.review()!.value : null);
  readonly fileCommentSides = computed(() => new Map(
    this.visibleReview()?.files.map(file => [file, new Set(file.commentLines.map(line => line.side))]),
  ));
  readonly entries = computed(() => {
    const query = this.query().trim().toLocaleLowerCase();
    return (this.visiblePage()?.entries ?? []).filter(item => !query || `${item.number} ${item.title} ${item.author} ${item.state} ${item.branch}`.toLocaleLowerCase().includes(query));
  });
  constructor() {
    effect(() => { const remotes = this.remotes(); if (!remotes.some(remote => remote.name === this.remote())) this.remote.set(remotes.find(remote => remote.name === 'origin')?.name ?? remotes[0]?.name ?? ''); });
    effect(() => { this.key(); this.invalidateHostedSnapshot(); this.error.set(''); this.writeIntent.set(null); if (this.operation) { this.operation.cancelled = true; void ipc.cancel_git_operation({ operationId: this.operation.id }).catch(() => undefined); } });
    effect(() => {
      const scope = this.git.activeCheckoutScope();
      untracked(() => {
        this.retireTargetedWrite();
        if (this.issueEdit()?.checkoutScope !== scope) this.issueEdit.set(null);
        if (this.issueBranch()?.checkoutScope !== scope) this.issueBranch.set(null);
      });
    });
  }
  protected changePullText(text: string): void {
    this.updatePullDraft(draft => ({ ...draft, text }));
  }
  protected changePullMatch(field: PullMatchField, value: string): void {
    this.updatePullDraft(draft => ({ ...draft, [field]: { ...draft[field], value } }));
  }
  protected changePullExclusion(field: PullMatchField, exclude: boolean): void {
    this.updatePullDraft(draft => ({ ...draft, [field]: { ...draft[field], exclude } }));
  }
  private updatePullDraft(update: (draft: PullFilterDraft) => PullFilterDraft): void {
    const key = this.readKey();
    this.pullDraft.update(update);
    if (key === this.readKey()) return;
    this.invalidateHostedSnapshot();
    this.error.set('');
    if (this.writeIntent()?.kind !== 'createPull') this.writeIntent.set(null);
    const operation = this.operation;
    if (operation && !operation.cancelled) {
      operation.cancelled = true;
      void ipc.cancel_git_operation({ operationId: operation.id }).catch(() => undefined);
    }
  }
  private async run(action: (repoId: string, id: string) => Promise<void>): Promise<void> {
    const repoId = this.git.activeRepositoryId();
    if (!repoId || this.busy() || this.git.busy() || !this.remote()) return;
    const operation = { id: crypto.randomUUID(), cancelled: false }; const key = this.readKey();
    this.operation = operation; this.busy.set(true); this.cancelling.set(false); this.error.set('');
    try {
      const outcome = await this.git.run('Loading hosted repository data…', async report => {
        await action(repoId, operation.id);
        if (this.destroyed || operation.cancelled || this.readKey() !== key) throw { kind: 'operationCancelled', message: 'Hosted request cancelled.', hint: null };
        report('Hosted repository snapshot loaded');
      }, repoId, operation.id);
      if (!this.destroyed && this.readKey() === key && outcome !== 'success') {
        const message = operation.cancelled ? 'Hosted request cancelled.' : this.git.error() ?? 'Hosted request failed.';
        this.error.set(message); this.page.set(null); this.review.set(null);
      }
    } finally { this.operation = null; this.busy.set(false); this.cancelling.set(false); }
  }
  async load(page = 1, paging = false): Promise<void> {
    if (this.busy() || this.git.busy()) return;
    const current = this.visibleRecord();
    if (paging && !current) return;
    this.retireTargetedWrite();
    this.selectedReview = null;
    const state = this.state(), filters = this.filters();
    const key = this.readKey(), remote = this.remote(), section = this.section();
    this.page.set(null); this.review.set(null); this.issueEdit.set(null); this.issueBranch.set(null); this.query.set('');
    await this.run(async (repoId, id) => {
      let value: HostingPage;
      let pullScope: PullPageScope | null = null;
      if (filters) {
        const scope = paging ? current?.pullScope?.scope ?? null : null;
        const result = await load_hosted_filtered_pull_page({ repoId, remote, query: { page, state, filters, scope }, operationId: id });
        value = result.page;
        pullScope = { scope: result.scope, account: result.account };
      } else {
        value = await ipc.load_hosting_page({ repoId, remote, section, query: { page, state, branch: null }, operationId: id });
      }
      if (!this.destroyed && !this.operation?.cancelled && key === this.readKey()) { this.page.set({ key, value, pullScope }); this.focusResult('[data-hosted-page-status]', key); }
    });
  }
  async inspect(entry: HostedEntry, query: HostedReviewQuery = { filesPage: 1, reviewsPage: 1, checksPage: 1, statusesPage: 1 }): Promise<void> {
    if (this.busy() || this.git.busy() || !this.visiblePage()?.entries.includes(entry) || this.section() !== 'pullRequests') return;
    this.retireTargetedWrite();
    this.selectedReview = entry;
    const key = this.readKey(), remote = this.remote(); this.review.set(null); this.reviewNumber.set(entry.number);
    await this.run(async (repoId, id) => {
      const value = await ipc.load_hosted_review({ repoId, remote, pullNumber: Number(entry.number), expectedHeadOid: entry.commitOid, query, operationId: id });
      if (!this.destroyed && !this.operation?.cancelled && key === this.readKey()) { this.review.set({ key, value }); this.focusResult('[data-hosted-review-status]', key); }
    });
  }
  refreshInspection(review: HostedReview): void {
    const entry = this.selectedReview;
    if (entry && this.visibleReview() === review && !this.writeIntent()) void this.inspect(entry);
  }
  reviewPage(field: keyof HostedReviewQuery, page: number): void {
    const review = this.visibleReview(), entry = this.selectedReview;
    if (review && entry && !this.busy() && !this.git.busy()) void this.inspect(entry, { ...review.query, [field]: page });
  }
  openWrite(kind: 'createPull' | 'review' | 'merge', headOid = ''): void {
    if (this.busy() || this.git.busy() || !this.remote()) return;
    this.writeOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.writeIntent.set({ kind, number: kind === 'createPull' ? 0 : Number(this.reviewNumber()), headOid });
  }
  openCleanup(review: HostedReview): void {
    const revision = review.commitRevision, branch = review.cleanupBranch;
    if (!revision || !branch || this.visibleReview() !== review || this.busy() || this.git.busy()
      || this.git.browserPreview() || !this.remote() || revision.number !== Number(this.reviewNumber())) return;
    this.openTargetedWrite({ kind: 'cleanupBranch', number: revision.number, headOid: revision.headOid, revision, branch });
  }
  openPullState(review: HostedReview): void {
    const revision = review.commitRevision, action = review.stateAction;
    if (!revision || !action || this.visibleReview() !== review || this.busy() || this.git.busy()
      || this.git.browserPreview() || !this.remote() || revision.number !== Number(this.reviewNumber())) return;
    this.openTargetedWrite({ kind: 'pullState', number: revision.number, headOid: revision.headOid, revision, action });
  }
  openReviewerRequest(review: HostedReview): void {
    if (this.busy() || this.git.busy() || this.git.browserPreview() || !this.remote() || this.visibleReview() !== review) return;
    const repository = this.visiblePage()?.repository;
    if (!repository) return;
    this.openTargetedWrite({ kind: 'requestReviewers', number: Number(this.reviewNumber()), headOid: review.headOid, repository });
  }
  openReply(target: { commentId: string; accountId: string }, review: HostedReview): void {
    if (this.busy() || this.git.busy() || !this.remote() || this.visibleReview() !== review) return;
    this.openTargetedWrite({ kind: 'reply', number: Number(this.reviewNumber()), headOid: review.headOid, ...target });
  }
  openThreadState(target: { threadId: string; viewerId: string; resolve: boolean }, review: HostedReview): void {
    if (this.busy() || this.git.busy() || this.git.browserPreview() || !this.remote() || this.visibleReview() !== review) return;
    this.openTargetedWrite({ kind: 'threadState', number: Number(this.reviewNumber()), headOid: review.headOid, ...target });
  }
  openFileComment(file: HostedReviewFile, review: HostedReview, side: HostedCommentSide | null = null, suggestion = false): void {
    if (this.busy() || this.git.busy() || this.git.browserPreview() || !this.remote()
      || this.visibleReview() !== review || !review.files.includes(file) || !file.commentBlobOid
      || (side === null && file.state === 'removed') || (suggestion && side !== 'RIGHT')) return;
    const lineOptions = side === null ? null : file.commentLines.filter(option => option.side === side);
    if (lineOptions?.length === 0) return;
    this.openTargetedWrite({ kind: 'fileComment', number: Number(this.reviewNumber()), headOid: review.headOid,
      filesPage: review.query.filesPage, path: file.path, blobOid: file.commentBlobOid,
      lineOptions, suggestion });
  }
  private openTargetedWrite(intent: HostedWriteIntent): void {
    this.writeOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.writeIntent.set(intent);
    setTimeout(() => {
      if (!this.destroyed && this.writeIntent() === intent) {
        const field = intent.kind === 'cleanupBranch' || intent.kind === 'pullState' || intent.kind === 'threadState' || intent.kind === 'requestReviewers' ? '#hosted-write-heading' :
          intent.kind === 'fileComment' && intent.lineOptions ? '#hosted-write-line' : '#hosted-write-body';
        this.host.nativeElement.querySelector<HTMLElement>(field)?.focus();
      }
    });
  }
  retireReply(): void {
    if (this.writeIntent()?.kind === 'reply' && !this.submission()?.submitting()) this.writeIntent.set(null);
  }
  retireThreadState(): void {
    if (this.writeIntent()?.kind === 'threadState' && !this.submission()?.submitting() && !this.submission()?.receipt()) this.writeIntent.set(null);
  }
  private retireTargetedWrite(): void {
    const kind = this.writeIntent()?.kind;
    if (kind === 'cleanupBranch' || kind === 'pullState' || kind === 'fileComment' || kind === 'reply' || kind === 'threadState' || kind === 'requestReviewers') this.writeIntent.set(null);
  }
  closeWrite(): void {
    this.writeIntent.set(null);
    const opener = this.writeOpener;
    setTimeout(() => { if (!this.destroyed) { if (opener?.isConnected) opener.focus(); else this.host.nativeElement.querySelector<HTMLElement>('.tools button')?.focus(); } });
  }
  retireStaleInspection(review: HostedReview, message: string): void {
    if (this.destroyed || this.visibleReview() !== review) return;
    this.invalidateHostedSnapshot();
    this.error.set(message);
    if (this.host.nativeElement.querySelector('[data-hosted-review-status]:focus-within')) {
      this.focusResult('[data-hosted-error]', this.readKey());
    }
  }
  retireRefusedInspection(intent: HostedWriteIntent): void {
    // A draft can outlive its inspection. Never discard a different PR or a newer head.
    if (intent.number === Number(this.reviewNumber()) && intent.headOid === this.visibleReview()?.headOid) {
      this.invalidateHostedSnapshot();
    }
  }
  invalidateHostedSnapshot(): void { this.page.set(null); this.review.set(null); this.issueEdit.set(null); this.issueBranch.set(null); this.selectedReview = null; }
  private focusResult(selector: string, key: string): void {
    setTimeout(() => { if (!this.destroyed && this.readKey() === key) this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(); });
  }
  async cancel(): Promise<void> {
    if (!this.operation || this.cancelling()) return;
    this.operation.cancelled = true; this.cancelling.set(true);
    this.page.set(null); this.review.set(null);
    try {
      const acknowledged = await ipc.cancel_git_operation({ operationId: this.operation.id });
      if (!acknowledged && !this.destroyed) this.error.set('Cancellation is not yet acknowledged; the result will be discarded.');
    }
    catch { if (!this.destroyed) { this.error.set('Cancellation could not be confirmed. Close this panel or wait for the request.'); this.cancelling.set(false); } }
  }
  protected openIssueEdit(issue: HostedEntry): void {
    const page = this.visiblePage(), repoId = this.git.activeRepositoryId(), number = Number(issue.number);
    if (!page?.entries.includes(issue) || !repoId || this.section() !== 'issues' || this.issueEdit() || !issue.issueId
      || !Number.isSafeInteger(number) || number < 1 || this.git.browserPreview() || this.busy() || this.git.busy()) return;
    this.issueEdit.set({ repoId, remote: this.remote(), checkoutScope: this.git.activeCheckoutScope(),
      target: { repository: page.repository, number, issueId: issue.issueId } });
  }
  protected openIssueBranch(issue: HostedEntry): void {
    const page = this.visiblePage(), repo = this.git.repository(), number = Number(issue.number);
    if (!page?.entries.includes(issue) || !repo?.headOid || this.section() !== 'issues' || !this.issueBranchAvailable()
      || this.busy() || this.git.busy() || !Number.isSafeInteger(number) || number < 1 || number > 0xffffffff) return;
    this.issueBranch.set({ issue, repository: page.repository, remote: this.remote(), repoId: repo.id,
      checkoutScope: this.git.activeCheckoutScope(), checkoutBranch: repo.status.branch,
      checkoutOid: repo.headOid, readKey: this.readKey() });
  }
  open(entry: HostedEntry): void { if (this.visiblePage()?.entries.includes(entry)) void this.git.openExternalUrl(entry.url); }
  ngOnDestroy(): void { this.destroyed = true; if (this.operation) { this.operation.cancelled = true; void ipc.cancel_git_operation({ operationId: this.operation.id }).catch(() => undefined); } }
}
