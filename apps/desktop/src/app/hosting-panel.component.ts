import { HostedPagerComponent } from './hosted-pager.component';
import { HostedWritePanelComponent, type HostedWriteIntent } from './hosted-write-panel.component';
import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ipc, type HostedEntry, type HostedReview, type HostedWorkflowJob, type HostedWorkflowJobs, type HostingPage, type HostingSection, type HostingState, type HostedReviewQuery } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';

@Component({
  selector: 'gk-hosting-panel',
  imports: [HostedPagerComponent, HostedWritePanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3>Reviews, issues and workflows</h3>
    <p>Loads GitHub data using your installed, authenticated <code>gh</code> CLI. Requests use its current account. Select a remote and load explicitly.</p>
    <div class="tools"><div class="field"><label for="hosting-remote">GitHub remote</label><select id="hosting-remote" [disabled]="busy()" (change)="remote.set($any($event.target).value)">
      <option value="" [selected]="!remote()">Choose a remote</option>@for (item of remotes(); track item.name) { <option [value]="item.name" [selected]="remote() === item.name">{{ item.name }} — {{ item.fetchUrl }}</option> }
    </select></div><div class="field"><label for="hosting-section">Hosted section</label><select id="hosting-section" [value]="section()" [disabled]="busy()" (change)="section.set($any($event.target).value)"><option value="pullRequests">Pull requests</option><option value="issues">Issues</option><option value="workflows">Recent workflow runs</option></select></div>
      @if (section() === 'workflows' && currentBranch()) { <div class="field"><label><input type="checkbox" data-branch-filter [checked]="branchOnly()" [disabled]="busy()" (change)="branchOnly.set($any($event.target).checked)" /> Only branch {{ currentBranch() }}</label></div> }
      @if (section() !== 'workflows') { <div class="field"><label for="hosting-state">Record state</label><select id="hosting-state" [value]="state()" [disabled]="busy()" (change)="state.set($any($event.target).value)"><option value="open">Open</option><option value="closed">Closed</option><option value="all">All</option></select></div> }
      <button type="button" [disabled]="!remote() || busy() || git.busy() || git.browserPreview()" (click)="load()">Load from GitHub</button>
      <button type="button" [disabled]="!remote() || busy() || git.busy() || git.browserPreview()" (click)="openWrite('createPull')">Create pull request</button>
      @if (busy()) { <button type="button" [disabled]="cancelling()" (click)="cancel()">Cancel hosted request</button> }
    </div>
    <p>Repository: {{ git.repository()?.path ?? 'No repository selected' }}</p>
    @if (writeIntent(); as intent) { <gk-hosted-write-panel [remote]="remote()" [intent]="intent" (dismiss)="closeWrite()" (submitted)="invalidateHostedSnapshot()" (unconfirmed)="invalidateHostedSnapshot()" /> }
    @if (!remotes().length) { <p>Select a repository with a github.com fetch remote. Other hosting providers remain accessible through repository browser links.</p> }
    @if (error()) { <p role="alert">{{ error() }}</p> }
    @if (busy()) { <p role="status">Loading hosted data…</p> }
    @if (activeView(); as view) {
      <section aria-label="Workflow run jobs" data-workflow-detail>
        <div class="tools"><button type="button" (click)="closeJobs()">Back to runs</button></div>
        @if (visibleJobs(); as detail) {
          <h4 data-workflow-detail-heading tabindex="-1">{{ detail.workflowName || 'Workflow run' }} · run {{ detail.runId }} · attempt {{ detail.runAttempt }}</h4>
          <p>Run state: {{ label(detail.runStatus, detail.runConclusion) }}. Commit <code>{{ detail.headOid }}</code></p>
          <p>Jobs and steps are the provider's current report for this attempt, not an atomic snapshot. This page shows {{ detail.jobs.length }} jobs: {{ summary(detail) }}.</p>
          <div class="tools"><button type="button" [disabled]="git.busy()" (click)="openLink(detail.runUrl)">Open run attempt on GitHub</button><button type="button" [disabled]="busy() || git.busy()" (click)="loadJobs(detail.page)">Reload jobs</button></div>
          <gk-hosted-pager label="workflow jobs" [page]="detail.page" [more]="detail.nextPage !== null" [disabled]="busy() || git.busy()" (pageChange)="loadJobs($event)" />
          @if (!failedCount(detail)) { <p>No failed jobs on this page. This does not establish that the run passed.</p> }
          @for (job of detail.jobs; track job.id) {
            <article><h4>{{ job.name || 'Unnamed job' }} · {{ label(job.status, job.conclusion) }}</h4>
              @if (isFailed(job)) {
                @if (failedSteps(job).length) { <ul aria-label="Failed steps">@for (step of failedSteps(job); track step.number) { <li>Step {{ step.number }}: {{ step.name || 'Unnamed step' }} · {{ label(step.status, step.conclusion) }}</li> }</ul> }
                @else if (job.hasStepData && !job.stepsTruncated) { <p>GitHub did not report a failed step.</p> }
                @else { <p>GitHub did not report step details{{ job.stepsTruncated ? ' for the steps beyond the display limit' : '' }}.</p> }
              }
              @if (job.hasStepData) {
                <details><summary>{{ job.steps.length }} steps</summary><ol>@for (step of job.steps; track step.number) { <li>{{ step.name || 'Unnamed step' }} · {{ label(step.status, step.conclusion) }}</li> }</ol>@if (job.stepsTruncated) { <p>Only the first steps are shown. Open the job on GitHub for all of them.</p> }</details>
              } @else { <p>No step data was reported for this job.</p> }
              @if (job.url) { <button type="button" [disabled]="git.busy()" (click)="openLink(job.url)">Open job log on GitHub</button> }
            </article>
          } @empty { <p>No jobs on this page of the attempt.</p> }
          @if (detail.mayHaveMore) { <p>More jobs may exist. Use the page controls to continue reading.</p> }
        } @else {
          <h4 data-workflow-detail-heading tabindex="-1">Run {{ view.runId }} · attempt {{ view.attempt }}</h4>
          @if (busy()) { <p role="status">Loading workflow jobs…</p> }
          @if (detailError()) { <p role="alert">{{ detailError() }}</p><div class="tools"><button type="button" [disabled]="busy() || git.busy()" (click)="loadJobs(view.page)">Retry</button><button type="button" [disabled]="git.busy()" (click)="openLink(view.runUrl)">View run on GitHub</button></div> }
        }
      </section>
    } @else if (visiblePage(); as page) {
      <p data-hosted-page-status tabindex="-1" role="status">{{ page.entries.length }} records loaded for {{ page.repository }}. Snapshot from the last explicit load.</p>
      <label>Filter this page<input type="search" [value]="query()" (input)="query.set($any($event.target).value)" /></label>
      @if (page.mayHaveMore) { <p>More records may exist. Use the page controls to continue reading.</p> }
      <gk-hosted-pager label="hosted records" [page]="page.page" [more]="page.nextPage !== null" [disabled]="busy() || git.busy()" (pageChange)="load($event)" />
      @for (entry of entries(); track entry.number) {
        <article><h4>#{{ entry.number }} {{ entry.title }}</h4><p>{{ entry.state }} · {{ entry.author }} @if (entry.branch) { · {{ entry.branch }} }</p>
          @if (entry.commitOid) { <code>{{ entry.commitOid }}</code> }
          @if (entry.body) { <details><summary>Description</summary><pre>{{ entry.body }}</pre></details> }
          <div class="tools"><button type="button" [disabled]="git.busy()" (click)="open(entry)">Open #{{ entry.number }} on GitHub</button>
          @if (section() === 'workflows') { @if (entry.runAttempt) { <button type="button" [attr.data-run-view]="entry.number" [disabled]="busy() || git.busy()" (click)="viewJobs(entry)">View jobs for #{{ entry.number }}</button> } @else { <span>GitHub did not report a run attempt. Reload the list or view it on GitHub.</span> } }
          @if (section() === 'pullRequests') { <button type="button" [disabled]="busy() || git.busy()" (click)="inspect(entry)">Inspect #{{ entry.number }}</button> }</div>
        </article>
      } @empty { <p>{{ page.entries.length ? 'No records match this filter.' : 'No records on this API page.' }}</p> }
    }
    @if (visibleReview(); as review) {
      <section aria-label="Pull request inspection" data-hosted-review-status tabindex="-1"><h3>Pull request #{{ reviewNumber() }}</h3><p>{{ review.headBranch }} → {{ review.baseBranch }}</p><code>Head commit: {{ review.headOid }}</code>
        <p>This inspection describes the captured head commit. Prepare a separate submission to review or merge it.</p>
        <div class="tools"><button type="button" [disabled]="busy() || git.busy()" (click)="openWrite('review', review.headOid)">Review pull request</button><button type="button" [disabled]="busy() || git.busy()" (click)="openWrite('merge', review.headOid)">Merge pull request</button></div>
        @for (warning of review.warnings; track $index) { <p role="alert">{{ warning }}</p> }
        @if (review.sections.reviews) {
          <h4>Latest submitted decisions</h4><p>Latest approval, change request or dismissal per reviewer, after reading every review page. Comment-only reviews do not replace decisions. Provider branch rules still determine merge eligibility.</p>
          <ul aria-label="Latest submitted review decisions">@for (item of review.currentReviews; track item.name) { <li>{{ item.name }} · {{ item.state }} · {{ item.submittedAt }}
            @if (item.commitOid !== review.headOid) { · Review on another commit: {{ item.commitOid || 'commit not reported' }} }
          </li> } @empty { <li>No submitted approval or change-request decisions.</li> }</ul>
          <h4>Review history</h4>
          <gk-hosted-pager label="review history" [page]="review.query.reviewsPage" [more]="review.reviewsMayHaveMore" [disabled]="busy() || git.busy()" (pageChange)="reviewPage('reviewsPage', $event)" />
          @for (item of review.reviews; track $index) { <article><strong>{{ item.name }} · {{ item.state }}</strong><pre>{{ item.body }}</pre></article> } @empty { <p>No review events on this page.</p> }
        }
        <h4>Checks at this head commit</h4>
        @if (review.sections.checks) {
          <gk-hosted-pager label="check runs" [page]="review.query.checksPage" [more]="review.checksMayHaveMore" [disabled]="busy() || git.busy()" (pageChange)="reviewPage('checksPage', $event)" />
          @for (item of review.checks; track $index) { <p>{{ item.name }} · {{ item.state }}</p> } @empty { <p>No check runs returned. This does not establish that CI passed.</p> }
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
          </details> } @empty { <p>No changed files on this page.</p> }
          @if (review.filesMayHaveMore) { <p>More files may exist. Use Next changed files page to continue.</p> }
        }
        <p>Provider patches may be truncated. Review the complete change on GitHub before deciding.</p>
      </section>
    }
  `,
  styles: [`
    h3 { font-size: 15px; } h4 { font-size: 14px; margin: 0 0 8px; } p, label, code, pre, summary { font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
    .tools { display: flex; align-items: end; gap: 10px; flex-wrap: wrap; margin: 12px 0; } .field { flex: 1 1 200px; min-width: 0; } label { display: block; }
    input, select { display: block; box-sizing: border-box; width: 100%; margin-top: 4px; } button, input, select { padding: 7px 10px; min-height: 32px; color: var(--text); background: var(--inspector-row); border: 1px solid var(--inspector-divider); }
    button { cursor: pointer; } button:disabled { opacity: .5; cursor: default; } button:focus-visible, input:focus-visible, select:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    article, section { border: 1px solid var(--inspector-divider); padding: 14px; margin: 12px 0; border-radius: 5px; } pre { white-space: pre-wrap; max-height: 400px; overflow: auto; } summary { cursor: pointer; padding: 8px 0; } [role=alert] { color: var(--danger); }
  `],
})
export class HostingPanelComponent implements OnDestroy {
  readonly git = inject(GitKhronosService);
  readonly launch = input<'workflows' | null>(null);
  readonly launchRun = input<string | null>(null);
  readonly remote = signal('');
  readonly branchOnly = signal(false);
  readonly currentBranch = computed(() => this.git.repository()?.status.branch ?? null);
  readonly branchFilter = computed(() => this.section() === 'workflows' && this.branchOnly() ? this.currentBranch() : null);
  private launched = false;
  readonly section = signal<HostingSection>('pullRequests');
  readonly state = signal<HostingState>('open');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private selectedReview: HostedEntry | null = null;
  readonly query = signal('');
  readonly busy = signal(false);
  readonly cancelling = signal(false);
  readonly error = signal('');
  readonly page = signal<{ key: string; value: HostingPage } | null>(null);
  readonly review = signal<{ key: string; value: HostedReview } | null>(null);
  readonly reviewNumber = signal('');
  readonly detailError = signal('');
  private readonly view = signal<{ token: string; runId: string; attempt: number; headOid: string; repository: string; runUrl: string; page: number } | null>(null);
  private readonly detail = signal<{ token: string; value: HostedWorkflowJobs } | null>(null);
  private ownerGeneration = 0;
  private jobsOpener = '';
  readonly writeIntent = signal<HostedWriteIntent | null>(null);
  private writeOpener: HTMLElement | null = null;
  private operation: { id: string; cancelled: boolean; detailRequest: boolean } | null = null;
  private destroyed = false;
  readonly remotes = computed(() => (this.git.repository()?.remotes ?? []).filter(remote => /^(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/.test(remote.fetchUrl)));
  private readonly key = computed(() => JSON.stringify([this.git.activeRepositoryId(), this.remote(), this.remotes().find(remote => remote.name === this.remote())?.fetchUrl, this.section(), this.section() === 'workflows' ? 'all' : this.state(), this.branchFilter()]));
  private readonly ownerToken = computed(() => JSON.stringify([this.key(), this.git.activeRepositoryReadScope()]));
  readonly activeView = computed(() => this.view()?.token === this.ownerToken() ? this.view() : null);
  readonly visibleJobs = computed(() => this.detail()?.token === this.ownerToken() ? this.detail()!.value : null);
  readonly visiblePage = computed(() => this.page()?.key === this.key() ? this.page()!.value : null);
  readonly visibleReview = computed(() => this.review()?.key === this.key() ? this.review()!.value : null);
  readonly entries = computed(() => {
    const query = this.query().trim().toLocaleLowerCase();
    return (this.visiblePage()?.entries ?? []).filter(item => !query || `${item.number} ${item.title} ${item.author} ${item.state} ${item.branch}`.toLocaleLowerCase().includes(query));
  });
  constructor() {
    effect(() => { const remotes = this.remotes(); if (!remotes.some(remote => remote.name === this.remote())) this.remote.set(remotes.find(remote => remote.name === 'origin')?.name ?? remotes[0]?.name ?? ''); });
    effect(() => {
      if (this.launch() !== 'workflows' || this.launched) return;
      this.launched = true;
      untracked(() => { this.section.set('workflows'); this.branchOnly.set(true); });
      const start = () => { if (this.destroyed) return; if (this.remote() && !this.git.browserPreview() && !this.git.busy()) void this.load().then(() => { const run = this.launchRun(), entry = run ? this.visiblePage()?.entries.find(item => item.number === run) : null; if (entry && !this.destroyed) void this.viewJobs(entry); }); };
      queueMicrotask(() => setTimeout(start));
    });
    effect(() => { this.ownerToken(); this.ownerGeneration++; this.view.set(null); this.detail.set(null); this.detailError.set(''); });
    effect(() => { this.key(); this.error.set(''); this.writeIntent.set(null); if (this.operation) { this.operation.cancelled = true; void ipc.cancel_git_operation({ operationId: this.operation.id }).catch(() => undefined); } });
  }
  private async run(action: (repoId: string, id: string) => Promise<void>, detailRequest = false): Promise<void> {
    const repoId = this.git.activeRepositoryId();
    if (!repoId || this.busy() || this.git.busy() || !this.remote()) return;
    const operation = { id: crypto.randomUUID(), cancelled: false, detailRequest }; const key = this.key();
    this.operation = operation; this.busy.set(true); this.cancelling.set(false); this.error.set('');
    try {
      const outcome = await this.git.run('Loading hosted repository data…', async report => {
        await action(repoId, operation.id);
        if (this.destroyed || operation.cancelled || this.key() !== key) throw { kind: 'operationCancelled', message: 'Hosted request cancelled.', hint: null };
        report('Hosted repository snapshot loaded');
      }, repoId, operation.id);
      if (!this.destroyed && this.key() === key && outcome !== 'success') {
        const message = operation.cancelled ? 'Hosted request cancelled.' : this.git.error() ?? 'Hosted request failed.';
        if (detailRequest) { if (this.view()) this.detailError.set(message); } else { this.error.set(message); this.page.set(null); this.review.set(null); }
      }
    } finally { this.operation = null; this.busy.set(false); this.cancelling.set(false); }
  }
  async load(page = 1): Promise<void> {
    if (this.busy() || this.git.busy()) return;
    this.selectedReview = null;
    const state = this.state();
    const key = this.key(), remote = this.remote(), section = this.section(), branch = this.branchFilter();
    this.page.set(null); this.review.set(null); this.query.set(''); this.view.set(null); this.detail.set(null); this.detailError.set('');
    await this.run(async (repoId, id) => {
      const value = await ipc.load_hosting_page({ repoId, remote, section, query: { page, state, branch }, operationId: id });
      if (!this.destroyed && !this.operation?.cancelled && key === this.key()) { this.page.set({ key, value }); this.focusResult('[data-hosted-page-status]', key); }
    });
  }
  async inspect(entry: HostedEntry, query: HostedReviewQuery = { filesPage: 1, reviewsPage: 1, checksPage: 1, statusesPage: 1 }): Promise<void> {
    if (this.busy() || this.git.busy() || !this.visiblePage()?.entries.includes(entry) || this.section() !== 'pullRequests') return;
    this.selectedReview = entry;
    const key = this.key(), remote = this.remote(); this.review.set(null); this.reviewNumber.set(entry.number);
    await this.run(async (repoId, id) => {
      const value = await ipc.load_hosted_review({ repoId, remote, pullNumber: Number(entry.number), expectedHeadOid: entry.commitOid, query, operationId: id });
      if (!this.destroyed && !this.operation?.cancelled && key === this.key()) { this.review.set({ key, value }); this.focusResult('[data-hosted-review-status]', key); }
    });
  }
  viewJobs(entry: HostedEntry): void {
    const page = this.visiblePage();
    if (this.busy() || this.git.busy() || !page || !page.entries.includes(entry) || this.section() !== 'workflows' || !entry.runAttempt) return;
    this.jobsOpener = entry.number;
    this.detail.set(null); this.detailError.set('');
    this.view.set({ token: this.ownerToken(), runId: entry.number, attempt: entry.runAttempt, headOid: entry.commitOid, repository: page.repository, runUrl: `${entry.url}/attempts/${entry.runAttempt}`, page: 1 });
    void this.loadJobs(1, true);
  }
  async loadJobs(pageNumber: number, focus = true): Promise<void> {
    const view = this.activeView();
    if (!view || this.busy() || this.git.busy()) return;
    const token = view.token, generation = this.ownerGeneration, remote = this.remote();
    const current = () => !this.destroyed && !this.operation?.cancelled && this.ownerGeneration === generation && this.ownerToken() === token && this.view() === this.activeView() && this.view()?.runId === view.runId && this.view()?.attempt === view.attempt && this.view()?.headOid === view.headOid;
    this.detailError.set(''); this.view.set({ ...view, page: pageNumber });
    await this.run(async (repoId, id) => {
      const value = await ipc.load_hosted_workflow_jobs({ repoId, remote, selection: { repository: view.repository, runId: view.runId, runAttempt: view.attempt, headOid: view.headOid }, page: pageNumber, operationId: id });
      if (current()) { this.detail.set({ token, value }); this.view.update(item => item && { ...item, page: value.page }); if (focus) this.focusResult('[data-workflow-detail-heading]', this.key()); }
    }, true);
  }
  closeJobs(): void {
    if (this.operation?.detailRequest) { this.operation.cancelled = true; void ipc.cancel_git_operation({ operationId: this.operation.id }).catch(() => undefined); }
    const opener = this.jobsOpener; this.jobsOpener = '';
    this.view.set(null); this.detail.set(null); this.detailError.set('');
    setTimeout(() => { if (this.destroyed) return; const root = this.host.nativeElement; (root.querySelector<HTMLElement>(`[data-run-view="${CSS.escape(opener)}"]:not([disabled])`) ?? root.querySelector<HTMLElement>('[data-hosted-page-status]'))?.focus(); });
  }
  openLink(url: string): void {
    const detail = this.visibleJobs(), view = this.activeView();
    if ((detail && (detail.runUrl === url || detail.jobs.some(job => job.url === url))) || (view && view.runUrl === url)) void this.git.openExternalUrl(url);
  }
  label(status: string, conclusion: string | null): string { return (conclusion ?? status).replace(/_/g, ' '); }
  isFailed(job: HostedWorkflowJob): boolean { return ['failure', 'timed_out', 'startup_failure'].includes(job.conclusion ?? ''); }
  failedCount(detail: HostedWorkflowJobs): number { return detail.jobs.filter(job => this.isFailed(job)).length; }
  failedSteps(job: HostedWorkflowJob) { return job.steps.filter(step => ['failure', 'timed_out', 'startup_failure'].includes(step.conclusion ?? '')); }
  summary(detail: HostedWorkflowJobs): string {
    const count = (test: (job: HostedWorkflowJob) => boolean) => detail.jobs.filter(test).length;
    return `${this.failedCount(detail)} failed or timed out, ${count(job => job.conclusion === 'cancelled')} cancelled, ${count(job => job.status !== 'completed')} not completed, ${count(job => job.conclusion === 'success')} succeeded`;
  }
  reviewPage(field: keyof HostedReviewQuery, page: number): void {
    const review = this.visibleReview(), entry = this.selectedReview;
    if (review && entry && !this.busy() && !this.git.busy()) void this.inspect(entry, { ...review.query, [field]: page });
  }
  openWrite(kind: HostedWriteIntent['kind'], headOid = ''): void {
    if (this.busy() || this.git.busy() || !this.remote()) return;
    this.writeOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.writeIntent.set({ kind, number: kind === 'createPull' ? 0 : Number(this.reviewNumber()), headOid });
  }
  closeWrite(): void {
    this.writeIntent.set(null);
    const opener = this.writeOpener;
    setTimeout(() => { if (!this.destroyed) { if (opener?.isConnected) opener.focus(); else this.host.nativeElement.querySelector<HTMLElement>('.tools button')?.focus(); } });
  }
  invalidateHostedSnapshot(): void { this.view.set(null); this.detail.set(null); this.page.set(null); this.review.set(null); this.selectedReview = null; }
  private focusResult(selector: string, key: string): void {
    setTimeout(() => { if (!this.destroyed && this.key() === key) this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(); });
  }
  async cancel(): Promise<void> {
    if (!this.operation || this.cancelling()) return;
    this.operation.cancelled = true; this.cancelling.set(true);
    if (!this.operation.detailRequest) { this.page.set(null); this.review.set(null); }
    try {
      const acknowledged = await ipc.cancel_git_operation({ operationId: this.operation.id });
      if (!acknowledged && !this.destroyed) this.error.set('Cancellation is not yet acknowledged; the result will be discarded.');
    }
    catch { if (!this.destroyed) { this.error.set('Cancellation could not be confirmed. Close this panel or wait for the request.'); this.cancelling.set(false); } }
  }
  open(entry: HostedEntry): void { if (this.visiblePage()?.entries.includes(entry)) void this.git.openExternalUrl(entry.url); }
  ngOnDestroy(): void { this.destroyed = true; if (this.operation) { this.operation.cancelled = true; void ipc.cancel_git_operation({ operationId: this.operation.id }).catch(() => undefined); } }
}
