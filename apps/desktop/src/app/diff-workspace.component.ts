import { ChangeDetectionStrategy, Component, ElementRef, Injector, Pipe, ViewEncapsulation, afterNextRender, afterRenderEffect, computed, inject, input, signal, untracked, viewChild, viewChildren } from '@angular/core';
import type { AppComponent } from './app.component';
import { FileBlameComponent } from './file-blame.component';
import { FileHistoryComponent } from './file-history.component';
import { FileMediaComponent } from './file-media.component';
import { IconComponent } from './icon.component';
import { calculateVirtualWindow } from './virtual-list';
import { type DiffLine, diffLineSegments, renderDiffLines, splitRenderedDiff, summarizeRenderedDiff, tokenizeDiffLine } from './diff-rendering';

import { DiffRowOffsets } from './diff-viewport';
import { ViewportSizeDirective } from './viewport-size.directive';

const REVISION_WINDOW_THRESHOLD = 128;
const WORKING_TREE_WINDOW_THRESHOLD = 1_500;
const INITIAL_DIFF_HEIGHT = 700;

@Pipe({ name: 'diffTokens' })
class DiffTokensPipe {
  transform(line: DiffLine | null, path: string, plainReplacements = false) {
    if (plainReplacements && typeof line?.decoration === 'object') return null;
    const segments = line && diffLineSegments(line);
    return segments ? tokenizeDiffLine(segments, path) : null;
  }
}

@Component({
  selector: 'gk-diff-workspace',
  imports: [IconComponent, FileBlameComponent, FileHistoryComponent, FileMediaComponent, DiffTokensPipe, ViewportSizeDirective],
  templateUrl: './diff-workspace.component.html',
  styleUrl: './diff-workspace.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Retain the established responsive shell and theme selector specificity.
  encapsulation: ViewEncapsulation.None,
})
export class DiffWorkspaceComponent {
  readonly model = input.required<AppComponent['diffWorkspaceView']>();
  protected readonly paneWidth = signal(Number.POSITIVE_INFINITY);
  protected updatePaneWidth(width: number): void {
    if (width > 0) this.paneWidth.set(width);
  }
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
    return renderDiffLines(diff?.patch);
  });
  private readonly splitRows = computed(() => splitRenderedDiff(this.diffLines()));
  private readonly fullDocumentPatch = signal<ReturnType<typeof renderDiffLines> | null>(null);
  protected readonly largeDiff = computed(() => this.diffLines().length > (
    this.model().activeWorkingTreeDiff() ? WORKING_TREE_WINDOW_THRESHOLD : REVISION_WINDOW_THRESHOLD
  ));
  protected readonly windowed = this.largeDiff;
  protected readonly showingFullDocument = computed(() => this.fullDocumentPatch() === this.diffLines());
  private readonly fullDocument = viewChild<ElementRef<HTMLElement>>('fullDocument');
  private readonly focusFullDocument = afterRenderEffect(() => this.fullDocument()?.nativeElement.focus({ preventScroll: true }));
  private readonly diffScroller = viewChild<ElementRef<HTMLElement>>('diffScroller');
  private readonly pendingDecoration = computed(() => {
    const view = this.model();
    if (!this.windowed() || view.activeWorkingTreeDiff() || view.diffWordWrap() || view.diffViewMode() === 'split') return null;
    const lines = this.diffLines();
    return lines.some(line => typeof line.decoration === 'object') ? lines : null;
  });
  private readonly decorated = signal<DiffLine[] | null>(null);
  protected readonly plainReplacements = computed(() => !!this.pendingDecoration() && this.pendingDecoration() !== this.decorated());
  private readonly decorateAfterFrame = afterRenderEffect(onCleanup => {
    const lines = this.pendingDecoration();
    const scroller = this.diffScroller()?.nativeElement;
    if (!lines || !scroller) {
      this.decorated.set(null);
      return;
    }
    let timer: number | undefined;
    const finish = () => {
      if (lines !== this.pendingDecoration() || !scroller.isConnected) return;
      const selection = document.getSelection();
      if (selection && !selection.isCollapsed && selection.containsNode(scroller, true)) {
        document.addEventListener('selectionchange', finish, { once: true });
        return;
      }
      this.decorated.set(lines);
    };
    // Give the plain source a rendering opportunity before replacing text
    // nodes. Never replace a user's active text selection to add color.
    const frame = requestAnimationFrame(() => { timer = window.setTimeout(finish); });
    onCleanup(() => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', finish);
    });
  });
  private readonly diffRows = viewChildren<ElementRef<HTMLElement>>('diffRow');
  private readonly scrollPosition = signal<{ lines: ReturnType<typeof renderDiffLines>; top: number; atEnd: boolean } | null>(null);
  private readonly height = signal(INITIAL_DIFF_HEIGHT);
  private readonly compact = signal(false);
  private readonly width = signal(0);
  private readonly geometryRevision = signal(0);
  private readonly rowOffsets = computed(() => {
    if (!this.windowed()) return null;
    const view = this.model();
    const mode = view.diffViewMode();
    const line = Math.max(22, view.diffFontSize() * 1.55 + 4);
    // Width changes invalidate measured wrapped heights and the compact
    // estimate is shared with the same container breakpoint as the CSS.
    if (view.diffWordWrap()) {
      this.width();
      view.diffTabSize();
    }
    const compact = mode === 'split' && this.compact();
    const selectable = mode !== 'split' && !!view.selectableWorkingTreeDiff();
    const rows = mode === 'split' ? this.splitRows() : this.diffLines();
    return new DiffRowOffsets(rows.map(row => {
      if (row.kind === 'hunk') return line + (mode === 'inline' ? 11 : mode === 'hunk' ? 19 : 15);
      if (mode === 'split') return row.kind === 'header' ? line + 2 : compact ? 2 * line + 2 : line;
      return selectable && (row.kind === 'addition' || row.kind === 'deletion') ? Math.max(26, line) : line;
    }));
  });
  private readonly rowWindow = computed(() => {
    this.geometryRevision();
    const position = this.scrollPosition();
    return this.rowOffsets()?.window(position?.lines === this.diffLines() ? position.top : 0, this.height()) ?? null;
  }, {
    // Pixel scrolling within a row need not invalidate both visible slices.
    // Measurements can still resize the spacers without changing row indices.
    equal: (a, b) => a?.start === b?.start && a?.end === b?.end
      && a?.before === b?.before && a?.after === b?.after,
  });
  protected readonly beforeRows = computed(() => this.rowWindow()?.before ?? 0);
  protected readonly afterRows = computed(() => this.rowWindow()?.after ?? 0);
  protected readonly startRow = computed(() => this.rowWindow()?.start ?? 0);
  protected readonly unifiedVisible = computed(() => {
    const range = this.rowWindow();
    return range ? this.diffLines().slice(range.start, range.end) : this.diffLines();
  });
  protected readonly splitVisible = computed(() => {
    const range = this.rowWindow();
    return range ? this.splitRows().slice(range.start, range.end) : this.splitRows();
  });

  private scrollGeneration = 0;
  private pendingViewportMove: {
    element: HTMLElement;
    lines: ReturnType<typeof renderDiffLines>;
    mode: ReturnType<AppComponent['diffWorkspaceView']['diffViewMode']>;
    top: number;
  } | null = null;
  private previousLines: ReturnType<typeof renderDiffLines> | null = null;
  private layoutAnchor: { geometry: DiffRowOffsets; index: number; offset: number; top: number } | null = null;
  private readonly resetViewport = afterRenderEffect(() => {
    const lines = this.diffLines();
    if (lines === this.previousLines) return;
    this.previousLines = lines;
    untracked(() => {
      ++this.scrollGeneration;
      this.layoutAnchor = null;
      this.pendingViewportMove = null;
      this.fullDocumentPatch.set(null);
      const scroller = this.diffScroller()?.nativeElement;
      if (scroller && this.windowed()) scroller.scrollTop = 0;
    });
  });

  private readonly observeViewport = afterRenderEffect(onCleanup => {
    const element = this.diffScroller()?.nativeElement;
    if (!element || !this.windowed() || this.model().diffInsightMode() !== 'diff') return;
    const workspace = element.closest<HTMLElement>('.diff-workspace')!;
    const resize = new ResizeObserver(() => {
      if (!element.clientHeight) return;
      this.height.set(element.clientHeight);
      this.width.set(element.clientWidth);
      this.compact.set(workspace.clientWidth <= 820);
    });
    resize.observe(element);
    resize.observe(workspace);
    onCleanup(() => resize.disconnect());
  });

  private readonly observeRows = afterRenderEffect(onCleanup => {
    const geometry = this.rowOffsets();
    const element = this.diffScroller()?.nativeElement;
    const rows = geometry && element ? this.diffRows() : [];
    if (!rows.length || !element || !geometry) return;
    const resize = new ResizeObserver(entries => {
      if (!element.clientHeight || this.rowOffsets() !== geometry) return;
      const top = this.viewportMoveFor(element)?.top ?? element.scrollTop;
      const position = this.scrollPosition();
      const atEnd = position?.lines === this.diffLines() && position.atEnd;
      // A layout switch targets a source row, which may start just below the
      // viewport edge. Expanding its predecessor must not displace that row.
      const restore = this.layoutAnchor;
      const owned = restore?.geometry === geometry && Math.abs(restore.top - top) <= 1;
      const anchor = owned ? restore.index : geometry.indexAt(top);
      const offset = owned ? restore.offset : top - geometry.top(anchor);
      if (!geometry.measure(entries.map(({ target, borderBoxSize }) => {
        let height = borderBoxSize?.[0]?.blockSize ?? target.getBoundingClientRect().height;
        if (target.classList.contains('hunk')) {
          const margins = getComputedStyle(target);
          height += Number.parseFloat(margins.marginTop) + Number.parseFloat(margins.marginBottom);
        }
        return { index: Number((target as HTMLElement).dataset['diffRow']), height };
      }))) return;
      this.geometryRevision.update(revision => revision + 1);
      // A thumb drag or End can reach the estimated document bottom before
      // its final rows have been measured. Stay at the end as they expand.
      const next = atEnd ? geometry.top(this.rowCount()) - element.clientHeight
        : geometry.top(anchor) + Math.min(offset, geometry.top(anchor + 1) - geometry.top(anchor) - 1);
      if (Math.abs(next - top) > 0.5) {
        this.moveViewport(element, next, element.scrollLeft);
        if (owned) restore.top = this.viewportMoveFor(element)!.top;
      }
    });
    for (const row of rows) resize.observe(row.nativeElement);
    onCleanup(() => resize.disconnect());
  });

  protected pageDiff(event: KeyboardEvent): void {
    if ((event.key !== 'PageDown' && event.key !== 'PageUp') || event.defaultPrevented
        || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing
        || event.target !== event.currentTarget || !this.windowed()) return;
    const element = event.currentTarget as HTMLElement;
    // Mount the destination rows before jumping, rather than animating through
    // intermediate windows. Keep one eighth of the previous page for context.
    const top = this.viewportMoveFor(element)?.top ?? element.scrollTop;
    const distance = Math.round(element.clientHeight * 7 / 8);
    event.preventDefault();
    this.layoutAnchor = null;
    this.moveViewport(element, top + (event.key === 'PageDown' ? distance : -distance), element.scrollLeft);
  }

  protected updateDiffScroll(event: Event): void {
    if (!this.windowed()) return;
    const element = event.currentTarget as HTMLElement;
    // The browser may deliver a scroll from the previous DOM offset while
    // Angular is mounting the rows requested by a hunk jump or layout restore.
    // It does not own the viewport until that pending scroll has been applied.
    if (this.viewportMoveFor(element)) return;
    const generation = ++this.scrollGeneration;
    const top = element.scrollTop;
    if (this.layoutAnchor && Math.abs(this.layoutAnchor.top - top) > 1) this.layoutAnchor = null;
    const atEnd = top > 0 && element.scrollHeight - element.clientHeight - top <= 2;
    const lines = this.diffLines();
    this.scrollPosition.set({ lines, top, atEnd });
    const control = document.activeElement;
    const focused = control?.closest<HTMLElement>('[data-diff-row]');
    const range = this.rowWindow();
    if (!focused || !range || !element.contains(focused)) return;
    const index = Number(focused.dataset['diffRow']);
    if (index >= range.start && index < range.end) return;

    // Do not focus the scroll container while the old focused row is still
    // mounted. WebKit can re-anchor the scroll position during that handoff,
    // even with preventScroll. Restore the latest offset after recycling.
    afterNextRender({
      earlyRead: () => {
        if (element !== this.diffScroller()?.nativeElement || lines !== this.diffLines()
            || this.model().diffInsightMode() !== 'diff' || this.showingFullDocument()
            || this.viewportMoveFor(element)) return null;
        const latest = this.scrollPosition();
        return {
          generation: this.scrollGeneration,
          top: latest?.atEnd ? element.scrollHeight
            : generation === this.scrollGeneration ? top : element.scrollTop,
          left: element.scrollLeft,
        };
      },
      write: position => {
        if (!position || position.generation !== this.scrollGeneration || this.viewportMoveFor(element)
            || (document.activeElement !== document.body && document.activeElement !== control)) return;
        element.focus({ preventScroll: true });
        element.scrollTo({ top: position.top, left: position.left, behavior: 'instant' });
      },
    }, { injector: this.injector });
  }

  private rowCount(): number {
    return this.model().diffViewMode() === 'split' ? this.splitRows().length : this.diffLines().length;
  }

  private viewportMoveFor(element: HTMLElement) {
    const pending = this.pendingViewportMove;
    return pending?.element === element && pending.lines === this.diffLines()
      && pending.mode === this.model().diffViewMode() ? pending : null;
  }

  private moveViewport(element: HTMLElement, top: number, left: number): void {
    const generation = ++this.scrollGeneration;
    const geometry = this.rowOffsets();
    const maximum = geometry ? Math.max(0, geometry.top(this.rowCount()) - element.clientHeight) : top;
    top = Math.max(0, Math.min(top, maximum));
    const move = { element, lines: this.diffLines(), mode: this.model().diffViewMode(), top };
    this.pendingViewportMove = move;
    this.scrollPosition.set({ lines: move.lines, top, atEnd: top > 0 && maximum - top <= 2 });
    afterNextRender({
      write: () => {
        if (this.pendingViewportMove !== move) return;
        const current = this.viewportMoveFor(element) === move;
        this.pendingViewportMove = null;
        if (current && generation === this.scrollGeneration && element === this.diffScroller()?.nativeElement
            && this.model().diffInsightMode() === 'diff' && !this.showingFullDocument()) {
          element.scrollTo({ top, left, behavior: 'instant' });
        }
      },
    }, { injector: this.injector });
  }

  scrollToWindowHunk(hunk: number): boolean {
    this.layoutAnchor = null;
    const split = this.model().diffViewMode() === 'split';
    const rows = split ? this.splitRows() : this.diffLines();
    if (!this.windowed()) return false;
    if (this.showingFullDocument()) {
      const ownedFocus = this.fullDocument()?.nativeElement === document.activeElement;
      this.fullDocumentPatch.set(null);
      if (ownedFocus) afterNextRender(() => this.diffScroller()?.nativeElement.focus({ preventScroll: true }), { injector: this.injector });
    }
    const index = rows.findIndex(row => row.kind === 'hunk' && row.hunkIndex === hunk);
    const element = this.diffScroller()?.nativeElement;
    const geometry = this.rowOffsets();
    if (index >= 0 && element && geometry) {
      const focused = document.activeElement?.closest('[data-diff-row]');
      if (focused && element.contains(focused)) element.focus({ preventScroll: true });
      this.moveViewport(element, Math.max(0, geometry.top(index) - element.clientHeight / 2), element.scrollLeft);
    }
    return true;
  }

  restoreWindowPosition(position: {
    top: number;
    left: number;
    anchor: { attribute: string; line: string; offset: number } | null;
  }): boolean {
    if (!this.windowed()) return false;
    const geometry = this.rowOffsets();
    const element = this.diffScroller()?.nativeElement;
    if (!geometry || !element) return true;
    const { anchor } = position;
    this.layoutAnchor = null;
    let top = position.top;
    if (anchor) {
      const old = anchor.attribute === 'data-diff-old-line';
      const line = Number(anchor.line);
      const index = this.model().diffViewMode() === 'split'
        ? this.splitRows().findIndex(row => old ? row.left?.oldLine === line : row.right?.newLine === line)
        : this.diffLines().findIndex(row => old ? row.oldLine === line : row.newLine === line);
      if (index >= 0) {
        const height = geometry.top(index + 1) - geometry.top(index);
        const offset = -Math.max(1 - height, anchor.offset);
        top = geometry.top(index) + offset;
        this.layoutAnchor = { geometry, index, offset, top };
      }
    }
    this.moveViewport(element, Math.max(0, top), position.left);
    return true;
  }

  protected toggleFullDocument(): void {
    this.fullDocumentPatch.set(this.showingFullDocument() ? null : this.diffLines());
  }

  protected readonly tokenizeBlame = (text: string, path: string) => tokenizeDiffLine([{ text, changed: false }], path);

  protected readonly diffStats = computed(() => summarizeRenderedDiff(this.diffLines()));
  readonly diffHunks = computed(() => this.diffStats().hunks);
  protected readonly diffMapPaths = computed(() => {
    let added = '', removed = '';
    for (const { kind, position } of this.diffStats().marks) {
      if (kind !== 'deletion') added += `M${kind === 'mixed' ? 50 : 0} ${position}H100`;
      if (kind !== 'addition') removed += `M0 ${position}H${kind === 'mixed' ? 50 : 100}`;
    }
    return { added, removed };
  });
}
