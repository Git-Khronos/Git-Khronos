import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { ResetMode, ResetPreview } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';
import { GitDocumentationService } from './git-documentation.service';
import { IconComponent } from './icon.component';
import { InlineReviewTextComponent } from './inline-review-text.component';
import { HISTORY_REVIEW_MESSAGES } from './messages/history-review.messages';

export type PendingHistoryAction = {
  oid: string;
  oids: string[];
  label: string;
  targetBranch?: string;
} & (
  | { kind: 'cherry-pick' | 'revert' | 'split' }
  | { kind: 'reset'; receiving?: { branch: string; oid: string } }
  | { kind: 'checkout-commit'; checkout: { scope: string; path: string; headOid: string | null; branch: string | null } }
);

@Component({
  selector: 'gk-history-review-dialog',
  imports: [FormsModule, IconComponent, InlineReviewTextComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './history-review-dialog.component.html',
  styleUrl: './history-review-dialog.component.scss',
})
export class HistoryReviewDialogComponent {
  protected readonly messages = HISTORY_REVIEW_MESSAGES;
  protected readonly git = inject(GitKhronosService);
  protected readonly documentation = inject(GitDocumentationService);
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  readonly action = input.required<PendingHistoryAction>();
  readonly parents = input<string[]>([]);
  readonly checkoutReady = input(true);
  readonly mainline = input<number | null>(null);
  readonly noCommit = input(false);
  readonly resetMode = input<ResetMode>('mixed');
  readonly preview = input<ResetPreview | null>(null);
  readonly previewBusy = input(false);
  readonly mainlineChanged = output<number | null>();
  readonly noCommitChanged = output<boolean>();
  readonly previewRequested = output<ResetMode>();
  readonly closed = output<void>();
  readonly execute = output<void>();
  readonly keyPressed = output<KeyboardEvent>();
  protected readonly revertSteps = computed(() => {
    const subjects = new Map(this.git.repository()?.commits.map(commit => [commit.oid, commit.subject]) ?? []);
    return this.action().oids.map(oid => ({ oid, subject: subjects.get(oid) ?? this.messages.selectedCommit }));
  });

  constructor() {
    afterNextRender(() => this.dialog()?.nativeElement
      .querySelector<HTMLElement>('[data-history-dialog-cancel]')?.focus());
  }

  protected shortOid(oid: string): string {
    return oid.slice(0, 8);
  }
}
