import { ChangeDetectionStrategy, Component, ElementRef, Injector, ViewEncapsulation, afterNextRender, afterRenderEffect, computed, inject, input, signal, untracked, viewChild } from '@angular/core';
import type { AppComponent } from './app.component';
import { FileBlameComponent } from './file-blame.component';
import { FileHistoryComponent } from './file-history.component';
import { FileMediaComponent } from './file-media.component';
import { IconComponent } from './icon.component';
import { calculateVirtualWindow } from './virtual-list';
import { renderDiffLines, splitRenderedDiff, summarizeRenderedDiff, tokenizeDiffLine } from './diff-rendering';

const DIFF_ROW_CHUNK_THRESHOLD = 1_500;
const DIFF_ROW_CHUNK_SIZE = 64;

function diffRowGroups<T>(rows: readonly T[]): readonly (readonly T[])[] {
  if (rows.length <= DIFF_ROW_CHUNK_THRESHOLD) return [rows];
  const groups: T[][] = [];
  for (let start = 0; start < rows.length; start += DIFF_ROW_CHUNK_SIZE) {
    groups.push(rows.slice(start, start + DIFF_ROW_CHUNK_SIZE));
  }
  return groups;
}

@Component({
  selector: 'gk-diff-workspace',
  imports: [IconComponent, FileBlameComponent, FileHistoryComponent, FileMediaComponent],
  templateUrl: './diff-workspace.component.html',
  styleUrl: './diff-workspace.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Retain the established responsive shell and theme selector specificity.
  encapsulation: ViewEncapsulation.None,
})
export class DiffWorkspaceComponent {
  readonly model = input.required<AppComponent['diffWorkspaceView']>();
  private readonly injector = inject(Injector);
  private readonly fileMenuViewport = viewChild<ElementRef<HTMLElement>>('fileMenuViewport');
  protected readonly fileMenuRowHeight = 44;
  private readonly fileMenuTop = signal(0);
  private readonly fileMenuHeight = signal(380);
  protected readonly fileMenuWindow = computed(() => calculateVirtualWindow(
    this.model().activeDiffFileTargets(), this.fileMenuTop(), this.fileMenuHeight(), this.fileMenuRowHeight, 0, 4,
  ));
  private pendingFileMenuIndex: number | null = null;
  private focusGeneration = 0;
  private openedFileMenu: HTMLElement | null = null;
  private readonly focusOpenedFileMenu = afterRenderEffect(() => {
    const viewport = this.fileMenuViewport()?.nativeElement ?? null;
    if (viewport === this.openedFileMenu) return;
    this.openedFileMenu = viewport;
    this.pendingFileMenuIndex = null;
    const view = this.model();
    if (viewport) untracked(() => this.focusFileMenuIndex(viewport, Math.max(0, view.activeDiffFileIndex())));
  });

  protected updateFileMenuViewport(event: Event): void {
    const viewport = event.currentTarget as HTMLElement;
    if (this.pendingFileMenuIndex !== null) return;
    this.fileMenuTop.set(viewport.scrollTop);
    this.fileMenuHeight.set(viewport.clientHeight || 380);
    const focused = document.activeElement as HTMLElement | null;
    if (!focused || !viewport.contains(focused) || !focused.hasAttribute('data-file-menu-index')) return;
    const index = Number(focused.dataset['fileMenuIndex']);
    const slice = this.fileMenuWindow();
    if (index < slice.start || index >= slice.start + slice.items.length) viewport.focus({ preventScroll: true });
  }

  protected handleFileMenuKeydown(event: KeyboardEvent): void {
    const view = this.model();
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      view.closeDiffFileMenu(true);
      return;
    }
    if (event.key === 'Tab') {
      view.closeDiffFileMenu();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const viewport = this.fileMenuViewport()?.nativeElement;
    const count = view.activeDiffFileTargets().length;
    if (!viewport || !count) return;
    const target = event.target as HTMLElement;
    const current = this.pendingFileMenuIndex ?? (target.hasAttribute('data-file-menu-index') ? Number(target.dataset['fileMenuIndex']) : -1);
    const start = Math.floor(viewport.scrollTop / this.fileMenuRowHeight);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1
      : current < 0 ? start : (current + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
    event.preventDefault();
    event.stopPropagation();
    this.focusFileMenuIndex(viewport, next);
  }

  private focusFileMenuIndex(viewport: HTMLElement, index: number): void {
    const generation = ++this.focusGeneration;
    this.pendingFileMenuIndex = index;
    const selector = `[data-file-menu-index="${index}"]`;
    const mounted = viewport.querySelector<HTMLElement>(selector);
    // Keep focus in the menu while replacing the focused row's DOM window.
    if (!mounted) viewport.focus({ preventScroll: true });
    const rowTop = index * this.fileMenuRowHeight;
    const rowBottom = rowTop + this.fileMenuRowHeight;
    const height = viewport.clientHeight || 380;
    const currentTop = viewport.scrollTop;
    const nextTop = rowTop < currentTop ? rowTop
      : rowBottom > currentTop + height ? rowBottom - height : currentTop;
    this.fileMenuHeight.set(height);
    this.fileMenuTop.set(nextTop);
    const focus = () => {
      if (!viewport.isConnected || generation !== this.focusGeneration) return;
      // Apply a long jump after the spacers and rows have reached their final geometry.
      viewport.scrollTop = nextTop;
      this.pendingFileMenuIndex = null;
      (viewport.querySelector<HTMLElement>(selector) ?? viewport).focus({ preventScroll: true });
    };
    if (mounted && nextTop === currentTop) focus();
    else afterNextRender(focus, { injector: this.injector });
  }

  protected readonly diffLines = computed(() => {
    const diff = this.model().activeDiff();
    return renderDiffLines(diff?.patch, diff?.path ?? '');
  });
  protected readonly splitDiffRowGroups = computed(() => diffRowGroups(splitRenderedDiff(this.diffLines())));
  protected readonly unifiedDiffRowGroups = computed(() => diffRowGroups(this.diffLines()));
  protected readonly tokenizeBlame = (text: string, path: string) => tokenizeDiffLine([{ text, changed: false }], path);

  protected readonly diffStats = computed(() => summarizeRenderedDiff(this.diffLines()));
  readonly diffHunks = computed(() => this.diffStats().hunks);
  protected readonly diffMapMarks = computed(() => this.diffStats().marks);
}
