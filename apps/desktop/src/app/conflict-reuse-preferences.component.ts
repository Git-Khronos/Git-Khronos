import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { ipc, type ConflictReuseChange, type ConflictReuseReview } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';

@Component({
  selector: 'gk-conflict-reuse-preferences',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-labelledby="preference-rerere-heading">
      <h3 id="preference-rerere-heading">Conflict resolution reuse</h3>
      <p>Configure how Git reuses saved conflict resolutions in this repository and its linked
        worktrees. Changing a setting does not run rerere or edit saved resolutions or staged files.</p>
      <p #receipt role="status" tabindex="-1">{{ status() }}</p>
      @if (error()) { <p #problem role="alert" tabindex="-1">{{ error() }}</p> }
      @if (review(); as checked) {
        <section #reviewRegion tabindex="-1" aria-label="Review conflict resolution reuse"
            (keydown.escape)="cancel($event)">
          <strong>{{ questions[checked.change] }}</strong>
          <p>Repository: <code>{{ repositoryPath() }}</code></p>
          @if (checked.change === 'disableAutomaticStaging') {
            <p>Automatic staging: {{ checked.autoUpdate ? 'Enabled' : 'Disabled' }} → Disabled.
              Reuse itself stays unchanged. After Git reuses a resolution, inspect and stage it yourself.</p>
          } @else {
            <p>Current setting: {{ checked.enabledBefore === null ? 'Git default' : checked.enabledBefore ? 'Enabled' : 'Disabled' }}.
              Automatic staging setting: {{ checked.autoUpdate ? 'Enabled' : 'Disabled' }} (unchanged).</p>
          }
          <div class="actions">
            <button type="button" [disabled]="pending()" (click)="cancel()">Cancel review</button>
            <button type="button" [disabled]="disabled() || pending()" (click)="apply(checked)">Apply local setting</button>
          </div>
        </section>
      } @else {
        <div class="actions">
          <button #enableButton type="button" [disabled]="disabled() || pending()" (click)="prepare('enableReuse')">Review enabling reuse</button>
          <button #disableButton type="button" [disabled]="disabled() || pending()" (click)="prepare('disableReuse')">Review disabling reuse</button>
          <button #autoStagingButton type="button" [disabled]="disabled() || pending()"
            (click)="prepare('disableAutomaticStaging')">Review turning off automatic staging</button>
        </div>
      }
    </section>
  `,
  styles: [`
    :host { display: block; margin-top: 16px; }
    h3 { margin: 0 0 8px; }
    p { font-size: 13px; overflow-wrap: anywhere; }
    section section { padding: 10px; border: 1px solid var(--inspector-divider); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button { min-height: 32px; padding: 6px 8px; color: var(--text); background: var(--inspector-row); }
    :is(button,section,p):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    [role=alert] { color: var(--danger); }
  `],
})
export class ConflictReusePreferencesComponent {
  private readonly git = inject(GitKhronosService);
  readonly repositoryId = input.required<string>();
  readonly repositoryPath = input.required<string>();
  readonly disabled = input(false);
  readonly pending = signal(false);
  readonly status = signal('');
  readonly error = signal('');
  readonly questions: Record<ConflictReuseChange, string> = {
    enableReuse: 'Enable reuse in this repository?',
    disableReuse: 'Disable reuse in this repository?',
    disableAutomaticStaging: 'Turn off automatic staging for reused resolutions?',
  };
  private readonly reviewed = signal<{ scope: string; value: ConflictReuseReview } | null>(null);
  readonly review = computed(() => {
    const checked = this.reviewed();
    return checked?.scope === this.git.activeCheckoutScope() ? checked.value : null;
  });
  private readonly enableButton = viewChild<ElementRef<HTMLButtonElement>>('enableButton');
  private readonly disableButton = viewChild<ElementRef<HTMLButtonElement>>('disableButton');
  private readonly autoStagingButton = viewChild<ElementRef<HTMLButtonElement>>('autoStagingButton');
  private readonly reviewRegion = viewChild<ElementRef<HTMLElement>>('reviewRegion');
  private readonly receipt = viewChild<ElementRef<HTMLElement>>('receipt');
  private readonly problem = viewChild<ElementRef<HTMLElement>>('problem');
  private generation = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.generation++);
    effect(() => {
      this.repositoryId();
      this.git.activeCheckoutScope();
      this.generation++;
      this.reviewed.set(null);
      this.status.set('');
      this.error.set('');
    });
  }

  private owner(): () => boolean {
    const generation = this.generation, repoId = this.repositoryId(), scope = this.git.activeCheckoutScope();
    return () => this.generation === generation && this.git.activeRepositoryId() === repoId
      && this.git.activeCheckoutScope() === scope;
  }

  cancel(event?: Event): void {
    event?.stopPropagation();
    const review = this.review(), current = this.owner();
    this.reviewed.set(null);
    setTimeout(() => {
      if (!current() || this.review()) return;
      const trigger = review?.change === 'enableReuse' ? this.enableButton()
        : review?.change === 'disableAutomaticStaging' ? this.autoStagingButton() : this.disableButton();
      trigger?.nativeElement.focus();
    });
  }

  private showProblem(message: string, current: () => boolean): void {
    if (!current()) return;
    this.status.set('');
    this.error.set(message);
    setTimeout(() => { if (current() && this.error() === message) this.problem()?.nativeElement.focus(); });
  }

  async prepare(change: ConflictReuseChange): Promise<void> {
    const current = this.owner(), repoId = this.repositoryId(), scope = this.git.activeCheckoutScope();
    if (!current() || this.disabled() || this.pending() || this.git.browserPreview()) return;
    this.pending.set(true);
    this.error.set('');
    this.status.set('Checking the local Git configuration…');
    try {
      const value = await ipc.review_conflict_reuse_change({ repoId, change });
      if (!current()) return;
      if (value.change !== change) {
        this.showProblem('Git returned a review for a different setting. Review the change again.', current);
        return;
      }
      this.reviewed.set({ scope, value });
      setTimeout(() => { if (current() && this.review() === value) this.reviewRegion()?.nativeElement.focus(); });
    } catch (error) {
      this.showProblem(this.git.formatError(error), current);
    } finally {
      this.pending.set(false);
      if (current()) this.status.set('');
    }
  }

  async apply(review: ConflictReuseReview): Promise<void> {
    const current = this.owner(), repoId = this.repositoryId();
    if (!current() || this.disabled() || this.pending() || this.review() !== review) return;
    this.reviewed.set(null);
    this.pending.set(true);
    this.status.set('Updating the local Git configuration…');
    try {
      await this.git.run('Updating conflict resolution reuse…', async report => {
        if (!current()) return;
        await ipc.apply_conflict_reuse_change({ repoId, review });
        const message = review.change === 'disableAutomaticStaging'
          ? 'Automatic staging for reused resolutions is off. Reuse setting unchanged.'
          : `Conflict resolution reuse ${review.change === 'enableReuse' ? 'enabled' : 'disabled'}. Automatic staging setting unchanged.`;
        report(message);
        if (current()) {
          this.status.set(message);
          setTimeout(() => { if (current() && this.status() === message) this.receipt()?.nativeElement.focus(); });
        }
      }, repoId, null, false, false, {
        announceFailure: current,
        captureFailure: error => this.showProblem(error, current),
      });
    } finally { this.pending.set(false); }
  }
}
