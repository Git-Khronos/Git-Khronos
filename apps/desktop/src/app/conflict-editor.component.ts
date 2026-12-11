import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, linkedSignal, output, viewChild } from '@angular/core';
import { ipc, type ConflictDetails } from '@git-khronos/contracts';
import { BackgroundOperationWarningsComponent } from './background-operation-warnings.component';
import { keepConflictBlock, scanConflictBlocks, type BlockSide, type ConflictBlock } from './conflict-blocks';
import { GitKhronosService } from './git-khronos.service';
import { IconComponent } from './icon.component';
import { TextValueDirective } from './text-value.directive';

export type ConflictEditorAction =
  | { kind: 'close' | 'reload' | 'external' }
  | { kind: 'copy'; side: 'current' | 'incoming' }
  | { kind: 'edit'; value: string }
  | { kind: 'resolve'; side: 'current' | 'incoming' | 'output' | 'draft' }
  | { kind: 'dismissWarning'; id: string; event: MouseEvent };

@Component({
  selector: 'gk-conflict-editor',
  imports: [BackgroundOperationWarningsComponent, IconComponent, TextValueDirective],
  templateUrl: './conflict-editor.component.html',
  styleUrl: './conflict-editor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConflictEditorComponent {
  readonly details = input.required<ConflictDetails>();
  readonly draft = input.required<string>();
  readonly suspended = input.required<boolean>();
  readonly ownsDetails = input.required<(details: ConflictDetails) => boolean>();
  readonly requested = output<{ conflict: ConflictDetails; action: ConflictEditorAction }>();
  readonly keyPressed = output<{ conflict: ConflictDetails; event: KeyboardEvent }>();
  protected readonly git = inject(GitKhronosService);
  protected readonly copyFeedback = linkedSignal({
    source: () => [this.details(), this.git.activeRepositoryReadScope()],
    computation: (): string => '',
  });
  private draftCopyRequest = 0;
  protected readonly reuseCheck = linkedSignal({
    source: () => [this.details(), this.git.activeRepositoryReadScope(), this.suspended(), this.git.conflictReviewCurrent()],
    computation: (): { pending: boolean; message: string } => ({ pending: false, message: '' }),
  });
  protected readonly reuseCheckDisabled = computed(() => this.reuseCheck().pending
    || this.git.busy() || this.suspended() || !this.git.conflictReviewCurrent());
  private readonly closeButton = viewChild<ElementRef<HTMLButtonElement>>('closeButton');

  private readonly outputField = viewChild<ElementRef<HTMLTextAreaElement>>('outputField');
  protected readonly baseExpanded = linkedSignal({ source: this.details, computation: () => false });
  private readonly blockIndex = linkedSignal({ source: this.details, computation: () => 0 });
  protected readonly scanned = computed(() => scanConflictBlocks(this.draft()));
  protected readonly draftHasMarkers = computed(() => {
    const scan = this.scanned();
    return scan.incomplete || scan.blocks.length > 0;
  });
  protected readonly activeIndex = computed(() => Math.min(this.blockIndex(), this.scanned().blocks.length - 1));
  protected readonly activeBlock = computed(() => this.scanned().blocks[this.activeIndex()]);
  protected readonly blockDisabled = computed(() => this.git.busy() || !this.git.conflictReviewCurrent() || this.suspended());

  protected nextBlock(): void {
    const blocks = this.scanned().blocks;
    if (!blocks.length || this.blockDisabled() || !this.ownsDetails()(this.details())) return;
    const index = (this.activeIndex() + 1) % blocks.length;
    this.blockIndex.set(index);
    const field = this.outputField()?.nativeElement;
    if (!field) return;
    const { start, end } = blocks[index];
    const draft = this.draft();
    // Textarea selection offsets normalize CRLF to LF, unlike the stored draft.
    const normalized = (offset: number) => draft.slice(0, offset).replace(/\r\n/g, '\n').length;
    field.focus();
    field.setSelectionRange(normalized(start), normalized(end));
  }

  protected keepBlock(conflict: ConflictDetails, block: ConflictBlock, side: BlockSide): void {
    if (this.blockDisabled() || !this.ownsDetails()(conflict) || !conflict.editable || conflict.truncated ||
        conflict.submodule || conflict.binary || block !== this.activeBlock()) return;
    const next = keepConflictBlock(this.draft(), block, side);
    this.blockIndex.set(this.activeIndex() % Math.max(1, this.scanned().blocks.length - 1));
    this.act(conflict, { kind: 'edit', value: next });
    this.outputField()?.nativeElement.focus();
  }

  constructor() {
    afterNextRender(() => {
      if (!this.suspended() && this.ownsDetails()(this.details())) this.closeButton()?.nativeElement.focus();
    });
  }

  protected async copyDraft(conflict: ConflictDetails): Promise<void> {
    if (this.suspended() || !this.ownsDetails()(conflict) || !conflict.editable) return;
    const request = ++this.draftCopyRequest;
    const value = this.draft();
    const scope = this.git.activeRepositoryReadScope();
    const current = () => request === this.draftCopyRequest && !this.suspended() && this.ownsDetails()(conflict)
      && scope === this.git.activeRepositoryReadScope();
    this.copyFeedback.set('');
    try {
      await navigator.clipboard.writeText(value);
      if (current()) this.copyFeedback.set('Copied merge draft.');
    } catch {
      if (current()) this.copyFeedback.set('Could not copy the merge draft. Clipboard access is unavailable.');
    }
  }

  protected async checkReuseSettings(conflict: ConflictDetails): Promise<void> {
    const repoId = this.git.activeRepositoryId();
    if (!repoId || this.git.browserPreview() || this.reuseCheckDisabled() || !this.ownsDetails()(conflict)) return;
    const scope = this.git.activeRepositoryReadScope();
    const request = { pending: true, message: '' };
    this.reuseCheck.set(request);
    let message: string;
    try {
      const settings = await ipc.inspect_conflict_reuse_settings({ repoId });
      if (settings.enabled === false) {
        message = 'Resolution reuse is disabled in Git.';
      } else {
        const reuse = settings.enabled === true ? 'Resolution reuse is enabled.'
          : 'Git enables resolution reuse only if this repository already has a rerere cache.';
        message = `${reuse} ${settings.autoUpdate
          ? 'Git can stage a reused resolution automatically.'
          : 'Git does not stage reused resolutions automatically.'} This check does not tell whether Git reused a resolution for this file.`;
      }
    } catch {
      message = 'Could not read the conflict reuse settings. Check the Git configuration and try again.';
    }
    if (this.reuseCheck() === request && scope === this.git.activeRepositoryReadScope() && this.ownsDetails()(conflict)) {
      this.reuseCheck.set({ pending: false, message });
    }
  }

  protected act(conflict: ConflictDetails, action: ConflictEditorAction): void {
    if (!this.suspended() && this.ownsDetails()(conflict)) this.requested.emit({ conflict, action });
  }
}
