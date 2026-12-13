import { TerminalBaseStylesComponent } from './terminal-base-styles.component';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  CSP_NONCE,
  ElementRef,
  HostListener,
  Injector,
  OnDestroy,
  OnInit,
  ViewChild,
  afterNextRender,
  effect,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { ipc, events, type TerminalHistory, type TerminalInfo, type ToolProfile } from '@git-khronos/contracts';
import { type UnlistenFn } from '@tauri-apps/api/event';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal, type IDisposable } from '@xterm/xterm';
import type { AppTheme } from './app-theme';
import { CONFIGURED_TOOLS } from './configured-tools.service';
import { IconComponent } from './icon.component';
import { readTerminalPins, writeTerminalPins } from './terminal-pins';
import { TerminalHistoryJournal } from './terminal-history-journal';
import { ResizePointer } from './resize-pointer';
import { shortcutAria, shortcutChords, shortcutPlatform } from './shortcut-bindings';
import {
  applyTerminalAppearance,
  terminalAppearance,
  type TerminalCursorStyle,
} from './terminal-appearance';
import {
  normalizeTerminalTabTitle,
  terminalShortcutForEvent,
  terminalTabNavigationIndex,
  terminalTabOverflowState,
  terminalTabScrollPosition,
  terminalTabStateAfterClose,
  type TerminalTabNavigationKey,
} from './terminal-tab-navigation';

const TERMINAL_PANEL_MIN_HEIGHT = 150;
const TERMINAL_PANEL_DEFAULT_HEIGHT = 280;
const TERMINAL_PANEL_VIEWPORT_ALLOWANCE = 170;
const TERMINAL_PANEL_HEIGHT_STORAGE_KEY = 'git-khronos.terminal.panel-height';
const TERMINAL_EXIT_MESSAGE = '\r\n\x1b[38;5;245m[Process exited]\x1b[0m\r\n';

interface TabMetadata {
  title: string;
  fallbackTitle: string;
  profileId: string | null;
  pinId: string | null;
  historyLimit?: 100 | 500;
}

interface SavedTab extends TabMetadata {
  id: string;
  cwd: string;
  dormant: true;
  ended: false;
}

type PanelTab = TerminalTab | SavedTab;

interface TerminalTab extends TerminalInfo, TabMetadata {
  dormant: false;
  terminal: Terminal;
  fit: FitAddon;
  input: IDisposable;
  cancelQueuedInput: () => void;
  titleChange: IDisposable;
  ended: boolean;
}

@Component({
  selector: 'gk-terminal-panel',
  imports: [IconComponent, TerminalBaseStylesComponent],
  template: `
    <gk-terminal-base-styles />
    <section [attr.id]="panelId()" class="terminal-panel" [class.inactive]="!visible()" [class.minimized]="minimized()" [class.profiles-open]="profileLauncherOpen() && terminalProfiles().length > 0 && !minimized()" [style.height.px]="minimized() ? 32 : height()" tabindex="-1" [attr.aria-label]="'Repository terminals for ' + repositoryLabel()">
      @if (!minimized()) { <div class="terminal-resizer" role="separator" tabindex="0" aria-label="Resize terminal" [attr.aria-controls]="panelId()" aria-orientation="horizontal" [attr.aria-valuemin]="terminalMinimumHeight" [attr.aria-valuemax]="maximumHeight()" [attr.aria-valuenow]="height()" [attr.aria-valuetext]="height() + ' pixels'" title="Drag or use Up/Down to resize · Shift for larger steps · Double-click to reset" (pointerdown)="beginResize($event)" (keydown)="handleResizeKeydown($event)" (dblclick)="resetHeight($event)"></div> }
      <header (pointerdown)="beginHeaderResize($event)">
        <div class="terminal-session-strip">
          <div class="terminal-tabs-shell">
            @if (tabStripOverflow()) {
              <button class="terminal-tab-scroll" type="button" aria-label="Show previous terminal tabs" title="Show previous terminal tabs" [disabled]="!canScrollTabsBack()" (click)="scrollTabs(-1)"><gk-icon name="chevron-left" [size]="11" /></button>
            }
            <div #terminalTabs class="terminal-tabs" role="tablist" aria-label="Terminal tabs" (scroll)="updateTabOverflow()">
              @if (!tabs().length) {
                <span class="terminal-empty-tab" aria-hidden="true"><gk-icon name="terminal" [size]="12" /><span>{{ opening() ? 'Starting…' : 'Terminal' }}</span></span>
              }
              @for (tab of tabs(); track tab.id) {
                <div class="terminal-tab" [class.active]="activeId() === tab.id" [class.ended]="tab.ended">
                  <button class="terminal-tab-main" type="button" role="tab" [attr.id]="tabId(tab.id)" [attr.data-terminal-tab-id]="tab.id" [attr.tabindex]="activeId() === tab.id ? 0 : -1" [attr.aria-selected]="activeId() === tab.id" [attr.aria-controls]="tabPanelId(tab.id)" title="{{ tab.title }} · {{ tab.cwd }}" (click)="activate(tab.id)" (keydown)="handleTabKeydown($event, tab.id)">
                    <gk-icon name="terminal" [size]="12" /><span>{{ tab.title }}</span>@if (tab.ended) { <i>exited</i> }
                  </button>
                  <button class="terminal-tab-action terminal-pin" type="button" [class.pinned]="!!tab.pinId" [attr.tabindex]="activeId() === tab.id ? 0 : -1"
                    [attr.aria-label]="(tab.pinId ? 'Unpin ' : 'Pin ') + tab.title" [disabled]="opening() || historyBusy()"
                    [title]="tab.historyLimit ? 'Unpin and delete saved output · keep shell open' : tab.pinId ? 'Unpin tab · keep open until exit' : 'Pin tab · restore on restart without running commands'"
                    (click)="togglePin(tab)"><gk-icon name="pin" [size]="11" /></button>
                  <button class="terminal-tab-action terminal-tab-close" type="button" [disabled]="restoringId() === tab.id || historyBusy()" [attr.tabindex]="activeId() === tab.id ? 0 : -1" [attr.aria-keyshortcuts]="activeId() === tab.id ? closeTabShortcut() : null" aria-label="Close {{ tab.title }}" [title]="tab.historyLimit ? 'Close tab and delete saved output' : closeTabTitle()" (click)="$event.stopPropagation(); closeTab(tab.id, true)"><gk-icon name="x" [size]="10" /></button>
                </div>
              }
            </div>
            @if (tabStripOverflow()) {
              <button class="terminal-tab-scroll" type="button" aria-label="Show next terminal tabs" title="Show next terminal tabs" [disabled]="!canScrollTabsForward()" (click)="scrollTabs(1)"><gk-icon name="chevron-right" [size]="11" /></button>
            }
          </div>
          <button class="new-terminal" type="button" [title]="newTabTitle()" aria-label="New terminal tab" [attr.aria-keyshortcuts]="newTabShortcut()" [disabled]="opening() || !!failedStartup() || !nativeAvailable()" (click)="openTab()"><gk-icon name="plus" [size]="12" /></button>
        </div>
        @if (terminalProfiles().length) {
          <button #profileLauncherButton class="terminal-profiles-button" type="button" aria-label="Choose terminal profile" title="Open a configured terminal profile" [attr.aria-expanded]="profileLauncherOpen() && !minimized()" [attr.aria-controls]="profileLauncherOpen() && !minimized() ? panelId() + '-profiles' : null" [disabled]="!nativeAvailable()" (click)="toggleProfileLauncher()">Profiles</button>
        }
        <button #historyButton class="terminal-history-button" type="button" aria-label="Terminal history"
          [class.recording]="!!activeHistory()" [attr.aria-expanded]="!!historyTab()"
          [title]="activeHistory() ? 'Terminal history · saving output locally' : 'Terminal history'"
          [disabled]="!activeId() || opening() || minimized()" (click)="showHistory()"><gk-icon name="history" [size]="12" /></button>
        <span class="terminal-context"><gk-icon name="repo" [size]="11" />{{ repositoryLabel() }}</span>
        <button class="external-terminal-button" type="button" aria-label="Open in system terminal" title="Open {{ repositoryLabel() }} in the system terminal" [disabled]="!nativeAvailable() || openingExternal()" [attr.aria-busy]="openingExternal()" (click)="openExternalTerminal()"><gk-icon name="external-terminal" [size]="12" /></button>
        <button type="button" [attr.aria-label]="minimized() ? 'Restore terminal' : 'Minimize terminal'" [attr.aria-expanded]="!minimized()" [attr.aria-controls]="terminalBodyId()" title="{{ minimized() ? 'Restore terminal' : 'Minimize terminal' }}" (click)="toggleMinimized()"><gk-icon [name]="minimized() ? 'chevron-up' : 'chevron-down'" [size]="12" /></button>
        <button type="button" title="Hide terminal panel" aria-label="Hide terminal panel" (click)="dismissed.emit()"><gk-icon name="x" [size]="12" /></button>
      </header>
      @if (profileLauncherOpen() && terminalProfiles().length && !minimized()) {
        <div [id]="panelId() + '-profiles'" class="terminal-profile-launcher" aria-label="Open terminal profile" (keydown.escape)="$event.preventDefault(); $event.stopPropagation(); closeProfileLauncher()">
          <label [attr.for]="panelId() + '-profile'">Terminal profile</label><select #terminalProfileSelect [id]="panelId() + '-profile'" [value]="selectedProfileId()" (change)="selectedProfileId.set($any($event.target).value); profileSelectionError.set(null)"><option value="" disabled>Choose a profile</option>@for (profile of terminalProfiles(); track profile.id) { <option [value]="profile.id">{{ profile.name }}</option> }</select>
          <span>Starts in {{ repositoryLabel() }} with the selected program and arguments.</span>
          @if (profileSelectionError(); as message) { <span role="alert">{{ message }}</span> }
          <button type="button" [disabled]="opening() || !!failedStartup() || !nativeAvailable()" (click)="openSelectedProfile()">Open terminal</button>
          <button type="button" (click)="closeProfileLauncher()">Cancel</button>
        </div>
      }
      <div #terminalBody [attr.id]="terminalBodyId()" class="terminal-body" [hidden]="minimized()">
        @if (historyTab(); as tab) {
          <section class="terminal-history" aria-label="Saved terminal output" tabindex="-1" #historyView
            (keydown.escape)="$event.stopPropagation(); closeHistory()">
            <div class="history-actions">
              <strong>Terminal history · {{ tab.fallbackTitle }}</strong>
              <button type="button" class="history-back" (click)="closeHistory()">Back to terminal</button>
              @if (!historyAvailable) {
                <span>Saving terminal output is not available on Windows.</span>
              } @else if (tab.pinId && tab.historyLimit) {
                <span>Up to {{ tab.historyLimit }} lines</span>
                <button type="button" class="history-clear" [disabled]="historyBusy()" (click)="clearHistory(tab.pinId)">Clear and turn off</button>
              } @else if (tab.pinId) {
                <button type="button" class="history-enable-100" [disabled]="historyBusy()" (click)="enableHistory(tab, 100)">Keep 100 lines</button>
                <button type="button" [disabled]="historyBusy()" (click)="enableHistory(tab, 500)">Keep 500 lines</button>
              } @else {
                <span>Pin this tab to keep its output.</span>
              }
              @if (confirmClear()) {
                <button type="button" [disabled]="historyBusy()" (click)="clearHistory(null)">Confirm clear for {{ repositoryLabel() }}</button>
                <button type="button" (click)="confirmClear.set(false)">Cancel</button>
              } @else if (historyAvailable) {
                <button type="button" [disabled]="historyBusy()" (click)="confirmClear.set(true)">Clear all history for this checkout</button>
              }
            </div>
            @if (historyAvailable) {
              <p>Current and future output may contain secrets. Saved locally without encryption until cleared, unpinned or closed. Clearing turns off saving but leaves the live screen and shell history alone.</p>
            }
            @if (historyError() || (tab.pinId && journal.failed().has(tab.pinId))) {
              <p role="alert">History could not be saved, read or cleared. Check local storage and permissions. Clearing may need a retry.</p>
            } @else if (tab.pinId && journal.saved().has(tab.pinId)) {
              <p role="status" class="history-saved">Output saved locally. Reopen this view to refresh.</p>
            }
            @if (historyData(); as data) {
              @if (data.truncated) { <p class="history-truncated">Earlier output omitted.</p> }
              @if (data.lines.length) {
                <strong>Saved output · read only</strong>
                <div class="history-lines" tabindex="0" role="region" aria-label="Read-only terminal history">
                  @for (line of data.lines; track $index) {
                    <div>@for (run of line; track $index) {<span [class.history-bold]="run.bold" [class.history-italic]="run.italic"
                      [class.history-underline]="run.underline" [style.color]="run.fg" [style.background-color]="run.bg">{{ run.text }}</span>}</div>
                  }
                </div>
              }
            }
          </section>
        }
        @if (historyError() && !historyTab()) {
          <div class="external-terminal-error" role="alert">Terminal history could not be updated. Check local storage and retry.
            <button type="button" (click)="historyError.set(false)">Dismiss</button>
          </div>
        }
        @if (pinError()) { <div class="external-terminal-error" role="alert">Could not save terminal pins. Check local storage.<button type="button" (click)="pinError.set(false)">Dismiss</button></div> }
        @if (externalError(); as message) { <div class="external-terminal-error" role="alert"><strong>System terminal unavailable</strong><span>{{ message }}</span><button type="button" (click)="externalError.set(null)">Dismiss</button></div> }
        @for (tab of tabs(); track tab.id) {
          <div class="terminal-host" role="tabpanel" [attr.id]="tabPanelId(tab.id)" [attr.aria-labelledby]="tabId(tab.id)" [attr.inert]="historyTab() ? true : null" [attr.aria-hidden]="activeId() !== tab.id || !!historyTab()" [class.active]="activeId() === tab.id" [attr.data-terminal-id]="tab.id">
            @if (tab.dormant && activeId() === tab.id && !error()) {
              <div class="terminal-saved">
                <strong>{{ tab.title }}</strong>
                <span>Restored tab · no shell running</span>
                @if (tab.profileId && !savedProfile(tab)) {
                  <span>Profile unavailable. Choose a new terminal profile or close this tab.</span>
                } @else {
                  @if (savedProfile(tab); as profile) { <span>{{ profile.name }} · {{ profile.executable }}</span> }
                  <span>Start in {{ tab.cwd }}</span>
                  <button type="button" [disabled]="opening() || !!failedStartup()" (click)="startSaved(tab)">{{ opening() ? 'Starting…' : 'Start new shell' }}</button>
                  @if (tab.cwd !== repositoryPath()) {
                    <button type="button" [disabled]="opening() || !!failedStartup()" (click)="startSaved(tab, true)">Start at repository root</button>
                  }
                }
              </div>
            }
          </div>
        }
        @if (error(); as message) { <div class="terminal-error" role="status" aria-live="polite"><strong>{{ failedCloseId() ? 'Terminal could not close' : 'Terminal unavailable' }}</strong><span>{{ message }}</span>@if (nativeAvailable()) { @if (failedCloseId(); as id) { <button type="button" (click)="closeTab(id)">Retry closing terminal</button> } @else if (savedLaunch()) { <button type="button" (click)="error.set(null)">Dismiss</button> } @else { <button type="button" (click)="openTab(retryProfile())">Try again</button> } }</div> }
        @if (opening() && !tabs().length) { <div class="terminal-loading" role="status" aria-live="polite">Starting terminal…</div> }
      </div>
    </section>
  `,
  styleUrl: './terminal-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TerminalPanelComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('profileLauncherButton') private profileLauncherButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('terminalProfileSelect') private terminalProfileSelect?: ElementRef<HTMLSelectElement>;
  @ViewChild('terminalBody') private terminalBody?: ElementRef<HTMLElement>;
  @ViewChild('terminalTabs') private terminalTabs?: ElementRef<HTMLElement>;

  readonly repositoryId = input.required<string>();
  readonly repositoryPath = input.required<string>();
  readonly repositoryActive = input(true);
  readonly restoreOnly = input(false);
  readonly repositoryLabel = input.required<string>();
  readonly visible = input(true);
  readonly nativeAvailable = input(true);
  readonly fontFamily = input('"SFMono-Regular", Consolas, "Liberation Mono", monospace');
  readonly fontSize = input(13);
  readonly lineHeight = input(1.25);
  readonly cursorStyle = input<TerminalCursorStyle>('block');
  readonly theme = input<AppTheme>('khronos');
  readonly closed = output<void>();
  readonly dismissed = output<void>();

  protected readonly profileLauncherOpen = signal(false);
  protected readonly retryProfile = signal<ToolProfile | null>(null);
  protected readonly tools = inject(CONFIGURED_TOOLS);
  protected readonly terminalProfiles = computed(() => this.tools.profiles().filter(p => p.role === 'terminal'));
  protected readonly selectedProfileId = signal('');
  protected readonly profileSelectionError = signal<string | null>(null);
  protected readonly tabs = signal<PanelTab[]>([]);
  protected readonly pinError = signal(false);
  protected readonly restoringId = signal<string | null>(null);
  protected readonly savedLaunch = signal(false);
  private hadPins = false;
  private lastSavedLayout = '';
  protected readonly activeId = signal<string | null>(null);
  protected readonly minimized = signal(false);
  protected readonly opening = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly openingExternal = signal(false);
  protected readonly externalError = signal<string | null>(null);
  protected readonly failedCloseId = signal<string | null>(null);
  protected readonly failedStartup = signal<{ id: string; message: string } | null>(null);
  protected readonly tabStripOverflow = signal(false);
  protected readonly canScrollTabsBack = signal(false);
  protected readonly canScrollTabsForward = signal(false);
  protected readonly height = signal(this.readStoredHeight());
  protected readonly terminalMinimumHeight = TERMINAL_PANEL_MIN_HEIGHT;

  private unlistenOutput?: UnlistenFn;
  private unlistenExit?: UnlistenFn;
  private resizeObserver?: ResizeObserver;
  private readonly pendingOutput = new Map<string, Uint8Array[]>();
  private readonly pendingExits = new Set<string>();
  private pendingRequestId: string | null = null;
  private resizeStartY = 0;
  private readonly resizePointer = new ResizePointer();
  private resizeStartHeight = 0;
  private resizing = false;
  private nextTabNumber = 1;
  private destroyed = false;
  private readonly closingTabs = new Set<string>();
  private readonly injector = inject(Injector);
  private readonly styleNonce = inject(CSP_NONCE, { optional: true });
  private finishPendingRender?: () => void;

  protected readonly historyAvailable = !/^win/i.test(navigator.platform);
  protected readonly journal = new TerminalHistoryJournal(() => this.repositoryId());
  private readonly historyId = signal<string | null>(null);
  protected readonly historyTab = computed(() => this.historyId() === this.activeId()
    ? this.tabs().find(tab => tab.id === this.historyId()) : undefined);
  protected readonly historyBusy = signal(false);
  protected readonly confirmClear = signal(false);
  protected readonly historyError = signal(false);
  protected readonly historyData = signal<TerminalHistory | null>(null);
  protected readonly activeHistory = computed(() => this.tabs().find(tab => tab.id === this.activeId())?.historyLimit);
  @ViewChild('historyView') private historyView?: ElementRef<HTMLElement>;
  @ViewChild('historyButton') private historyButton?: ElementRef<HTMLButtonElement>;

  protected async showHistory(): Promise<void> {
    if (this.historyTab()) { this.closeHistory(); return; }
    const tab = this.tabs().find(item => item.id === this.activeId());
    if (!tab || this.historyBusy() || this.closingTabs.has(tab.id)) return;
    this.profileLauncherOpen.set(false);
    this.historyError.set(false);
    this.historyData.set(null);
    this.confirmClear.set(false);
    this.historyId.set(tab.id);
    afterNextRender(() => this.historyView?.nativeElement.focus(), { injector: this.injector });
    if (!tab.historyLimit || !tab.pinId) return;
    this.historyBusy.set(true);
    try {
      const data = await this.journal.read(tab.pinId);
      if (this.historyTab()?.pinId === tab.pinId) {
        this.historyData.set(data);
        if (!data) this.historyError.set(true);
      }
    } catch { this.historyError.set(true); }
    finally { this.historyBusy.set(false); }
  }

  protected closeHistory(): void {
    this.historyId.set(null);
    this.historyData.set(null);
    this.historyButton?.nativeElement.focus();
  }

  protected async enableHistory(tab: PanelTab, limit: 100 | 500): Promise<void> {
    if (!tab.pinId || tab.historyLimit || this.historyBusy() || this.closingTabs.has(tab.id)) return;
    this.historyBusy.set(true);
    this.historyError.set(false);
    try {
      await this.journal.enable(tab.pinId);
      if (this.destroyed) return;
      this.tabs.update(tabs => tabs.map(item => item.id === tab.id ? { ...item, historyLimit: limit } : item));
      if (!this.persistPins()) {
        this.tabs.update(tabs => tabs.map(item => item.id === tab.id ? { ...item, historyLimit: undefined } : item));
        await this.journal.clear(tab.pinId);
        return;
      }
      if (!tab.dormant) this.journal.observe(tab.pinId, tab.terminal, limit);
    } catch { this.historyError.set(true); }
    finally { this.historyBusy.set(false); }
  }

  protected async clearHistory(pinId: string | null): Promise<boolean> {
    if (this.historyBusy()) return false;
    this.historyBusy.set(true);
    this.historyError.set(false);
    this.confirmClear.set(false);
    this.historyData.set(null);
    try {
      await this.journal.clear(pinId);
      if (this.destroyed) return false;
      this.tabs.update(tabs => tabs.map(item => item.historyLimit && (!pinId || item.pinId === pinId)
        ? { ...item, historyLimit: undefined } : item));
      return this.persistPins();
    } catch {
      this.historyError.set(true);
      return false;
    } finally { this.historyBusy.set(false); }
  }

  @HostListener('window:blur')
  protected savePendingHistory(): void { this.journal.flush(); }

  constructor() {
    effect(() => {
      if (this.historyId() && (!this.visible() || this.minimized() || this.historyId() !== this.activeId())) {
        this.historyId.set(null);
        this.historyData.set(null);
      }
    });
    effect(() => {
      if (this.profileLauncherOpen() && !this.terminalProfiles().length) this.profileLauncherOpen.set(false);
    });
    effect(() => {
      if (this.visible()) setTimeout(() => {
        this.fitActive();
        this.focusActive();
      });
    });
    effect(() => {
      if (this.repositoryActive() && !this.destroyed) this.persistPins();
    });
    effect(() => {
      const tabs = this.tabs();
      applyTerminalAppearance(tabs.flatMap((tab) => tab.dormant ? [] : [tab.terminal]), terminalAppearance({
        theme: this.theme(),
        cursorStyle: this.cursorStyle(),
        fontFamily: this.fontFamily(),
        fontSize: this.fontSize(),
        lineHeight: this.lineHeight(),
      }));
      if (tabs.length) setTimeout(() => this.fitActive());
    });
  }

  ngOnInit(): void {
    if (!this.nativeAvailable()) return;
    const saved = readTerminalPins(this.repositoryPath());
    if (!saved) return;
    this.hadPins = true;
    const tabs = saved.tabs.map((pin): SavedTab => ({
      ...pin, id: 'saved-' + crypto.randomUUID(), pinId: pin.id, fallbackTitle: pin.title, dormant: true, ended: false,
    }));
    this.tabs.set(tabs);
    this.nextTabNumber = tabs.length + 1;
    this.lastSavedLayout = JSON.stringify(saved);
    this.activeId.set((tabs.find(tab => tab.pinId === saved.activeId) ?? tabs[0]).id);
    this.minimized.set(saved.minimized);
    this.height.set(this.clampHeight(saved.height));
  }

  private persistPins(): boolean {
    const active = this.activeId();
    const tabs = this.tabs();
    const pins = tabs.flatMap(tab => tab.pinId ? [{
      id: tab.pinId, profileId: tab.profileId, title: tab.fallbackTitle, cwd: tab.cwd, historyLimit: tab.historyLimit,
    }] : []);
    if (!pins.length && !this.hadPins) return true;
    const layout = {
      tabs: pins, activeId: tabs.find(tab => tab.id === active)?.pinId ?? null,
      visible: this.repositoryActive() ? this.visible() : readTerminalPins(this.repositoryPath())?.visible ?? false,
      minimized: this.minimized(), height: this.height(),
    };
    // Shell title events are not layout edits. Avoid writing storage on each prompt.
    const signature = JSON.stringify(layout);
    if (this.lastSavedLayout === signature) return true;
    const saved = writeTerminalPins(this.repositoryPath(), layout);
    if (saved) {
      this.lastSavedLayout = signature;
      this.hadPins = pins.length > 0;
    }
    this.pinError.set(!saved);
    return saved;
  }

  protected async togglePin(tab: PanelTab): Promise<void> {
    if (this.opening() || this.historyBusy() || this.closingTabs.has(tab.id)) return;
    if (tab.pinId && tab.historyLimit && !await this.clearHistory(tab.pinId)) return;
    const prior = this.tabs();
    this.tabs.set(prior.map(t => t.id === tab.id ? { ...t, pinId: t.pinId ? null : crypto.randomUUID() } : t));
    if (!this.persistPins()) this.tabs.set(prior);
    else if (!tab.dormant && !tab.pinId) this.scheduleDirectory(tab.id);
  }

  private readonly directoryChecks = new Map<string, { timer: number; again: boolean }>();

  // Coalesce output from a busy terminal. Only one request may be outstanding
  // per pinned tab; a late response must not update a different pin.
  private scheduleDirectory(id: string): void {
    const pending = this.directoryChecks.get(id);
    if (pending) { pending.again = true; return; }
    const check = { timer: 0, again: false };
    this.directoryChecks.set(id, check);
    check.timer = window.setTimeout(async () => {
      check.again = false;
      const tab = this.tabs().find(item => item.id === id);
      try {
        if (!tab?.pinId || tab.dormant || tab.ended) return;
        const cwd = await ipc.terminal_working_directory({
          repoId: this.repositoryId(), sessionId: id,
        }).catch(() => null);
        if (!cwd || this.destroyed || cwd === tab.cwd) return;
        const current = this.tabs().find(item => item.id === id);
        if (!current || current.pinId !== tab.pinId || current.ended) return;
        this.tabs.update(tabs => tabs.map(item => item === current ? { ...item, cwd } : item));
        if (!this.repositoryActive()) {
          // A repository switch must not persist the temporarily hidden panel.
          const path = this.repositoryPath();
          const layout = readTerminalPins(path);
          const pin = layout?.tabs.find(item => item.id === tab.pinId);
          if (!layout || !pin) return;
          pin.cwd = cwd;
          if (writeTerminalPins(path, layout)) this.lastSavedLayout = JSON.stringify(layout);
          else this.pinError.set(true);
        }
      } finally {
        this.directoryChecks.delete(id);
        if (!this.destroyed && check.again) this.scheduleDirectory(id);
      }
    }, 350);
  }

  protected savedProfile(tab: SavedTab): ToolProfile | undefined {
    return this.terminalProfiles().find(profile => profile.id === tab.profileId);
  }

  protected startSaved(tab: SavedTab, atRoot = false): void {
    if (!this.tabs().includes(tab) || !this.visible() || !this.repositoryActive()) return;
    const profile = this.savedProfile(tab);
    if (tab.profileId && !profile) return;
    void this.openTab(profile ?? null, tab, atRoot);
  }

  async ngAfterViewInit(): Promise<void> {
    if (!this.nativeAvailable()) {
      this.error.set('Terminal sessions are available in the desktop app.');
      return;
    }
    this.resizeObserver = new ResizeObserver(() => {
      this.fitActive();
      const activeId = this.activeId();
      if (activeId) this.revealTab(activeId);
      else this.updateTabOverflow();
    });
    if (this.terminalBody) this.resizeObserver.observe(this.terminalBody.nativeElement);
    if (this.terminalTabs) this.resizeObserver.observe(this.terminalTabs.nativeElement);
    // A pin restores intent only. Never interpret a missing pin as permission to launch.
    if (!this.tabs().length && !this.restoreOnly()) await this.openTab();
  }

  private async ensureListeners(): Promise<void> {
    if (this.unlistenExit) return;
    const output = await events.terminalOutput.listen(({ payload }) => {
      if (this.destroyed) return;
      const pending = this.pendingOutput.get(payload.sessionId);
      if (pending) pending.push(new Uint8Array(payload.data));
      else {
        const tab = this.tabs().find((candidate) => candidate.id === payload.sessionId);
        if (tab && !tab.dormant) {
          tab.terminal.write(new Uint8Array(payload.data));
          if (tab.pinId) this.scheduleDirectory(tab.id);
        }
        else if (this.pendingRequestId && payload.requestId === this.pendingRequestId) {
          this.pendingOutput.set(payload.sessionId, [new Uint8Array(payload.data)]);
        }
      }
    });
    if (this.destroyed) { output(); return; }
    this.unlistenOutput = output;
    try {
      const exit = await events.terminalExit.listen(({ payload }) => {
        if (this.destroyed) return;
        const tab = this.tabs().find((tab) => tab.id === payload.sessionId);
        if (!tab) {
          if (this.pendingRequestId && payload.requestId === this.pendingRequestId) this.pendingExits.add(payload.sessionId);
          return;
        }
        if (tab.dormant || tab.ended) return;
        this.tabs.update((tabs) => tabs.map((tab) => !tab.dormant && tab.id === payload.sessionId ? { ...tab, ended: true } : tab));
        if (!this.pendingOutput.has(tab.id)) tab.terminal.write(TERMINAL_EXIT_MESSAGE);
      });
      if (this.destroyed) exit();
      else this.unlistenExit = exit;
    } catch (cause) {
      this.unlistenOutput?.();
      this.unlistenOutput = undefined;
      throw cause;
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.journal.destroy();
    for (const check of this.directoryChecks.values()) clearTimeout(check.timer);
    this.directoryChecks.clear();
    this.finishPendingRender?.();
    this.finishPendingRender = undefined;
    this.finishResize();
    this.unlistenOutput?.();
    this.unlistenOutput = undefined;
    this.unlistenExit?.();
    this.resizeObserver?.disconnect();
    for (const tab of this.tabs()) {
      if (tab.dormant) continue;
      this.disposeResources([tab.input, tab.titleChange, tab.terminal]);
      void ipc.close_terminal({ sessionId: tab.id }).catch(() => undefined);
    }
    const failedStartup = this.failedStartup();
    if (failedStartup) void ipc.close_terminal({ sessionId: failedStartup.id }).catch(() => undefined);
    this.failedStartup.set(null);
    this.tabs.set([]);
    this.pendingOutput.clear();
    this.pendingExits.clear();
  }

  protected async openExternalTerminal(): Promise<void> {
    if (!this.nativeAvailable() || this.openingExternal()) return;
    this.openingExternal.set(true);
    this.externalError.set(null);
    try {
      await ipc.open_external_terminal({ repoId: this.repositoryId() });
    } catch (cause: unknown) {
      if (this.destroyed) return;
      const hint = cause && typeof cause === 'object' && 'hint' in cause && cause.hint ? ` ${String(cause.hint)}` : '';
      this.externalError.set(`${this.errorMessage(cause)}${hint}`);
      this.minimized.set(false);
    } finally {
      this.openingExternal.set(false);
    }
  }

  protected toggleProfileLauncher(): void {
    if (this.historyTab()) this.closeHistory();
    if (this.profileLauncherOpen()) { this.closeProfileLauncher(); return; }
    this.selectedProfileId.set(this.terminalProfiles()[0]?.id ?? '');
    this.profileSelectionError.set(null);
    this.profileLauncherOpen.set(true);
    this.minimized.set(false);
    afterNextRender(() => { if (!this.destroyed) this.terminalProfileSelect?.nativeElement.focus(); }, { injector: this.injector });
  }

  protected closeProfileLauncher(): void {
    this.profileLauncherOpen.set(false);
    this.profileLauncherButton?.nativeElement.focus();
  }

  protected openSelectedProfile(): void {
    const profile = this.terminalProfiles().find((p) => p.id === this.selectedProfileId());
    if (!profile) {
      this.selectedProfileId.set('');
      this.profileSelectionError.set('The selected profile is no longer available. Choose another profile.');
      return;
    }
    void this.openTab(profile);
  }

  protected async openTab(profile: ToolProfile | null = this.tools.defaultTerminal(), saved?: SavedTab, atRoot = false): Promise<void> {
    if (this.destroyed) return;
    if (!this.nativeAvailable()) {
      this.error.set('Terminal sessions are available in the desktop app.');
      return;
    }
    if (this.opening() || this.failedStartup() || this.historyBusy()) return;
    this.opening.set(true);
    this.restoringId.set(saved?.id ?? null);
    this.savedLaunch.set(!!saved);
    const selectedProfile = profile ? structuredClone(profile) : null;
    this.retryProfile.set(selectedProfile);
    this.error.set(null);
    this.failedCloseId.set(null);
    let nativeSession: TerminalInfo | null = null;
    let createdTerminal: Terminal | undefined;
    let createdInput: IDisposable | undefined;
    let createdTitleChange: IDisposable | undefined;
    try {
      await this.ensureListeners();
      if (this.destroyed || (saved && (!this.visible() || !this.repositoryActive()))) return;
      this.pendingRequestId = crypto.randomUUID();
      const args = {
        repoId: this.repositoryId(), rows: 24, cols: 80, requestId: this.pendingRequestId,
        ...(saved && !atRoot && saved.cwd !== this.repositoryPath() ? { cwd: saved.cwd } : {}),
      };
      const info = selectedProfile ? await ipc.open_configured_terminal({ ...args, profile: selectedProfile })
        : await ipc.open_terminal(args);
      this.pendingRequestId = null;
      if (selectedProfile) this.profileLauncherOpen.set(false);
      nativeSession = info;
      if (this.destroyed) {
        await ipc.close_terminal({ sessionId: info.id }).catch(() => undefined);
        return;
      }
      for (const id of this.pendingOutput.keys()) {
        if (id !== info.id) this.pendingOutput.delete(id);
      }
      // The queue owns delivery until mount, even if no output preceded the reply.
      if (!this.pendingOutput.has(info.id)) this.pendingOutput.set(info.id, []);
      const terminal = new Terminal({
        allowProposedApi: false,
        cursorBlink: true,
        scrollback: 5000,
        ...terminalAppearance({
          theme: this.theme(),
          cursorStyle: this.cursorStyle(),
          fontFamily: this.fontFamily(),
          fontSize: this.fontSize(),
          lineHeight: this.lineHeight(),
        }),
      });
      createdTerminal = terminal;
      // xterm may claim function keys and send them to the PTY before
      // they bubble to the document. Reserve only the panel's own chords.
      terminal.attachCustomKeyEventHandler((event) => {
        if (event.type !== 'keydown') return true;
        this.handleTerminalShortcut(event);
        return !event.defaultPrevented;
      });
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      let inputTail = Promise.resolve();
      let inputEpoch = 0;
      const input = terminal.onData((data) => {
        const current = this.tabs().find((tab) => tab.id === info.id);
        if (this.destroyed || !current || current.ended || this.closingTabs.has(info.id)) return;
        const epoch = inputEpoch;
        inputTail = inputTail.then(async () => {
          const tab = this.tabs().find((candidate) => candidate.id === info.id);
          if (epoch !== inputEpoch || this.destroyed || !tab || tab.ended || this.closingTabs.has(info.id)) return;
          await ipc.write_terminal({ sessionId: info.id, data: [...new TextEncoder().encode(data)] });
        }).catch((cause: unknown) => {
          // A failed write may have sent a prefix. Never replay it or dispatch
          // its queued suffix as a new command after an uncertain failure.
          inputEpoch += 1;
          const tab = this.tabs().find((candidate) => candidate.id === info.id);
          if (!this.destroyed && tab && !tab.ended && !this.closingTabs.has(info.id)) {
            this.failedCloseId.set(null);
            this.error.set(this.errorMessage(cause));
          }
        });
      });
      createdInput = input;
      while (!saved && this.tabs().some(tab => tab.fallbackTitle === `${info.label} ${this.nextTabNumber}`)) {
        this.nextTabNumber += 1;
      }
      const fallbackTitle = saved?.fallbackTitle ?? `${info.label} ${this.nextTabNumber++}`;
      const titleChange = terminal.onTitleChange((title) => this.updateTabTitle(info.id, title));
      createdTitleChange = titleChange;
      const tab: TerminalTab = {
        ...info, dormant: false, profileId: selectedProfile?.id ?? null, pinId: saved?.pinId ?? null, historyLimit: saved?.historyLimit,
        title: fallbackTitle, fallbackTitle, terminal, fit, input, cancelQueuedInput: () => { inputEpoch += 1; },
        titleChange, ended: this.pendingExits.has(info.id),
      };
      this.pendingExits.clear();
      this.tabs.update(tabs => saved ? tabs.map(item => item === saved ? tab : item) : [...tabs, tab]);
      if (!saved || this.activeId() === saved.id) this.activeId.set(tab.id);
      // Mount within this transaction, after Angular has created the host.
      // Destruction resolves the wait too; ngOnDestroy already owns cleanup.
      await new Promise<void>((resolve) => {
        this.finishPendingRender = resolve;
        afterNextRender(() => {
          this.finishPendingRender = undefined;
          resolve();
        }, { injector: this.injector });
      });
      if (!this.destroyed) this.mount(tab);
    } catch (cause: unknown) {
      const message = this.errorMessage(cause);
      if (nativeSession) {
        const id = nativeSession.id;
        const tabs = this.tabs();
        const state = terminalTabStateAfterClose(tabs.map((tab) => tab.id), this.activeId(), id);
        if (saved) {
          this.tabs.set(tabs.map(tab => tab.id === id ? saved : tab));
          if (this.activeId() === id) this.activeId.set(saved.id);
        } else {
          this.tabs.set(tabs.filter((tab) => tab.id !== id));
          this.activeId.set(state.activeId);
        }
        this.disposeResources([createdInput, createdTitleChange, createdTerminal]);
        this.failedStartup.set({ id, message });
        await this.closeFailedStartup();
      } else if (!this.destroyed) {
        this.failedCloseId.set(null);
        this.error.set(message);
      }
    } finally {
      this.finishPendingRender = undefined;
      this.pendingRequestId = null;
      this.pendingOutput.clear();
      this.pendingExits.clear();
      this.opening.set(false);
      this.restoringId.set(null);
    }
  }

  protected activate(id: string): void {
    this.activateTab(id, true);
  }

  protected updateTabOverflow(): void {
    const container = this.terminalTabs?.nativeElement;
    if (!container) return;
    const state = terminalTabOverflowState({
      scrollPosition: container.scrollLeft,
      viewportWidth: container.clientWidth,
      contentWidth: container.scrollWidth,
    });
    this.tabStripOverflow.set(state.overflowing);
    this.canScrollTabsBack.set(state.canScrollBack);
    this.canScrollTabsForward.set(state.canScrollForward);
  }

  protected scrollTabs(direction: -1 | 1): void {
    const container = this.terminalTabs?.nativeElement;
    if (!container) return;
    container.scrollBy({ left: direction * Math.max(118, Math.round(container.clientWidth * 0.72)) });
    this.updateTabOverflow();
  }

  protected handleTabKeydown(event: KeyboardEvent, id: string): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = this.tabs();
    const index = terminalTabNavigationIndex(
      tabs.length,
      tabs.findIndex((tab) => tab.id === id),
      event.key as TerminalTabNavigationKey,
    );
    if (index === null) return;
    event.preventDefault();
    event.stopPropagation();
    this.activateTab(tabs[index].id, false);
  }

  protected newTabShortcut(): string { return shortcutAria('terminalNew', shortcutPlatform(navigator.platform)); }
  protected closeTabShortcut(): string { return shortcutAria('terminalClose', shortcutPlatform(navigator.platform)); }
  protected newTabTitle(): string { return `New terminal tab (${shortcutChords('terminalNew', shortcutPlatform(navigator.platform))[0].keys.join('+')})`; }
  protected closeTabTitle(): string { return `Close terminal tab (${shortcutChords('terminalClose', shortcutPlatform(navigator.platform))[0].keys.join('+')})`; }

  @HostListener('document:keydown', ['$event'])
  protected handleTerminalShortcut(event: KeyboardEvent): void {
    if (!this.visible() || event.defaultPrevented || event.isComposing || event.getModifierState('AltGraph')
      || (event.target instanceof Element && event.target.closest('[aria-modal="true"]'))) return;
    const shortcut = terminalShortcutForEvent(event, shortcutPlatform(navigator.platform),
      event.target instanceof Element && !!event.target.closest('gk-terminal-panel'));
    if (!shortcut) return;
    if (shortcut === 'new') {
      if (!this.nativeAvailable()) return;
      event.preventDefault();
      event.stopPropagation();
      void this.openTab();
      return;
    }
    if (shortcut === 'close') {
      event.preventDefault();
      event.stopPropagation();
      this.closeActive();
      return;
    }
    const tabs = this.tabs();
    const index = terminalTabNavigationIndex(
      tabs.length,
      tabs.findIndex((tab) => tab.id === this.activeId()),
      shortcut === 'previous' ? 'ArrowLeft' : 'ArrowRight',
    );
    if (index === null) return;
    event.preventDefault();
    event.stopPropagation();
    this.activateTab(tabs[index].id, true);
  }

  protected tabId(id: string): string {
    return `${this.panelId()}-tab-${this.domIdPart(id)}`;
  }

  protected tabPanelId(id: string): string {
    return `${this.panelId()}-content-${this.domIdPart(id)}`;
  }

  protected terminalBodyId(): string {
    return `${this.panelId()}-body`;
  }

  private activateTab(id: string, focusTerminal: boolean): void {
    this.activeId.set(id);
    this.minimized.set(false);
    setTimeout(() => {
      this.revealTab(id);
      this.fitActive();
      if (focusTerminal) this.focusActive();
      else this.focusTab(id);
    });
  }

  private updateTabTitle(id: string, title: string): void {
    let changed = false;
    this.tabs.update((tabs) => tabs.map((tab) => {
      if (tab.dormant || tab.id !== id) return tab;
      const nextTitle = normalizeTerminalTabTitle(title, tab.fallbackTitle);
      if (nextTitle === tab.title) return tab;
      changed = true;
      return { ...tab, title: nextTitle };
    }));
    if (changed) setTimeout(() => {
      if (this.activeId() === id) this.revealTab(id);
      else this.updateTabOverflow();
    });
  }

  protected async closeTab(id: string, focusReplacementTab = false): Promise<void> {
    const requested = this.tabs().find((tab) => tab.id === id);
    if (this.closingTabs.has(id)) return;
    if (!requested) {
      if (this.failedStartup()?.id === id) await this.closeFailedStartup();
      return;
    }
    // A refused close must not allow old queued keystrokes to become commands
    // once the closing flag is cleared. Only explicit new input may resume.
    if (this.restoringId() === id || this.historyBusy()) return;
    if (!requested.dormant) requested.cancelQueuedInput();
    this.closingTabs.add(id);
    if (this.failedCloseId() === id) {
      this.failedCloseId.set(null);
      this.error.set(null);
    }
    try {
      if (!requested.dormant) await ipc.close_terminal({ sessionId: id });
      if (requested.pinId && requested.historyLimit && !await this.clearHistory(requested.pinId)) {
        throw new Error('Could not clear the saved output. Retry to remove this tab.');
      }
    } catch (cause: unknown) {
      this.closingTabs.delete(id);
      if (!this.destroyed && this.tabs().some((tab) => tab.id === id)) {
        this.failedCloseId.set(id);
        this.error.set(this.errorMessage(cause));
      }
      return;
    }
    if (this.destroyed) { this.closingTabs.delete(id); return; }
    // Other tabs may have opened or closed while the native request was in flight.
    // Never restore a snapshot captured before that request.
    const tabs = this.tabs();
    const closingIndex = tabs.findIndex((candidate) => candidate.id === id);
    const tab = tabs[closingIndex];
    if (!tab) { this.closingTabs.delete(id); return; }
    if (!tab.dormant) this.disposeResources([tab.input, tab.titleChange, tab.terminal]);
    const state = terminalTabStateAfterClose(tabs.map((candidate) => candidate.id), this.activeId(), id);
    const remaining = tabs.filter((candidate) => candidate.id !== id);
    this.tabs.set(remaining);
    this.closingTabs.delete(id);
    this.pendingOutput.delete(id);
    this.activeId.set(state.activeId);
    if (tab.pinId) this.persistPins();
    const active = remaining.find((candidate) => candidate.id === state.activeId) ?? null;
    if (!remaining.length) this.closed.emit();
    else setTimeout(() => {
      if (active) this.revealTab(active.id);
      this.fitActive();
      if (focusReplacementTab && active) this.focusTab(active.id);
      else this.focusActive();
    });
  }

  protected closeActive(): void {
    const id = this.activeId();
    if (id) void this.closeTab(id);
    else this.closed.emit();
  }

  private async closeFailedStartup(): Promise<void> {
    const failed = this.failedStartup();
    if (!failed || this.closingTabs.has(failed.id)) return;
    this.closingTabs.add(failed.id);
    this.failedCloseId.set(null);
    this.error.set(null);
    try {
      await ipc.close_terminal({ sessionId: failed.id });
      if (this.destroyed) return;
      this.failedStartup.set(null);
      // Cleanup succeeded, but creating the screen did not. Keep the original
      // failure visible and let the user explicitly try a fresh session.
      this.error.set(failed.message);
    } catch (cause: unknown) {
      if (!this.destroyed) {
        this.failedCloseId.set(failed.id);
        this.error.set(`${failed.message} Cleanup also failed: ${this.errorMessage(cause)}`);
      }
    } finally {
      this.closingTabs.delete(failed.id);
    }
  }

  private disposeResources(resources: readonly (IDisposable | undefined)[]): void {
    for (const resource of resources) {
      try { resource?.dispose(); } catch {
        // One renderer teardown failure must not skip the remaining resources
        // or prevent the native process from being closed.
      }
    }
  }

  protected toggleMinimized(): void {
    this.minimized.update((minimized) => !minimized);
    if (!this.minimized()) setTimeout(() => {
      this.fitActive();
      this.focusActive();
    });
  }

  protected beginResize(event: PointerEvent): void {
    if (!this.resizePointer.begin(event, 'row-resize')) return;
    this.resizing = true;
    this.resizeStartY = event.clientY;
    this.resizeStartHeight = this.height();
  }

  /** Empty header space doubles as a larger drag target than the edge handle. */
  protected beginHeaderResize(event: PointerEvent): void {
    if (this.minimized()) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('button, select, input, a, .terminal-tab')) return;
    this.beginResize(event);
  }

  @HostListener('document:pointermove', ['$event'])
  protected resize(event: PointerEvent): void {
    if (!this.resizing || !this.resizePointer.matches(event)) return;
    this.height.set(this.clampHeight(this.resizeStartHeight + this.resizeStartY - event.clientY));
  }

  @HostListener('document:pointerup', ['$event'])
  @HostListener('document:pointercancel', ['$event'])
  @HostListener('document:lostpointercapture', ['$event'])
  @HostListener('window:blur')
  protected finishResize(event?: PointerEvent): void {
    if (!this.resizePointer.finish(event)) return;
    this.resizing = false;
    this.storeHeight();
    this.fitActive();
    this.updateTabOverflow();
  }

  @HostListener('window:resize')
  protected handleWindowResize(): void {
    this.finishResize();
    const height = this.clampHeight(this.height());
    if (height !== this.height()) {
      this.height.set(height);
      this.storeHeight();
    }
    setTimeout(() => {
      this.fitActive();
      const activeId = this.activeId();
      if (activeId) this.revealTab(activeId);
      else this.updateTabOverflow();
    });
  }

  protected handleResizeKeydown(event: KeyboardEvent): void {
    const step = event.shiftKey ? 32 : 10;
    let height: number;
    switch (event.key) {
      case 'ArrowUp': height = this.height() + step; break;
      case 'ArrowDown': height = this.height() - step; break;
      case 'Home': height = TERMINAL_PANEL_MIN_HEIGHT; break;
      case 'End': height = this.maximumHeight(); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.height.set(this.clampHeight(height));
    this.storeHeight();
    setTimeout(() => this.fitActive());
  }

  protected resetHeight(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.height.set(this.clampHeight(TERMINAL_PANEL_DEFAULT_HEIGHT));
    try {
      localStorage.removeItem(TERMINAL_PANEL_HEIGHT_STORAGE_KEY);
    } catch {
      // The default remains restored for this session.
    }
    setTimeout(() => this.fitActive());
  }

  protected maximumHeight(): number {
    return Math.max(TERMINAL_PANEL_MIN_HEIGHT, window.innerHeight - TERMINAL_PANEL_VIEWPORT_ALLOWANCE);
  }

  protected panelId(): string {
    return `repository-terminal-panel-${this.domIdPart(this.repositoryId())}`;
  }

  private mount(tab: TerminalTab): void {
    const current = this.tabs().find((candidate) => candidate.id === tab.id);
    if (this.destroyed || !current) return;
    const host = this.terminalBody?.nativeElement.querySelector<HTMLElement>(`[data-terminal-id="${tab.id}"]`);
    if (!host) throw new Error('The terminal screen could not be created.');
    if (host.childElementCount) return;
    if (this.styleNonce) {
      // xterm creates its theme and sizing styles without a CSP nonce. Attach
      // them only after assigning Angular's nonce, then remeasure in the live DOM.
      const stagingHost = host.ownerDocument.createElement('div');
      tab.terminal.open(stagingHost);
      const terminalElement = tab.terminal.element;
      if (!terminalElement) throw new Error('The terminal screen could not be created.');
      for (const style of terminalElement.querySelectorAll('style')) style.nonce = this.styleNonce;
      host.appendChild(terminalElement);
      tab.terminal.resize(tab.terminal.cols, tab.terminal.rows);
    } else {
      tab.terminal.open(host);
    }
    for (const bytes of this.pendingOutput.get(tab.id) ?? []) tab.terminal.write(bytes);
    this.pendingOutput.delete(tab.id);
    if (tab.pinId) this.scheduleDirectory(tab.id);
    if (tab.pinId && tab.historyLimit) this.journal.observe(tab.pinId, tab.terminal, tab.historyLimit);
    if (current.ended) tab.terminal.write(TERMINAL_EXIT_MESSAGE);
    this.revealTab(tab.id);
    this.fitActive();
    if (this.visible() && !this.minimized() && this.activeId() === tab.id) tab.terminal.focus();
  }

  private fitActive(): void {
    const tab = this.tabs().find((candidate) => candidate.id === this.activeId());
    if (!tab || tab.dormant || this.minimized()) return;
    try {
      tab.fit.fit();
      if (!tab.ended) void ipc.resize_terminal({ sessionId: tab.id, rows: tab.terminal.rows, cols: tab.terminal.cols })
        .catch(() => undefined);
    } catch {
      // The terminal can be between Angular layout frames while switching tabs.
    }
  }

  private focusActive(): void {
    if (this.historyTab()) return;
    const tab = this.tabs().find(tab => tab.id === this.activeId());
    if (tab && !tab.dormant && this.visible() && !this.minimized()) tab.terminal.focus();
  }

  private focusTab(id: string): void {
    const tab = Array.from(this.terminalTabs?.nativeElement
      .querySelectorAll<HTMLElement>('[data-terminal-tab-id]') ?? [])
      .find((candidate) => candidate.dataset['terminalTabId'] === id);
    tab?.focus({ preventScroll: true });
  }

  private revealTab(id: string): void {
    const container = this.terminalTabs?.nativeElement;
    const tab = Array.from(container?.querySelectorAll<HTMLElement>('[data-terminal-tab-id]') ?? [])
      .find((candidate) => candidate.dataset['terminalTabId'] === id);
    if (!container || !tab) return;
    const containerBounds = container.getBoundingClientRect();
    const tabBounds = tab.closest<HTMLElement>('.terminal-tab')?.getBoundingClientRect()
      ?? tab.getBoundingClientRect();
    const target = terminalTabScrollPosition({
      containerStart: containerBounds.left,
      containerEnd: containerBounds.right,
      tabStart: tabBounds.left,
      tabEnd: tabBounds.right,
      scrollPosition: container.scrollLeft,
      maximumScrollPosition: Math.max(0, container.scrollWidth - container.clientWidth),
    });
    if (target !== null) container.scrollTo({ left: target });
    this.updateTabOverflow();
  }

  private domIdPart(value: string): string {
    return value.replace(/[^a-zA-Z0-9_-]/g, '-');
  }

  private clampHeight(height: number): number {
    return Math.round(Math.max(TERMINAL_PANEL_MIN_HEIGHT, Math.min(this.maximumHeight(), height)));
  }

  private readStoredHeight(): number {
    try {
      const value = Number(localStorage.getItem(TERMINAL_PANEL_HEIGHT_STORAGE_KEY));
      return Number.isFinite(value) && value >= TERMINAL_PANEL_MIN_HEIGHT
        ? this.clampHeight(value)
        : this.clampHeight(TERMINAL_PANEL_DEFAULT_HEIGHT);
    } catch {
      return this.clampHeight(TERMINAL_PANEL_DEFAULT_HEIGHT);
    }
  }

  private storeHeight(): void {
    try {
      localStorage.setItem(TERMINAL_PANEL_HEIGHT_STORAGE_KEY, String(this.height()));
    } catch {
      // The resized height still applies for this session.
    }
  }

  private errorMessage(cause: unknown): string {
    if (typeof cause === 'string') return cause;
    if (cause && typeof cause === 'object' && 'message' in cause) return String(cause.message);
    return 'The native terminal backend could not be started.';
  }
}
