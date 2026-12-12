import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** A catalog can order semantic spans without embedding HTML or formatting user input. */
export type ReviewTextPart = string | { code: string; title?: string } | { strong: string };

@Component({
  selector: 'gk-inline-review-text',
  template: `
    @for (part of parts(); track $index) {
      @if (isText(part)) { <ng-container>{{ part }}</ng-container> }
      @else if ('code' in part) { <code [attr.title]="part.title ?? null">{{ part.code }}</code> }
      @else { <strong>{{ part.strong }}</strong> }
    }
  `,
  styles: [':host { display: contents; }'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InlineReviewTextComponent {
  readonly parts = input.required<readonly ReviewTextPart[]>();

  protected isText(part: ReviewTextPart): part is string {
    return typeof part === 'string';
  }
}
