import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { COMMIT_POLICY_MESSAGES } from './messages/commit-policy.messages';
import { FormsModule } from '@angular/forms';
import type { CommitIdentity, CommitPolicy } from '@git-khronos/contracts';
import { GitHelpComponent } from './git-help.component';

@Component({
  selector: 'gk-commit-policy-fields',
  imports: [FormsModule, GitHelpComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label class="toggle"><input type="checkbox" name="signOffCommit" aria-describedby="commit-signoff-help"
      [disabled]="disabled()" [ngModel]="policy().signOff" [ngModelOptions]="{ standalone: true }" (ngModelChange)="update({ signOff: $event })" /> {{ messages.signOff }}</label>
    <p id="commit-signoff-help">{{ messages.signOffHint }}</p>
    <label class="toggle"><input type="checkbox" name="allowEmptyCommit" aria-describedby="commit-empty-help"
      [disabled]="disabled()" [ngModel]="policy().allowEmpty" [ngModelOptions]="{ standalone: true }" (ngModelChange)="update({ allowEmpty: $event })" /> {{ messages.allowEmpty }}</label>
    <p id="commit-empty-help">{{ messages.allowEmptyHint }}</p>
    <p>{{ messages.hooksHint }}</p>
    <p>{{ messages.identityHint }}</p>
    <label class="toggle"><input type="checkbox" [disabled]="disabled()" [checked]="author() !== null"
      (change)="update({ author: author() ? null : initialIdentity() })" /> {{ messages.overrideAuthor }}</label>
    @if (author(); as identity) {
      <label>{{ messages.authorName }}<input name="commitAuthorName" maxlength="256" [disabled]="disabled()"
        autocomplete="off" [ngModel]="identity.name" [ngModelOptions]="{ standalone: true }" (ngModelChange)="update({ author: { name: $event, email: identity.email } })" /></label>
      <label>{{ messages.authorEmail }}<input name="commitAuthorEmail" maxlength="320" [disabled]="disabled()"
        autocomplete="off" spellcheck="false" [ngModel]="identity.email" [ngModelOptions]="{ standalone: true }" (ngModelChange)="update({ author: { name: identity.name, email: $event } })" /></label>
    }
    <label class="toggle"><input type="checkbox" [disabled]="disabled()" [checked]="committer() !== null"
      (change)="update({ committer: committer() ? null : initialIdentity() })" /> {{ messages.overrideCommitter }}</label>
    @if (committer(); as identity) {
      <label>{{ messages.committerName }}<input name="commitCommitterName" maxlength="256" [disabled]="disabled()"
        autocomplete="off" [ngModel]="identity.name" [ngModelOptions]="{ standalone: true }" (ngModelChange)="update({ committer: { name: $event, email: identity.email } })" /></label>
      <label>{{ messages.committerEmail }}<input name="commitCommitterEmail" maxlength="320" [disabled]="disabled()"
        autocomplete="off" spellcheck="false" [ngModel]="identity.email" [ngModelOptions]="{ standalone: true }" (ngModelChange)="update({ committer: { name: identity.name, email: $event } })" /></label>
    }
    <gk-git-help topic="commit" [label]="messages.help" />
    @if (author() || committer()) {
      <p>{{ messages.validationHint }}</p>
    }
  `,
  styles: [`
    :host { display: block; margin-top: 10px; border-top: 1px solid var(--inspector-divider); }
    p { font-size: 12px; line-height: 1.5; color: var(--text); }
    label { display: grid; gap: 4px; margin-top: 8px; font-size: 12px; color: var(--text); }
    label.toggle { display: flex; align-items: center; gap: 6px; min-height: 24px; }
    input:not([type=checkbox]) { box-sizing: border-box; width: 100%; min-width: 0; padding: 8px; border: 1px solid var(--inspector-control-border); background: var(--inspector-control); color: var(--text); font: inherit; }
    input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    input:disabled { opacity: .5; }
  `],
})
export class CommitPolicyFieldsComponent {
  protected readonly messages = COMMIT_POLICY_MESSAGES;
  readonly policy = input.required<CommitPolicy>();
  readonly author = computed(() => this.policy().author ?? null);
  readonly committer = computed(() => this.policy().committer ?? null);
  readonly defaults = input<CommitIdentity>({ name: '', email: '' });
  readonly disabled = input(false);
  readonly changed = output<CommitPolicy>();

  update(change: Partial<CommitPolicy>): void {
    this.changed.emit({ ...this.policy(), ...change });
  }

  initialIdentity(): CommitIdentity {
    return { ...this.defaults() };
  }
}
