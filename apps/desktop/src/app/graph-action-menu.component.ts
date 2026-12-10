import { ipc, type CommitNoteReview, type HistoryDropPreview } from '@git-khronos/contracts';
import { ChangeDetectionStrategy, Component, afterNextRender, DestroyRef, ElementRef, effect, inject, input, linkedSignal, output, signal, untracked, viewChild } from '@angular/core';
import type { GraphActionMenuContext, GraphActionMenuView } from './app.component';
import { IconComponent } from './icon.component';
import { TextValueDirective } from './text-value.directive';

/** Optional presentation only. Root owns requests, focus, positioning and Git writes. */
@Component({
  selector: 'gk-graph-action-menu',
  imports: [IconComponent, TextValueDirective],
  templateUrl: './graph-action-menu.component.html',
  styleUrl: './graph-action-menu.component.scss',
  host: { '[class.commit-actions]': "context().kind === 'commit'" },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GraphActionMenuComponent {
  readonly context = input.required<GraphActionMenuContext>();
  readonly presenter = input.required<GraphActionMenuView>();
  readonly ready = output<void>();

  private readonly lifetime = inject(DestroyRef);
  readonly version = linkedSignal<GraphActionMenuContext, { state: 'idle' | 'loading' | 'missing' } | { state: 'ready' | 'error'; text: string }>({
    source: this.context, computation: () => ({ state: 'idle' }),
  });
  async describe(): Promise<void> {
    const menu = this.context();
    const git = this.presenter().git;
    if (!menu.repositoryId || menu.repositoryId !== git.activeRepositoryId() || menu.kind !== 'commit' || menu.oids.length !== 1 || git.browserPreview() || this.version().state === 'loading') return;
    const visit = git.activeRepositoryReadScope();
    const current = () => !this.lifetime.destroyed && this.context() === menu && git.activeRepositoryReadScope() === visit;
    this.version.set({ state: 'loading' });
    try {
      const text = await ipc.describe_commit({ repoId: menu.repositoryId, oid: menu.oid });
      if (current()) this.version.set(text === null ? { state: 'missing' } : { state: 'ready', text });
    } catch (error) {
      if (current()) this.version.set({ state: 'error', text: git.formatError(error) });
    }
  }

  private readonly dropDialog = viewChild<ElementRef<HTMLDialogElement>>('dropDialog');
  private readonly dropAction = viewChild<ElementRef<HTMLButtonElement>>('dropAction');
  private readonly dropClose = viewChild<ElementRef<HTMLButtonElement>>('dropClose');
  readonly dropPreview = linkedSignal((): { state: 'idle' | 'loading' } | { state: 'ready'; report: HistoryDropPreview } | { state: 'error'; text: string } => {
    this.context(); this.presenter().git.activeCheckoutScope();
    return { state: 'idle' };
  });

  async previewDrop(): Promise<void> {
    const menu = this.context(), git = this.presenter().git, tip = git.repository()?.headOid;
    const dialog = this.dropDialog()?.nativeElement;
    if (!dialog || !tip || !menu.repositoryId || menu.repositoryId !== git.activeRepositoryId() || menu.kind !== 'commit'
      || (menu.repositoryVisit && menu.repositoryVisit !== git.activeRepositoryReadScope()) || menu.oids.length !== 1
      || git.browserPreview() || (dialog.open ? this.dropPreview().state !== 'error' : this.dropPreview().state !== 'idle')) return;
    if (!dialog.open) {
      // Pointer activation need not focus buttons in every WebView. Give the
      // native dialog a stable focus-return target before it enters the top layer.
      this.dropAction()?.nativeElement.focus({ preventScroll: true });
      dialog.showModal();
    } else {
      this.dropClose()?.nativeElement.focus({ preventScroll: true });
    }
    const pending = { state: 'loading' as const };
    this.dropPreview.set(pending);
    const current = () => !this.lifetime.destroyed && dialog.open && this.dropPreview() === pending;
    try {
      const report = await ipc.preview_history_drop({ repoId: menu.repositoryId, tip, oid: menu.oid });
      if (current()) this.dropPreview.set({ state: 'ready', report });
    } catch (error) {
      if (current()) this.dropPreview.set({ state: 'error', text: git.formatError(error) });
    }
  }

  dismissDrop(): void {
    this.dropPreview.set({ state: 'idle' });
    this.dropDialog()?.nativeElement.close();
  }

  readonly noteReview = signal<CommitNoteReview | null>(null);
  readonly noteDraft = signal('');
  readonly noteStatus = signal('');
  readonly noteError = signal('');
  readonly removingNote = signal(false);
  readonly savingNote = signal(false);
  private readonly noteDialog = viewChild<ElementRef<HTMLDialogElement>>('noteDialog');
  private noteOwner: { menu: GraphActionMenuContext; visit: string } | null = null;
  private ownsNote(owner: NonNullable<typeof this.noteOwner>): boolean {
    return !this.lifetime.destroyed && this.noteOwner === owner && this.context() === owner.menu
      && this.presenter().git.activeRepositoryReadScope() === owner.visit;
  }
  async openNote(): Promise<void> {
    const menu = this.context(), git = this.presenter().git, dialog = this.noteDialog()?.nativeElement;
    if (!dialog || !menu.repositoryId || menu.repositoryId !== git.activeRepositoryId() || menu.kind !== 'commit'
      || menu.oids.length !== 1 || git.browserPreview() || this.savingNote()) return;
    const owner = { menu, visit: git.activeRepositoryReadScope() };
    this.noteOwner = owner;
    this.noteReview.set(null); this.noteDraft.set(''); this.noteStatus.set('Reading local note…'); this.noteError.set(''); this.removingNote.set(false);
    if (!dialog.open) dialog.showModal();
    try {
      const review = await ipc.review_commit_note({ repoId: menu.repositoryId, oid: menu.oid });
      if (!this.ownsNote(owner)) return;
      this.noteReview.set(review); this.noteDraft.set(review.text ?? ''); this.noteStatus.set(review.text === null ? 'No local note yet.' : '');
    } catch (error) {
      if (this.ownsNote(owner)) { this.noteError.set(git.formatError(error)); this.noteStatus.set(''); }
    }
  }
  async saveNote(review: CommitNoteReview, remove: boolean): Promise<void> {
    const owner = this.noteOwner, git = this.presenter().git;
    if (!owner || !this.ownsNote(owner) || !owner.menu.repositoryId || review !== this.noteReview()
      || review.oid !== owner.menu.oid || git.busy() || this.savingNote()
      || (remove ? !this.removingNote() || review.text === null : !this.noteDraft().trim())) return;
    const id = owner.menu.repositoryId, text = remove ? null : this.noteDraft();
    this.savingNote.set(true); this.noteStatus.set('Saving note…'); this.noteError.set('');
    let failure = '';
    try {
      const outcome = await git.run('Updating local commit note…', async report => {
        await ipc.save_commit_note({ repoId: id, review, text });
        report(remove ? 'Local note removed' : 'Local note saved');
      }, id, null, false, false, { announceFailure: () => this.ownsNote(owner), captureFailure: detail => { failure = detail; } });
      if (!this.ownsNote(owner)) return;
      this.noteReview.set(null);
      this.noteStatus.set(outcome === 'success' ? remove ? 'Local note removed.' : 'Local note saved.' : '');
      if (outcome !== 'success') this.noteError.set(failure || 'Could not confirm the update. Read the note again before retrying.');
    } finally { if (this.noteOwner === owner) this.savingNote.set(false); }
  }
  closeNote(): void {
    this.noteOwner = null; this.savingNote.set(false); this.noteDialog()?.nativeElement.close();
  }

  constructor() {
    effect(() => {
      const menu = this.context(), visit = this.presenter().git.activeRepositoryReadScope();
      untracked(() => { if (this.noteOwner && (menu !== this.noteOwner.menu || visit !== this.noteOwner.visit)) this.closeNote(); });
    });
    effect(() => {
      // A context/checkout replacement resets the linked read, even when the
      // branch switch retained the same tip. Never keep its old preview open.
      if (this.dropPreview().state === 'idle' && this.dropDialog()?.nativeElement.open) {
        this.dropDialog()?.nativeElement.close();
      }
    });
    afterNextRender(() => this.ready.emit());
  }
}
