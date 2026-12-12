import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, type TemplateRef, computed, input, viewChild } from '@angular/core';
import type { FileChangeStats, RevisionInspectorView } from './app.component';
import type { CommitFile } from '@git-khronos/contracts';
import { CommitEditFormComponent } from './commit-edit-form.component';
import { CommitReferenceStripComponent } from './commit-reference-strip.component';
import { CommitSignatureComponent } from './commit-signature.component';
import { IconComponent } from './icon.component';
import { MERGE_PARENT_MESSAGES } from './messages/merge-parent.messages';
import { TextValueDirective } from './text-value.directive';
import { ViewportSizeDirective } from './viewport-size.directive';

/** On-demand presentation; checkout and review state remain in the app shell. */
@Component({
  selector: 'gk-revision-inspector',
  imports: [DatePipe, NgTemplateOutlet, CommitEditFormComponent, CommitReferenceStripComponent,
    CommitSignatureComponent, IconComponent, TextValueDirective, ViewportSizeDirective],
  templateUrl: './revision-inspector.component.html',
  styleUrl: './revision-inspector.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RevisionInspectorComponent {
  protected readonly mergeMessages = MERGE_PARENT_MESSAGES;
  readonly model = input.required<RevisionInspectorView>();
  readonly workingChanges = input.required<number>();
  readonly recap = input.required<TemplateRef<{ $implicit: FileChangeStats }>>();

  protected readonly commitFileStats = computed(() => {
    const details = this.model().git.commitDetails();
    return summarizeFileChanges(details?.files ?? [], details?.filesTruncated);
  });
  protected readonly comparisonFileStats = computed(() => {
    const comparison = this.model().git.commitComparison();
    return summarizeFileChanges(comparison?.files ?? [], comparison?.lineTotalsPartial);
  });

  readonly referenceStrip = viewChild<CommitReferenceStripComponent>('commitReferenceStrip');
  readonly editForm = viewChild<CommitEditFormComponent>('commitEditForm');
  readonly editFallback = viewChild<ElementRef<HTMLButtonElement>>('commitEditFallback');
  readonly editTrigger = viewChild<ElementRef<HTMLButtonElement>>('commitEditTrigger');
}

function summarizeFileChanges(files: CommitFile[], partial = false): FileChangeStats {
  const totals = files.reduce((total, file) => {
    if (file.additions === null || file.deletions === null) total.uncountedFiles += 1;
    else {
      total.additions += file.additions;
      total.deletions += file.deletions;
    }
    return total;
  }, { additions: 0, deletions: 0, uncountedFiles: 0 });
  const { additions, deletions, uncountedFiles } = totals;
  const label = `${additions} ${additions === 1 ? 'addition' : 'additions'} and ${deletions} ${deletions === 1 ? 'deletion' : 'deletions'}`
    + (uncountedFiles ? `; ${uncountedFiles} binary or uncounted ${uncountedFiles === 1 ? 'file' : 'files'} excluded` : '')
    + (partial ? '; partial totals' : '');
  return { ...totals, partial, label };
}
