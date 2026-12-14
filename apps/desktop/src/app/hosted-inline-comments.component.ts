import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { ipc, type HostedInlineComment, type HostedInlineCommentPage, type PreparedLocalHostedSuggestion } from '@git-khronos/contracts';
import { CancellableOperation } from './cancellable-operation';
import { GitKhronosService } from './git-khronos.service';
import { HostedPagerComponent } from './hosted-pager.component';

type LocalReview = PreparedLocalHostedSuggestion & { repoId: string; comment: HostedInlineComment };

@Component({
  selector: 'gk-hosted-inline-comments',
  imports: [HostedPagerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details #disclosure (toggle)="disclosureChanged()">
      <summary>Inline review comments</summary>
      <p>Load comments on the pull request diff separately from its review decisions.
        Only positions reported for the inspected commit are labeled with a line.</p>
      <button type="button" [disabled]="disabled() || pending()" (click)="load(1)">
        {{ visiblePage() ? 'Reload inline review comments' : 'Load inline review comments' }}
      </button>
      <p #receipt tabindex="-1" role="status">
        @if (progress(); as message) { {{ message }} }
        @else if (visiblePage(); as page) {
          {{ page.comments.length }} comments on page {{ page.page }}. Loaded as {{ page.account }}.
        }
      </p>
      @if (error()) { <p role="alert" tabindex="-1" #localResult>{{ error() }}</p> }
      @if (notice()) { <p role="status" tabindex="-1" #localResult>{{ notice() }}</p> }
      @if (visiblePage(); as page) {
        <gk-hosted-pager label="inline review comments" [page]="page.page" [more]="page.mayHaveMore"
          [disabled]="disabled() || pending()" (pageChange)="load($event, page.accountId)" />
        <ol aria-label="Inline review comments">
          @for (comment of page.comments; track comment.id) {
            <li>
              <p><strong>{{ comment.author || 'Unknown author' }}</strong> · <code>{{ comment.path }}</code>
                @if (comment.suggestion; as suggestion) {
                  · {{ suggestion.startLine === suggestion.endLine
                    ? 'Head line ' + suggestion.endLine
                    : 'Head lines ' + suggestion.startLine + '–' + suggestion.endLine }}
                } @else if (comment.line !== null) {
                  · {{ comment.side === 'LEFT' ? 'Base' : 'Head' }} line {{ comment.line }}
                } @else if (comment.fileComment) {
                  · File comment
                } @else {
                  · No line on the inspected commit
                }
                @if (comment.replyTo) { · Reply to comment #{{ comment.replyTo }} }
              </p>
              @if (comment.suggestion; as suggestion) {
                <p><strong>Suggested replacement</strong> · Preview only</p>
                @if (suggestion.replacement) {
                  <pre aria-label="Suggested replacement"><code>{{ suggestion.replacement }}</code></pre>
                } @else {
                  <p>No replacement text.</p>
                }
                <button type="button" [disabled]="disabled() || pending()"
                  [attr.aria-label]="'Open suggestion #' + comment.id + ' on GitHub'"
                  (click)="openSuggestion(page, comment)">Open suggestion on GitHub</button>
                @if (git.systemInfo()?.hostedSuggestionLocalAvailable && !git.browserPreview()) {
                  @if (localCheckoutMatches()) {
                    <button type="button" [disabled]="disabled() || pending()"
                      [attr.aria-label]="'Review suggestion #' + comment.id + ' locally'"
                      [attr.data-suggestion-review]="comment.id"
                      (click)="prepareLocal(page, comment)">Review local application</button>
                  } @else {
                    <p>To apply locally, check out a branch at this pull request's exact head.</p>
                  }
                }
                @if (localReview(); as reviewed) {
                  @if (reviewed.comment === comment && localCheckoutMatches()) {
                    <section #localReviewRegion tabindex="-1" aria-label="Review local suggestion"
                      (keydown.escape)="$event.stopPropagation(); cancelLocal()">
                      <strong>Review the local file change</strong>
                      <p><code>{{ reviewed.review.path }}</code> · <code>{{ reviewed.review.reference }}</code><br />
                        Base <code>{{ reviewed.review.headOid }}</code></p>
                      <p>Original lines</p>
                      <pre aria-label="Original lines"><code>{{ reviewed.review.original }}</code></pre>
                      <p>Replacement</p>
                      @if (reviewed.review.replacement) {
                        <pre aria-label="Replacement"><code>{{ reviewed.review.replacement }}</code></pre>
                      } @else {
                        <p>Remove the selected lines.</p>
                      }
                      <p>Only this working file will change. Nothing will be staged, committed, pushed or resolved on GitHub.</p>
                      <button type="button" [disabled]="disabled() || pending()" (click)="cancelLocal()">Cancel local review</button>
                      <button type="button" [disabled]="disabled() || pending()" (click)="applyLocal(page, reviewed)">Apply to working file</button>
                    </section>
                  }
                }
              } @else {
                <blockquote>{{ comment.body || 'No comment text supplied.' }}</blockquote>
              }
              @if (comment.bodyTruncated) { <p>Preview shortened. Open the pull request on GitHub for the full text.</p> }
              @if (!comment.replyTo && !git.browserPreview()) {
                <button type="button" [disabled]="disabled() || pending()"
                  [attr.aria-label]="'Reply to comment #' + comment.id"
                  (click)="openReply(page, comment.id)">Reply</button>
              }
            </li>
          }
        </ol>
      }
    </details>
  `,
  styles: [`
    summary { cursor: pointer; padding: 8px 0; }
    p, blockquote, code, summary { font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
    button { min-height: 32px; padding: 7px 10px; color: var(--text); background: var(--inspector-row);
      border: 1px solid var(--inspector-divider); cursor: pointer; }
    button:disabled { opacity: .5; cursor: default; }
    :is(summary,button,p,section):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    blockquote, pre { white-space: pre-wrap; margin: 0 0 12px; overflow-wrap: anywhere; }
    section { margin-block: 8px; padding: 8px; border: 1px solid var(--inspector-divider); }
    [role=alert] { color: var(--danger); }
  `],
})
export class HostedInlineCommentsComponent {
  readonly git = inject(GitKhronosService);
  readonly remote = input.required<string>();
  readonly inspectionStale = output<string>();
  readonly pullNumber = input.required<number>();
  readonly headOid = input.required<string>();
  readonly disabled = input(false);
  readonly reply = output<{ commentId: string; accountId: string }>();
  readonly replyRetired = output<void>();
  private readonly disclosure = viewChild.required<ElementRef<HTMLDetailsElement>>('disclosure');
  private readonly receipt = viewChild<ElementRef<HTMLElement>>('receipt');
  private readonly localReviewRegion = viewChild<ElementRef<HTMLElement>>('localReviewRegion');
  private readonly localResult = viewChild<ElementRef<HTMLElement>>('localResult');
  private readonly currentKey = computed(() => JSON.stringify([
    this.git.activeCheckoutScope(), this.remote(), this.pullNumber(), this.headOid(),
    this.git.repository()?.remotes.find(remote => remote.name === this.remote())?.fetchUrl,
  ]));
  private readonly loaded = signal<{ key: string; page: HostedInlineCommentPage } | null>(null);
  readonly visiblePage = computed(() => {
    const loaded = this.loaded();
    return loaded?.key === this.currentKey() ? loaded.page : null;
  });
  readonly pending = signal(false);
  readonly progress = signal('');
  readonly error = signal('');
  readonly notice = signal('');
  readonly localReview = signal<LocalReview | null>(null);
  readonly localCheckoutMatches = computed(() => {
    const repository = this.git.repository();
    return !!repository?.status.branch && repository.headOid === this.headOid();
  });
  private operation: CancellableOperation | null = null;
  private generation = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.retire());
    effect(() => { this.currentKey(); untracked(() => this.retire()); });
  }

  disclosureChanged(): void {
    if (!this.disclosure().nativeElement.open) {
      this.replyRetired.emit();
      this.retire();
    }
  }

  openReply(page: HostedInlineCommentPage, commentId: string): void {
    if (!this.disabled() && !this.pending() && this.disclosure().nativeElement.open && this.visiblePage() === page) {
      this.discardLocal();
      this.reply.emit({ commentId, accountId: page.accountId });
    }
  }

  openSuggestion(page: HostedInlineCommentPage, comment: HostedInlineComment): void {
    if (!this.disabled() && !this.pending() && this.disclosure().nativeElement.open
      && this.visiblePage() === page && page.comments.includes(comment) && comment.suggestion) {
      void this.git.openExternalUrl(comment.suggestion.url);
    }
  }

  private discardLocal(): LocalReview | null {
    const reviewed = this.localReview();
    this.localReview.set(null);
    if (reviewed) void ipc.discard_local_hosted_suggestion({ repoId: reviewed.repoId, token: reviewed.token }).catch(() => undefined);
    return reviewed;
  }

  cancelLocal(): void {
    const reviewed = this.discardLocal();
    if (reviewed) this.disclosure().nativeElement.querySelector<HTMLElement>(
      `[data-suggestion-review="${CSS.escape(reviewed.comment.id)}"]`,
    )?.focus();
  }

  private ownsPage(page: HostedInlineCommentPage, generation: number): boolean {
    return this.generation === generation && this.visiblePage() === page && this.disclosure().nativeElement.open;
  }

  async prepareLocal(page: HostedInlineCommentPage, comment: HostedInlineComment): Promise<void> {
    const repoId = this.git.activeRepositoryId(), generation = this.generation;
    const suggestion = comment.suggestion, headOid = this.headOid();
    if (!repoId || !suggestion || !this.localCheckoutMatches() || this.disabled() || this.pending()
      || !this.ownsPage(page, generation) || !page.comments.includes(comment)) return;
    this.discardLocal();
    const operation = new CancellableOperation(crypto.randomUUID());
    this.operation = operation;
    this.pending.set(true);
    this.progress.set('Checking the GitHub suggestion and local file…');
    this.error.set('');
    this.notice.set('');
    try {
      const prepared = await ipc.prepare_local_hosted_suggestion({ repoId, remote: this.remote(), operationId: operation.id,
        selection: { number: this.pullNumber(), headOid, accountId: page.accountId, commentId: comment.id },
      });
      const { review, token } = prepared;
      const current = this.ownsPage(page, generation) && this.localCheckoutMatches();
      if (!current || review.path !== comment.path || review.headOid !== headOid
        || review.startLine !== suggestion.startLine || review.endLine !== suggestion.endLine
        || review.replacement !== suggestion.replacement) {
        void ipc.discard_local_hosted_suggestion({ repoId, token }).catch(() => undefined);
        if (current) this.error.set('The suggestion changed. Reload inline comments before reviewing again.');
        return;
      }
      this.localReview.set({ ...prepared, repoId, comment });
      setTimeout(() => {
        if (this.ownsPage(page, generation) && this.localReview()?.token === token) this.localReviewRegion()?.nativeElement.focus();
      });
    } catch (error) {
      if (this.ownsPage(page, generation)) this.error.set(this.git.formatError(error));
    } finally { this.finish(operation); }
  }

  async applyLocal(page: HostedInlineCommentPage, reviewed: LocalReview): Promise<void> {
    const generation = this.generation, repoId = reviewed.repoId;
    if (this.localReview() !== reviewed || this.git.activeRepositoryId() !== repoId
      || !this.localCheckoutMatches() || this.disabled() || this.pending() || !this.ownsPage(page, generation)) return;
    this.localReview.set(null);
    const operation = new CancellableOperation(crypto.randomUUID());
    this.operation = operation;
    this.pending.set(true);
    this.progress.set('Rechecking and applying the reviewed local suggestion…');
    this.error.set('');
    this.notice.set('');
    const current = () => this.ownsPage(page, generation);
    const lifecycle = this.git.repositoryFileActionLifecycle(repoId);
    let refreshWorkingTree = false;
    try {
      await this.git.run('Applying GitHub suggestion to the working file…', async report => {
        const result = await ipc.apply_local_hosted_suggestion({ repoId, token: reviewed.token, operationId: operation.id });
        refreshWorkingTree = result.status !== 'unchanged';
        if (result.status === 'unconfirmed' || result.path !== reviewed.review.path) {
          throw Error('The local save could not be confirmed. Inspect the file before trying again.');
        }
        const message = (result.status === 'saved' ? 'Suggestion saved to the working file only.' : 'The working file was unchanged.')
          + (result.warning ? ` ${result.warning}` : '');
        report(message);
        if (current()) this.notice.set(message);
      }, repoId, operation.id, false, false, {
        announceFailure: current, captureFailure: detail => this.error.set(detail),
      });
    } finally {
      if (refreshWorkingTree) {
        lifecycle.bump();
        lifecycle.clearInspection();
        void this.git.refreshStatusInBackground(repoId, true);
      }
      this.finish(operation);
      setTimeout(() => { if (current() && !this.pending()) this.localResult()?.nativeElement.focus(); });
    }
  }

  private retire(): void {
    this.generation++;
    this.discardLocal();
    const operation = this.operation;
    this.operation = null;
    this.loaded.set(null);
    this.pending.set(false);
    this.progress.set('');
    this.error.set('');
    this.notice.set('');
    if (operation) void operation.cancel();
  }

  private finish(operation: CancellableOperation): void {
    operation.finish();
    if (this.operation === operation) {
      this.operation = null;
      this.pending.set(false);
      this.progress.set('');
    }
  }

  async load(page: number, expectedAccountId: string | null = null): Promise<void> {
    const repoId = this.git.activeRepositoryId(), remote = this.remote(), key = this.currentKey();
    if (!repoId || this.pending() || this.disabled() || !this.disclosure().nativeElement.open) return;
    this.replyRetired.emit();
    this.discardLocal();
    const operation = new CancellableOperation(crypto.randomUUID()), generation = this.generation;
    const current = () => this.generation === generation && this.currentKey() === key && this.disclosure().nativeElement.open;
    this.operation = operation;
    this.pending.set(true);
    this.progress.set('Loading inline review comments…');
    this.error.set('');
    this.notice.set('');
    try {
      const value = await ipc.load_hosted_inline_comments({ repoId, remote, operationId: operation.id,
        query: { pullNumber: this.pullNumber(), headOid: this.headOid(), page, expectedAccountId },
      });
      if (!current()) return;
      this.loaded.set({ key, page: value });
      setTimeout(() => { if (current() && this.visiblePage() === value) this.receipt()?.nativeElement.focus(); });
    } catch (error) {
      if (current()) {
        this.loaded.set(null);
        const message = this.git.formatError(error);
        if (error && typeof error === 'object' && 'kind' in error && error.kind === 'hostingStale') {
          this.inspectionStale.emit(message);
        } else this.error.set(message);
      }
    } finally { this.finish(operation); }
  }
}
