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

  protected readonly ghostBranch = computed(() =>
    this.presenter().ghostBranchFor(this.graphRow().commit.oid));
  protected readonly highlighted = computed(() =>
    this.presenter().isCommitHighlighted(this.graphRow().commit.oid));
  protected readonly dimmed = computed(() =>
    this.presenter().isCommitDimmed(this.graphRow().commit.oid));
}
