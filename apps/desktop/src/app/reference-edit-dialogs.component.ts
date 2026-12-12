import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, inject, input } from '@angular/core';
import type { TagCreationView, BranchUpstreamView } from './app.component';
import { IconComponent } from './icon.component';
import { InlineReviewTextComponent } from './inline-review-text.component';
import { REFERENCE_EDIT_MESSAGES } from './messages/reference-edit.messages';
import { TextValueDirective } from './text-value.directive';

@Component({
  selector: 'gk-tag-creation-dialog',
  imports: [IconComponent, TextValueDirective, InlineReviewTextComponent],
  templateUrl: './tag-creation-dialog.component.html',
  styleUrl: './reference-edit-dialogs.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TagCreationDialogComponent {
  protected readonly messages = REFERENCE_EDIT_MESSAGES;
  readonly view = input.required<TagCreationView>();
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    afterNextRender(() => this.element.nativeElement.querySelector<HTMLElement>('[name=tagName]:not(:disabled), button:not(:disabled)')?.focus());
  }
}

@Component({
  selector: 'gk-branch-upstream-dialog',
  imports: [IconComponent],
  templateUrl: './branch-upstream-dialog.component.html',
  styleUrl: './reference-edit-dialogs.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BranchUpstreamDialogComponent {
  protected readonly messages = REFERENCE_EDIT_MESSAGES;
  readonly view = input.required<BranchUpstreamView>();
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    afterNextRender(() => this.element.nativeElement.querySelector<HTMLElement>('[name=branchUpstream]:not(:disabled), button:not(:disabled)')?.focus());
  }
}
