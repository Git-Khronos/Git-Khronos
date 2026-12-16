import { NgTemplateOutlet } from '@angular/common';
import { type AfterViewInit, ChangeDetectionStrategy, Component, computed, input, type OnInit } from '@angular/core';
import type { GraphRow, GraphRowView } from './app.component';
import { IconComponent } from './icon.component';
import { SearchHighlightPipe } from './search-highlight.pipe';
import { graphMergeArrowPoints } from './graph-layout';
import { beginStartupGraphRow, finishStartupGraphRow } from './startup-graph-trace';

@Component({
  selector: 'gk-graph-row',
  imports: [NgTemplateOutlet, IconComponent, SearchHighlightPipe],
  templateUrl: './graph-row.component.html',
  styles: ':host { display: contents; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GraphRowComponent implements OnInit, AfterViewInit {
  protected readonly mergeArrowPoints = graphMergeArrowPoints;
  readonly graphRow = input.required<GraphRow>();
  readonly top = input.required<number>();
  readonly presenter = input.required<GraphRowView>();
  private traceInitialView = false;

  ngOnInit(): void {
    this.traceInitialView = beginStartupGraphRow();
  }

  ngAfterViewInit(): void {
    if (this.traceInitialView) finishStartupGraphRow();
  }

  // Keep selection dependencies row-local: moving the cursor should not
  // re-evaluate decorations and graph paths on every mounted row.
  protected readonly selected = computed(() =>
    this.presenter().isCommitSelected(this.graphRow().commit.oid));
  protected readonly tabStop = computed(() =>
    !this.presenter().changesOpen() && this.presenter().selectedCommit() === this.graphRow().commit.oid);
  protected readonly rangeSelected = computed(() => this.selected() &&
    (this.presenter().selectedCommits().length > 1 || !!this.presenter().git.commitComparison()?.workingTree));

  protected readonly ghostBranch = computed(() =>
    this.presenter().ghostBranchFor(this.graphRow().commit.oid));
  protected readonly highlighted = computed(() =>
    this.presenter().isCommitHighlighted(this.graphRow().commit.oid));
  protected readonly dimmed = computed(() =>
    this.presenter().isCommitDimmed(this.graphRow().commit.oid));
}
