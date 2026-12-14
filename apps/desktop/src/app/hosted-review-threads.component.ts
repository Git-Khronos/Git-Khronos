import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { ipc, type HostedThreadPage, type HostedThreadSummary } from '@git-khronos/contracts';
import { CancellableOperation } from './cancellable-operation';
import { GitKhronosService } from './git-khronos.service';
import { HostedPagerComponent } from './hosted-pager.component';

@Component({
  selector: 'gk-hosted-review-threads',
  imports: [HostedPagerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details #disclosure (toggle)="disclosureChanged()">
      <summary>Review conversations</summary>
      <p>Inspect open, resolved and outdated conversations. You can change their state when your account has permission.</p>
      <button type="button" [disabled]="disabled() || pending()" (click)="load(1)">
        {{ visiblePage() ? 'Reload review conversations' : 'Load review conversations' }}
      </button>
      <p #receipt tabindex="-1" role="status">
        @if (pending()) { Loading review conversations… }
        @else if (visiblePage(); as current) {
          {{ current.value.threads.length }} conversations on page {{ current.cursors.length }}. Loaded as {{ current.value.account }}.
        }
      </p>
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (visiblePage(); as current) {
        <gk-hosted-pager label="review conversations" [page]="current.cursors.length" [more]="current.value.nextCursor !== null"
          [disabled]="disabled() || pending()" (pageChange)="load($event, current)" />
        <ol aria-label="Review conversations">
          @for (thread of current.value.threads; track thread.id) {
            <li>
              <p><strong>{{ thread.resolved ? 'Resolved' : 'Open' }}</strong>
                @if (thread.outdated) { · Outdated }
                · <code>{{ thread.path }}</code>
                @if (thread.line !== null) { · Line {{ thread.line }} }
                @if (thread.author) { · {{ thread.author }} }
              </p>
              @if (thread.url; as url) {
                <button type="button" [disabled]="disabled() || pending()" (click)="git.openExternalUrl(url)"
                  [attr.aria-label]="'Open GitHub conversation in ' + thread.path">Open on GitHub</button>
              }
              @if (thread.canChangeState && !git.browserPreview()) {
                <button type="button" [disabled]="disabled() || pending()" (click)="changeState(thread, current)">
                  {{ thread.resolved ? 'Reopen conversation' : 'Resolve conversation' }}
                </button>
              }
            </li>
          } @empty { <li>No review conversations on this page.</li> }
        </ol>
      }
    </details>
  `,
  styles: [`
    summary { cursor: pointer; padding: 8px 0; }
    p, code, summary { font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
    button { min-height: 32px; padding: 7px 10px; color: var(--text); background: var(--inspector-row);
      border: 1px solid var(--inspector-divider); cursor: pointer; }
    button:disabled { opacity: .5; cursor: default; }
    :is(summary,button,p):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    [role=alert] { color: var(--danger); }
  `],
})
export class HostedReviewThreadsComponent {
  readonly git = inject(GitKhronosService);
  readonly remote = input.required<string>();
  readonly inspectionStale = output<string>();
  readonly pullNumber = input.required<number>();
  readonly headOid = input.required<string>();
  readonly disabled = input(false);
  readonly stateChange = output<{ threadId: string; viewerId: string; resolve: boolean }>();
  readonly stateChangeRetired = output<void>();
  private readonly disclosure = viewChild.required<ElementRef<HTMLDetailsElement>>('disclosure');
  private readonly receipt = viewChild<ElementRef<HTMLElement>>('receipt');
  private readonly currentKey = computed(() => JSON.stringify([
    this.git.activeCheckoutScope(), this.remote(), this.pullNumber(), this.headOid(),
    this.git.repository()?.remotes.find(remote => remote.name === this.remote())?.fetchUrl,
  ]));
  private readonly loaded = signal<ThreadPage | null>(null);
  readonly visiblePage = computed(() => {
    const page = this.loaded();
    return page?.key === this.currentKey() ? page : null;
  });
  readonly pending = signal(false);
  readonly error = signal('');
  private operation: CancellableOperation | null = null;
  private generation = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.retire());
    effect(() => { this.currentKey(); this.retire(); });
  }

  disclosureChanged(): void {
    if (!this.disclosure().nativeElement.open) {
      this.stateChangeRetired.emit();
      this.retire();
    }
  }

  changeState(thread: HostedThreadSummary, page: ThreadPage): void {
    if (this.visiblePage() !== page || !page.value.threads.includes(thread) || !thread.canChangeState
      || this.disabled() || this.pending() || !this.disclosure().nativeElement.open || this.git.browserPreview()) return;
    this.stateChange.emit({ threadId: thread.id, viewerId: page.value.accountId, resolve: !thread.resolved });
  }

  private retire(): void {
    this.generation++;
    const operation = this.operation;
    this.operation = null;
    this.loaded.set(null);
    this.pending.set(false);
    this.error.set('');
    if (operation) void operation.cancel();
  }

  async load(page: number, previous?: ThreadPage): Promise<void> {
    const repoId = this.git.activeRepositoryId(), remote = this.remote(), key = this.currentKey();
    if (!repoId || this.pending() || this.disabled() || !this.disclosure().nativeElement.open
      || (previous && previous !== this.visiblePage())) return;
    let cursors: (string | null)[] = [null];
    if (previous) {
      if (page === previous.cursors.length - 1) {
        cursors = previous.cursors.slice(0, -1);
      } else if (page === previous.cursors.length + 1 && previous.value.nextCursor) {
        cursors = [...previous.cursors, previous.value.nextCursor];
      } else {
        return;
      }
      this.stateChangeRetired.emit();
    }
    const operation = new CancellableOperation(crypto.randomUUID()), generation = this.generation;
    const current = () => this.generation === generation && this.currentKey() === key && this.disclosure().nativeElement.open;
    this.operation = operation;
    this.pending.set(true);
    this.error.set('');
    try {
      const value = await ipc.load_hosted_threads({ repoId, remote, operationId: operation.id,
        query: { pullNumber: this.pullNumber(), headOid: this.headOid(), cursor: cursors.at(-1) ?? null,
          expectedAccountId: previous?.value.accountId ?? null },
      });
      if (!current()) return;
      if (value.nextCursor !== null && cursors.includes(value.nextCursor)) {
        this.loaded.set(null);
        this.error.set('GitHub returned a repeated conversation page. Reload from the first page.');
        return;
      }
      const loaded = { key, cursors, value };
      this.loaded.set(loaded);
      setTimeout(() => { if (current() && this.visiblePage() === loaded) this.receipt()?.nativeElement.focus(); });
    } catch (error) {
      if (current()) {
        this.loaded.set(null);
        const message = this.git.formatError(error);
        if (error && typeof error === 'object' && 'kind' in error && error.kind === 'hostingStale') {
          this.inspectionStale.emit(message);
        } else this.error.set(message);
      }
    } finally {
      operation.finish();
      if (this.operation === operation) {
        this.operation = null;
        this.pending.set(false);
      }
    }
  }
}

interface ThreadPage {
  key: string;
  cursors: readonly (string | null)[];
  value: HostedThreadPage;
}
