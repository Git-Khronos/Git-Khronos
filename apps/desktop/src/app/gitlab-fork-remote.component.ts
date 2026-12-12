import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, output, signal, untracked, viewChild, type OnDestroy } from '@angular/core';
import { prepare_gitlab_fork_remote, execute_gitlab_fork_remote, discard_gitlab_fork_remote } from '@git-khronos/contracts/deferred-hosting';
import { ipc, type GitLabConnection, type GitLabForkInspection, type GitLabForkRemoteAction, type GitLabForkRemoteReview, type HostedCloneTransport, type PreparedGitLabForkRemote } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';

type Pending = { id: string; key: string; mutating: boolean; cancelled: boolean };
type Preview = { repoId: string; key: string; value: PreparedGitLabForkRemote };

@Component({
  selector: 'gk-gitlab-fork-remote',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-label="GitLab fork local remote" (keydown.enter)="$event.stopPropagation()">
      <h4>Attach a local GitLab fork remote</h4>
      <p>Verify the GitLab source and fork again, then inspect the exact fetch and push URLs. This changes local configuration only. It does not fetch or push.</p>
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (receipt(); as applied) {
        <p role="status">Remote <code>{{ applied.remoteName }}</code> {{ applied.matching === 'add' ? 'added' : 'updated' }}.</p>
        <dl><dt>Fetch</dt><dd><code>{{ applied.fetchUrl }}</code></dd><dt>Push</dt><dd><code>{{ applied.pushUrl }}</code></dd></dl>
        @if (refreshFailed()) { <p>Reload the repository view to see the updated remote.</p> }
      } @else if (preview(); as preview) {
        <div #reviewBox tabindex="-1" data-gitlab-remote-review>
          <h5>Review before applying</h5>
          <dl>
            <dt>GitLab account</dt><dd>{{ preview.value.review.account.login }} · {{ preview.value.review.account.origin }}</dd>
            <dt>Source</dt><dd><code>{{ preview.value.review.source.fullPath }}</code> · local remote <code>{{ preview.value.review.sourceRemote }}</code></dd>
            <dt>Verified fork</dt><dd><code>{{ preview.value.review.fork.fullPath }}</code></dd>
            <dt>Local change</dt><dd>{{ preview.value.review.matching === 'add' ? 'Add' : 'Replace the fetch and push URLs of' }} <code>{{ preview.value.review.remoteName }}</code></dd>
            <dt>Fetch URL</dt><dd><code>{{ preview.value.review.fetchUrl }}</code></dd>
            <dt>Push URL</dt><dd><code>{{ preview.value.review.pushUrl }}</code></dd>
          </dl>
          <button type="button" [disabled]="pending() || git.busy()" (click)="release()">Edit attachment</button>
          <button type="button" [disabled]="pending() || git.busy()" (click)="apply()">Apply reviewed remote</button>
        </div>
      } @else if (!pending()?.mutating) {
        <form (submit)="$event.preventDefault(); prepare()">
          <fieldset [disabled]="pending() || git.busy()">
            <label for="gk-gitlab-source-remote">Local source remote
              <select id="gk-gitlab-source-remote" [value]="sourceRemote()" (change)="sourceRemote.set($any($event.target).value)">
                @for (name of names(); track name) { <option [value]="name" [selected]="sourceRemote() === name">{{ name }}</option> }
              </select>
            </label>
            <label for="gk-gitlab-remote-change">Remote change
              <select id="gk-gitlab-remote-change" [value]="action()" (change)="action.set($any($event.target).value)">
                <option value="add">Add a new remote</option><option value="replace">Replace a selected remote's URLs</option>
              </select>
            </label>
            @if (action() === 'add') {
              <label for="gk-gitlab-remote-new">New remote name <input id="gk-gitlab-remote-new" maxlength="128" [value]="newRemote()" (input)="newRemote.set($any($event.target).value)" /></label>
            } @else {
              <label for="gk-gitlab-remote-existing">Remote to change
                <select id="gk-gitlab-remote-existing" [value]="replaceRemote()" (change)="replaceRemote.set($any($event.target).value)">
                  <option value="">Choose a remote explicitly</option>
                  @for (name of names(); track name) { <option [value]="name">{{ name }}</option> }
                </select>
              </label>
            }
            <label for="gk-gitlab-fetch-transport">Fetch transport
              <select id="gk-gitlab-fetch-transport" [value]="fetchTransport()" (change)="fetchTransport.set($any($event.target).value)">
                @for (transport of transports(); track transport) { <option [value]="transport">{{ transport === 'https' ? 'HTTPS' : 'SSH' }}</option> }
              </select>
            </label>
            <label for="gk-gitlab-push-transport">Push transport
              <select id="gk-gitlab-push-transport" [value]="pushTransport()" (change)="pushTransport.set($any($event.target).value)">
                @for (transport of transports(); track transport) { <option [value]="transport">{{ transport === 'https' ? 'HTTPS' : 'SSH' }}</option> }
              </select>
            </label>
            <button type="submit" [disabled]="!valid()">Prepare remote review</button>
          </fieldset>
        </form>
      }
      @if (pending(); as operation) {
        <p role="status">{{ operation.mutating ? 'Applying reviewed remote…' : 'Verifying ownership and remote options…' }}</p>
        <button type="button" [disabled]="operation.cancelled" (click)="cancel()">Cancel remote operation</button>
      }
      <button type="button" [disabled]="pending()" (click)="back.emit()">Close remote attachment</button>
    </section>
  `,
  styles: [`
    section { border: 1px solid var(--inspector-divider); border-radius: 5px; padding: 12px; margin-block: 12px; }
    fieldset { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; border: 0; padding: 0; }
    label { display: grid; gap: 4px; min-width: 12em; }
    button, select, input { color: var(--text); background: var(--inspector-row); border: 1px solid var(--inspector-divider); min-height: 34px; padding: 5px 8px; }
    button { margin: 4px; } button:disabled { opacity: .5; }
    dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 5px 12px; }
    dd { margin: 0; overflow-wrap: anywhere; } [role=alert] { color: var(--danger); }
  `],
})
export class GitLabForkRemoteComponent implements OnDestroy {
  readonly connection = input.required<GitLabConnection>();
  readonly inspection = input.required<GitLabForkInspection>();
  readonly back = output<void>();
  readonly git = inject(GitKhronosService);
  protected readonly pending = signal<Pending | null>(null);
  protected readonly preview = signal<Preview | null>(null);
  protected readonly receipt = signal<GitLabForkRemoteReview | null>(null);
  protected readonly error = signal('');
  protected readonly refreshFailed = signal(false);
  protected readonly sourceRemote = signal('');
  protected readonly action = signal<GitLabForkRemoteAction>('add');
  protected readonly newRemote = signal('fork');
  protected readonly replaceRemote = signal('');
  protected readonly fetchTransport = signal<HostedCloneTransport>('https');
  protected readonly pushTransport = signal<HostedCloneTransport>('https');
  protected readonly names = computed(() => (this.git.repository()?.remotes ?? []).map(remote => remote.name));
  protected readonly transports = computed<HostedCloneTransport[]>(() => [
    ...(this.inspection().cloneHttps ? ['https' as const] : []),
    ...(this.inspection().cloneSsh ? ['ssh' as const] : []),
  ]);
  private readonly binding = computed(() => JSON.stringify([this.git.activeCheckoutScope(), this.connection(), this.inspection()]));
  private readonly target = computed(() => this.action() === 'add' ? this.newRemote().trim() : this.replaceRemote());
  protected readonly valid = computed(() => !this.git.browserPreview() && this.names().includes(this.sourceRemote())
    && !!this.target() && (this.names().includes(this.target()) === (this.action() === 'replace'))
    && this.transports().includes(this.fetchTransport()) && this.transports().includes(this.pushTransport()));
  private readonly contextId = crypto.randomUUID();
  private destroyed = false;
  private readonly reviewBox = viewChild<ElementRef<HTMLElement>>('reviewBox');

  constructor() {
    effect(() => {
      const key = this.binding(), names = this.names(), transports = this.transports();
      untracked(() => {
        if (this.preview()?.key !== key) this.release();
        if (this.pending() && this.pending()?.key !== key) this.cancel();
        if (!names.includes(this.sourceRemote())) this.sourceRemote.set(names.includes('origin') ? 'origin' : names[0] ?? '');
        if (!transports.includes(this.fetchTransport()) && transports[0]) this.fetchTransport.set(transports[0]);
        if (!transports.includes(this.pushTransport()) && transports[0]) this.pushTransport.set(transports[0]);
      });
    });
    effect(() => { if (this.preview()) this.reviewBox()?.nativeElement.focus(); });
  }

  private live(operation: Pending): boolean {
    return !this.destroyed && this.pending()?.id === operation.id && this.binding() === operation.key;
  }

  private start(mutating: boolean): Pending {
    const operation = { id: crypto.randomUUID(), key: this.binding(), mutating, cancelled: false };
    this.pending.set(operation);
    this.error.set('');
    return operation;
  }

  private message(reason: unknown): string {
    return reason && typeof reason === 'object' && 'message' in reason && typeof reason.message === 'string'
      ? reason.message : 'The reviewed remote operation did not complete.';
  }

  private discard(preview: Preview): void {
    void discard_gitlab_fork_remote({ repoId: preview.repoId, contextId: this.contextId, token: preview.value.token }).catch(() => undefined);
  }

  protected release(): void {
    const preview = this.preview();
    this.preview.set(null);
    if (preview) this.discard(preview);
  }

  protected async prepare(): Promise<void> {
    const repoId = this.git.activeRepositoryId();
    if (!repoId || !this.valid() || this.pending() || this.git.busy() || this.preview()) return;
    const operation = this.start(false), fork = this.inspection();
    try {
      const value = await prepare_gitlab_fork_remote({
        repoId, contextId: this.contextId, connectionId: this.connection().connectionId, operationId: operation.id,
        request: { selection: { sourceProjectId: fork.source.id, sourceFullPath: fork.source.fullPath,
          forkProjectId: fork.project.id, forkFullPath: fork.project.fullPath },
          sourceRemote: this.sourceRemote(), remoteName: this.target(), matching: this.action(),
          fetchTransport: this.fetchTransport(), pushTransport: this.pushTransport() },
      });
      const result = { repoId, key: operation.key, value };
      if (!this.live(operation) || this.pending()?.cancelled) this.discard(result);
      else this.preview.set(result);
    } catch (reason) {
      if (this.live(operation) && !this.pending()?.cancelled) this.error.set(this.message(reason));
    } finally {
      if (this.pending()?.id === operation.id) this.pending.set(null);
    }
  }

  protected async apply(): Promise<void> {
    const preview = this.preview();
    if (!preview || preview.key !== this.binding() || this.pending() || this.git.busy()) return;
    this.preview.set(null);
    const operation = this.start(true);
    try {
      const delivered: { value?: GitLabForkRemoteReview } = {};
      await this.git.run('Applying reviewed GitLab fork remote…', async report => {
        if (!this.live(operation) || this.pending()?.cancelled) {
          throw { kind: 'operationCancelled', message: 'The attachment review retired before dispatch.', hint: null };
        }
        delivered.value = await execute_gitlab_fork_remote({
          repoId: preview.repoId, contextId: this.contextId, token: preview.value.token, operationId: operation.id,
        });
        report(`Local remote ${delivered.value.remoteName} ${delivered.value.matching === 'add' ? 'added' : 'updated'}`);
      }, preview.repoId, operation.id, false);
      if (delivered.value) {
        if (this.live(operation)) this.receipt.set(delivered.value);
        const refreshed = await this.git.refreshRepositoryInBackground(preview.repoId);
        if (this.live(operation)) this.refreshFailed.set(!refreshed);
      } else if (this.live(operation)) {
        this.error.set(this.git.error() ?? 'The attachment did not complete. Inspect the local remotes before preparing another review.');
      }
    } finally {
      if (this.pending()?.id === operation.id) this.pending.set(null);
    }
  }

  protected cancel(): void {
    const operation = this.pending();
    if (!operation || operation.cancelled) return;
    this.pending.set({ ...operation, cancelled: true });
    void ipc.cancel_git_operation({ operationId: operation.id }).catch(() => undefined);
  }

  executing(): boolean { return this.pending()?.mutating === true; }
  ngOnDestroy(): void { this.destroyed = true; this.release(); this.cancel(); }
}
