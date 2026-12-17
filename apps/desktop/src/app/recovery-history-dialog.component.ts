import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import type { OperationRecovery, ReflogEntry } from '@git-khronos/contracts';
import { matchesCommandQuery } from './command-query';
import type { RecoveryHistoryView } from './app.component';
import { IconComponent } from './icon.component';
import { TextValueDirective } from './text-value.directive';

// Keep drafts, filtering and form actions scoped to this dialog. The workspace
// starts repository reads alongside the import and coordinates nested overlays.
@Component({
  selector: 'gk-recovery-history-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, TextValueDirective],
  template: `
    @let host = view();
    <div class="recovery-backdrop" [inert]="!!host.savedDiscards() || host.savedDiscardConfirmation()" (click)="host.closeRecoveryHistory()">
      <section class="recovery-dialog" role="dialog" aria-modal="true" aria-label="Recovery history" (click)="$event.stopPropagation()" (keydown)="handleRecoveryHistoryKeydown($event)">
        <header>
          <span class="recovery-mark"><gk-icon name="history" [size]="20" /></span>
          <div><small>LOCAL REPOSITORY</small><h2>Recovery History</h2><p>Find saved changes and commits recorded before a reference moved.</p></div>
          <button type="button" aria-label="Close recovery history" title="Close recovery history" (click)="host.closeRecoveryHistory()"><gk-icon name="x" [size]="14" /></button>
        </header>
        <div class="recovery-toolbar">
          <label><gk-icon name="search" [size]="14" /><input #recoverySearch type="search" aria-label="Search recovery history" placeholder="Search action, author, SHA, or reflog selector" [gkTextValue]="recoveryQuery()" (gkTextValueChange)="recoveryQuery.set($event)" /></label>
          <button type="button" title="Refresh recovery history" aria-label="Refresh recovery history" [disabled]="host.git.reflogBusy() || host.git.busy() || host.recoveryCaptureBusy()" (click)="host.refreshRecoveryHistory()"><gk-icon name="refresh" [size]="13" /></button>
        </div>
        <div class="recovery-guidance"><gk-icon name="branch" [size]="15" /><span><strong>Preserve a commit safely.</strong> Creating a recovery branch keeps the selected commit reachable without moving your current branch or changing working files.</span></div>
        <div class="recovery-list" aria-live="polite">
          <section class="operation-captures" aria-label="Discarded changes">
            <h3>Discarded changes</h3>
            <p>Recover working changes or untracked files saved before discarding.</p>
            <div class="capture-actions"><button type="button" [disabled]="host.git.busy() || host.recoveryCaptureBusy()" (click)="host.openSavedDiscardsFromHistory($event)">Open discarded-change recovery…</button></div>
            @if (host.savedDiscardsLoading()) { <p role="status">Reading discarded-change captures…</p> }
          </section>
          <section class="operation-captures" aria-label="Saved operation captures">
            <h3>Saved operation captures</h3>
            <p>Restore saved history and any captured changes on a new branch. Captures stay protected until you remove them. Reset captures exclude untracked, ignored and submodule files; deleted stashes keep everything the stash saved.</p>
            @if (host.recoveryCaptureBusy()) { <p role="status">Reading saved captures...</p> }
            @if (host.git.error() || host.recoveryReadError(); as error) { <p class="recovery-error" role="alert" tabindex="-1">{{ error }}</p> }
            @for (record of filteredOperationRecoveries(); track record.id) {
              <article class="operation-capture" [attr.data-capture-id]="record.id">
                <strong>{{ record.label }}</strong>
                <small><code>{{ host.shortOid(record.headOid) }}</code> · {{ record.snapshotOid ? 'History and tracked contents' : 'History only; no tracked changes' }} · {{ record.restored ? 'Previously restored' : 'Saved' }}</small>
                <div class="capture-actions">
                  <button type="button" data-capture-action="restore" [disabled]="host.git.busy() || host.recoveryCaptureBusy()" (click)="beginRecoveryCaptureAction(record, 'restore')">Restore on new branch...</button>
                  <button type="button" data-capture-action="remove" [disabled]="host.git.busy() || host.recoveryCaptureBusy()" (click)="beginRecoveryCaptureAction(record, 'remove')">Remove capture...</button>
                </div>
                @if (recoveryCaptureAction(); as action) {
                  @if (action.record.id === record.id) {
                    <form novalidate class="recovery-capture-form" (submit)="$event.preventDefault(); confirmRecoveryCaptureAction()">
                      @if (action.kind === 'restore') {
                        <label>Recovery branch name<input name="recoveryCaptureBranch" autocomplete="off" [disabled]="host.git.busy()" [gkTextValue]="recoveryCaptureBranch()" (gkTextValueChange)="recoveryCaptureBranch.set($event)" /></label>
                        <p>This switches to the new branch and restores the saved index and working contents. Your current repository must be clean.</p>
                        @if (host.git.repository()?.status?.entryCount) { <p>Save current changes before restoring this capture.</p> }
                      } @else {
                        <p>Permanently remove this capture and its protected references? Current branches and files remain unchanged, but unsaved captured contents may become unrecoverable.</p>
                      }
                      <div class="capture-actions">
                        <button type="button" data-capture-cancel [disabled]="host.git.busy()" (click)="cancelRecoveryCaptureAction()">Cancel</button>
                        <button type="submit" [disabled]="host.git.busy() || host.recoveryCaptureBusy() || (action.kind === 'restore' && (!recoveryCaptureBranch().trim() || !!host.git.repository()?.status?.entryCount))">{{ action.kind === 'restore' ? 'Restore and switch' : 'Permanently remove capture' }}</button>
                      </div>
                    </form>
                  }
                }
              </article>
            } @empty {
              @if (host.operationRecoveries() && !host.recoveryCaptureBusy()) { <p>{{ recoveryQuery().trim() ? 'No matching saved captures.' : 'No saved operation captures. Reset, branch deletion and stash deletion create one before changing references.' }}</p> }
            }
          </section>
          @if (host.git.reflogBusy() && !host.git.reflog()) {
            <div class="recovery-empty"><gk-icon name="refresh" [size]="24" /><strong>Reading local history…</strong></div>
          } @else {
            @for (entry of filteredRecoveryEntries(); track entry.selector + entry.oid) {
              <article class="recovery-entry" [class.branching]="recoveryBranchEntry()?.selector === entry.selector && recoveryBranchEntry()?.oid === entry.oid">
                <span class="recovery-node"><gk-icon name="git-commit" [size]="13" /></span>
                <div class="recovery-copy"><strong>{{ entry.subject }}</strong><small>{{ entry.authorName }} · {{ entry.selector }}</small></div>
                <code title="{{ entry.oid }}">{{ host.shortOid(entry.oid) }}</code>
                <div class="recovery-actions">
                  @if (host.recoveryEntryInGraph(entry)) { <button type="button" (click)="host.viewRecoveryEntry(entry)">View in graph</button> }
                  <button type="button" title="Copy full commit SHA" (click)="host.copyRecoveryOid(entry)"><gk-icon name="copy" [size]="12" />Copy SHA</button>
                  <button class="primary" type="button" [disabled]="host.git.busy()" (click)="beginRecoveryBranch(entry)"><gk-icon name="branch" [size]="12" />Create branch</button>
                </div>
                @if (recoveryBranchEntry()?.selector === entry.selector && recoveryBranchEntry()?.oid === entry.oid) {
                  <form novalidate class="recovery-branch-form" (submit)="$event.preventDefault(); createRecoveryBranch()">
                    <label>New branch name<input name="recoveryBranchName" autocomplete="off" [disabled]="host.git.busy()" [attr.aria-invalid]="recoveryBranchError() ? 'true' : null" [attr.aria-describedby]="recoveryBranchError() ? 'recovery-branch-error' : null" [gkTextValue]="recoveryBranchName()" (gkTextValueChange)="recoveryBranchName.set($event); recoveryBranchError.set(null)" /></label>
                    <button type="button" [disabled]="host.git.busy()" (click)="cancelRecoveryBranch()">Cancel</button>
                    <button class="primary" type="submit" [disabled]="!recoveryBranchName().trim() || host.git.busy()">Create at {{ host.shortOid(entry.oid) }}</button>
                    @if (recoveryBranchError()) { <p id="recovery-branch-error" class="recovery-branch-error" role="alert">{{ recoveryBranchError() }}</p> }
                  </form>
                }
              </article>
            } @empty {
              <div class="recovery-empty"><gk-icon name="history" [size]="25" /><strong>{{ recoveryQuery().trim() ? 'No matching recovery entries' : 'No recovery history found' }}</strong><small>{{ recoveryQuery().trim() ? 'Try another action, author, SHA, or selector.' : 'Git has not recorded any local reference movements yet.' }}</small></div>
            }
          }
        </div>
        <footer><span>{{ filteredRecoveryEntries().length }} shown @if (host.git.reflog()?.truncated) { · newest 250 entries }</span><button type="button" (click)="host.closeRecoveryHistory()">Close</button></footer>
      </section>
    </div>
  `,
  styleUrl: './recovery-history-dialog.component.scss',
})
export class RecoveryHistoryDialogComponent {
  readonly view = input.required<RecoveryHistoryView>();
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('recoverySearch');

  constructor() {
    afterNextRender(() => this.search()?.nativeElement.focus());
  }

  private readonly injector = inject(Injector);
  protected readonly recoveryQuery = signal('');
  protected readonly recoveryBranchEntry = signal<ReflogEntry | null>(null);
  protected readonly recoveryBranchName = signal('');
  protected readonly recoveryBranchError = signal<string | null>(null);
  protected readonly recoveryCaptureAction = signal<{ record: OperationRecovery; kind: 'restore' | 'remove' } | null>(null);
  protected readonly recoveryCaptureBranch = signal('');
  protected readonly filteredOperationRecoveries = computed(() => {
    const query = this.recoveryQuery().trim().toLowerCase();
    return (this.view().operationRecoveries() ?? []).filter((entry) =>
      !query || `${entry.label} ${entry.headOid} ${entry.id}`.toLowerCase().includes(query));
  });

  protected readonly filteredRecoveryEntries = computed(() => {
    const entries = this.view().git.reflog()?.entries ?? [];
    const query = this.recoveryQuery();
    if (!query.trim()) return entries;
    return entries.filter((entry) => matchesCommandQuery(
      query,
      entry.selector,
      entry.subject,
      entry.authorName,
      entry.authorEmail,
      entry.oid,
    ));
  });

  protected beginRecoveryCaptureAction(record: OperationRecovery, kind: 'restore' | 'remove'): void {
    const host = this.view();
    const owner = host.recoveryHistoryOwner();
    if (!owner || !host.isCurrentRecoveryHistory(owner)) return;
    const action = { record, kind };
    this.recoveryCaptureAction.set(action);
    this.recoveryCaptureBranch.set(`recovery/${host.shortOid(record.headOid)}`);
    afterNextRender(() => {
      if (!host.isCurrentRecoveryHistory(owner) || this.recoveryCaptureAction() !== action) return;
      const form = document.querySelector<HTMLElement>('.recovery-capture-form');
      form?.querySelector<HTMLElement>(kind === 'restore' ? 'input' : '[data-capture-cancel]')?.focus();
    }, { injector: this.injector });
  }

  protected cancelRecoveryCaptureAction(): void {
    const host = this.view();
    const owner = host.recoveryHistoryOwner();
    const action = this.recoveryCaptureAction();
    this.recoveryCaptureAction.set(null);
    afterNextRender(() => {
      if (!owner || !action || !host.isCurrentRecoveryHistory(owner) || this.recoveryCaptureAction()) return;
      const captures = [...document.querySelectorAll<HTMLElement>('.operation-capture')];
      const capture = captures.find((element) => element.dataset['captureId'] === action.record.id);
      if (host.canRestoreFocusFrom(capture ?? null)) {
        capture?.querySelector<HTMLElement>(`[data-capture-action="${action.kind}"]`)?.focus();
      }
    }, { injector: this.injector });
  }

  protected async confirmRecoveryCaptureAction(): Promise<void> {
    const host = this.view();
    const action = this.recoveryCaptureAction();
    const owner = host.recoveryHistoryOwner();
    if (!action || !owner || host.git.busy() || host.recoveryCaptureBusy()) return;
    if (!host.reviewRecoveryRepository(owner)) {
      host.focusRecoveryError(null, owner);
      return;
    }
    const { repositoryId } = owner;
    if (action.kind === 'restore') {
      const branch = this.recoveryCaptureBranch().trim();
      if (!branch) return;
      await host.git.restoreOperationRecovery(action.record.id, branch, repositoryId);
    } else {
      await host.git.forgetOperationRecovery(action.record.id, repositoryId);
    }
    if (!host.isCurrentRecoveryHistory(owner) || this.recoveryCaptureAction() !== action) return;
    if (host.git.error()) {
      host.focusRecoveryError(null, owner);
      return;
    }
    this.recoveryCaptureAction.set(null);
    await host.refreshRecoveryHistory();
    if (!host.isCurrentRecoveryHistory(owner)) return;
    afterNextRender(() => {
      if (host.isCurrentRecoveryHistory(owner)) {
        document.querySelector<HTMLElement>('[aria-label="Refresh recovery history"]')?.focus();
      }
    }, { injector: this.injector });
  }

  protected handleRecoveryHistoryKeydown(event: KeyboardEvent): void {
    const host = this.view();
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.recovery-capture-form')) {
        if (!host.git.busy()) this.cancelRecoveryCaptureAction();
      } else if (target?.closest('.recovery-branch-form')) {
        if (!host.git.busy()) this.cancelRecoveryBranch();
      } else {
        host.closeRecoveryHistory();
      }
      return;
    }
    host.cycleDialogFocus(document.querySelector<HTMLElement>('.recovery-dialog') ?? undefined, event);
  }

  protected beginRecoveryBranch(entry: ReflogEntry): void {
    const host = this.view();
    const owner = host.recoveryHistoryOwner();
    if (host.git.busy() || !owner || !host.isCurrentRecoveryHistory(owner)) return;
    this.recoveryBranchEntry.set(entry);
    this.recoveryBranchName.set(`recovery/${host.shortOid(entry.oid)}`);
    this.recoveryBranchError.set(null);
    afterNextRender(() => {
      if (!host.isCurrentRecoveryHistory(owner) || this.recoveryBranchEntry() !== entry) return;
      const input = document.querySelector<HTMLInputElement>('.recovery-branch-form input');
      input?.focus();
      input?.select();
    }, { injector: this.injector });
  }

  protected cancelRecoveryBranch(): void {
    const host = this.view();
    const owner = host.recoveryHistoryOwner();
    const form = document.querySelector<HTMLElement>('.recovery-branch-form');
    const opener = form?.closest('.recovery-entry')?.querySelector<HTMLButtonElement>('.recovery-actions .primary');
    this.recoveryBranchEntry.set(null);
    this.recoveryBranchName.set('');
    this.recoveryBranchError.set(null);
    afterNextRender(() => {
      if (owner && host.isCurrentRecoveryHistory(owner) && !this.recoveryBranchEntry()
        && host.canRestoreFocusFrom(form) && opener?.isConnected && !opener.disabled) {
        opener.focus();
      }
    }, { injector: this.injector });
  }

  protected async createRecoveryBranch(): Promise<void> {
    const host = this.view();
    const entry = this.recoveryBranchEntry();
    const name = this.recoveryBranchName().trim();
    const owner = host.recoveryHistoryOwner();
    if (!entry || !name || !owner || host.git.busy()) return;
    if (!host.reviewRecoveryRepository(owner)) {
      host.focusRecoveryError(null, owner);
      return;
    }
    const { repositoryId } = owner;
    const form = document.querySelector<HTMLElement>('.recovery-branch-form');
    const returnFocus = form?.closest('.recovery-entry')?.querySelector<HTMLButtonElement>('.recovery-actions .primary');
    this.recoveryBranchError.set(null);
    const result = await host.git.createBranchReference(name, entry.oid, repositoryId);
    if (!result || !host.isCurrentRecoveryHistory(owner) || this.recoveryBranchEntry() !== entry) return;
    if (result.status === 'success') {
      this.recoveryBranchEntry.set(null);
      this.recoveryBranchName.set('');
      queueMicrotask(() => requestAnimationFrame(() => {
        if (host.isCurrentRecoveryHistory(owner)
          && !this.recoveryBranchEntry() && host.canRestoreFocusFrom(form)
          && returnFocus?.isConnected && !returnFocus.disabled) {
          returnFocus.focus({ preventScroll: true });
        }
      }));
      const readError = await host.git.loadReflog();
      if (readError && host.isCurrentRecoveryHistory(owner)) host.recoveryReadError.set(readError);
    } else {
      this.recoveryBranchError.set(result.error ?? 'Branch creation was interrupted. Try again.');
      queueMicrotask(() => requestAnimationFrame(() => {
        if (host.isCurrentRecoveryHistory(owner)
          && this.recoveryBranchEntry() === entry && host.canRestoreFocusFrom(form)) {
          form?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
        }
      }));
    }
  }
}
