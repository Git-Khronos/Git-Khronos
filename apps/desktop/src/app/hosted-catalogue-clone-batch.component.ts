import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, output, signal, untracked, viewChild, type OnDestroy } from '@angular/core';
import { ipc, type GitLabConnection, type HostedAccount, type HostedCloneTransport } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';
import { cloneFolderKey, suggestedCloneFolder, validCloneFolder } from './workspace-clone-recipe';

export type CatalogueBatchAccount =
  | { provider: 'github'; account: HostedAccount }
  | { provider: 'gitlab'; connection: GitLabConnection };
export type CatalogueCloneEntry = { id: string; path: string; transport: HostedCloneTransport };
type Plan = { contextId: string; token: string; destination: string; url: string; provider: CatalogueBatchAccount['provider'] };
type Row = CatalogueCloneEntry & { folder: string; destination?: string; plan?: Plan; detail?: string; status: string };
type Task = { key: string; stopped: boolean; operationId?: string };
type Phase = 'edit' | 'preparing' | 'review' | 'cloning' | 'results';

// GitLab permits eight live native previews per app. Leave capacity for an
// independent active review rather than reserving every slot for a single queue.
const LIMIT = 6;
const sameGitHub = (a: HostedAccount, b: HostedAccount) => a.host === b.host && a.id === b.id && a.login === b.login;

@Component({
  selector: 'gk-hosted-catalogue-clone-batch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rows().length) {
      <section aria-label="Catalogue clone queue" (keydown.enter)="$event.stopPropagation()">
        <h4 #heading tabindex="-1">Catalogue clone queue ({{ rows().length }})</h4>
        <p>{{ accountLabel() }} · {{ git.activeWorkspace().name }}</p>
        @if (phase() === 'edit') {
          <p>Queue up to {{ limit }} repositories from this account.</p>
          <label for="catalogue-clone-parent">Destination directory</label>
          <div class="actions">
            <input id="catalogue-clone-parent" [disabled]="disabled() || picking()" [value]="parent()" (input)="parent.set($any($event.target).value)" />
            <button type="button" [disabled]="disabled() || picking()" (click)="choose()">Choose destination</button>
          </div>
        }
        <ul aria-label="Queued catalogue repositories">
          @for (row of rows(); track row.id) {
            <li>
              <strong>{{ row.path }}</strong>
              @if (phase() === 'edit') {
                <div class="actions">
                  <label [for]="'catalogue-clone-folder-' + $index">Folder for {{ row.path }}
                    <input [id]="'catalogue-clone-folder-' + $index" maxlength="255" [disabled]="disabled()" [value]="row.folder"
                      (input)="edit(row.id, { folder: $any($event.target).value })" />
                  </label>
                  <label [for]="'catalogue-clone-transport-' + $index">Transport for {{ row.path }}
                    <select [id]="'catalogue-clone-transport-' + $index" [disabled]="disabled()" [value]="row.transport"
                      (change)="edit(row.id, { transport: $any($event.target).value })">
                      <option value="https">HTTPS</option><option value="ssh">SSH</option>
                    </select>
                  </label>
                  <button type="button" [disabled]="disabled()" (click)="remove(row.id)">Remove {{ row.path }}</button>
                </div>
              } @else {
                <code>{{ row.destination ?? destination(row.folder) }}</code>
                @if (phase() === 'review' && row.plan) { <code>{{ row.plan.url }}</code> }
                <span>{{ row.status }}</span>
                @if (row.detail) { <p>{{ row.detail }}</p> }
              }
            </li>
          }
        </ul>
        @if (error()) { <p role="alert">{{ error() }}</p> }
        @if (phase() === 'edit') {
          @if (validation(); as message) { <p role="status">{{ message }}</p> }
          <button type="button" [disabled]="!!validation() || disabled() || picking()" (click)="review()">Review queued clones</button>
          <button type="button" [disabled]="disabled()" (click)="clear()">Clear clone queue</button>
        } @else if (phase() === 'review') {
          <p>Only ready rows will be cloned. All clones use full history and the default branch without initializing submodules. An existing destination is refused.</p>
          <button type="button" [disabled]="disabled() || !readyCount()" (click)="run()">Clone {{ readyCount() }} reviewed repositories</button>
          <button type="button" [disabled]="disabled()" (click)="returnToEdit()">Edit clone queue</button>
        } @else if (phase() === 'results') {
          <p role="status">Clone queue finished. Inspect any failed or cancelled destinations before retrying.</p>
          <button type="button" (click)="clear()">Clear clone results</button>
        } @else {
          <p role="status">{{ phase() === 'preparing' ? 'Preparing clone reviews…' : 'Cloning reviewed repositories…' }}</p>
          <button type="button" [disabled]="stopRequested()" (click)="stop()">{{ phase() === 'preparing' ? 'Cancel queue review' : 'Stop after current clone' }}</button>
        }
      </section>
    }
  `,
  styles: [`
    section { border: 1px solid var(--inspector-divider); border-radius: 5px; padding: 10px; margin-block: 10px; }
    h4, p { margin: 6px 0; } ul { list-style: none; padding: 0; } li { padding: 8px 0; border-top: 1px solid var(--inspector-divider); overflow-wrap: anywhere; }
    code, span { display: block; overflow-wrap: anywhere; } label { display: grid; gap: 4px; min-width: 0; }
    .actions { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; margin-block: 6px; }
    input, select, button { font: inherit; max-width: 100%; box-sizing: border-box; min-height: 34px; color: var(--text); background: var(--inspector-row); border: 1px solid var(--inspector-divider); padding: 6px; }
    button:disabled { opacity: .5; } [role=alert] { color: var(--danger); }
  `],
})
export class HostedCatalogueCloneBatchComponent implements OnDestroy {
  readonly git = inject(GitKhronosService);
  readonly account = input.required<CatalogueBatchAccount>();
  readonly initialParentPath = input('');
  readonly disabled = input(false);
  readonly busyChange = output<boolean>();
  protected readonly phase = signal<Phase>('edit');
  protected readonly limit = LIMIT;
  readonly rows = signal<Row[]>([]);
  protected readonly parent = signal('');
  protected readonly error = signal('');
  protected readonly picking = signal(false);
  protected readonly stopRequested = signal(false);
  protected readonly readyCount = computed(() => this.rows().filter(row => row.status === 'Ready').length);
  protected readonly accountLabel = computed(() => {
    const scope = this.account();
    return scope.provider === 'github' ? `${scope.account.login} · ${scope.account.host}` : `${scope.connection.account.login} · ${scope.connection.account.origin}`;
  });
  protected readonly validation = computed(() => {
    if (!this.parent().trim() || this.parent().trim() !== this.parent()) return 'Choose a destination directory.';
    const folders = this.rows().map(row => row.folder);
    if (!folders.every(validCloneFolder)) return 'Every repository needs a valid single folder name.';
    if (new Set(folders.map(cloneFolderKey)).size !== folders.length) return 'Choose different destination folder names, including case variants.';
    return '';
  });
  private readonly owner = computed(() => {
    const scope = this.account();
    return JSON.stringify([this.git.activeWorkspaceId(), scope.provider, scope.provider === 'github'
      ? [scope.account.host, scope.account.id, scope.account.login]
      : [scope.connection.connectionId, scope.connection.account.origin, scope.connection.account.id, scope.connection.account.login]]);
  });
  private enteredOwner = '';
  private task: Task | null = null;
  private destroyed = false;
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly focusRequested = signal(false);
  private readonly focus = afterRenderEffect(() => {
    if (this.focusRequested() && this.heading()) {
      this.heading()!.nativeElement.focus();
      this.focusRequested.set(false);
    }
  });

  constructor() {
    effect(() => {
      const owner = this.owner();
      untracked(() => {
        if (this.enteredOwner && this.enteredOwner !== owner) this.clear();
        if (!this.enteredOwner) this.parent.set(this.initialParentPath());
        this.enteredOwner = owner;
      });
    });
  }

  contains(id: string): boolean { return this.rows().some(row => row.id === id); }
  canToggle(id: string): boolean {
    return this.phase() === 'edit' && !this.disabled() && !this.picking() && (this.contains(id) || this.rows().length < LIMIT);
  }

  toggle(entry: CatalogueCloneEntry): void {
    if (!this.canToggle(entry.id)) return;
    if (this.contains(entry.id)) { this.remove(entry.id); return; }
    if (!entry.id || !entry.path || this.rows().some(row => row.path === entry.path)) return;
    const used = new Set(this.rows().map(row => cloneFolderKey(row.folder)));
    const suggested = suggestedCloneFolder(entry.path);
    const stem = validCloneFolder(suggested) ? suggested : 'repository';
    let folder = stem;
    for (let i = 2; used.has(cloneFolderKey(folder)); i++) {
      const suffix = '-' + i;
      folder = stem.slice(0, 255 - suffix.length) + suffix;
    }
    this.rows.update(rows => [...rows, { ...entry, folder, status: 'Not started' }]);
  }

  protected remove(id: string): void {
    if (this.phase() === 'edit') this.rows.update(rows => rows.filter(row => row.id !== id));
  }

  protected edit(id: string, change: Partial<Pick<Row, 'folder' | 'transport'>>): void {
    if (!this.disabled() && this.phase() === 'edit') this.patch(id, change);
  }

  protected destination(folder: string): string {
    return this.parent().replace(/[\\/]+$/, '') + '/' + folder;
  }

  protected async choose(): Promise<void> {
    if (this.disabled() || this.picking()) return;
    const key = this.owner();
    this.picking.set(true);
    try {
      const destination = await this.git.chooseDirectory('Choose where to clone the queued repositories');
      if (!this.destroyed && key === this.owner() && destination) this.parent.set(destination);
    } catch { if (!this.destroyed && key === this.owner()) this.error.set('A destination could not be selected.'); }
    finally { this.picking.set(false); }
  }

  private patch(id: string, change: Partial<Row>): void {
    this.rows.update(rows => rows.map(row => row.id === id ? { ...row, ...change } : row));
  }

  private current(task: Task): boolean {
    return !this.destroyed && this.task === task && this.owner() === task.key;
  }

  private discard(plan: Plan): void {
    const request = { contextId: plan.contextId, token: plan.token };
    void (plan.provider === 'github' ? ipc.discard_hosted_clone_plan(request) : ipc.discard_gitlab_clone_plan(request)).catch(() => undefined);
  }

  private readableError(reason: unknown): string {
    return reason && typeof reason === 'object' && 'message' in reason && typeof reason.message === 'string'
      ? reason.message : 'The native clone review could not be prepared.';
  }

  private async prepareRow(row: Row, scope: CatalogueBatchAccount, parentPath: string, operationId: string): Promise<Plan> {
    const contextId = crypto.randomUUID();
    const options = { transport: row.transport, folder: row.folder, parentPath, branch: null, depth: null, recurseSubmodules: false, sparseDirectories: null, deferBlobs: false };
    if (scope.provider === 'github') {
      const { token, plan } = await ipc.prepare_hosted_clone({ contextId, operationId, request: {
        ...options, repositoryId: row.id, fullName: row.path, accountId: scope.account.id,
      } });
      const value = { token, contextId, provider: scope.provider, destination: plan.destination, url: plan.url };
      if (!sameGitHub(plan.account, scope.account) || plan.repository.id !== row.id || plan.repository.fullName !== row.path
        || plan.folder !== row.folder || plan.transport !== row.transport) {
        this.discard(value);
        throw Error('The review did not match the queued GitHub account or repository.');
      }
      return value;
    }
    const { token, plan } = await ipc.prepare_gitlab_clone({ request: { contextId, operationId,
      connectionId: scope.connection.connectionId, request: { ...options, projectId: row.id, fullPath: row.path },
    } });
    const value = { token, contextId, provider: scope.provider, destination: plan.destination, url: plan.url };
    const account = scope.connection.account;
    if (plan.account.origin !== account.origin || plan.account.id !== account.id || plan.account.login !== account.login
      || plan.project.id !== row.id || plan.project.fullPath !== row.path || plan.folder !== row.folder || plan.transport !== row.transport) {
      this.discard(value);
      throw Error('The review did not match the queued GitLab account or project.');
    }
    return value;
  }

  private begin(phase: 'preparing' | 'cloning'): Task {
    const task = { key: this.owner(), stopped: false };
    this.task = task;
    this.phase.set(phase); this.stopRequested.set(false); this.error.set(''); this.busyChange.emit(true);
    return task;
  }

  private finish(task: Task, phase: Phase): void {
    if (!this.current(task)) return;
    this.task = null;
    this.phase.set(phase); this.busyChange.emit(false); this.focusRequested.set(true);
  }

  protected async review(): Promise<void> {
    if (this.phase() !== 'edit' || this.disabled() || this.picking() || this.validation() || !this.rows().length) return;
    const task = this.begin('preparing'), scope = this.account(), parent = this.parent();
    const destinations = new Set<string>();
    for (const row of this.rows()) {
      if (!this.current(task) || task.stopped) break;
      const operationId = crypto.randomUUID();
      task.operationId = operationId;
      try {
        const plan = await this.prepareRow(row, scope, parent, operationId);
        if (!this.current(task) || task.stopped) { this.discard(plan); break; }
        const key = cloneFolderKey(plan.destination.replaceAll('\\', '/').replace(/\/+$/, ''));
        if (destinations.has(key)) {
          this.discard(plan);
          this.patch(row.id, { status: 'Refused', detail: 'The native destination duplicates another reviewed destination.' });
        } else {
          destinations.add(key);
          this.patch(row.id, { plan, destination: plan.destination, status: 'Ready' });
        }
      } catch (reason) {
        if (this.current(task) && !task.stopped) this.patch(row.id, { status: 'Refused', detail: this.readableError(reason) });
      } finally { task.operationId = undefined; }
    }
    if (!this.current(task)) return;
    if (task.stopped) this.returnToEdit();
    else this.finish(task, 'review');
  }

  protected async run(): Promise<void> {
    if (this.phase() !== 'review' || this.disabled() || !this.readyCount()) return;
    const task = this.begin('cloning');
    for (const row of this.rows()) {
      const plan = row.plan;
      if (!plan) continue;
      if (!this.current(task) || task.stopped || this.git.busy()) break;
      this.patch(row.id, { plan: undefined, status: 'Cloning…' });
      const operationId = crypto.randomUUID();
      task.operationId = operationId;
      const current = () => this.current(task);
      try {
        const result = await (plan.provider === 'github'
          ? this.git.cloneHostedRepository(plan.contextId, plan.token, operationId, current, true)
          : this.git.cloneGitLabRepository(plan.contextId, plan.token, operationId, current, true));
        if (!this.current(task)) return;
        this.patch(row.id, { status: result.status === 'opened' ? 'Cloned' : result.status === 'saved' ? 'Cloned and saved'
          : result.status === 'cancelled' ? 'Cancelled' : 'Could not clone',
          detail: result.status === 'saved' ? result.message : result.status === 'opened' ? undefined : result.error ?? undefined });
        if (result.status === 'cancelled') task.stopped = true;
      } catch (reason) {
        if (this.current(task)) this.patch(row.id, { status: 'Could not clone', detail: this.readableError(reason) });
      } finally { task.operationId = undefined; this.discard(plan); }
    }
    if (!this.current(task)) return;
    for (const row of this.rows()) if (row.plan) {
      this.discard(row.plan); this.patch(row.id, { plan: undefined, status: 'Not started' });
    }
    this.finish(task, 'results');
  }

  protected stop(): void {
    if (!this.task) return;
    this.task.stopped = true;
    this.stopRequested.set(true);
    if (this.phase() === 'preparing' && this.task.operationId) {
      void ipc.cancel_git_operation({ operationId: this.task.operationId }).catch(() => undefined);
    }
  }

  protected returnToEdit(): void {
    const task = this.task;
    this.rows.update(rows => rows.map(row => {
      if (row.plan) this.discard(row.plan);
      return { id: row.id, path: row.path, transport: row.transport, folder: row.folder, status: 'Not started' };
    }));
    if (task) this.finish(task, 'edit');
    else { this.phase.set('edit'); this.focusRequested.set(true); }
  }

  clear(): void {
    const task = this.task;
    this.task = null;
    if (task?.operationId) void ipc.cancel_git_operation({ operationId: task.operationId }).catch(() => undefined);
    for (const row of this.rows()) if (row.plan) this.discard(row.plan);
    this.rows.set([]); this.phase.set('edit'); this.stopRequested.set(false); this.error.set('');
    if (task) this.busyChange.emit(false);
  }

  ngOnDestroy(): void { this.destroyed = true; this.clear(); }
}
