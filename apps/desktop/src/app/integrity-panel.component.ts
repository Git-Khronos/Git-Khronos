import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { ipc } from '@git-khronos/contracts';
import type { AppError, BackfillReview, IntegrityReport } from '@git-khronos/contracts';
import { CancellableOperation } from './cancellable-operation';
import { GitHelpComponent } from './git-help.component';
import { GitKhronosService } from './git-khronos.service';

@Component({
  selector: 'gk-integrity-panel',
  imports: [GitHelpComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <strong>Repository integrity</strong>
    <p>Inspect objects and connectivity with git fsck --full. No repairs, lost-found files,
      maintenance or downloads are requested.</p>
    <p>Results describe the check, not concurrent changes. Promisor/partial-clone configurations are refused.
      LFS content, filesystem health and signatures are not verified.</p>
    @if (busy()) {
      <p role="status">Inspecting repository…</p>
      <button type="button" (click)="cancel()" [disabled]="cancelling()">Cancel inspection</button>
    } @else {
      <button type="button" [disabled]="disabled()" (click)="inspect()">Inspect integrity</button>
    }
    @if (error()) { <p role="alert">{{ error() }}</p> }
    @if (maintenanceComplete()) {
      <p role="status">Maintenance complete. Git checked repository integrity, updated commit-graph and reference metadata, and did not run garbage collection or prune objects.</p>
    }
    @if (result(); as report) {
      <div role="status"><strong>{{ report.truncated ? 'Incomplete report — output limit reached' :
        report.passed ? 'Git completed the check without reported integrity errors' : 'Git reported findings or a check failure' }}</strong>
        <p>Exit {{ report.exitCode }}. Dangling objects can be normal; inspect the actual report.
          A successful check is not a backup or proof that every aspect of this repository is healthy.</p></div>
      @if (report.stdout) { <pre aria-label="Integrity standard output">{{ report.stdout }}</pre> }
      @if (report.stderr) { <pre aria-label="Integrity diagnostic output">{{ report.stderr }}</pre> }
      @if (!report.stdout && !report.stderr) { <p>No output reported by Git.</p> }
      <p>Preserve the repository and working files before investigating damage. Maintenance and pruning
        cannot restore missing data. Recover from a verified backup or known-good source.</p>
    }
    <gk-git-help topic="maintenance" label="Learn about integrity and maintenance…" [disabled]="busy() || disabled()" />
    <details class="form-disclosure" (toggle)="maintenanceConfirmed.set(false)">
      <summary>Non-pruning maintenance</summary>
      <p>Checks integrity first, then builds the commit graph and packs references.
        No garbage collection, object pruning, reflog expiry, worktree cleanup, prefetch or scheduling.</p>
      <p>This changes repository metadata and uses disk space; it cannot repair missing data.
        Inspect failures and partial effects before retrying. This operation is not cancellable.
        The command-palette action uses the same bounded scope.</p>
      @if (maintenancePending()) { <p role="status">Checking integrity and packing metadata…</p> }
      @if (maintenanceConfirmed()) {
        <p role="status">Run integrity-checked commit-graph and ref packing in this repository?</p>
        <div class="actions">
          <button type="button" [disabled]="disabled() || busy()" (click)="maintain()">Run maintenance</button>
          <button type="button" [disabled]="disabled() || busy()" (click)="maintenanceConfirmed.set(false)">Cancel maintenance</button>
        </div>
      } @else {
        <button type="button" [disabled]="disabled() || busy()" (click)="maintenanceConfirmed.set(true)">Review maintenance</button>
      }
    </details>
    <details class="form-disclosure" #backfillDisclosure (toggle)="!backfillDisclosure.open && retireBackfillReview()">
      <summary>Download missing partial-clone objects</summary>
      <p>Prepare for offline work. Check local configuration first; nothing is downloaded until you confirm.
        Requires Git with revision-scoped backfill and a partial clone.</p>
      @if (backfillPlan(); as plan) {
        <p>Download missing file contents from history through <code>{{ plan.tip }}</code> using promisor remote(s)
          <strong>{{ plan.remotes.join(', ') }}</strong>. Includes paths outside sparse checkout. Download size is unknown.
          Branches and working files are not updated. Cancelling leaves completed downloads in place.</p>
        <button type="button" [disabled]="disabled() || busy()" (click)="download(plan)">Download promised objects</button>
        <button type="button" (click)="retireBackfillReview()">Cancel download review</button>
      } @else if (backfillOperation()) {
        <button type="button" (click)="cancelBackfill()">Cancel object download</button>
      } @else {
        <button type="button" [disabled]="disabled() || busy() || checkingBackfill() || git.browserPreview()" (click)="reviewBackfill()">Review object download</button>
      }
      @if (backfillStatus()) { <p role="status">{{ backfillStatus() }}</p> }
    </details>
    <details class="form-disclosure" (toggle)="!gcDisclosure.open && gcReview.set(null)" #gcDisclosure>
      <summary>Collect and repack Git objects</summary>
      <p>Separate from routine maintenance. Git checks integrity, then repacks the local object database without requesting object pruning, reflog expiry or worktree pruning.
        This may need significant temporary disk space. Git may also tidy other metadata, including old recorded conflict resolutions.
        No aggressive or forced collection is used. Do not start another maintenance job while this runs.</p>
      @if (gcReview(); as review) {
        <p>Run garbage collection for <code>{{ review.path }}</code>? Linked checkouts share this object database. This cannot be cancelled from the app.</p>
        <div class="actions">
          <button type="button" [disabled]="disabled() || busy()" (click)="collect(review)">Run garbage collection</button>
          <button type="button" (click)="gcReview.set(null)">Cancel collection review</button>
        </div>
      } @else {
        <button type="button" [disabled]="disabled() || busy() || git.browserPreview()" (click)="reviewCollection()">Review garbage collection</button>
      }
      @if (gcFeedback()) { <p role="status">{{ gcFeedback() }}</p> }
    </details>
  `,
  styles: [`
    :host { display: block; }
    :host > strong { font-size: 14px; }
    details { margin-top: 12px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    p { line-height: 1.5; font-size: 12px; overflow-wrap: anywhere; }
    pre { max-height: 240px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; background: var(--inspector-row); padding: 8px; }
    button { min-height: 28px; padding: 6px 8px; color: var(--text); background: var(--inspector-row); cursor: pointer; }
    button:disabled { opacity: .5; cursor: default; }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    [role=alert] { color: var(--danger); }
  `],
})
export class IntegrityPanelComponent {
  readonly git = inject(GitKhronosService);
  readonly repositoryId = input.required<string>();
  readonly disabled = input(false);
  readonly busy = signal(false);
  readonly cancelling = signal(false);
  readonly error = signal('');
  readonly result = signal<IntegrityReport | null>(null);
  readonly maintenanceComplete = signal(false);
  readonly maintenanceConfirmed = signal(false);
  readonly maintenancePending = signal(false);
  readonly backfillPlan = signal<BackfillReview | null>(null);
  readonly checkingBackfill = signal(false);
  readonly backfillStatus = signal('');
  readonly backfillOperation = signal<CancellableOperation | null>(null);
  private backfillGeneration = 0;
  private reviewedVisit: string | null = null;
  retireBackfillReview(): void {
    this.backfillGeneration++;
    this.reviewedVisit = null; this.backfillPlan.set(null); this.checkingBackfill.set(false);
    if (!this.backfillOperation()) this.backfillStatus.set('');
  }
  async reviewBackfill(): Promise<void> {
    const id = this.repositoryId(), visit = this.git.activeRepositoryReadScope();
    if (this.git.activeRepositoryId() !== id || this.git.browserPreview() || this.disabled() || this.backfillOperation()) return;
    this.retireBackfillReview();
    const generation = this.backfillGeneration;
    const current = () => !this.lifetime.destroyed && generation === this.backfillGeneration && this.git.activeRepositoryReadScope() === visit;
    this.checkingBackfill.set(true); this.backfillStatus.set('Checking local backfill configuration…'); this.error.set('');
    try {
      const plan = await ipc.review_backfill({ repoId: id });
      if (current()) { this.reviewedVisit = visit; this.backfillPlan.set(plan); this.backfillStatus.set(''); }
    } catch (error) {
      if (current()) { this.backfillStatus.set(''); this.error.set(this.git.formatError(error)); }
    } finally { if (current()) this.checkingBackfill.set(false); }
  }
  async download(plan: BackfillReview): Promise<void> {
    const visit = this.git.activeRepositoryReadScope(), id = this.repositoryId();
    if (this.reviewedVisit !== visit || this.git.activeRepositoryId() !== id || this.backfillPlan() !== plan || this.disabled() || this.backfillOperation()) return;
    this.retireBackfillReview();
    const op = new CancellableOperation(crypto.randomUUID());
    const current = () => !this.lifetime.destroyed && this.git.activeRepositoryReadScope() === visit && this.backfillOperation() === op;
    this.backfillOperation.set(op); this.backfillStatus.set('Downloading promised objects…'); this.error.set('');
    let failure = '';
    try {
      const outcome = await this.git.run('Downloading promised objects…', async report => {
        await ipc.download_promised_objects({ repoId: id, operationId: op.id, review: plan });
        report('Object download complete');
      }, id, op.id, false, false, { announceFailure: current, captureFailure: detail => { failure = detail; } });
      if (!current()) return;
      this.backfillStatus.set(outcome === 'success' ? 'Object download complete.' : 'Download stopped. Already downloaded objects are kept.');
      if (outcome === 'error') this.error.set(failure || 'Could not complete the download.');
    } finally {
      op.finish();
      if (this.backfillOperation() === op) this.backfillOperation.set(null);
    }
  }
  async cancelBackfill(): Promise<void> {
    const op = this.backfillOperation();
    if (!op) return;
    const outcome = await op.cancel();
    if (this.backfillOperation() !== op) return;
    this.backfillStatus.set(outcome === 'accepted' ? 'Cancellation requested…' : 'Could not confirm cancellation. Check activity before retrying.');
  }
  readonly gcReview = signal<{ id: string; path: string; visit: string } | null>(null);
  readonly gcFeedback = signal('');
  private readonly lifetime = inject(DestroyRef);
  reviewCollection(): void {
    const repo = this.git.repository();
    if (!repo || repo.id !== this.repositoryId() || this.disabled() || this.busy() || this.git.browserPreview()) return;
    this.gcFeedback.set(''); this.error.set('');
    this.gcReview.set({ id: repo.id, path: repo.path, visit: this.git.activeRepositoryReadScope() });
  }
  async collect(review: { id: string; path: string; visit: string }): Promise<void> {
    const current = () => !this.lifetime.destroyed && this.repositoryId() === review.id && this.git.repository()?.path === review.path
      && this.git.activeRepositoryReadScope() === review.visit;
    if (this.gcReview() !== review || !current() || this.disabled() || this.busy() || this.git.browserPreview()) return;
    this.gcReview.set(null); this.error.set('');
    this.gcFeedback.set('Checking integrity and collecting objects…');
    let failure = '';
    const outcome = await this.git.run('Collecting local Git objects…', async report => {
      await ipc.collect_repository_objects({ repoId: review.id, reviewedPath: review.path });
      report('Garbage collection complete');
    }, review.id, null, false, false, { announceFailure: current, captureFailure: detail => { failure = detail; } });
    if (!current()) return;
    this.gcFeedback.set(outcome === 'success' ? 'Garbage collection complete.' : '');
    if (outcome !== 'success') this.error.set(failure || 'Collection did not complete. Inspect the repository before retrying.');
  }
  private operationId: string | null = null;

  constructor() {
    effect(() => {
      this.repositoryId(); this.git.activeRepositoryReadScope();
      this.gcReview.set(null); this.gcFeedback.set('');
      // Downloads own their activity entry even after leaving the checkout.
      this.backfillOperation.set(null);
      untracked(() => this.retireBackfillReview());
    });
    effect(() => {
      this.repositoryId();
      this.result.set(null);
      this.error.set('');
      this.maintenanceComplete.set(false);
      this.maintenanceConfirmed.set(false);
    });
  }

  async inspect(): Promise<void> {
    if (this.busy() || this.disabled()) return;
    const repositoryId = this.repositoryId();
    const operationId = crypto.randomUUID();
    this.operationId = operationId;
    this.busy.set(true);
    this.cancelling.set(false);
    this.error.set('');
    this.result.set(null);
    this.maintenanceComplete.set(false);
    try {
      const outcome = await this.git.run('Inspecting integrity…', async reportActivity => {
        const report = await ipc.inspect_repository_integrity({ repoId: repositoryId, operationId });
        reportActivity(report.truncated ? 'Integrity report incomplete' :
          report.passed ? 'Integrity check finished' : 'Integrity check reported findings or failure');
        if (this.repositoryId() === repositoryId) this.result.set(report);
      }, repositoryId, operationId);
      if (outcome !== 'success' && this.repositoryId() === repositoryId) {
        this.error.set(this.git.error() ?? 'Inspection cancelled. No complete result is available.');
      }
    } finally {
      this.operationId = null;
      this.busy.set(false);
    }
  }

  async cancel(): Promise<void> {
    if (!this.operationId || this.cancelling()) return;
    const operationId = this.operationId;
    const repositoryId = this.repositoryId();
    this.cancelling.set(true);
    try {
      const acknowledged = await ipc.cancel_git_operation({ operationId });
      if (this.operationId !== operationId || this.repositoryId() !== repositoryId) return;
      this.error.set(acknowledged ? 'Cancellation requested; waiting for Git to stop.' : 'The inspection may have finished before cancellation was received.');
      if (!acknowledged) this.cancelling.set(false);
    } catch (error: unknown) {
      if (this.operationId === operationId && this.repositoryId() === repositoryId) {
        this.error.set(this.describe(error));
        this.cancelling.set(false);
      }
    }
  }

  async maintain(): Promise<void> {
    if (this.disabled() || this.busy() || this.maintenancePending() || !this.maintenanceConfirmed()) return;
    const repositoryId = this.repositoryId();
    this.maintenanceConfirmed.set(false);
    this.maintenancePending.set(true);
    this.error.set('');
    this.result.set(null);
    this.maintenanceComplete.set(false);
    try {
      const outcome = await this.git.performRepositoryMaintenance();
      if (this.repositoryId() === repositoryId) {
        this.maintenanceComplete.set(outcome);
        this.error.set(outcome ? '' : this.git.error() ?? 'Maintenance did not complete. Inspect the repository before retrying.');
      }
    } finally {
      this.maintenancePending.set(false);
    }
  }

  private describe(error: unknown): string {
    const payload = error as Partial<AppError> | null;
    return [payload?.message ?? String(error), payload?.hint].filter(Boolean).join(' ');
  }
}
