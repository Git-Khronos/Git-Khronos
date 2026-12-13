import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { ipc, type HostedCommentLine, type HostedMergeMethod, type HostedCommitRevision, type HostedPullStateAction, type HostedReviewEvent, type HostedReviewerKind, type HostedReviewerPage, type HostedReviewerSelection, type HostedWriteRequest, type PreparedHostedWrite, type HostedWriteReceipt } from '@git-khronos/contracts';
import { load_hosted_reviewer_page } from '@git-khronos/contracts/deferred-hosting';
import { CancellableOperation } from './cancellable-operation';
import { GitKhronosService } from './git-khronos.service';
import { HostedPullTemplatePickerComponent } from './hosted-pull-template-picker.component';

export type HostedWriteIntent = { number: number; headOid: string } & (
  { kind: 'createPull' | 'review' | 'merge' }
  | { kind: 'cleanupBranch'; branch: string; revision: HostedCommitRevision }
  | { kind: 'pullState'; action: HostedPullStateAction; revision: HostedCommitRevision }
  | { kind: 'requestReviewers'; repository: string }
  | { kind: 'reply'; commentId: string; accountId: string }
  | { kind: 'threadState'; threadId: string; viewerId: string; resolve: boolean }
  | { kind: 'fileComment'; filesPage: number; path: string; blobOid: string; lineOptions: readonly HostedCommentLine[] | null; suggestion: boolean }
);

@Component({
  selector: 'gk-hosted-write-panel',
  imports: [HostedPullTemplatePickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-label="Hosted submission">
      <header><h3 id="hosted-write-heading" tabindex="-1">{{ heading() }}</h3><button type="button" [disabled]="busy()" (click)="dismiss.emit()">Close submission</button></header>
      @if (error()) { <p role="alert" data-write-error tabindex="-1">{{ error() }}</p> }
      @if (uncertain()) {
        <p role="alert">The submission may already have been applied. Its preview cannot be reused. Inspect the provider result and current records before preparing another request.</p>
        <button type="button" [disabled]="git.busy()" (click)="inspectProvider()">Inspect result on GitHub</button>
      }
      @if (receipt(); as result) {
        <div role="status" data-write-receipt tabindex="-1"><h4>{{ intent().kind === 'cleanupBranch' ? 'Remote branch deleted' : result.reviewerOutcome ? 'Review requests checked on GitHub' : 'Provider confirmed the submission' }}</h4><p>{{ result.actor }} · {{ result.repository }} · #{{ result.number }}</p><code>{{ result.commitOid }}</code>
          @if (result.reviewerOutcome; as outcome) {
            @if (outcome.requested.length) {
              <p>Now requested: @for (person of outcome.requested; track reviewerKey(person)) { <code>{{ reviewerLabel(person) }}</code> }</p>
            }
            @if (outcome.notConfirmed.length) {
              <p role="alert">Not confirmed: @for (person of outcome.notConfirmed; track reviewerKey(person)) { <code>{{ reviewerLabel(person) }}</code> } Check the current reviewers on GitHub before preparing another request.</p>
            }
            @if (!outcome.acknowledged) {
              <p>GitHub did not acknowledge the submission. These results describe the requested reviewers observed afterward.</p>
            }
          }
          @if (result.notice) { <p role="alert">{{ result.notice }}</p> }
          <p>Reload hosted records to inspect their current state.</p>
          <button type="button" [disabled]="git.busy()" (click)="git.openExternalUrl(result.url)">{{ result.reviewerOutcome ? 'Inspect reviewers on GitHub' : 'Open confirmed result on GitHub' }}</button>
        </div>
      } @else if (prepared(); as preview) {
        <div data-write-preview tabindex="-1"><h4>Review before submitting</h4>
          <dl><dt>Account</dt><dd>{{ preview.plan.actor }}</dd><dt>Repository</dt><dd>{{ preview.plan.repository }}</dd>
            @if (preview.plan.sourceRepository) { <dt>Source repository</dt><dd>{{ preview.plan.sourceRepository }}</dd> }
            <dt>Source commit</dt><dd><code>{{ preview.plan.headOid }}</code></dd><dt>Destination</dt><dd>{{ preview.plan.baseBranch }} <code>{{ preview.plan.baseOid }}</code></dd>
          </dl>
          <p>{{ submissionLabel() }}</p>
          @if (preview.plan.threadTarget; as thread) {
            <p><strong>{{ thread.resolved ? 'Resolved → Open' : 'Open → Resolved' }}</strong> · <code>{{ thread.path }}</code>
              @if (thread.line !== null) { · Line {{ thread.line }} }
              @if (thread.outdated) { · Outdated }
              @if (thread.author) { · {{ thread.author }} }
            </p>
            @if (thread.url; as url) {
              <button type="button" [disabled]="busy() || git.busy()" (click)="git.openExternalUrl(url)">Inspect conversation on GitHub</button>
            }
          }
          @if (preview.plan.request.kind === 'reply' && preview.plan.replyTarget; as target) {
            <h4>Pull request #{{ preview.plan.request.number }} · {{ target.author || 'Unknown author' }} · <code>{{ target.path }}</code></h4>
            <pre>{{ target.body }}</pre>
            <h4>Your reply</h4>
          }
          @if (preview.plan.request.kind === 'fileComment') {
            @if (preview.plan.request.line; as anchor) {
              <p>{{ anchor.side === 'LEFT' ? 'Removed' : 'Added' }} {{ anchor.startLine === null ? 'line' : 'lines' }}
                {{ anchor.startLine === null ? anchor.line : anchor.startLine + '–' + anchor.line }} on pull request #{{ preview.plan.request.number }}:
                <code>{{ preview.plan.request.path }}</code></p>
              <pre>{{ preview.plan.lineExcerpt || 'Blank line' }}</pre>
            } @else {
              <p>Entire file on pull request #{{ preview.plan.request.number }}: <code>{{ preview.plan.request.path }}</code></p>
            }
            @if (preview.plan.request.suggestion) {
              <p>GitHub will receive a suggestion. This does not apply the replacement.</p>
              <h4>Proposed replacement</h4>
            } @else {
              <h4>Your comment</h4>
            }
          }
          @if (preview.plan.request.kind === 'requestReviewers') {
            <p>Pull request #{{ preview.plan.request.number }}. GitHub may notify these recipients. GitHub does not atomically check the inspected head when requesting reviewers.</p>
            <ul aria-label="Reviewers to request">@for (person of preview.plan.request.selection; track reviewerKey(person)) { <li>{{ reviewerLabel(person) }}</li> }</ul>
          }
          @if (preview.plan.request.kind === 'createPull') { <p>Source branch: {{ preview.plan.request.headBranch }}</p> }
          @if (previewTitle()) { <h4>{{ previewTitle() }}</h4> }
          @if (previewBody()) { <pre>{{ previewBody() }}</pre> }
          @if (intent().kind === 'createPull') { <p>The provider creates a request from the current remote branch. Any source movement reported in its reply is disclosed.</p> }
          @if (preview.plan.request.kind === 'cleanupBranch') {
            <p>Delete <code>refs/heads/{{ preview.plan.request.branch }}</code> on <code>{{ remote() }}</code> for merged PR #{{ preview.plan.request.revision.number }} only at the source commit above.</p>
            <p>Git uses its own push credentials, which may differ from the GitHub account shown. Local branches stay intact.</p>
          }
          @if (preview.plan.request.kind === 'pullState') {
            <p>{{ preview.plan.request.action === 'close' ? 'Open → Closed' : 'Closed → Open' }} · #{{ preview.plan.request.revision.number }}</p>
            <p>GitHub does not lock the head during the state change. This does not merge or delete branches.</p>
          }
          @if (intent().kind === 'merge') { <p>The provider checks the expected head and its current branch rules. The destination may advance after preparation.</p> }
          @if (!uncertain()) { <div class="actions"><button type="button" [disabled]="busy() || git.busy()" (click)="edit()">Edit request</button><button class="submit" type="button" [disabled]="busy() || git.busy()" (click)="submit()">{{ submissionLabel() }}</button></div> }
        </div>
      } @else {
        <form method="post" aria-labelledby="hosted-write-heading" (submit)="$event.preventDefault(); prepare()">
          <fieldset [disabled]="busy() || git.busy() || uncertain()">
            @if (intent().kind === 'requestReviewers') {
              <p>Choose eligible repository collaborators or teams. Already-requested reviewers aren't offered.</p>
              <div class="actions">
                <button type="button" [disabled]="!!reviewerRead()" (click)="findReviewers('user', 1)">List eligible collaborators</button>
                <button type="button" [disabled]="!!reviewerRead()" (click)="findReviewers('team', 1)">List eligible teams</button>
              </div>
              @if (reviewerRead()) { <p role="status">Reading eligible reviewers…</p> }
              @if (reviewerError()) { <p role="alert">{{ reviewerError() }}</p> }
              @if (reviewerPage(); as list) {
                <p>{{ list.repository }} · Account: {{ list.account }}</p>
                <ul aria-label="Eligible reviewers">
                  @for (person of list.candidates; track reviewerKey(person)) {
                    <li><button type="button" [attr.aria-pressed]="reviewerSelected(person)" (click)="toggleReviewer(person)">{{ reviewerLabel(person) }}</button></li>
                  } @empty { <li>No eligible reviewers on this page.</li> }
                </ul>
                @if (list.nextPage; as next) {
                  <button type="button" [disabled]="!!reviewerRead()" (click)="findReviewers(reviewerKind(), next)">More eligible reviewers</button>
                }
                @if (list.truncated) { <p>More reviewers may be available on GitHub.</p> }
              }
              @if (reviewerSelection().length) {
                <ul aria-label="Selected reviewers">
                  @for (person of reviewerSelection(); track reviewerKey(person)) {
                    <li><button type="button" (click)="toggleReviewer(person)">Remove {{ reviewerLabel(person) }}</button></li>
                  }
                </ul>
              }
            } @else if (intent().kind === 'reply') {
              <p>Reply to the selected review comment. Review the current comment and submitting account before sending.</p>
            } @else if (intent().kind === 'cleanupBranch') {
              <p>Check the merged pull request and its remote source branch. Preparing this review does not delete anything.</p>
            } @else if (intent().kind === 'pullState') {
              <p>Prepare to check the current account and pull request. No branch or commit will change.</p>
            } @else if (intent().kind === 'threadState') {
              <p>Preview the current conversation and submitting account. This changes only the conversation state on GitHub.</p>
            } @else if (lineOptions(); as options) {
              <p id="hosted-line-help">Choose from the first 100 verifiable {{ lineKind() }} lines. For consecutive lines in the same diff block, you can also choose an end line. Selecting lines does not publish anything.</p>
              <label for="hosted-write-line">{{ lineKind() === 'removed' ? 'Removed line' : 'Added line' }}
                <select id="hosted-write-line" name="line" required aria-describedby="hosted-line-help" (change)="chooseLine($any($event.target).value)">
                  <option value="" disabled [selected]="selectedLine() === null">{{ lineKind() === 'removed' ? 'Choose a removed line' : 'Choose an added line' }}</option>
                  @for (option of options; track option.line) {
                    <option [value]="option.line" [selected]="selectedLine() === option.line">{{ option.line }}: {{ option.excerpt || 'Blank line' }}</option>
                  }
                </select>
              </label>
              @if (endOptions().length) {
                <label for="hosted-write-end-line">End line (optional)
                  <select id="hosted-write-end-line" name="endLine" (change)="chooseEndLine($any($event.target).value)">
                    <option value="" [selected]="selectedEndLine() === null">Comment on one line</option>
                    @for (option of endOptions(); track option.line) {
                      <option [value]="option.line" [selected]="selectedEndLine() === option.line">{{ option.line }}: {{ option.excerpt || 'Blank line' }}</option>
                    }
                  </select>
                </label>
              }
            } @else if (intent().kind === 'fileComment') {
              <p id="hosted-file-comment-help">The comment applies to the whole file, not to a line, and is published immediately after confirmation.</p>
            } @else {
              <p>Titles allow up to 256 characters; descriptions and review text allow up to 65536.</p>
            }
            @if (intent().kind === 'createPull') {
              <div class="fields"><label for="hosted-head-remote">Source remote<select id="hosted-head-remote" [value]="headRemote()" (change)="headRemote.set($any($event.target).value)">@for (item of remotes(); track item.name) { <option [value]="item.name">{{ item.name }} — {{ item.fetchUrl }}</option> }</select></label>
                <label for="hosted-head-branch">Local source branch<input id="hosted-head-branch" required [value]="headBranch()" (input)="headBranch.set($any($event.target).value)" /></label>
                <label for="hosted-base-branch">Destination branch<input id="hosted-base-branch" required [value]="baseBranch()" (input)="baseBranch.set($any($event.target).value)" /></label></div>
              <p>Publish the intended local source commit first. Preparation verifies that its remote branch matches.</p>
              <label for="hosted-write-title">Pull request title<input id="hosted-write-title" required [value]="title()" (input)="title.set($any($event.target).value)" /></label>
              <label class="toggle"><input type="checkbox" [checked]="draft()" (change)="draft.set($any($event.target).checked)" /> Create as draft</label>
            }
            @if (intent().kind === 'review') { <label for="hosted-review-event">Review action<select id="hosted-review-event" [value]="event()" (change)="event.set($any($event.target).value)"><option value="comment">Comment</option><option value="approve">Approve</option><option value="requestChanges">Request changes</option></select></label><p>Review commit: <code>{{ intent().headOid }}</code></p><p>Comments and change requests require review text. An approval may omit it.</p> }
            @if (intent().kind === 'merge') { <label for="hosted-merge-method">Merge method<select id="hosted-merge-method" [value]="method()" (change)="method.set($any($event.target).value)"><option value="merge">Merge commit</option><option value="squash">Squash</option><option value="rebase">Rebase</option></select></label>
              @if (method() !== 'rebase') { <label for="hosted-write-title">Optional commit title<input id="hosted-write-title" [value]="title()" (input)="title.set($any($event.target).value)" /></label> }
            }
            @if (intent().kind !== 'cleanupBranch' && intent().kind !== 'pullState' && intent().kind !== 'threadState' && intent().kind !== 'requestReviewers' && (intent().kind !== 'merge' || method() !== 'rebase')) {
              @if (suggestion()) {
                <p id="hosted-suggestion-help">Enter replacement code as plain text without surrounding Markdown fences. Indentation is preserved.</p>
              }
              <label for="hosted-write-body">{{ bodyLabel() }}<textarea id="hosted-write-body" name="body" rows="6"
                [attr.aria-describedby]="suggestion() ? 'hosted-suggestion-help' : intent().kind === 'fileComment' && !lineOptions() ? 'hosted-file-comment-help' : null"
                [attr.spellcheck]="suggestion() ? 'false' : null" [attr.autocapitalize]="suggestion() ? 'none' : null"
                [attr.autocorrect]="suggestion() ? 'off' : null"
                [required]="intent().kind === 'reply' || intent().kind === 'fileComment' || (intent().kind === 'review' && event() !== 'approve')"
                [value]="body()" (input)="body.set($any($event.target).value)"></textarea></label>
            }
            @if (intent().kind === 'createPull' && !busy() && !uncertain() && !git.browserPreview()) {
              @if (git.activeRepositoryId(); as repoId) {
                <gk-hosted-pull-template-picker [repositoryId]="repoId" [remote]="remote()" [owner]="context()" (append)="appendTemplate($event)" />
              }
            }
            <button type="submit" [disabled]="!valid()">Prepare submission preview</button>
          </fieldset>
        </form>
      }
      @if (busy()) { <p role="status">{{ submitting() ? 'Waiting for provider submission…' : 'Preparing a provider snapshot…' }}</p><button type="button" [disabled]="cancelling()" (click)="cancel()">{{ submitting() ? 'Stop waiting for submission' : 'Cancel preparation' }}</button>
        @if (submitting()) { <p>Stopping the wait does not undo a remote write.</p> }
      }
    </section>
  `,
  styles: [`
    section { margin: 16px 0; padding: 16px; border: 1px solid var(--accent); border-radius: 5px; }
    header, .actions { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
    h3 { margin: 0; font-size: 15px; } h4 { font-size: 14px; } p, label, dd, dt, pre, code { font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
    .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr)); gap: 12px; }
    fieldset { border: 0; padding: 0; margin: 12px 0; min-width: 0; } label { display: grid; gap: 5px; margin: 12px 0; } .toggle { display: flex; align-items: center; gap: 8px; }
    input:not([type=checkbox]), select, textarea { box-sizing: border-box; width: 100%; min-width: 0; } textarea { resize: vertical; min-height: 100px; }
    input, select, textarea, button { padding: 8px 10px; min-height: 34px; color: var(--text); background: var(--inspector-row); border: 1px solid var(--inspector-divider); }
    input[type=checkbox] { min-height: auto; } button { cursor: pointer; } button.submit { border-color: var(--accent); } button:disabled { cursor: default; opacity: .5; }
    button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    dl { display: grid; grid-template-columns: minmax(90px, auto) minmax(0, 1fr); gap: 8px 12px; } dt { color: var(--muted); } dd { margin: 0; } pre { white-space: pre-wrap; max-height: 320px; overflow: auto; } [role=alert] { color: var(--danger); }
  `],
})
export class HostedWritePanelComponent implements OnDestroy {
  readonly git = inject(GitKhronosService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly remote = input.required<string>();
  readonly intent = input.required<HostedWriteIntent>();
  readonly dismiss = output<void>();
  readonly submitted = output<void>();
  readonly unconfirmed = output<void>();
  readonly inspectionRefused = output<void>();
  readonly headRemote = signal(''); readonly headBranch = signal(''); readonly baseBranch = signal('');
  readonly title = signal(''); readonly body = signal(''); readonly draft = signal(true);
  readonly event = signal<HostedReviewEvent>('comment'); readonly method = signal<HostedMergeMethod>('merge');
  readonly reviewerRead = signal<CancellableOperation | null>(null);
  readonly reviewerPage = signal<HostedReviewerPage | null>(null);
  readonly reviewerKind = signal<HostedReviewerKind>('user');
  readonly reviewerError = signal('');
  readonly reviewerSelection = signal<HostedReviewerSelection[]>([]);
  readonly selectedLine = signal<number | null>(null);
  readonly selectedEndLine = signal<number | null>(null);
  readonly lineOptions = computed(() => {
    const intent = this.intent();
    return intent.kind === 'fileComment' ? intent.lineOptions : null;
  });
  readonly lineKind = computed(() => this.lineOptions()?.[0]?.side === 'LEFT' ? 'removed' : 'added');
  readonly suggestion = computed(() => {
    const intent = this.intent();
    return intent.kind === 'fileComment' && intent.suggestion;
  });
  readonly startOption = computed(() => this.lineOptions()?.find(option => option.line === this.selectedLine()));
  readonly endOptions = computed(() => {
    const start = this.startOption();
    return start ? this.lineOptions()!.filter(option => option.line > start.line && option.rangeStart === start.rangeStart) : [];
  });
  readonly busy = signal(false); readonly submitting = signal(false); readonly cancelling = signal(false);
  readonly error = signal(''); readonly uncertain = signal(false);
  readonly prepared = signal<PreparedHostedWrite | null>(null); readonly receipt = signal<HostedWriteReceipt | null>(null);
  private operation: { id: string; cancelled: boolean } | null = null;
  private destroyed = false;
  readonly remotes = computed(() => (this.git.repository()?.remotes ?? []).filter(remote => /^(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/.test(remote.fetchUrl)));
  protected readonly context = computed(() => JSON.stringify([
    this.intent().kind === 'cleanupBranch' || this.intent().kind === 'pullState' || this.intent().kind === 'reply' || this.intent().kind === 'fileComment' || this.intent().kind === 'threadState' || this.intent().kind === 'requestReviewers' ? this.git.activeCheckoutScope() : this.git.activeRepositoryReadScope(),
    this.remote(), this.remotes().map(remote => [remote.name, remote.fetchUrl]), this.intent(),
  ]));
  readonly heading = computed(() => {
    const intent = this.intent();
    if (intent.kind === 'cleanupBranch') return `Delete remote branch ${intent.branch}`;
    if (intent.kind === 'pullState') return `${intent.action === 'close' ? 'Close' : 'Reopen'} pull request #${intent.number}`;
    if (intent.kind === 'requestReviewers') return `Request reviewers for pull request #${intent.number}`;
    if (intent.kind === 'reply') return `Reply to comment #${intent.commentId}`;
    if (intent.kind === 'threadState') return `${intent.resolve ? 'Resolve' : 'Reopen'} a conversation on #${intent.number}`;
    if (intent.kind === 'fileComment' && intent.suggestion) return `Suggest a change in ${intent.path}`;
    if (intent.kind === 'fileComment') return intent.lineOptions
      ? `Comment on ${this.lineKind() === 'removed' ? 'a removed' : 'an added'} line in ${intent.path}`
      : `Comment on ${intent.path}`;
    return intent.kind === 'createPull' ? 'Create a pull request' : `${intent.kind === 'review' ? 'Review' : 'Merge'} pull request #${intent.number}`;
  });
  readonly bodyLabel = computed(() => {
    switch (this.intent().kind) {
      case 'reply': return 'Reply text';
      case 'fileComment': return this.suggestion() ? 'Replacement code' : this.lineOptions() ? 'Line comment text' : 'File comment text';
      case 'review': return 'Review text';
      default: return 'Description';
    }
  });
  readonly valid = computed(() => {
    const request = this.request();
    if (request.kind === 'cleanupBranch' || request.kind === 'pullState') return request.revision.number > 0;
    if (request.kind === 'requestReviewers') return !!request.expectedAccountId && !!request.selection.length && !this.reviewerRead();
    if (request.kind === 'threadState') return request.number > 0 && !!request.threadId && !!request.viewerId;
    if (Array.from(request.body).length > 65536 || ('title' in request && Array.from(request.title).length > 256)) return false;
    if (request.kind === 'createPull') return !!request.headRemote && !!request.headBranch.trim() && !!request.baseBranch.trim() && !!request.title.trim();
    if (request.kind === 'fileComment') return !!request.body.trim() && (!this.lineOptions() || request.line !== null);
    if (request.kind === 'reply') return !!request.body.trim();
    return request.kind === 'merge' || request.event === 'approve' || !!request.body.trim();
  });
  readonly previewTitle = computed(() => { const request = this.prepared()?.plan.request; return request && 'title' in request ? request.title : ''; });
  readonly previewBody = computed(() => { const request = this.prepared()?.plan.request; return request && 'body' in request ? request.body : ''; });
  readonly submissionLabel = computed(() => {
    const request = this.prepared()?.plan.request ?? this.request();
    if (request.kind === 'cleanupBranch' || request.kind === 'pullState') return this.heading();
    if (request.kind === 'createPull') return request.draft ? 'Create draft pull request' : 'Create pull request';
    if (request.kind === 'merge') return `${request.method === 'squash' ? 'Squash and merge' : request.method === 'rebase' ? 'Rebase and merge' : 'Merge pull request'} #${request.number}`;
    if (request.kind === 'reply') return `Send reply to comment #${request.commentId}`;
    if (request.kind === 'requestReviewers') return `Request reviewed recipients on #${request.number}`;
    if (request.kind === 'threadState') return `${request.resolve ? 'Resolve' : 'Reopen'} conversation on #${request.number}`;
    if (request.kind === 'fileComment') return request.suggestion
      ? `Publish suggestion on #${request.number}` : request.line === null
        ? `Publish file comment on #${request.number}` : `Publish line comment on #${request.number}`;
    return `${request.event === 'approve' ? 'Submit approval' : request.event === 'requestChanges' ? 'Submit change request' : 'Submit review comment'} for #${request.number}`;
  });
  constructor() {
    effect(() => { this.context(); untracked(() => {
      this.releasePreview(); this.retireReviewerRead(); this.reviewerPage.set(null);
      this.reviewerSelection.set([]); this.reviewerError.set('');
      this.receipt.set(null); this.error.set(''); this.uncertain.set(false);
      if (this.operation) { this.operation.cancelled = true; void ipc.cancel_git_operation({ operationId: this.operation.id }).catch(() => undefined); }
      this.headRemote.set(this.remote()); this.headBranch.set(this.git.repository()?.status.branch ?? ''); this.baseBranch.set('');
      this.title.set(''); this.body.set(''); this.draft.set(true); this.event.set('comment'); this.method.set('merge');
      this.selectedLine.set(null);
      this.selectedEndLine.set(null);
    }); });
  }
  private request(): HostedWriteRequest {
    const intent = this.intent();
    if (intent.kind === 'createPull') return { kind: 'createPull', headRemote: this.headRemote(), headBranch: this.headBranch(), baseBranch: this.baseBranch(), title: this.title(), body: this.body(), draft: this.draft() };
    if (intent.kind === 'requestReviewers') return {
      kind: 'requestReviewers', number: intent.number, expectedHeadOid: intent.headOid,
      expectedAccountId: this.reviewerPage()?.accountId ?? '', expectedRepository: intent.repository,
      expectedRepositoryId: this.reviewerPage()?.repositoryId ?? '', selection: this.reviewerSelection(),
    };
    if (intent.kind === 'cleanupBranch') return { kind: 'cleanupBranch', revision: intent.revision, branch: intent.branch };
    if (intent.kind === 'pullState') return { kind: 'pullState', revision: intent.revision, action: intent.action };
    if (intent.kind === 'review') return { kind: 'review', number: intent.number, expectedHeadOid: intent.headOid, event: this.event(), body: this.body() };
    if (intent.kind === 'reply') return { kind: 'reply', number: intent.number, expectedHeadOid: intent.headOid,
      expectedAccountId: intent.accountId, commentId: intent.commentId, body: this.body() };
    if (intent.kind === 'threadState') return { kind: 'threadState', number: intent.number, expectedHeadOid: intent.headOid,
      viewerId: intent.viewerId, threadId: intent.threadId, resolve: intent.resolve };
    if (intent.kind === 'fileComment') {
      const option = this.startOption();
      const end = this.selectedEndLine();
      return { kind: 'fileComment', number: intent.number, expectedHeadOid: intent.headOid,
        filesPage: intent.filesPage, path: intent.path, expectedBlobOid: intent.blobOid,
        line: option ? { line: end ?? option.line, side: option.side, startLine: end === null ? null : option.line } : null,
        ...(intent.suggestion ? { suggestion: true } : {}), body: this.body() };
    }
    return { kind: 'merge', number: intent.number, expectedHeadOid: intent.headOid, method: this.method(), title: this.method() === 'rebase' ? '' : this.title(), body: this.method() === 'rebase' ? '' : this.body() };
  }
  reviewerKey(person: HostedReviewerSelection): string { return person.kind + ':' + person.id; }
  reviewerLabel(person: HostedReviewerSelection): string { return (person.kind === 'team' ? 'Team ' : '@') + person.name; }
  reviewerSelected(person: HostedReviewerSelection): boolean {
    return this.reviewerSelection().some(selected => this.reviewerKey(selected) === this.reviewerKey(person));
  }

  toggleReviewer(person: HostedReviewerSelection): void {
    if (this.busy() || this.git.busy() || this.prepared() || this.receipt() || this.uncertain()) return;
    if (this.reviewerSelected(person)) {
      this.reviewerSelection.update(items => items.filter(selected => this.reviewerKey(selected) !== this.reviewerKey(person)));
    } else if (this.reviewerSelection().length >= 15) {
      this.reviewerError.set('Select at most 15 reviewers per request.');
      return;
    } else if (this.reviewerPage()?.candidates.includes(person)) {
      this.reviewerSelection.update(items => [...items, person]);
    }
    this.reviewerError.set('');
  }

  private errorKind(error: unknown): string {
    return error && typeof error === 'object' && 'kind' in error ? String(error.kind) : '';
  }

  private refuseInspection(): void {
    const kind = this.intent().kind;
    if (kind === 'createPull') return;
    if (kind === 'requestReviewers') {
      this.reviewerPage.set(null);
      this.reviewerSelection.set([]);
    }
    this.inspectionRefused.emit();
  }

  private retireReviewerRead(): void {
    const operation = this.reviewerRead();
    this.reviewerRead.set(null);
    if (operation) void operation.cancel();
  }

  async findReviewers(kind: HostedReviewerKind, page: number): Promise<void> {
    const intent = this.intent(), repoId = this.git.activeRepositoryId(), context = this.context();
    if (this.destroyed || intent.kind !== 'requestReviewers' || !repoId || this.busy() || this.git.busy()
      || this.reviewerRead() || this.prepared() || this.receipt() || this.uncertain() || this.git.browserPreview()) return;
    const previous = this.reviewerPage();
    if (page !== 1 && (kind !== this.reviewerKind() || page !== previous?.nextPage)) return;
    const operation = new CancellableOperation(crypto.randomUUID());
    this.reviewerRead.set(operation); this.reviewerError.set('');
    const owns = () => !this.destroyed && this.context() === context && this.reviewerRead() === operation;
    try {
      const result = await load_hosted_reviewer_page({ repoId, remote: this.remote(), operationId: operation.id, query: {
        number: intent.number, expectedHeadOid: intent.headOid, expectedAccountId: previous?.accountId ?? null,
        expectedRepository: intent.repository, expectedRepositoryId: previous?.repositoryId ?? null, kind, page,
      } });
      if (!owns()) return;
      if (result.number !== intent.number || result.headOid !== intent.headOid || result.repository.toLowerCase() !== intent.repository.toLowerCase()
        || result.candidates.some(person => person.kind !== kind || person.page !== page)
        || (previous && (previous.accountId !== result.accountId || previous.repositoryId !== result.repositoryId || previous.repository !== result.repository))) {
        this.reviewerError.set('The reviewer page does not match the selected account or pull request. Close and reload the submission.');
        this.refuseInspection();
        return;
      }
      this.reviewerPage.set(result);
      this.reviewerKind.set(kind);
    } catch (error) {
      if (owns()) {
        this.reviewerError.set(this.git.formatError(error));
        if (this.errorKind(error) === 'hostingWriteRefused') this.refuseInspection();
      }
    } finally {
      operation.finish();
      if (this.reviewerRead() === operation) this.reviewerRead.set(null);
    }
  }

  private releasePreview(): void {
    const preview = this.prepared(); this.prepared.set(null);
    const repoId = this.previewRepository; this.previewRepository = null;
    this.previewContext = null;
    if (preview && repoId) void ipc.discard_hosted_write_plan({ repoId, token: preview.token }).catch(() => undefined);
  }
  private previewRepository: string | null = null;
  private previewContext: string | null = null;
  protected appendTemplate(template: string): void {
    if (this.intent().kind !== 'createPull' || this.busy() || this.git.busy() || this.prepared() || this.uncertain()) return;
    this.body.update(body => body ? body + (body.endsWith('\n\n') ? '' : body.endsWith('\n') ? '\n' : '\n\n') + template : template);
  }
  chooseLine(value: string): void {
    const line = Number(value);
    this.selectedEndLine.set(null);
    this.selectedLine.set(this.lineOptions()?.some(option => option.line === line) ? line : null);
  }
  chooseEndLine(value: string): void {
    const line = Number(value);
    this.selectedEndLine.set(this.endOptions().some(option => option.line === line) ? line : null);
  }
  edit(): void {
    if (this.busy() || this.uncertain()) return;
    this.releasePreview();
    if (this.lineOptions()) this.focus('#hosted-write-line', this.context());
  }
  async prepare(): Promise<void> {
    if (!this.valid() || this.busy() || this.git.busy() || this.uncertain() || this.prepared() || this.receipt() || this.git.browserPreview()) return;
    const request = this.request(), remote = this.remote(), key = this.context();
    await this.run(false, async (repoId, id, report) => {
      const preview = await ipc.prepare_hosted_write({ repoId, remote, request, operationId: id });
      if (this.destroyed || this.operation?.cancelled || this.context() !== key) {
        void ipc.discard_hosted_write_plan({ repoId, token: preview.token }).catch(() => undefined);
        throw { kind: 'operationCancelled', message: 'Submission preparation cancelled.', hint: null };
      }
      if (request.kind === 'requestReviewers') {
        const confirmed = preview.plan.request, listing = this.reviewerPage();
        if (!listing || preview.plan.repository !== listing.repository || preview.plan.actorId !== listing.accountId
          || confirmed.kind !== request.kind || confirmed.number !== request.number
          || confirmed.expectedHeadOid !== request.expectedHeadOid || confirmed.expectedAccountId !== request.expectedAccountId
          || confirmed.expectedRepositoryId !== request.expectedRepositoryId || confirmed.expectedRepository !== request.expectedRepository
          || confirmed.selection.length !== request.selection.length || !confirmed.selection.every((person, i) => {
            const selected = request.selection[i];
            return this.reviewerKey(person) === this.reviewerKey(selected) && person.name === selected.name && person.page === selected.page;
          })) {
          void ipc.discard_hosted_write_plan({ repoId, token: preview.token }).catch(() => undefined);
          throw { kind: 'hostingWriteRefused', message: 'The prepared reviewer request does not match this selection.' };
        }
      }
      this.previewRepository = repoId; this.previewContext = key;
      this.prepared.set(preview); report('GitHub submission preview ready. Review before submitting.'); this.focus('[data-write-preview]', key);
    });
  }
  async submit(): Promise<void> {
    const preview = this.prepared(), repoId = this.previewRepository;
    if (!preview || !repoId || this.busy() || this.git.busy() || this.uncertain() || this.receipt() || repoId !== this.git.activeRepositoryId()) return;
    const key = this.context();
    if (this.previewContext !== key) return;
    await this.run(true, async (_repoId, id, report) => {
      if (this.destroyed || this.operation?.cancelled || this.prepared() !== preview || this.context() !== key) {
        throw { kind: 'operationCancelled', message: 'Submission review retired.', hint: null };
      }
      const result = await ipc.execute_hosted_write({ repoId, token: preview.token, operationId: id });
      if (preview.plan.request.kind === 'requestReviewers' && !result.reviewerOutcome) {
        throw { kind: 'hostingWriteUncertain', message: 'GitHub reviewer results could not be reconciled.' };
      }
      report(preview.plan.request.kind === 'cleanupBranch' ? result.notice ?? 'Remote branch deleted' : result.reviewerOutcome ? `Checked requested reviewers on GitHub: ${result.url}` : `GitHub submission confirmed: ${result.url}`);
      if (!this.destroyed && this.context() === key) { this.receipt.set(result); this.prepared.set(null); this.previewRepository = null; this.previewContext = null; this.submitted.emit(); this.focus('[data-write-receipt]', key); }
    });
  }
  private async run(submitting: boolean, action: (repoId: string, id: string, report: (message: string) => void) => Promise<void>): Promise<void> {
    const repoId = this.git.activeRepositoryId(); if (!repoId) return;
    const key = this.context(), operation = { id: crypto.randomUUID(), cancelled: false };
    this.operation = operation; this.busy.set(true); this.submitting.set(submitting); this.cancelling.set(false); this.error.set('');
    try {
      const outcome = await this.git.run(submitting ? 'Submitting reviewed GitHub action…' : 'Preparing GitHub submission…', async report => {
        try { await action(repoId, operation.id, report); }
        catch (error) {
          const kind = this.errorKind(error);
          const unknown = submitting && !['hostingWriteRefused', 'staleHostedWritePlan', 'hostingAuthentication', 'operationCancelled'].includes(kind);
          if (!this.destroyed && this.context() === key) {
            if (unknown) { this.uncertain.set(true); this.unconfirmed.emit(); }
            else if (kind === 'hostingWriteRefused') this.refuseInspection();
          }
          throw error;
        }
      }, repoId, operation.id);
      if (!this.destroyed && this.context() === key && outcome !== 'success') {
        this.error.set(this.git.error() ?? (operation.cancelled ? 'Request cancelled. Prepare a new preview before submitting.' : 'The request could not be completed.'));
        if (submitting && !this.uncertain()) this.releasePreview();
        this.focus('[data-write-error]', key);
      }
    } finally { this.operation = null; this.busy.set(false); this.submitting.set(false); this.cancelling.set(false); }
  }
  async cancel(): Promise<void> {
    if (!this.operation || this.cancelling()) return;
    this.operation.cancelled = true; this.cancelling.set(true);
    try { const acknowledged = await ipc.cancel_git_operation({ operationId: this.operation.id }); if (!acknowledged && !this.destroyed) this.error.set('Stopping the wait is not yet acknowledged. Wait for the provider result.'); }
    catch { if (!this.destroyed) { this.cancelling.set(false); this.error.set('Could not confirm that waiting stopped. The request is still pending.'); } }
  }
  inspectProvider(): void {
    const preview = this.prepared();
    if (preview) void this.git.openExternalUrl(`https://github.com/${preview.plan.repository}/pull${this.intent().number ? '/' + this.intent().number : 's'}`);
  }
  private focus(selector: string, key: string): void { setTimeout(() => { if (!this.destroyed && this.context() === key) this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(); }); }
  ngOnDestroy(): void { this.destroyed = true; this.retireReviewerRead(); this.releasePreview(); if (this.operation) { this.operation.cancelled = true; void ipc.cancel_git_operation({ operationId: this.operation.id }).catch(() => undefined); } }
}
