import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, output, signal, viewChild, type OnInit } from '@angular/core';
import type { HostedEntry, IssueBranchReview } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';

export type HostedIssueBranchContext = {
  issue: HostedEntry;
  repository: string;
  remote: string;
  repoId: string;
  checkoutScope: string;
  checkoutBranch: string | null;
  checkoutOid: string;
  readKey: string;
};
type Preview = { name: string; oid: string; review: IssueBranchReview };

@Component({
  selector: 'gk-hosted-issue-branch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-label="Local branch from GitHub issue">
      <h4 #heading tabindex="-1">Local branch for issue #{{ context().issue.number }}</h4>
      <p>{{ context().repository }} · {{ context().issue.title }}</p>
      <code>{{ context().issue.url }}</code>
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (created()) {
        <p role="status">Created local branch <code>{{ created() }}</code>. The checkout stayed on its current revision.</p>
      } @else if (review(); as plan) {
        <div #confirmation tabindex="-1" data-issue-branch-review>
          <h5>Confirm local branch creation</h5>
          <p>New branch: <code>{{ plan.name }}</code></p>
          <p>Local base: <code>{{ plan.review.baseBranch }}</code> · <code>{{ plan.oid }}</code></p>
          <p>Current checkout: <code>{{ context().checkoutBranch ?? 'Detached HEAD' }}</code> · <code>{{ context().checkoutOid }}</code></p>
          <p>This creates only a local branch. It does not switch branches or update GitHub.</p>
          <button type="button" [disabled]="pending() || git.busy()" (click)="review.set(null)">Edit local branch</button>
          <button type="button" [disabled]="pending() || git.busy() || !planCurrent()" (click)="create()">Create reviewed local branch</button>
        </div>
      } @else if (pending()) {
        <p role="status">Creating the reviewed local branch…</p>
      } @else {
        <label for="issue-branch-name">New branch name
          <input id="issue-branch-name" maxlength="255" spellcheck="false" [value]="name()" (input)="name.set($any($event.target).value)" />
        </label>
        <label for="issue-branch-base">Local base branch
          <select id="issue-branch-base" (change)="base.set($any($event.target).value)">
            @for (branch of branches(); track branch.fullName) {
              <option [value]="branch.name" [selected]="base() === branch.name">{{ branch.name }}</option>
            }
          </select>
        </label>
        @if (nameUsed()) { <p>That local branch already exists. Choose a different name.</p> }
        <button type="button" [disabled]="!ready()" (click)="prepare()">Review local branch</button>
      }
      @if (review() && !planCurrent() && !pending()) { <p role="status">The reviewed checkout or base changed. Open a fresh review.</p> }
      <button type="button" [disabled]="pending()" (click)="dismiss.emit()">Close issue branch review</button>
    </section>
  `,
  styles: [`
    section { border: 1px solid var(--inspector-divider); border-radius: 5px; padding: 10px; margin-block: 10px; }
    code { overflow-wrap: anywhere; } label { display: grid; gap: 5px; margin-block: 8px; max-width: 32rem; }
    input, select, button { font: inherit; min-height: 34px; color: var(--text); background: var(--inspector-row); border: 1px solid var(--inspector-divider); padding: 6px; }
    button { margin: 4px; } button:disabled { opacity: .5; } [role=alert] { color: var(--danger); }
  `],
})
export class HostedIssueBranchComponent implements OnInit {
  readonly git = inject(GitKhronosService);
  readonly context = input.required<HostedIssueBranchContext>();
  readonly dismiss = output<void>();
  protected readonly name = signal('');
  protected readonly base = signal('');
  protected readonly review = signal<Preview | null>(null);
  protected readonly created = signal('');
  protected readonly error = signal('');
  protected readonly pending = signal(false);
  protected readonly branches = computed(() => (this.git.repository()?.branches ?? [])
    .filter(branch => !branch.remote && branch.fullName === 'refs/heads/' + branch.name));
  private readonly selected = computed(() => this.branches().find(branch => branch.name === this.base()));
  private readonly checkoutCurrent = computed(() => this.git.activeCheckoutScope() === this.context().checkoutScope
    && this.git.activeRepositoryId() === this.context().repoId);
  protected readonly nameUsed = computed(() => this.branches().some(branch => branch.name === this.name().trim()));
  protected readonly ready = computed(() => this.checkoutCurrent() && !this.git.busy() && !this.pending()
    && !!this.name().trim() && !this.nameUsed() && !!this.selected());
  protected readonly planCurrent = computed(() => {
    const plan = this.review();
    return !!plan && this.checkoutCurrent() && this.selected()?.oid === plan.oid
      && this.selected()?.name === plan.review.baseBranch && !this.nameUsed();
  });
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly confirmation = viewChild<ElementRef<HTMLElement>>('confirmation');
  private readonly focus = afterRenderEffect(() => {
    if (this.review()) this.confirmation()?.nativeElement.focus();
    else if (!this.created()) this.heading()?.nativeElement.focus();
  });

  ngOnInit(): void {
    const issue = this.context().issue;
    const slug = issue.title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '');
    this.name.set(`issue/${issue.number}${slug ? '-' + slug : ''}`);
    const branches = this.branches();
    this.base.set(branches.find(branch => branch.name === this.context().checkoutBranch)?.name ?? branches[0]?.name ?? '');
  }

  protected prepare(): void {
    const base = this.selected();
    if (!base || !this.ready()) return;
    const context = this.context();
    this.error.set('');
    this.review.set({ name: this.name().trim(), oid: base.oid, review: {
      remote: context.remote, repository: context.repository, issueNumber: Number(context.issue.number),
      checkoutBranch: context.checkoutBranch, checkoutOid: context.checkoutOid, baseBranch: base.name,
    } });
  }

  protected async create(): Promise<void> {
    const plan = this.review();
    if (!plan || !this.planCurrent() || this.pending() || this.git.busy()) return;
    this.pending.set(true);
    this.error.set('');
    // Spend this UI confirmation before dispatch; a failure requires review
    // again, rather than replaying an uncertain native operation.
    this.review.set(null);
    const context = this.context();
    try {
      const result = await this.git.createBranchReference(plan.name, plan.oid, context.repoId, plan.review);
      if (!this.checkoutCurrent()) return;
      if (result?.status === 'success') this.created.set(plan.name);
      else this.error.set(result?.error ?? 'The local branch was not confirmed. Inspect local branches before retrying.');
    } finally { this.pending.set(false); }
  }
}
