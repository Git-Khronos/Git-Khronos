import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { ipc, type SubtreeSplitReview } from '@git-khronos/contracts';
import { GitKhronosService } from './git-khronos.service';

@Component({
  selector: 'gk-subtree-split-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details #panel class="form-disclosure" (toggle)="disclosureChanged()">
      <summary>Extract directory history</summary>
      <p>Use Git subtree split to put a committed directory at the root of a new local branch.
        No checkout, push or edits to staged or working files.</p>
      <p>Requires Linux, Git 2.56.1 or later with git-subtree, and complete local history.
        Limited to 2,000 source commits and a 16 MiB pack of newly generated objects.</p>
      <div role="status">{{ status() }}</div>
      @if (error()) { <p role="alert">{{ error() }}</p> }
      <form aria-label="Select directory and destination" [hidden]="!!review()" (submit)="prepare($event)">
        <fieldset [disabled]="disabled() || pending()">
          <legend>Extraction options</legend>
          <label for="subtree-prefix">Committed directory (required)</label>
          <input #prefix id="subtree-prefix" name="prefix" required maxlength="1024"
            autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="subtree-prefix-help" />
          <small id="subtree-prefix-help">Enter a path from the repository root, for example packages/core.</small>
          <label for="subtree-branch">New local branch (required)</label>
          <input id="subtree-branch" name="branch" required maxlength="255"
            autocomplete="off" autocapitalize="off" spellcheck="false" />
          <button type="submit">Review directory extraction</button>
        </fieldset>
      </form>
      @if (review(); as checked) {
        <section #reviewRegion tabindex="-1" aria-label="Directory extraction review">
          <strong>Review new subtree branch</strong>
          <dl>
            <dt>Source commit</dt><dd><code>{{ checked.headOid }}</code></dd>
            <dt>Committed directory</dt><dd>{{ checked.prefix }}</dd>
            <dt>New local branch</dt><dd>{{ checked.branch }}</dd>
          </dl>
          <p>Only committed history is included. The new history may have different commit IDs.
            An existing branch will not be replaced.</p>
          <div class="actions">
            <button type="button" [disabled]="pending()" (click)="edit()">Back to options</button>
            <button type="button" [disabled]="disabled() || pending()" (click)="confirm(checked)">Create subtree branch</button>
          </div>
        </section>
      }
    </details>
  `,
  styles: [`
    :host { display: block; }
    p, label, small, dl, [role=status] { font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
    fieldset, section { min-width: 0; margin: 12px 0; padding: 10px; border: 1px solid var(--inspector-divider); }
    label { display: block; margin-top: 8px; }
    input { box-sizing: border-box; width: 100%; min-height: 32px; color: var(--text); background: var(--inspector-row); }
    dd { margin: 0 0 4px; }
    button { min-height: 28px; padding: 6px 8px; color: var(--text); background: var(--inspector-row); }
    fieldset button { margin-top: 10px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    :is(button,input,summary,section):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    [role=alert] { color: var(--danger); }
  `],
})
export class SubtreeSplitPanelComponent {
  private readonly git = inject(GitKhronosService);
  readonly repositoryId = input.required<string>();
  readonly disabled = input(false);
  readonly pending = signal(false);
  readonly status = signal('');
  readonly error = signal('');
  private readonly checked = signal<{ scope: string; review: SubtreeSplitReview } | null>(null);
  readonly review = computed(() => {
    const checked = this.checked();
    return checked?.scope === this.git.activeCheckoutScope() ? checked.review : null;
  });
  private readonly panel = viewChild.required<ElementRef<HTMLDetailsElement>>('panel');
  private readonly prefix = viewChild<ElementRef<HTMLInputElement>>('prefix');
  private readonly reviewRegion = viewChild<ElementRef<HTMLElement>>('reviewRegion');
  private generation = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.generation++);
    effect(() => {
      this.repositoryId();
      this.git.activeCheckoutScope();
      this.generation++;
      this.retire();
      this.prefix()?.nativeElement.form?.reset();
    });
  }

  disclosureChanged(): void {
    if (!this.panel().nativeElement.open) {
      this.generation++;
      this.retire();
    }
  }

  edit(): void {
    this.retire();
    const current = this.owner();
    setTimeout(() => { if (current() && !this.review()) this.prefix()?.nativeElement.focus(); });
  }

  private retire(): void {
    this.checked.set(null);
    this.status.set('');
    this.error.set('');
  }

  private owner(): () => boolean {
    const scope = this.git.activeCheckoutScope(), generation = this.generation, repoId = this.repositoryId();
    return () => this.generation === generation && this.git.activeRepositoryId() === repoId
      && this.git.activeCheckoutScope() === scope && this.panel().nativeElement.open;
  }

  async prepare(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const current = this.owner();
    const repository = this.git.repository(), repoId = this.repositoryId();
    if (!current() || this.disabled() || this.pending()) return;
    this.retire();
    if (!repository?.headOid) {
      this.error.set('Select a repository with a committed checkout first.');
      return;
    }
    const scope = this.git.activeCheckoutScope();
    const form = new FormData(event.currentTarget as HTMLFormElement);
    const prefix = String(form.get('prefix') ?? ''), branch = String(form.get('branch') ?? '');
    const headRef = repository.status.branch === null ? 'HEAD' : `refs/heads/${repository.status.branch}`;
    this.pending.set(true);
    this.status.set('Checking the committed directory…');
    try {
      const review = await ipc.review_subtree_split({ repoId, headRef, headOid: repository.headOid, prefix, branch });
      if (!current()) return;
      this.checked.set({ scope, review });
      this.status.set('');
      setTimeout(() => { if (current() && this.review() === review) this.reviewRegion()?.nativeElement.focus(); });
    } catch (error) {
      if (current()) {
        this.status.set('');
        this.error.set(this.git.formatError(error));
      }
    } finally { this.pending.set(false); }
  }

  async confirm(review: SubtreeSplitReview): Promise<void> {
    const current = this.owner(), repoId = this.repositoryId();
    if (!current() || this.disabled() || this.pending() || this.review() !== review) return;
    this.pending.set(true);
    this.retire();
    this.status.set('Extracting directory history…');
    const operationId = crypto.randomUUID();
    try {
      let published = false;
      const result = await this.git.run('Extracting directory history…', async report => {
        if (!current()) return;
        const tip = await ipc.split_subtree({ repoId, review, operationId });
        published = true;
        const message = `Created ${review.branch} at ${tip}. No checkout or push.`;
        report(message);
        if (current()) this.status.set(message);
      }, repoId, operationId, false, false, {
        announceFailure: current,
        captureFailure: error => { if (current()) { this.status.set(''); this.error.set(error); } },
      });
      if (result === 'cancelled' && current()) this.status.set('Directory extraction cancelled.');
      if (published && !await this.git.refreshRepositoryInBackground(repoId) && current()) {
        this.error.set('The branch was created, but refreshing the repository failed. Refresh manually.');
      }
    } finally { this.pending.set(false); }
  }
}
