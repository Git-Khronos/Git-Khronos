import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { DialogFallbackFocusDirective } from './dialog-fallback';
import { GitKhronosService } from './git-khronos.service';
import { IconComponent } from './icon.component';

export interface PendingBisectStart {
  checkoutScope: string;
  repositoryId: string;
  repositoryPath: string;
  branch: string | null;
  goodOid: string;
  goodLabel: string;
  badOid: string;
  badLabel: string;
  current: () => boolean;
  close: (focus?: boolean) => void;
  keyPressed: (event: KeyboardEvent) => void;
  returnFocus: HTMLElement | null;
}

@Component({
  selector: 'gk-bisect-start-dialog',
  imports: [DialogFallbackFocusDirective, IconComponent],
  styleUrl: './bisect-start-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="confirmation-backdrop" (click)="review().close()">
      <section class="confirmation-dialog bisect-dialog" role="alertdialog" aria-modal="true" aria-labelledby="bisect-dialog-title" (click)="$event.stopPropagation()" (keydown)="review().keyPressed($event)">
        <div class="confirmation-icon"><gk-icon name="history" [size]="19" /></div>
        <div class="confirmation-copy">
          <span>Start binary search</span>
          <h2 id="bisect-dialog-title">Find the commit that introduced a problem</h2>
          <p>Test commits between these points, then mark each one Good, Bad, or Skip.</p>
          <div class="bisect-endpoints">
            <div><small>KNOWN GOOD</small><strong>{{ review().goodLabel }}</strong><code>{{ review().goodOid.slice(0, 8) }}</code></div>
            <div><small>KNOWN BAD</small><strong>{{ review().badLabel }}</strong><code>{{ review().badOid.slice(0, 8) }}</code></div>
          </div>
          <label class="bisect-mode"><input #keepCheckout type="checkbox" [checked]="keepCurrentCheckout()" aria-describedby="bisect-checkout-note" (change)="keepCurrentCheckout.set(keepCheckout.checked)" /> Keep current checkout</label>
          <p class="bisect-note" id="bisect-checkout-note">
            @if (keepCurrentCheckout()) {
              Git records each candidate without checking it out. Use View candidate to inspect it; the files on disk stay at the current checkout.
            } @else if (needsCleanFiles()) {
              Git needs a clean working tree to switch commits. Select Keep current checkout to continue without switching.
            } @else {
              Git temporarily checks out each candidate. Keep the working tree clean; Reset restores the original checkout.
            }
          </p>
          <label class="bisect-mode"><input #firstParent id="bisect-first-parent-option" type="checkbox" [checked]="firstParentOnly()" aria-describedby="bisect-first-parent-note" (change)="firstParentOnly.set(firstParent.checked)" /> First-parent history only</label>
          <p class="bisect-note" id="bisect-first-parent-note">Test each merge as one step instead of testing individual commits from the merged branch.</p>
          @if (!review().current()) {
            <p role="alert">The checkout changed. Close this review and choose the bisect range again.</p>
          }
        </div>
        <footer><button type="button" gkDialogFallbackFocus (click)="review().close()">Cancel</button><button class="confirm-action" type="button" [disabled]="git.busy() || !review().current() || (!keepCurrentCheckout() && needsCleanFiles())" (click)="confirm()">Start Bisect</button></footer>
      </section>
    </div>
  `,
})
export class BisectStartDialogComponent {
  readonly review = input.required<PendingBisectStart>();
  protected readonly git = inject(GitKhronosService);
  protected readonly keepCurrentCheckout = signal(false);
  protected readonly firstParentOnly = signal(false);
  protected readonly needsCleanFiles = computed(() => {
    const status = this.git.repository()?.status;
    return !!(status?.entryCount || status?.filesUnscanned || status?.entriesTruncated);
  });

  protected async confirm(): Promise<void> {
    const review = this.review();
    const noCheckout = this.keepCurrentCheckout();
    const firstParent = this.firstParentOnly();
    if (!review.current() || this.git.busy() || (!noCheckout && this.needsCleanFiles())) return;
    review.close(false);
    await this.git.startBisect({
      badOid: review.badOid, goodOid: review.goodOid, branch: review.branch, noCheckout, firstParent,
    });
  }
}
