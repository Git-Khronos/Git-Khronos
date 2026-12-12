import { HostedPagerComponent } from './hosted-pager.component';
import { CiProviderPickerComponent, unavailableCiProviders } from './ci-provider-picker.component';
import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ipc, type CiProviderId, type CiProviderInfo, type CiRun, type CiRunsPage, type CiJob, type CiRunDetails } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';
import { load_ci_job_log } from '@git-khronos/contracts/deferred-hosting';
import type { CiJobLogPreview } from '@git-khronos/contracts';
import { CancellableOperation } from './cancellable-operation';

interface JobLogTarget {
  owner: string;
  repoId: string;
  remote: string;
  detail: CiRunDetails;
  job: CiJob;
  opener: HTMLButtonElement;
}


const GITHUB_REMOTE = /^(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/;

/** Provider-neutral CI/CD view: provider selection, run list and run drill-down. */
@Component({
  selector: 'gk-ci-panel',
  imports: [HostedPagerComponent, CiProviderPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3>CI/CD</h3>
    <p>Reads run history through each provider's installed, authenticated command-line tool. Select a remote and load explicitly.</p>
    <div class="tools"><div class="field"><label for="ci-remote">Remote</label><select id="ci-remote" [disabled]="busy()" (change)="remote.set($any($event.target).value)">
      <option value="" [selected]="!remote()">Choose a remote</option>@for (item of remotes(); track item.name) { <option [value]="item.name" [selected]="remote() === item.name">{{ item.name }} — {{ item.fetchUrl }}</option> }
    </select></div>
      <gk-ci-provider-picker [providers]="providerList()" [selected]="provider()" [disabled]="busy()" panelId="ci-provider-runs" (select)="select($event)" />
      @if (currentBranch()) { <div class="field"><label><input type="checkbox" data-branch-filter [checked]="branchOnly()" [disabled]="busy()" (change)="branchOnly.set($any($event.target).checked)" /> Only branch {{ currentBranch() }}</label></div> }
      <button type="button" [disabled]="!provider() || busy() || git.busy() || git.browserPreview()" (click)="load()">Load runs</button>
      @if (busy()) { <button type="button" [disabled]="cancelling()" (click)="cancel()">Cancel request</button> }
    </div>
    <p>Repository: {{ git.repository()?.path ?? 'No repository selected' }}</p>
    <div role="region" id="ci-provider-runs" aria-label="CI/CD provider runs">
    @if (!provider()) { <p>Select a repository with a remote on a supported CI/CD provider. Currently supported: GitHub Actions on github.com.</p> }
    @if (error()) { <p role="alert">{{ error() }}</p> }
    @if (busy()) { <p role="status">Loading CI/CD data…</p> }
    @if (activeView(); as view) {
      <section aria-label="Run jobs" data-workflow-detail>
        <div class="tools"><button type="button" (click)="closeJobs()">Back to runs</button></div>
        @if (visibleJobs(); as detail) {
          <h4 data-workflow-detail-heading tabindex="-1">{{ detail.workflowName || 'Workflow run' }} · run {{ detail.runId }} · attempt {{ detail.runAttempt }}</h4>
          <p>Run state: {{ label(detail.runStatus, detail.runConclusion) }}. Commit <code>{{ detail.headOid }}</code></p>
          <p>Jobs and steps are the provider's current report for this attempt, not an atomic snapshot. This page shows {{ detail.jobs.length }} jobs: {{ summary(detail) }}.</p>
          <div class="tools"><button type="button" [disabled]="git.busy()" (click)="openLink(detail.runUrl)">Open run attempt on GitHub</button><button type="button" [disabled]="busy() || git.busy()" (click)="loadJobs(detail.page)">Reload jobs</button></div>
          <gk-hosted-pager label="workflow jobs" [page]="detail.page" [more]="detail.nextPage !== null" [disabled]="busy() || git.busy()" (pageChange)="loadJobs($event)" />
          @if (!failedCount(detail)) { <p>No failed jobs on this page. This does not establish that the run passed.</p> }
          @for (job of detail.jobs; track job.id) {
            <article [attr.data-ci-job]="job.id"><h4>{{ job.name || 'Unnamed job' }} · {{ label(job.status, job.conclusion) }}</h4>
              @if (isFailed(job)) {
                @if (failedSteps(job).length) { <ul aria-label="Failed steps">@for (step of failedSteps(job); track step.number) { <li>Step {{ step.number }}: {{ step.name || 'Unnamed step' }} · {{ label(step.status, step.conclusion) }}</li> }</ul> }
                @else if (job.hasStepData && !job.stepsTruncated) { <p>GitHub did not report a failed step.</p> }
                @else { <p>GitHub did not report step details{{ job.stepsTruncated ? ' for the steps beyond the display limit' : '' }}.</p> }
              }
              @if (job.hasStepData) {
                <details><summary>{{ job.steps.length }} steps</summary><ol>@for (step of job.steps; track step.number) { <li>{{ step.name || 'Unnamed step' }} · {{ label(step.status, step.conclusion) }}</li> }</ol>@if (job.stepsTruncated) { <p>Only the first steps are shown. Open the job on GitHub for all of them.</p> }</details>
              } @else { <p>No step data was reported for this job.</p> }
              @if (job.url) { <button type="button" [disabled]="git.busy()" (click)="openLink(job.url)">Open job log on GitHub</button> }
              @if (job.status === 'completed') {
                <button #logOpener type="button" [disabled]="busy() || git.busy()" [attr.aria-expanded]="shownLog()?.target?.job === job"
                  (click)="toggleJobLog(detail, job, logOpener)">Read job log</button>
              }
              @if (shownLog(); as log) {
                @if (log.target.job === job) {
                  <section aria-label="Selected job log" [attr.aria-busy]="!!log.pending">
                    <h4>Job {{ job.id }} · attempt {{ detail.runAttempt }}</h4>
                    <p>Bounded plain-text preview. Full logs remain on GitHub.</p>
                    <button type="button" (click)="closeJobLog()">{{ log.pending ? 'Cancel and close log' : 'Close log' }}</button>
                    @if (log.pending) { <p role="status">Reading the selected job log…</p> }
                    @if (log.error) {
                      <p role="alert">{{ log.error }}</p>
                      <button type="button" [disabled]="busy() || git.busy()" (click)="showJobLog(detail, job, log.target.opener)">Retry job log</button>
                    }
                    @if (log.preview; as preview) {
                      @if (preview.truncated) { <p role="status">Only the beginning is shown. Open the job on GitHub for the rest.</p> }
                      @if (preview.text) { <pre tabindex="0" role="region" aria-label="Job log text">{{ preview.text }}</pre> }
                      @else { <p>GitHub returned an empty log.</p> }
                    }
                  </section>
                }
              }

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
      <p data-hosted-page-status tabindex="-1" role="status">{{ page.runs.length }} runs loaded for {{ page.repository }}. Snapshot from the last explicit load.</p>
      <label>Filter this page<input type="search" [value]="query()" (input)="query.set($any($event.target).value)" /></label>
      @if (page.mayHaveMore) { <p>More runs may exist. Use the page controls to continue reading.</p> }
      <gk-hosted-pager label="hosted records" [page]="page.page" [more]="page.nextPage !== null" [disabled]="busy() || git.busy()" (pageChange)="load($event)" />
      @for (run of runs(); track run.id) {
        <article><h4>#{{ run.id }} {{ run.name }}</h4><p>{{ run.statusText }} · {{ run.author }} @if (run.branch) { · {{ run.branch }} }</p>
          @if (run.commitOid) { <code>{{ run.commitOid }}</code> }
          <div class="tools"><button type="button" [disabled]="git.busy()" (click)="open(run)">Open #{{ run.id }} on GitHub</button>
          @if (run.hasDetails) { <button type="button" [attr.data-run-view]="run.id" [disabled]="busy() || git.busy()" (click)="viewJobs(run)">View jobs for #{{ run.id }}</button> } @else { <span>GitHub did not report a run attempt. Reload the list or view it on GitHub.</span> }</div>
        </article>
      } @empty { <p>{{ page.runs.length ? 'No records match this filter.' : 'No records on this API page.' }}</p> }
    }
    </div>
  `,
  styles: [`
    h3 { font-size: 15px; } h4 { font-size: 14px; margin: 0 0 8px; } p, label, code, pre, summary { font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
    .tools { display: flex; align-items: end; gap: 10px; flex-wrap: wrap; margin: 12px 0; } .field { flex: 1 1 200px; min-width: 0; } label { display: block; }
    input, select { display: block; box-sizing: border-box; width: 100%; margin-top: 4px; } button, input, select { padding: 7px 10px; min-height: 32px; color: var(--text); background: var(--inspector-row); border: 1px solid var(--inspector-divider); }
    input[type=checkbox] { display: inline-block; width: auto; min-height: 0; }
    button { cursor: pointer; } button:disabled { opacity: .5; cursor: default; } button:focus-visible, input:focus-visible, select:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    pre { max-height: 45vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 4; }
    pre:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    article, section { border: 1px solid var(--inspector-divider); padding: 14px; margin: 12px 0; border-radius: 5px; } summary { cursor: pointer; padding: 8px 0; } [role=alert] { color: var(--danger); }
  `],
})
export class CiPanelComponent implements OnDestroy {
  readonly git = inject(GitKhronosService);
  /** Load the current branch's runs as soon as the panel opens. */
  readonly launch = input(false);
  readonly launchRun = input<string | null>(null);
  readonly launchProvider = input<CiProviderId | null>(null);
  readonly remote = signal('');
  readonly branchOnly = signal(false);
  readonly currentBranch = computed(() => this.git.repository()?.status.branch ?? null);
  readonly branchFilter = computed(() => this.branchOnly() ? this.currentBranch() : null);
  readonly providers = signal<{ token: string; value: CiProviderInfo[] } | null>(null);
  readonly chosenProvider = signal<CiProviderId | null>(null);
  readonly query = signal('');
  readonly busy = signal(false);
  readonly cancelling = signal(false);
  readonly error = signal('');
  readonly detailError = signal('');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly page = signal<{ key: string; value: CiRunsPage } | null>(null);
  private readonly view = signal<{ token: string; runId: string; attempt: number; headOid: string; repository: string; runUrl: string; page: number } | null>(null);
  private readonly detail = signal<{ token: string; value: CiRunDetails } | null>(null);
  private ownerGeneration = 0;
  private jobsOpener = '';
  private launched = false;
  private operation: { id: string; cancelled: boolean; detailRequest: boolean } | null = null;
  private destroyed = false;
  readonly remotes = computed(() => this.git.repository()?.remotes ?? []);
  private readonly remoteKey = computed(() => JSON.stringify([this.git.activeRepositoryId(), this.remote(), this.remotes().find(remote => remote.name === this.remote())?.fetchUrl]));
  readonly providerList = computed(() => this.providers()?.token === this.remoteKey() ? this.providers()!.value : unavailableCiProviders);
  readonly provider = computed(() => { const list = this.providerList().filter(item => item.available), chosen = this.chosenProvider() ?? this.launchProvider(); return list.find(item => item.id === chosen)?.id ?? list[0]?.id ?? null; });
  private readonly key = computed(() => JSON.stringify([this.remoteKey(), this.provider(), this.branchFilter()]));
  private readonly ownerToken = computed(() => JSON.stringify([this.key(), this.git.activeRepositoryReadScope()]));
  readonly activeView = computed(() => this.view()?.token === this.ownerToken() ? this.view() : null);
  readonly visibleJobs = computed(() => this.detail()?.token === this.ownerToken() ? this.detail()!.value : null);
  private readonly jobLog = signal<{ target: JobLogTarget; pending?: CancellableOperation; preview?: CiJobLogPreview; error?: string } | null>(null);
  protected readonly shownLog = computed(() => {
    const log = this.jobLog();
    return log && this.ownsJobLog(log.target) ? log : null;
  });
  readonly visiblePage = computed(() => this.page()?.key === this.key() ? this.page()!.value : null);
  readonly runs = computed(() => {
    const query = this.query().trim().toLocaleLowerCase();
    return (this.visiblePage()?.runs ?? []).filter(item => !query || `${item.id} ${item.name} ${item.author} ${item.statusText} ${item.branch}`.toLocaleLowerCase().includes(query));
  });
  constructor() {
    effect(() => { const remotes = this.remotes(); if (!remotes.some(remote => remote.name === this.remote())) {
      const preferred = remotes.filter(remote => GITHUB_REMOTE.test(remote.fetchUrl));
      this.remote.set(preferred.find(remote => remote.name === 'origin')?.name ?? preferred[0]?.name ?? remotes[0]?.name ?? '');
    } });
    effect(() => {
      const token = this.remoteKey(), repoId = this.git.activeRepositoryId(), remote = this.remote();
      untracked(() => {
        if (!repoId || !remote || this.git.browserPreview()) return;
        void ipc.list_ci_providers({ repoId, remote }).then(value => { if (!this.destroyed && this.remoteKey() === token) this.providers.set({ token, value }); }, () => undefined);
      });
    });
    effect(() => {
      if (!this.launch() || this.launched || !this.provider() || (this.launchProvider() && this.provider() !== this.launchProvider())) return;
      this.launched = true;
      untracked(() => this.branchOnly.set(true));
      const start = () => { if (this.destroyed) return; if (this.remote() && !this.git.browserPreview() && !this.git.busy()) void this.load().then(() => { const run = this.launchRun(), entry = run ? this.visiblePage()?.runs.find(item => item.id === run) : null; if (entry && !this.destroyed) this.viewJobs(entry); }); };
      queueMicrotask(() => setTimeout(start));
    });
    effect(() => {
      const current = this.jobLog();
      if (current && !this.ownsJobLog(current.target)) this.closeJobLog(false);
    });
    effect(() => { this.ownerToken(); this.ownerGeneration++; this.view.set(null); this.detail.set(null); this.detailError.set(''); });
    effect(() => { this.key(); this.error.set(''); if (this.operation) { this.operation.cancelled = true; void ipc.cancel_git_operation({ operationId: this.operation.id }).catch(() => undefined); } });
  }
  select(id: CiProviderId): void { if (!this.busy()) this.chosenProvider.set(id); }
  private async run(action: (repoId: string, id: string) => Promise<void>, detailRequest = false): Promise<void> {
    const repoId = this.git.activeRepositoryId();
    if (!repoId || this.busy() || this.git.busy() || !this.remote()) return;
    const operation = { id: crypto.randomUUID(), cancelled: false, detailRequest }; const key = this.key();
    this.operation = operation; this.busy.set(true); this.cancelling.set(false); this.error.set('');
    try {
      const outcome = await this.git.run('Loading CI/CD data…', async report => {
        await action(repoId, operation.id);
        if (this.destroyed || operation.cancelled || this.key() !== key) throw { kind: 'operationCancelled', message: 'CI/CD request cancelled.', hint: null };
        report('CI/CD snapshot loaded');
      }, repoId, operation.id);
      if (!this.destroyed && this.key() === key && outcome !== 'success') {
        const message = operation.cancelled ? 'CI/CD request cancelled.' : this.git.error() ?? 'CI/CD request failed.';
        if (detailRequest) { if (this.view()) this.detailError.set(message); } else { this.error.set(message); this.page.set(null); }
      }
    } finally { this.operation = null; this.busy.set(false); this.cancelling.set(false); }
  }
  async load(page = 1): Promise<void> {
    const provider = this.provider();
    if (!provider || this.busy() || this.git.busy()) return;
    const key = this.key(), remote = this.remote(), branch = this.branchFilter();
    this.page.set(null); this.query.set(''); this.view.set(null); this.detail.set(null); this.detailError.set('');
    await this.run(async (repoId, id) => {
      const value = await ipc.load_ci_runs({ repoId, remote, provider, query: { page, branch }, operationId: id });
      if (!this.destroyed && !this.operation?.cancelled && key === this.key()) { this.page.set({ key, value }); this.focusResult('[data-hosted-page-status]', key); }
    });
  }
  viewJobs(run: CiRun): void {
    const page = this.visiblePage();
    if (this.busy() || this.git.busy() || !page || !page.runs.includes(run) || !run.hasDetails || !run.attempt) return;
    this.jobsOpener = run.id;
    this.detail.set(null); this.detailError.set('');
    this.view.set({ token: this.ownerToken(), runId: run.id, attempt: run.attempt, headOid: run.commitOid, repository: page.repository, runUrl: run.url, page: 1 });
    void this.loadJobs(1, true);
  }
  private ownsJobLog(target: JobLogTarget): boolean {
    return !this.destroyed && target.owner === this.ownerToken() && target.repoId === this.git.activeRepositoryId()
      && target.remote === this.remote() && this.visibleJobs() === target.detail
      && this.activeView()?.page === target.detail.page && target.detail.jobs.includes(target.job);
  }

  protected toggleJobLog(detail: CiRunDetails, job: CiJob, opener: HTMLButtonElement): void {
    if (this.shownLog()?.target.job === job) this.closeJobLog();
    else void this.showJobLog(detail, job, opener);
  }

  protected async showJobLog(detail: CiRunDetails, job: CiJob, opener: HTMLButtonElement): Promise<void> {
    const view = this.activeView(), provider = this.provider(), repoId = this.git.activeRepositoryId();
    if (!view || provider !== 'githubActions' || !repoId || this.busy() || this.git.busy() || job.status !== 'completed') return;
    const target = { owner: this.ownerToken(), repoId, remote: this.remote(), detail, job, opener };
    if (!this.ownsJobLog(target)) return;
    this.closeJobLog(false);
    const pending = new CancellableOperation(crypto.randomUUID());
    const read = { target, pending };
    this.jobLog.set(read);
    try {
      const preview = await load_ci_job_log({
        repoId, remote: target.remote, provider,
        selection: { repository: detail.repository, runId: detail.runId, runAttempt: detail.runAttempt, headOid: detail.headOid },
        page: detail.page, job: job.id, operationId: pending.id,
      });
      if (this.jobLog() === read && this.ownsJobLog(target)) this.jobLog.set({ target, preview });
    } catch (error) {
      if (this.jobLog() === read && this.ownsJobLog(target)) this.jobLog.set({ target, error: this.git.formatError(error) });
    } finally { pending.finish(); }
  }

  protected closeJobLog(restoreFocus = true): void {
    const state = this.jobLog();
    if (!state) return;
    this.jobLog.set(null);
    if (state.pending) void state.pending.cancel();
    if (restoreFocus && state.target.opener.isConnected) state.target.opener.focus();
  }

  async loadJobs(pageNumber: number, focus = true): Promise<void> {
    const view = this.activeView(), provider = this.provider();
    if (!view || !provider || this.busy() || this.git.busy()) return;
    const token = view.token, generation = this.ownerGeneration, remote = this.remote();
    const current = () => !this.destroyed && !this.operation?.cancelled && this.ownerGeneration === generation && this.ownerToken() === token && this.view() === this.activeView() && this.view()?.runId === view.runId && this.view()?.attempt === view.attempt && this.view()?.headOid === view.headOid;
    this.closeJobLog(false);
    this.detailError.set(''); this.view.set({ ...view, page: pageNumber });
    await this.run(async (repoId, id) => {
      const value = await ipc.load_ci_run_details({ repoId, remote, provider, selection: { repository: view.repository, runId: view.runId, runAttempt: view.attempt, headOid: view.headOid }, page: pageNumber, operationId: id });
      if (current()) { this.detail.set({ token, value }); this.view.update(item => item && { ...item, page: value.page }); if (focus) this.focusResult('[data-workflow-detail-heading]', this.key()); }
    }, true);
  }
  closeJobs(): void {
    this.closeJobLog(false);
    if (this.operation?.detailRequest) { this.operation.cancelled = true; void ipc.cancel_git_operation({ operationId: this.operation.id }).catch(() => undefined); }
    const opener = this.jobsOpener; this.jobsOpener = '';
    this.view.set(null); this.detail.set(null); this.detailError.set('');
    setTimeout(() => { if (this.destroyed) return; const root = this.host.nativeElement; (root.querySelector<HTMLElement>(`[data-run-view="${CSS.escape(opener)}"]:not([disabled])`) ?? root.querySelector<HTMLElement>('[data-hosted-page-status]'))?.focus(); });
  }
  openLink(url: string): void {
    const detail = this.visibleJobs(), view = this.activeView();
    if ((detail && (detail.runUrl === url || detail.jobs.some(job => job.url === url))) || (view && view.runUrl === url)) void this.git.openExternalUrl(url);
  }
  open(run: CiRun): void { if (this.visiblePage()?.runs.includes(run)) void this.git.openExternalUrl(run.url); }
  label(status: string, conclusion: string | null): string { return (conclusion ?? status).replace(/_/g, ' '); }
  isFailed(job: CiJob): boolean { return ['failure', 'timed_out', 'startup_failure'].includes(job.conclusion ?? ''); }
  failedCount(detail: CiRunDetails): number { return detail.jobs.filter(job => this.isFailed(job)).length; }
  failedSteps(job: CiJob) { return job.steps.filter(step => ['failure', 'timed_out', 'startup_failure'].includes(step.conclusion ?? '')); }
  summary(detail: CiRunDetails): string {
    const count = (test: (job: CiJob) => boolean) => detail.jobs.filter(test).length;
    return `${this.failedCount(detail)} failed or timed out, ${count(job => job.conclusion === 'cancelled')} cancelled, ${count(job => job.status !== 'completed')} not completed, ${count(job => job.conclusion === 'success')} succeeded`;
  }
  private focusResult(selector: string, key: string): void {
    setTimeout(() => { if (!this.destroyed && this.key() === key) this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(); });
  }
  async cancel(): Promise<void> {
    const operation = this.operation;
    if (!operation || this.cancelling()) return;
    operation.cancelled = true; this.cancelling.set(true);
    if (!operation.detailRequest) this.page.set(null);
    try {
      const acknowledged = await ipc.cancel_git_operation({ operationId: operation.id });
      if (!acknowledged && !this.destroyed && this.operation === operation) this.error.set('Cancellation is not yet acknowledged; the result will be discarded.');
    }
    catch { if (!this.destroyed && this.operation === operation) { this.error.set('Cancellation could not be confirmed. Close this panel or wait for the request.'); this.cancelling.set(false); } }
  }
  ngOnDestroy(): void { this.destroyed = true; this.closeJobLog(false); if (this.operation) { this.operation.cancelled = true; void ipc.cancel_git_operation({ operationId: this.operation.id }).catch(() => undefined); } }
}
