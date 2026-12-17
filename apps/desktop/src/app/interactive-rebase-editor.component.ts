import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, Injector, input, linkedSignal, output, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { InteractiveRebaseCommit, InteractiveRebaseStep, InteractiveRebaseTips } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';
import { IconComponent } from './icon.component';
import { GitHelpComponent } from './git-help.component';
import { previewAutosquash } from './rebase-autosquash';

export type RebaseAction = InteractiveRebaseStep['action'];
const shortcutActions: Readonly<Record<string, RebaseAction | undefined>> = {
  p: 'pick', s: 'squash', r: 'reword', e: 'edit', f: 'fixup', d: 'drop',
};
export interface RebaseStepView extends InteractiveRebaseCommit {
  action: RebaseAction;
  message: string;
}
export interface InteractiveRebaseState {
  initialSelection?: string;
  repositoryId: string;
  checkoutScope: string;
  source: string;
  target: string;
  base: string;
  tips: InteractiveRebaseTips;
  original: RebaseStepView[];
  steps: RebaseStepView[];
  selectionOids?: string[];
  root?: boolean;
  ontoOid?: string;
  destinations?: { oid: string; label: string }[];
  remoteReachableOids?: string[];
}

@Component({
  selector: 'gk-interactive-rebase-editor',
  imports: [FormsModule, IconComponent, GitHelpComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './interactive-rebase-editor.component.html',
  styleUrl: './interactive-rebase-editor.component.scss',
})
export class InteractiveRebaseEditorComponent {
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  private readonly git = inject(GitKhronosService);
  readonly review = input.required<InteractiveRebaseState>();
  // A new preparation retires every edit. Rapid moves read this local draft
  // immediately rather than waiting for a round trip through parent inputs.
  protected readonly state = linkedSignal(() => this.review());
  protected readonly selected = linkedSignal(() => this.review().initialSelection ?? this.review().steps[0]?.oid ?? null);
  protected readonly dragged = linkedSignal({ source: this.review, computation: (): string | null => null });
  readonly colorFor = input.required<(name: string, email: string) => string>();
  readonly closed = output<void>();
  readonly execute = output<void>();
  protected readonly autosquashError = linkedSignal({ source: this.review, computation: (): string | null => null });
  protected readonly autosquashNotice = linkedSignal({ source: this.review, computation: (): string | null => null });
  protected readonly reorderNotice = linkedSignal({ source: this.review, computation: (): string | null => null });

  protected readonly ready = computed(() => {
    const state = this.state();
    const first = state.steps.find((step) => step.action !== 'drop');
    return !this.git.busy() && !!state.steps.length
      && state.checkoutScope === this.git.activeRepositoryReadScope()
      && (!state.root || !!first)
      && first?.action !== 'squash' && first?.action !== 'fixup' && first?.action !== 'fixup-reword'
      && state.steps.every((step) => step.action !== 'reword' || !!step.message.trim());
  });

  reviewedPlan(owner: InteractiveRebaseState): { steps: InteractiveRebaseStep[]; ontoOid?: string } | null {
    if (this.review() !== owner || !this.ready()) return null;
    const draft = this.state();
    return {
      ontoOid: draft.ontoOid,
      steps: draft.steps.map(step => ({
        oid: step.oid,
        action: step.action,
        message: step.action === 'reword' ? step.message.trim() : null,
      })),
    };
  }

  protected setRebaseAction(oid: string, action: RebaseAction): void {
    const state = this.state();
    const index = state.steps.findIndex((step) => step.oid === oid);
    if (index < 0 || ((action === 'squash' || action === 'fixup' || action === 'fixup-reword') && !this.canCombine(index))) return;
    this.state.set({
      ...state,
      steps: state.steps.map((step) => step.oid === oid ? { ...step, action } : step),
    });
    this.selected.set(oid);
  }

  protected updateRebaseMessage(oid: string, message: string): void {
    const state = this.state();
    this.state.set({
      ...state,
      steps: state.steps.map((step) => step.oid === oid ? { ...step, message } : step),
    });
  }

  protected setRebaseDestination(oid: string): void {
    const state = this.state();
    if (!state.destinations || (oid && !state.destinations.some(destination => destination.oid === oid))) return;
    this.state.set({ ...state, ontoOid: oid || undefined });
  }

  protected resetInteractiveRebase(): void {
    const state = this.state();
    const steps = state.original.map((step) => ({ ...step }));
    this.state.set({ ...state, steps });
    this.selected.set(steps[0]?.oid ?? null);
  }

  protected startRebaseStepDrag(event: DragEvent, oid: string): void {
    this.dragged.set(oid);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', oid);
    }
  }

  protected dropRebaseStep(event: DragEvent, targetOid: string): void {
    event.preventDefault();
    const sourceOid = this.dragged() ?? event.dataTransfer?.getData('text/plain');
    const state = this.state();
    if (!sourceOid || sourceOid === targetOid) return;
    const reordered = state.steps.filter((step) => step.oid !== sourceOid);
    const source = state.steps.find((step) => step.oid === sourceOid);
    const targetIndex = reordered.findIndex((step) => step.oid === targetOid);
    if (!source || targetIndex < 0) return;
    reordered.splice(targetIndex, 0, source);
    this.state.set({ ...state, steps: reordered });
    this.dragged.set(null);
  }

  protected moveStep(oid: string, direction: -1 | 1): void {
    const state = this.state();
    if (state.repositoryId !== this.git.activeRepositoryId() || this.git.busy()) return;
    const index = state.steps.findIndex(step => step.oid === oid);
    const destination = index + direction;
    if (index < 0 || destination < 0 || destination >= state.steps.length) return;
    const steps = [...state.steps];
    [steps[index], steps[destination]] = [steps[destination], steps[index]];
    this.state.set({ ...state, steps });
    this.selected.set(oid);
    const owner = this.review();
    afterNextRender(() => {
      if (this.review() !== owner || this.selected() !== oid) return;
      const steps = this.state().steps;
      const index = steps.findIndex(step => step.oid === oid);
      if (index < 0) return;
      const row = this.dialog()?.nativeElement.querySelector<HTMLElement>(`[data-rebase-oid="${oid}"]`);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'nearest' });
      this.reorderNotice.set(`Moved ${steps[index].subject} to position ${index + 1} of ${steps.length}. Review the order before Start Rebase.`);
    }, { injector: this.injector });
    this.autosquashNotice.set(null);
    this.autosquashError.set(null);
  }

  protected autosquash(): void {
    const result = previewAutosquash(this.state().steps);
    this.autosquashError.set(result.error);
    this.autosquashNotice.set(null);
    const steps = result.steps;
    if (steps) {
      this.state.update(state => ({ ...state, steps }));
      this.autosquashNotice.set(`Matched ${result.matched} commit(s). Review the reordered actions before Start Rebase; no Git command has run.`);
    }
  }

  protected resetPlan(): void {
    this.autosquashError.set(null);
    this.autosquashNotice.set(null);
    this.reorderNotice.set(null);
    this.resetInteractiveRebase();
  }

  constructor() {
    afterNextRender(() => this.dialog()?.nativeElement.querySelector<HTMLButtonElement>('[data-rebase-close]')?.focus());
  }

  protected handleKey(event: KeyboardEvent): void {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const row = target?.closest<HTMLElement>('[data-rebase-oid]');
    if (!event.isComposing && !event.altKey && !event.ctrlKey && !event.metaKey
      && !event.getModifierState('AltGraph') && !target?.isContentEditable
      && !target?.closest('input, textarea, select, [role="textbox"]') && event.key.length === 1) {
      const action = shortcutActions[event.key.toLocaleLowerCase()];
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        const oid = this.selected();
        if (oid) this.setRebaseAction(oid, action);
        return;
      }
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey
      && (event.key === 'ArrowUp' || event.key === 'ArrowDown')
      && row && !target?.closest('select, textarea, input')) {
      event.preventDefault();
      event.stopPropagation();
      const oid = row.dataset['rebaseOid'];
      if (oid) this.moveStep(oid, event.key === 'ArrowUp' ? -1 : 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closed.emit();
    } else if (event.key === 'Tab') {
      const controls = Array.from(this.dialog()?.nativeElement
        .querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), textarea:not(:disabled), [data-rebase-oid]') ?? []);
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  }

  protected canCombine(index: number): boolean {
    return this.state().steps.slice(0, index).some(step => step.action !== 'drop');
  }
  protected replacementMessagePreview(step: RebaseStepView): string {
    const message = step.subject.startsWith('amend! ')
      ? step.message.split('\n').slice(1).join('\n').trim()
      : step.message.trim();
    return message.split('\n').find(line => line.trim())?.trim() || '(empty message)';
  }
  protected initials(name: string): string {
    return name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();
  }
}
