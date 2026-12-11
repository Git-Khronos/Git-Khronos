import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  ElementRef,
  HostListener,
  inject,
  input,
  model,
  output,
  signal,
  ViewEncapsulation,
  viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { ipc } from '@git-khronos/contracts';
import { GitKhronosService, type ActivityLogEntry } from './git-khronos.service';
import { IconComponent } from './icon.component';

export type ActivityLogTab = 'application' | 'repository';

const DEFAULT_ACTIVITY_LOG_HEIGHT = 285;
const MINIMUM_ACTIVITY_LOG_HEIGHT = 176;
const ACTIVITY_LOG_TOP_CLEARANCE = 110;
const ACTIVITY_LOG_HEIGHT_KEY = 'git-khronos.ui.activity-log-height';

type RebaseComparisonRead = {
  entry: ActivityLogEntry;
  scope: string;
} & ({ phase: 'loading' } | { phase: 'ready' | 'failed'; text: string });

@Component({
  selector: 'gk-activity-log-drawer',
  imports: [DatePipe, IconComponent],
  templateUrl: './activity-log-drawer.component.html',
  encapsulation: ViewEncapsulation.None,
  styleUrl: './activity-log-drawer.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActivityLogDrawerComponent {
  protected readonly git = inject(GitKhronosService);
  private readonly lifetime = inject(DestroyRef);
  private readonly drawer = viewChild.required<ElementRef<HTMLElement>>('drawer');
  readonly tab = model.required<ActivityLogTab>();
  readonly mayTakeFocus = input.required<() => boolean>();
  readonly closed = output<void>();
  protected readonly maximumHeight = signal(this.availableHeight());
  protected readonly minimumHeight = computed(() => Math.min(MINIMUM_ACTIVITY_LOG_HEIGHT, this.maximumHeight()));
  private preferredHeight = this.readHeight();
  protected readonly height = signal(this.clampHeight(this.preferredHeight));
  private resizePointerId: number | null = null;
  private resizeOriginY = 0;
  private resizeOriginHeight = 0;

  protected readonly visibleLogs = computed(() => {
    const repositoryId = this.git.activeRepositoryId();
    return [...this.git.activityLogs()
      .filter((entry) => this.tab() === 'application'
        ? entry.repositoryId === null
        : repositoryId !== null && entry.repositoryId === repositoryId)]
      .reverse();
  });
  private readonly comparison = signal<RebaseComparisonRead | null>(null);
  private diagnosticCopyRequest = 0;
  protected readonly diagnosticFeedback = signal('');
  protected readonly diagnostics = computed(() => {
    const info = this.git.systemInfo();
    if (!info) return '';
    const version = (value: string | null) => value?.match(/^\d{1,5}(?:\.\d{1,5}){1,3}(?=$|[-.\s])/)?.[0] ?? 'Unknown';
    const available = (value: boolean) => value ? 'Available' : 'Unavailable';
    return [
      `Git Khronos: ${this.git.browserPreview() ? 'Browser preview' : version(info.appVersion)}`,
      `Runtime: ${this.git.browserPreview() ? 'Browser' : info.windowsSubsystemForLinux ? 'WSL' : 'Native desktop'}`,
      `Git: ${version(info.gitVersion)}`,
      `Minimum Git: ${version(info.minimumGitVersion)}`,
      `Git supported: ${info.gitSupported ? 'Yes' : 'No'}`,
      `Windows interop: ${available(info.windowsInteropAvailable)}`,
      `Stash hunk: ${available(info.stashHunkAvailable)}`,
    ].join('\n');
  });
  protected readonly visibleComparison = computed(() => {
    const state = this.comparison();
    return state && this.ownsComparison(state) ? state : null;
  });

  protected readonly counts = computed(() => {
    const repositoryId = this.git.activeRepositoryId();
    const entries = this.git.activityLogs();
    return {
      application: entries.filter((entry) => entry.repositoryId === null).length,
      repository: repositoryId === null ? 0 : entries.filter((entry) => entry.repositoryId === repositoryId).length,
    };
  });

  constructor() {
    afterNextRender(() => {
      if (this.mayTakeFocus()()) this.drawer().nativeElement
        .querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]:not(:disabled)')
        ?.focus({ preventScroll: true });
    });
  }

  protected clear(): void {
    this.comparison.set(null);
    this.git.clearActivityLogs(this.tab() === 'application' ? null : this.git.activeRepositoryId());
  }

  protected selectTab(tab: ActivityLogTab): void {
    if (this.tab() !== tab) {
      this.comparison.set(null);
      this.diagnosticFeedback.set('');
    }
    this.tab.set(tab);
  }

  protected retireDiagnosticCopy(): void {
    this.diagnosticCopyRequest++;
    this.diagnosticFeedback.set('');
  }

  protected async copyDiagnostics(field: HTMLTextAreaElement): Promise<void> {
    const request = ++this.diagnosticCopyRequest;
    const current = () => !this.lifetime.destroyed && request === this.diagnosticCopyRequest
      && field.isConnected && !!field.closest('details')?.open;
    this.diagnosticFeedback.set('');
    try {
      await navigator.clipboard.writeText(field.value);
      if (current()) this.diagnosticFeedback.set('Diagnostic summary copied.');
    } catch {
      if (!current()) return;
      field.focus();
      field.select();
      this.diagnosticFeedback.set('Could not copy automatically. The summary is selected for manual copy.');
    }
  }

  protected async compareRebase(entry: ActivityLogEntry): Promise<void> {
    const repoId = entry.repositoryId;
    const comparison = entry.rebaseComparison;
    if (!repoId || !comparison || this.git.browserPreview()) return;
    const state = { entry, scope: this.git.activeRepositoryReadScope(), phase: 'loading' } as const;
    if (!this.ownsComparison(state)) return;
    if (this.visibleComparison()?.entry === entry && this.visibleComparison()?.phase !== 'failed') {
      this.comparison.set(null);
      return;
    }
    this.comparison.set(state);
    const current = () => !this.lifetime.destroyed && this.comparison() === state && this.ownsComparison(state);
    try {
      const text = await ipc.compare_rebase_revisions({ repoId, comparison });
      if (current()) this.comparison.set({ ...state, phase: 'ready', text });
    } catch (error) {
      if (current()) this.comparison.set({ ...state, phase: 'failed', text: this.git.formatError(error) });
    }
  }

  private ownsComparison(state: RebaseComparisonRead): boolean {
    return this.tab() === 'repository' && this.git.activeRepositoryId() === state.entry.repositoryId
      && this.git.activeRepositoryReadScope() === state.scope && this.git.activityLogs().includes(state.entry);
  }

  protected statusLabel(status: ActivityLogEntry['status']): string {
    switch (status) {
      case 'running': return 'Running';
      case 'success': return 'Success';
      case 'error': return 'Failed';
      case 'cancelled': return 'Cancelled';
    }
  }

  protected startResize(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    this.resizePointerId = event.pointerId;
    this.resizeOriginY = event.clientY;
    this.resizeOriginHeight = this.height();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  protected resize(event: PointerEvent): void {
    if (event.pointerId !== this.resizePointerId) return;
    event.preventDefault();
    const height = this.clampHeight(this.resizeOriginHeight + this.resizeOriginY - event.clientY);
    this.preferredHeight = height;
    this.height.set(height);
  }

  protected finishResize(event: PointerEvent): void {
    if (event.pointerId !== this.resizePointerId) return;
    const handle = event.currentTarget as HTMLElement;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    this.resizePointerId = null;
    this.persistHeight();
  }

  protected resizeWithKeyboard(event: KeyboardEvent): void {
    const increments: Partial<Record<string, number>> = { ArrowUp: 24, ArrowDown: -24 };
    if (event.key === 'Home') this.setHeight(this.minimumHeight());
    else if (event.key === 'End') this.setHeight(this.maximumHeight());
    else if (event.key === 'Enter' || event.key === ' ') this.resetHeight();
    else if (increments[event.key]) this.stepHeight(increments[event.key]! * (event.shiftKey ? 2 : 1));
    else return;
    event.preventDefault();
  }

  protected stepHeight(delta: number): void {
    this.setHeight(this.height() + delta);
  }

  protected resetHeight(): void {
    this.setHeight(DEFAULT_ACTIVITY_LOG_HEIGHT);
  }

  @HostListener('window:resize')
  protected fitToViewport(): void {
    this.maximumHeight.set(this.availableHeight());
    const fitted = this.clampHeight(this.preferredHeight);
    if (fitted !== this.height()) this.height.set(fitted);
  }

  protected handleTabKey(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = [...(event.currentTarget as HTMLElement)
      .querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)')];
    if (!tabs.length) return;
    const current = Math.max(0, tabs.indexOf(document.activeElement as HTMLButtonElement));
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
    else next = (current - 1 + tabs.length) % tabs.length;
    event.preventDefault();
    const nextTab = tabs[next];
    this.selectTab(nextTab.dataset['activityTab'] === 'repository' ? 'repository' : 'application');
    queueMicrotask(() => nextTab.focus());
  }

  private setHeight(height: number): void {
    const fitted = this.clampHeight(height);
    this.preferredHeight = fitted;
    this.height.set(fitted);
    this.persistHeight();
  }

  private clampHeight(height: number): number {
    return Math.round(Math.min(this.maximumHeight(), Math.max(this.minimumHeight(), height)));
  }

  private availableHeight(): number {
    return typeof window === 'undefined'
      ? DEFAULT_ACTIVITY_LOG_HEIGHT
      : Math.max(120, window.innerHeight - ACTIVITY_LOG_TOP_CLEARANCE);
  }

  private readHeight(): number {
    if (typeof localStorage === 'undefined') return DEFAULT_ACTIVITY_LOG_HEIGHT;
    const stored = Number.parseFloat(localStorage.getItem(ACTIVITY_LOG_HEIGHT_KEY) ?? '');
    return Number.isFinite(stored) ? stored : DEFAULT_ACTIVITY_LOG_HEIGHT;
  }

  private persistHeight(): void {
    if (typeof localStorage !== 'undefined') localStorage.setItem(ACTIVITY_LOG_HEIGHT_KEY, String(this.height()));
  }
}
