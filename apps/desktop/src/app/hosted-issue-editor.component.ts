import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, afterRenderEffect, computed, inject, input, output, signal, viewChild } from '@angular/core';
import type { HostedIssueSnapshot, HostedIssueTarget, PreparedIssueEdit } from '@git-khronos/contracts';
import { load_hosted_issue, prepare_issue_edit, submit_issue_edit, discard_issue_edit } from '@git-khronos/contracts/deferred-hosting';
import { CancellableOperation } from './cancellable-operation';
import { GitKhronosService } from './git-khronos.service';

export type IssueEditContext = {
  repoId: string; remote: string; checkoutScope: string; target: HostedIssueTarget;
};

@Component({
  selector: 'gk-hosted-issue-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-labelledby="issue-editor-heading">
      <h3 id="issue-editor-heading" tabindex="-1" #heading>Edit draft · {{ context().target.repository }} #{{ context().target.number }}</h3>
      @if (!finished() && !submitting()) {
        <p>Nothing is submitted until you confirm the review. Closing this draft or changing the view discards it.</p>
      }
      @if (pending()) { <p role="status">{{ submitting() ? 'Submitting the reviewed changes…' : 'Checking the issue and GitHub account…' }}</p> }
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (notice()) { <p role="status">{{ notice() }}</p> }
      @if (original(); as issue) {
        <p>GitHub account: {{ issue.account }} · Issue updated {{ issue.updatedAt }}</p>
        @if (finished()) {
          <button type="button" (click)="open()">Inspect issue on GitHub</button>
        } @else if (reviewing()) {
          <h4 #review tabindex="-1">Review issue changes</h4>
          @if (title() !== issue.title) {
            <p>Original title</p><pre>{{ issue.title }}</pre>
            <p>New title</p><pre>{{ title() }}</pre>
          }
          @if (body() !== issue.body) {
            <p>Original description</p><pre>{{ issue.body }}</pre>
            <p>New description</p><pre>{{ body() || 'The description will be empty.' }}</pre>
          }
          <p>Only changed fields will be sent. GitHub does not lock the issue: another edit to the same field between the final check and save could be overwritten.</p>
          <button type="button" [disabled]="pending() || git.busy()" (click)="submit()">Save reviewed changes to #{{ issue.number }}</button>
          <button type="button" [disabled]="pending()" (click)="edit()">Return to draft</button>
        } @else {
          <label for="issue-draft-title">Issue title</label>
          <input #titleField id="issue-draft-title" [value]="title()" [readOnly]="pending()" (input)="title.set(titleField.value)" />
          <label for="issue-draft-body">Issue description</label>
          <textarea #bodyField id="issue-draft-body" rows="8" [value]="body()" [readOnly]="pending()" (input)="body.set(bodyField.value)"></textarea>
          <button type="button" [disabled]="pending() || !changed()" (click)="check('review')">Review issue changes</button>
        }
        @if (conflict(); as latest) {
          <h4>Latest GitHub version</h4>
          <pre>{{ latest.title }}</pre><pre>{{ latest.body }}</pre>
          <p>Comparing keeps your edits and updates untouched fields. Reconcile any overlapping changes before saving.</p>
          <button type="button" (click)="acceptBaseline(latest)">Compare draft against latest version</button>
          <button type="button" (click)="open()">Resolve manually on GitHub</button>
        }
      } @else if (!pending()) {
        <button type="button" (click)="check('load')">Reload original issue</button>
      }
      <button type="button" [disabled]="submitting()" (click)="dismiss.emit()">Close issue draft</button>
    </section>
  `,
  styles: [`
    section { border: 1px solid var(--inspector-divider); border-radius: 5px; padding: 14px; margin-block: 12px; }
    label, textarea, input { display: block; width: 100%; box-sizing: border-box; }
    p, pre, h3 { white-space: pre-wrap; overflow-wrap: anywhere; }
    pre { max-height: 18rem; overflow: auto; }
    button, input, textarea { color: var(--text); background: var(--surface); padding: 7px; margin-block: 6px; border: 1px solid var(--inspector-divider); }
    button { margin-right: 6px; cursor: pointer; }
    button:disabled { opacity: .6; cursor: default; }
  `],
})
export class HostedIssueEditorComponent implements OnInit, OnDestroy {
  readonly context = input.required<IssueEditContext>();
  readonly dismiss = output<void>();
  readonly original = signal<HostedIssueSnapshot | null>(null);
  readonly conflict = signal<HostedIssueSnapshot | null>(null);
  readonly title = signal('');
  readonly body = signal('');
  private readonly preview = signal<PreparedIssueEdit | null>(null);
  readonly reviewing = computed(() => !!this.preview());
  readonly submitting = signal(false);
  readonly finished = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly pending = signal(false);
  readonly changed = computed(() => !!this.title().trim() && !this.conflict()
    && (this.title() !== this.original()?.title || this.body() !== this.original()?.body));
  readonly git = inject(GitKhronosService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly review = viewChild<ElementRef<HTMLElement>>('review');
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('titleField');
  private readonly focus = afterRenderEffect(() => (this.review() ?? this.field() ?? this.heading())?.nativeElement.focus());
  private active?: CancellableOperation;

  ngOnInit(): void { void this.check('load'); }
  ngOnDestroy(): void {
    void this.active?.cancel(); this.active = undefined;
    if (!this.submitting()) this.edit();
  }
  private current(): boolean {
    const { checkoutScope, repoId } = this.context();
    return this.git.activeCheckoutScope() === checkoutScope && this.git.activeRepositoryId() === repoId;
  }
  open(): void {
    const { target } = this.context();
    if (this.current()) void this.git.openExternalUrl('https://github.com/' + target.repository + '/issues/' + target.number);
  }
  private discard(token: string): void {
    void discard_issue_edit({ repoId: this.context().repoId, token }).catch(() => undefined);
  }
  edit(): void {
    const preview = this.preview();
    if (preview) this.discard(preview.token);
    this.preview.set(null); this.notice.set('');
  }
  acceptBaseline(latest: HostedIssueSnapshot): void {
    const original = this.original();
    if (!original || this.conflict() !== latest || this.pending()) return;
    // Keep local edits, but never turn an untouched field into a proposed revert.
    if (this.title() === original.title) this.title.set(latest.title);
    if (this.body() === original.body) this.body.set(latest.body);
    this.original.set(latest); this.conflict.set(null); this.error.set('');
  }
  async check(action: 'load' | 'review'): Promise<void> {
    const { repoId, remote, target } = this.context();
    if (this.active || !this.current() || this.git.browserPreview() || this.conflict() || this.finished() || this.preview()) return;
    const original = this.original();
    if (action === 'load' ? !!original : !original || !this.changed()) return;
    const op = this.active = new CancellableOperation(crypto.randomUUID());
    this.error.set(''); this.notice.set(''); this.pending.set(true);
    try {
      const latest = await load_hosted_issue({ repoId, remote, query: target, operationId: op.id });
      if (this.active !== op || !this.current()) return;
      if (latest.issueId !== target.issueId || latest.repository !== target.repository || latest.number !== target.number ||
          (original && (latest.accountId !== original.accountId || latest.account !== original.account || latest.repositoryId !== original.repositoryId))) {
        this.error.set('The account or issue changed. Your draft was not transferred.'); return;
      }
      if (!original) {
        this.original.set(latest); this.title.set(latest.title); this.body.set(latest.body);
      } else if (latest.title !== original.title || latest.body !== original.body || latest.updatedAt !== original.updatedAt) {
        this.conflict.set(latest); this.error.set('The issue changed on GitHub. Compare the latest text with your draft.');
      } else {
        const edit = { original, title: this.title(), body: this.body() };
        const preview = await prepare_issue_edit({ repoId, remote, edit, operationId: op.id });
        if (this.active !== op || !this.current() || preview.edit.title !== edit.title || preview.edit.body !== edit.body ||
            preview.edit.original.issueId !== target.issueId || preview.edit.original.accountId !== original.accountId) {
          this.discard(preview.token); return;
        }
        this.preview.set(preview);
      }
    } catch {
      if (this.active === op && this.current()) this.error.set('Could not verify the issue and account. Check GitHub access and try again.');
    } finally {
      op.finish();
      if (this.active === op) { this.active = undefined; this.pending.set(false); }
    }
  }
  async submit(): Promise<void> {
    const preview = this.preview(), { repoId } = this.context();
    if (!preview || !this.current() || this.active || this.finished() || this.git.busy()) return;
    const op = this.active = new CancellableOperation(crypto.randomUUID());
    this.pending.set(true); this.submitting.set(true);
    try {
      const result = await submit_issue_edit({ repoId, token: preview.token, operationId: op.id });
      if (result.issueId !== preview.edit.original.issueId || result.accountId !== preview.edit.original.accountId
        || result.title !== preview.edit.title || result.body !== preview.edit.body) throw new Error();
      if (this.active !== op || !this.current()) return;
      this.finished.set(true);
      this.notice.set('GitHub confirmed the issue update. Reload the issue list to refresh it.');
    } catch (reason) {
      const kind = (reason as { kind?: string } | null)?.kind;
      if (kind === 'hostingIssueConflict' || kind === 'hostingIssueUnavailable' || kind === 'staleHostedWritePlan') {
        if (this.active === op && this.current()) this.error.set('Issue or account changed, or review expired. Nothing was sent. Review your draft again.');
      } else {
        const message = 'Update not confirmed. Inspect ' + preview.edit.original.repository + ' #' + preview.edit.original.number + ' on GitHub before editing again. Nothing was retried.';
        if (this.active === op && this.current()) { this.finished.set(true); this.error.set(message); }
        else this.git.error.update(previous => previous || message);
      }
    } finally {
      op.finish();
      if (this.active === op) {
        this.preview.set(null); this.active = undefined; this.pending.set(false); this.submitting.set(false);
      }
    }
  }
}
