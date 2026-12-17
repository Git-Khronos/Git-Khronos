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
  untracked,
} from '@angular/core';
import { ipc, events, type LiveTerminalState, type TerminalHistory, type TerminalInfo, type ToolProfile } from '@git-khronos/contracts';
import { type UnlistenFn } from '@tauri-apps/api/event';
import { isTauri } from '@tauri-apps/api/core';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal, type IDisposable } from '@xterm/xterm';
import type { AppTheme } from './app-theme';
import { CONFIGURED_TOOLS } from './configured-tools.service';
import { IconComponent } from './icon.component';
import { MAX_TERMINAL_BATCH, TerminalOutputWindow } from './terminal-output-window';
import { readTerminalPins, writeTerminalPins, type TerminalPin } from './terminal-pins';
import { TerminalHistoryJournal } from './terminal-history-journal';
import { ResizePointer } from './resize-pointer';
import { shortcutAria, shortcutChords, shortcutPlatform } from './shortcut-bindings';
import {
  applyTerminalAppearance,
  terminalAppearance,
  type TerminalCursorStyle,
} from './terminal-appearance';
import {
  customTerminalTabName,
  normalizeTerminalTabTitle,
  numberedTerminalTabTitle,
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
  customName?: string;
  profileId: string | null;
  pinId: string | null;
  historyLimit?: TerminalPin['historyLimit'];
  liveId?: string;
}

interface SavedTab extends TabMetadata {
  id: string;
  cwd: string;
  dormant: true;
  ended: false;
}

type PanelTab = TerminalTab | SavedTab;
type SessionChoice = 'one' | 'all' | 'forget';

interface TerminalTab extends TerminalInfo, TabMetadata {
  dormant: false;
  lifetimeUnconfirmed?: boolean;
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
                <div class="terminal-tab" [class.active]="activeId() === tab.id" [class.ended]="tab.ended" [class.live]="!!tab.liveId && !tab.dormant && !tab.ended">
                  <button class="terminal-tab-main" type="button" role="tab" [attr.id]="tabId(tab.id)" [attr.data-terminal-tab-id]="tab.id" [attr.tabindex]="activeId() === tab.id ? 0 : -1" [attr.aria-selected]="activeId() === tab.id" [attr.aria-controls]="tabPanelId(tab.id)" title="{{ tab.title }} · {{ tab.cwd }}" (click)="activate(tab.id)" (keydown)="handleTabKeydown($event, tab.id)">
                    <gk-icon [name]="tab.liveId ? 'server' : 'terminal'" [size]="12" /><span>{{ tab.title }}</span>@if (tab.ended) { <i>exited</i> }
                    @else if (!tab.dormant && tab.lifetimeUnconfirmed) { <i>check session</i> }
                  </button>
                  <button class="terminal-tab-action terminal-pin" type="button" [class.pinned]="!!tab.pinId" [attr.tabindex]="activeId() === tab.id ? 0 : -1"
                    [attr.aria-label]="(tab.pinId ? 'Unpin ' : 'Pin ') + tab.title" [disabled]="opening() || historyBusy()"
                    [title]="canForget(tab) ? 'Review forgetting this saved tab' : tab.dormant && tab.liveId ? 'Review ending this background session' : tab.historyLimit ? 'Unpin and delete saved output · keep shell open' : tab.pinId ? 'Unpin tab · keep open until exit' : 'Pin tab · restore on restart without running commands'"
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
        <button type="button" class="terminal-sessions-button" #sessionsButton aria-label="Terminal sessions" title="Background sessions and close options"
          [disabled]="!activeId() || opening() || sessionBusy() || historyBusy()" [attr.aria-expanded]="!!sessionTab()"
          (click)="showSessions()"><gk-icon name="more" [size]="12" /></button>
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
      @if (activeTab(); as tab) {
        @if (!tab.dormant && !tab.ended && tab.lifetimeUnconfirmed && !minimized() && !profileLauncherOpen() && !historyTab() && !sessionTab()) {
          <div class="external-terminal-error lifetime-warning" role="alert">
            <span>Tab saved, but background mode is unconfirmed. Quitting may stop this job.</span>
            <button type="button" [disabled]="sessionBusy()" (click)="retryBackgroundMode(tab)">Retry background mode</button>
          </div>
        }
      }
      <div #terminalBody [attr.id]="terminalBodyId()" class="terminal-body" [hidden]="minimized()">
        @if (sessionTab(); as tab) {
          <section class="terminal-history terminal-sessions" aria-label="Terminal sessions" tabindex="-1" #sessionsView
            (keydown.escape)="$event.stopPropagation(); dismissSessions()">
            @if (confirmSession(); as choice) {
              @if (choice === 'all') {
                <strong>End all {{ tabs().length }} terminals in {{ repositoryLabel() }}?</strong>
                <p>Stops jobs in these tabs, including detached sessions. Removes their pins and saved output. Other checkouts are not affected.</p>
              } @else if (choice === 'forget') {
                <strong>Forget {{ tab.customName ?? tab.fallbackTitle }}?</strong>
                <p>This removes the pin and saved output without stopping any jobs. The session may still be running.
                  Git Khronos will no longer be able to reconnect to it.</p>
              } @else {
                <strong>End {{ tab.customName ?? tab.fallbackTitle }}?</strong>
                <p>Stops this session and its running jobs, closes the tab and removes its pin and saved output.</p>
              }
              <div class="history-actions">
                <button type="button" (click)="dismissSessions()">Cancel</button>
                @if (choice === 'all') {
                  <button type="button" class="terminal-confirm-all" (click)="confirmSessionAction('all')">End and close all</button>
                } @else if (choice === 'forget') {
                  <button type="button" class="terminal-confirm-forget" (click)="confirmSessionAction('forget')">Forget saved tab</button>
                } @else {
                  <button type="button" class="terminal-confirm-end" (click)="confirmSessionAction('one')">End session</button>
                }
              </div>
            } @else {
              <div class="history-actions">
                <strong>Sessions · {{ repositoryLabel() }}</strong>
                <button type="button" (click)="dismissSessions()">Back to terminal</button>
                @if (tab.liveId && !tab.dormant && !tab.ended && tab.pinId && !tab.lifetimeUnconfirmed) {
                  <button type="button" class="terminal-detach" (click)="detach(tab)">Detach</button>
                }
                @if (canForget(tab)) {
                  <button type="button" (click)="confirmSession.set('forget')">Forget saved tab…</button>
                } @else {
                  <button type="button" class="terminal-end-live" (click)="confirmSession.set('one')">End this session…</button>
                }
                <button type="button" class="terminal-close-all" (click)="confirmSession.set('all')">Close all in checkout…</button>
              </div>
              @if (tab.pinId) {
                <form class="history-actions terminal-name" (submit)="$event.preventDefault(); nameTab(tab, name.value)">
                  <label>Pinned tab name
                    <input #name maxlength="96" autocomplete="off" spellcheck="false"
                      [value]="tab.customName ?? tab.fallbackTitle" (input)="nameError.set(null)" />
                  </label>
                  <button type="submit">Save name</button>
                  @if (tab.customName) {
                    <button type="button" (click)="nameTab(tab, null)">Use automatic name</button>
                  }
                  @if (nameError()) { <span role="alert">{{ nameError() }}</span> }
                </form>
              }
              @if (!windowsHost) {
                <p>A new pinned tab runs {{ tools.defaultTerminal()?.name ?? 'the system shell' }} in {{ repositoryPath() }} using tmux.
                  Jobs and the terminal screen stay in memory after you quit, until the session ends or the host shuts down.
                  Existing tabs are not converted. Saving output to disk is separate.</p>
                <button type="button" class="terminal-new-live" (click)="newBackground()">Start new background tab</button>
              } @else {
                <p>Background sessions need tmux on Linux, WSL or macOS.</p>
              }
            }
          </section>
        }
        @if (historyTab(); as tab) {
          <section class="terminal-history" aria-label="Saved terminal output" tabindex="-1" #historyView
            (keydown.escape)="$event.stopPropagation(); closeHistory()">
            <div class="history-actions">
              <strong>Terminal history · {{ tab.customName ?? tab.fallbackTitle }}</strong>
              <button type="button" class="history-back" (click)="closeHistory()">Back to terminal</button>
              @if (tab.pinId && tab.historyLimit === 'clear-pending') {
                <button type="button" class="history-clear" [disabled]="historyBusy()" (click)="clearHistory(tab.pinId)">Retry clear</button>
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
              } @else {
                <button type="button" [disabled]="historyBusy()" (click)="confirmClear.set(true)">Clear all history for this checkout</button>
              }
            </div>
            <p>Current and future output may contain secrets.
              {{ windowsHost ? 'Saved locally and protected by your Windows account' : 'Saved locally without encryption' }}
              until cleared, unpinned or closed. Clearing turns off saving but leaves the live screen and shell history alone.</p>
            @if (tab.liveId) {
              <p>Background tabs save snapshots of the attached screen, including full-screen programs. Output while detached or between snapshots may be missing.</p>
            }
            @if (tab.historyLimit === 'clear-pending') {
              @if (!historyBusy()) {
                <p role="alert">Saving is off. Previously saved output may still be on disk. Retry clearing it.</p>
              }
            } @else if (historyError() || (tab.pinId && journal.failed().has(tab.pinId))) {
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
          <div class="terminal-host" role="tabpanel" [attr.id]="tabPanelId(tab.id)" [attr.aria-labelledby]="tabId(tab.id)" [attr.inert]="historyTab() || sessionTab() ? true : null" [attr.aria-hidden]="activeId() !== tab.id || !!historyTab() || !!sessionTab()" [class.active]="activeId() === tab.id" [attr.data-terminal-id]="tab.id">
            @if (tab.dormant && activeId() === tab.id && !error()) {
              <div class="terminal-saved">
                <strong>{{ tab.title }}</strong>
                @if (tab.liveId && backend().get(tab.liveId) !== 'missing') {
                  @switch (backend().get(tab.liveId)) {
                    @case ('running') {
                      <span>Background session detached. Reconnect without starting a new process.</span>
                      <button type="button" class="terminal-reattach" [disabled]="opening()" (click)="reconnect(tab)">Reconnect</button>
                    }
                    @case ('attached') {
                      <span>Another client is attached. Disconnect it before reconnecting here.</span>
                      <button type="button" (click)="checkBackground(tab)">Check again</button>
                    }
                    @case ('unavailable') {
                      <span class="terminal-live-unavailable">Can't verify this session. Check tmux or open a separate new terminal tab.</span>
                      <button type="button" (click)="checkBackground(tab)">Check again</button>
                      <button type="button" class="terminal-forget" (click)="showSessions(tab, true)">Forget saved tab…</button>
                    }
                    @default { <span role="status">Checking background session…</span> }
                  }
                } @else {
                  @if (tab.liveId) {
                    <span class="terminal-live-ended">Background session ended. A new shell will not resume jobs.</span>
                  } @else {
                    <span>Restored tab · no shell running</span>
                  }
                  @if (tab.profileId && !savedProfile(tab)) {
                    <span>Profile unavailable. Choose a replacement for this tab. The folder and history settings stay the same. Nothing starts until you choose Start new shell.</span>
                    @for (profile of terminalProfiles(); track profile.id) {
                      <button type="button" [disabled]="opening() || sessionBusy() || historyBusy()"
                        (click)="replaceMissingProfile(tab, profile)">Use {{ profile.name }} · {{ profile.executable }}</button>
                    }
                    <button type="button" [disabled]="opening() || sessionBusy() || historyBusy()"
                      (click)="replaceMissingProfile(tab, null)">Use system shell</button>
                  } @else {
                    @if (savedProfile(tab); as profile) { <span>{{ profile.name }} · {{ profile.executable }}</span> }
                    <span>Start in {{ tab.cwd }}</span>
                    <button type="button" [disabled]="opening() || !!failedStartup()" (click)="startSaved(tab)">{{ opening() ? 'Starting…' : 'Start new shell' }}</button>
                    @if (tab.cwd !== repositoryPath()) {
                      <button type="button" [disabled]="opening() || !!failedStartup()" (click)="startSaved(tab, true)">Start at repository root</button>
                    }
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

  // Shell titles, directories and pin metadata change without replacing xterm.
  // Only terminal membership and appearance preferences require reapplying options.
  private readonly terminals = computed(
    () => this.tabs().flatMap(tab => tab.dormant ? [] : [tab.terminal]),
    { equal: (a, b) => a.length === b.length && a.every((terminal, index) => terminal === b[index]) },
  );
  protected readonly activeTab = computed(() => this.tabs().find(tab => tab.id === this.activeId()));
  protected readonly backend = signal(new Map<string, LiveTerminalState | 'checking'>());
  protected readonly sessionBusy = signal(false);
  protected readonly confirmSession = signal<SessionChoice | null>(null);
  private readonly sessionId = signal<string | null>(null);
  protected readonly sessionTab = computed(() => this.sessionId() === this.activeId() ? this.activeTab() : undefined);
  @ViewChild('sessionsView') private sessionsView?: ElementRef<HTMLElement>;
  @ViewChild('sessionsButton') private sessionsButton?: ElementRef<HTMLButtonElement>;

  protected readonly nameError = signal<string | null>(null);

  protected nameTab(tab: PanelTab, value: string | null): void {
    if (!tab.pinId || tab !== this.sessionTab() || this.opening() || this.sessionBusy()
        || this.historyBusy() || this.closingTabs.size) return;
    const customName = customTerminalTabName(value);
    if (value !== null && !customName) {
      this.nameError.set('Enter a tab name.');
      return;
    }
    const title = customName ?? tab.fallbackTitle;
    const tabs = this.tabs();
    if (tabs.some(other => other !== tab && (other.fallbackTitle === title || other.customName === title))) {
      this.nameError.set('Choose a different name from the other tabs in this checkout.');
      return;
    }
    const renamed = tabs.map(item => item === tab ? { ...item, title, customName } : item);
    if (!this.persistPins(renamed)) {
      this.nameError.set('Could not save this name. Try again.');
      return;
    }
    this.tabs.set(renamed);
    this.dismissSessions();
    afterNextRender(() => this.revealTab(tab.id), { injector: this.injector });
  }

  protected canForget(tab: PanelTab): boolean {
    return tab.dormant && !!tab.liveId && tab.pinId === tab.liveId && this.backend().get(tab.liveId) === 'unavailable';
  }

  protected showSessions(tab = this.activeTab(), confirm = false): void {
    if (!tab || this.opening() || this.sessionBusy() || this.historyBusy() || this.closingTabs.size) return;
    if (!confirm && this.sessionTab()) { this.dismissSessions(); return; }
    this.historyId.set(null);
    this.historyData.set(null);
    this.profileLauncherOpen.set(false);
    this.selectTab(tab.id);
    this.nameError.set(null);
    this.minimized.set(false);
    this.confirmSession.set(confirm ? (this.canForget(tab) ? 'forget' : 'one') : null);
    this.sessionId.set(tab.id);
    afterNextRender(() => this.sessionsView?.nativeElement.focus(), { injector: this.injector });
  }

  protected dismissSessions(): void {
    this.sessionId.set(null);
    this.confirmSession.set(null);
    this.sessionsButton?.nativeElement.focus();
  }

  protected async confirmSessionAction(choice: SessionChoice): Promise<void> {
    const target = this.sessionTab();
    if (!target || this.sessionBusy() || this.historyBusy() || this.opening()) return;
    if (this.confirmSession() !== choice || (choice === 'forget' && !this.canForget(target))) return;
    const ids = choice === 'all' ? this.tabs().map(tab => tab.id) : [target.id];
    this.dismissSessions();
    this.sessionBusy.set(true);
    try {
      // Only tabs included in the decision, and stop on the first failure.
      for (const id of ids) {
        if (this.destroyed) break;
        await this.closeTab(id, false, choice === 'forget' ? 'forget' : 'end');
        if (this.tabs().some(tab => tab.id === id)) break;
      }
    } finally { this.sessionBusy.set(false); }
  }

  private sessionFailure(message: string): void {
    this.savedLaunch.set(true);
    this.failedCloseId.set(null);
    this.error.set(message);
  }

  private nextTabTitle(label: string): string {
    // A restart restores a sparse subset of the original tab numbers.
    const taken = new Set(this.tabs().flatMap(tab => [tab.fallbackTitle, tab.customName]));
    let title: string;
    do { title = numberedTerminalTabTitle(label, this.nextTabNumber++); } while (taken.has(title));
    return title;
  }

  protected async newBackground(): Promise<void> {
    if (!this.sessionTab() || this.sessionBusy() || this.opening() || this.historyBusy() || this.failedStartup()) return;
    this.dismissSessions();
    const pinId = crypto.randomUUID();
    const profile = this.tools.defaultTerminal();
    const title = this.nextTabTitle(profile?.name ?? 'Shell');
    const saved: SavedTab = {
      id: 'saved-' + pinId, pinId, liveId: pinId, title, fallbackTitle: title, dormant: true,
      cwd: this.repositoryPath(), profileId: profile?.id ?? null, ended: false,
    };
    this.sessionBusy.set(true);
    try {
      const state = await ipc.live_terminal_state({ repoId: this.repositoryId(), pinId });
      if (this.destroyed || !this.visible() || !this.repositoryActive()) return;
      if (state !== 'missing') {
        this.sessionFailure('Background sessions require an available tmux installation. No program was started.');
        return;
      }
      const selected = this.activeId();
      const prior = this.tabs();
      this.tabs.set([...prior, saved]);
      this.selectTab(saved.id);
      // A server may outlive this window. Persist its recovery identity first.
      if (!this.persistPins()) {
        this.tabs.set(prior);
        this.activeId.set(selected);
        return;
      }
      this.markBackend(pinId, 'checking');
    } catch (cause) {
      this.sessionFailure(this.errorMessage(cause));
      return;
    } finally { this.sessionBusy.set(false); }
    await this.openTab(profile, saved, false, 'create');
  }

  private markBackend(id: string, value: LiveTerminalState | 'checking'): void {
    this.backend.update(map => new Map(map).set(id, value));
  }

  private forgetBackend(id: string): void {
    const states = new Map(this.backend());
    states.delete(id);
    this.backend.set(states);
  }

  protected async checkBackground(tab: SavedTab, auto = false): Promise<void> {
    const pinId = tab.liveId;
    if (!pinId || this.backend().get(pinId) === 'checking') return;
    this.markBackend(pinId, 'checking');
    const state = await ipc.live_terminal_state({ repoId: this.repositoryId(), pinId })
      .catch(() => 'unavailable' as const);
    if (this.destroyed) return;
    // History settings replace the tab object without replacing the session.
    // A close or a new dormant instance must still invalidate this reply.
    const current = this.tabs().find(item => item.id === tab.id);
    if (!current?.dormant || current.liveId !== pinId || current.pinId !== tab.pinId) return;
    // A hidden panel cannot consume its one automatic reconnect. Recheck
    // when selected again: a job that is running now may have ended by then.
    if (auto && state === 'running' && (this.activeTab() !== current || this.minimized()
      || !this.visible() || !this.repositoryActive())) {
      this.forgetBackend(pinId);
      return;
    }
    this.markBackend(pinId, state);
    if (auto && state === 'running' && !this.sessionTab() && !this.historyTab()) this.reconnect(current, true);
  }

  protected reconnect(tab: SavedTab, auto = false): void {
    if (this.activeTab() !== tab || !tab.liveId || this.backend().get(tab.liveId) !== 'running'
      || !this.visible() || this.minimized() || !this.repositoryActive() || this.closingTabs.has(tab.id)) return;
    void this.openTab(null, tab, false, auto ? 'restore' : 'attach');
  }

  protected async detach(tab: TerminalTab): Promise<void> {
    if (!tab.liveId || !tab.pinId || tab.lifetimeUnconfirmed || this.sessionBusy() || this.closingTabs.has(tab.id)) return;
    this.dismissSessions();
    this.sessionBusy.set(true);
    this.closingTabs.add(tab.id);
    tab.cancelQueuedInput();
    try {
      await ipc.close_terminal({ sessionId: tab.id });
      if (!this.destroyed) this.disconnected(tab, true);
    } catch (cause) {
      this.sessionFailure(this.errorMessage(cause));
    } finally {
      this.closingTabs.delete(tab.id);
      this.sessionBusy.set(false);
    }
  }

  private disconnected(tab: TerminalTab, deliberate: boolean): void {
    const current = this.tabs().find(item => item.id === tab.id);
    if (!current?.pinId || !current.liveId || current.dormant || this.destroyed) return;
    this.outputWindows.get(current.id)?.dispose();
    this.interrupted.delete(current.id);
    this.journal.detach(current.pinId);
    this.disposeResources([current.input, current.titleChange, current.terminal]);
    const saved: SavedTab = {
      id: 'saved-' + crypto.randomUUID(), dormant: true, ended: false, title: current.customName ?? current.fallbackTitle, customName: current.customName,
      fallbackTitle: current.fallbackTitle, cwd: current.cwd, profileId: current.profileId,
      pinId: current.pinId, liveId: current.liveId, historyLimit: current.historyLimit,
    };
    this.markBackend(current.liveId, 'running');
    this.tabs.update(tabs => tabs.map(item => item.id === current.id ? saved : item));
    if (this.activeId() === current.id) this.activeId.set(saved.id);
    if (!deliberate) void this.checkBackground(saved);
  }

  protected readonly windowsHost = /^win/i.test(navigator.platform);
  protected readonly journal = new TerminalHistoryJournal(() => this.repositoryId(), () => this.repositoryPath());
  private readonly historyId = signal<string | null>(null);
  protected readonly historyTab = computed(() => this.historyId() === this.activeId()
    ? this.tabs().find(tab => tab.id === this.historyId()) : undefined);
  protected readonly historyBusy = signal(false);
  protected readonly confirmClear = signal(false);
  protected readonly historyError = signal(false);
  protected readonly historyData = signal<TerminalHistory | null>(null);
  protected readonly activeHistory = computed(() => typeof this.activeTab()?.historyLimit === 'number');
  @ViewChild('historyView') private historyView?: ElementRef<HTMLElement>;
  @ViewChild('historyButton') private historyButton?: ElementRef<HTMLButtonElement>;

  protected async showHistory(): Promise<void> {
    if (this.historyTab()) { this.closeHistory(); return; }
    if (this.sessionBusy()) return;
    this.sessionId.set(null);
    const tab = this.tabs().find(item => item.id === this.activeId());
    if (!tab || this.historyBusy() || this.closingTabs.has(tab.id)) return;
    this.profileLauncherOpen.set(false);
    this.historyError.set(false);
    this.historyData.set(null);
    this.confirmClear.set(false);
    this.historyId.set(tab.id);
    afterNextRender(() => this.historyView?.nativeElement.focus(), { injector: this.injector });
    if (typeof tab.historyLimit !== 'number' || !tab.pinId) return;
    this.historyBusy.set(true);
    try {
      const data = await this.journal.readForDisplay(tab.pinId);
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
      // An unexpected client exit replaces the PTY with a dormant tab.
      // Retention belongs to the pin, never to the disposed terminal.
      const current = this.tabs().find(item => item.pinId === tab.pinId && item.liveId === tab.liveId);
      if (!current) return;
      this.tabs.update(tabs => tabs.map(item => item.id === current.id ? { ...item, historyLimit: limit } : item));
      if (!this.persistPins()) {
        this.tabs.update(tabs => tabs.map(item => item.id === current.id ? { ...item, historyLimit: undefined } : item));
        await this.journal.clear(tab.pinId);
        return;
      }
      if (!current.dormant) this.journal.observe(tab.pinId, current.terminal, limit, !!current.liveId);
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
      // Revoke retention before awaiting native deletion. If it fails or the
      // window closes, restoring the pin must not start another writer.
      this.tabs.update(tabs => tabs.map(item => item.historyLimit && (!pinId || item.pinId === pinId)
        ? { ...item, historyLimit: 'clear-pending' as const } : item));
      this.persistPins();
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
      // Hiding a checkout or minimizing its panel keeps the PTY alive.
      // Only checkpoint on the visibility change, not on hidden output.
      if (!this.visible() || !this.repositoryActive() || this.minimized()) {
        untracked(() => this.checkpointActivePin());
      }
    });
    effect(() => {
      if (this.sessionId() && (!this.visible() || this.minimized() || this.sessionId() !== this.activeId())) {
        this.sessionId.set(null);
      }
    });
    effect(() => {
      const tab = this.activeTab();
      if (tab?.dormant && tab.liveId && !this.backend().has(tab.liveId) && this.visible() && this.repositoryActive()
        && !this.minimized() && this.nativeAvailable() && !this.opening() && !this.sessionBusy()) {
        untracked(() => void this.checkBackground(tab, true));
      }
    });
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
        if (!this.restoreOnly()) this.focusActive();
      });
    });
    effect(() => {
      if (this.repositoryActive() && !this.destroyed) this.persistPins();
    });
    effect(() => {
      const terminals = this.terminals();
      applyTerminalAppearance(terminals, terminalAppearance({
        theme: this.theme(),
        cursorStyle: this.cursorStyle(),
        fontFamily: this.fontFamily(),
        fontSize: this.fontSize(),
        lineHeight: this.lineHeight(),
      }));
      if (terminals.length) setTimeout(() => this.fitActive());
    });
  }

  ngOnInit(): void {
    if (!this.nativeAvailable()) return;
    const saved = readTerminalPins(this.repositoryPath());
    if (!saved) return;
    this.hadPins = true;
    const tabs = saved.tabs.map((pin): SavedTab => ({
      ...pin, title: pin.customName ?? pin.title, liveId: pin.background ? pin.id : undefined,
      id: 'saved-' + crypto.randomUUID(), pinId: pin.id, fallbackTitle: pin.title, dormant: true, ended: false,
    }));
    this.tabs.set(tabs);
    this.nextTabNumber = tabs.length + 1;
    this.lastSavedLayout = JSON.stringify(saved);
    this.activeId.set((tabs.find(tab => tab.pinId === saved.activeId) ?? tabs[0]).id);
    this.minimized.set(saved.minimized);
    this.height.set(this.clampHeight(saved.height));
  }

  private persistPins(tabs = this.tabs(), active = this.activeId()): boolean {
    const pins = tabs.flatMap(tab => tab.pinId ? [{
      id: tab.pinId, profileId: tab.profileId, title: tab.fallbackTitle, customName: tab.customName, cwd: tab.cwd, historyLimit: tab.historyLimit,
      ...(tab.liveId ? { background: true as const } : {}),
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
    if (this.opening() || this.historyBusy() || this.sessionBusy() || this.closingTabs.has(tab.id)) return;
    if (tab.liveId && tab.dormant && this.backend().get(tab.liveId) !== 'missing') {
      this.showSessions(tab, true);
      return;
    }
    if (tab.pinId && tab.historyLimit && !await this.clearHistory(tab.pinId)) return;
    if (tab.liveId && !tab.dormant && !tab.ended) {
      await this.toggleLivePin(tab, tab.liveId);
      return;
    }
    const prior = this.tabs();
    this.tabs.set(prior.map(t => t.id === tab.id ? { ...t, liveId: undefined, pinId: t.pinId ? null : crypto.randomUUID() } : t));
    if (!this.persistPins()) this.tabs.set(prior);
    else if (!tab.dormant && !tab.pinId) this.scheduleDirectory(tab.id);
  }

  private async toggleLivePin(tab: TerminalTab, pinId: string): Promise<void> {
    this.sessionBusy.set(true);
    const args = { repoId: this.repositoryId(), pinId, pinned: !tab.pinId };
    try {
      // Repin: save the recovery identity before allowing the job to outlive
      // its client. Unpin: do the reverse. Never orphan a job on storage failure.
      if (!args.pinned) await ipc.set_live_terminal_pinned(args);
      if (this.destroyed) return;
      const prior = this.tabs();
      this.tabs.set(prior.map(t => t.id === tab.id ? { ...t, pinId: args.pinned ? pinId : null, lifetimeUnconfirmed: false } : t));
      if (!this.persistPins()) {
        this.tabs.set(prior);
        if (!args.pinned) await ipc.set_live_terminal_pinned({ ...args, pinned: true });
        return;
      }
      if (args.pinned) {
        await ipc.set_live_terminal_pinned(args);
        // Output while unpinned did not schedule directory observations.
        if (!this.destroyed) this.scheduleDirectory(tab.id);
      }
    } catch {
      // Keep the recovery identity: a failed reply cannot prove whether
      // tmux applied the change. Detaching might still end the job.
      this.markLifetime(tab, true);
    } finally { this.sessionBusy.set(false); }
  }

  private markLifetime(tab: TerminalTab, unconfirmed: boolean): void {
    if (this.destroyed) return;
    this.tabs.update(tabs => tabs.map(item => item.id === tab.id && !item.dormant && item.pinId === tab.liveId
      ? { ...item, lifetimeUnconfirmed: unconfirmed } : item));
  }

  protected async retryBackgroundMode(tab: TerminalTab): Promise<void> {
    if (!tab.pinId || !tab.lifetimeUnconfirmed || this.sessionBusy() || this.closingTabs.has(tab.id)) return;
    this.sessionBusy.set(true);
    try {
      await ipc.set_live_terminal_pinned({ repoId: this.repositoryId(), pinId: tab.pinId, pinned: true });
      this.markLifetime(tab, false);
      if (!this.destroyed) this.scheduleDirectory(tab.id);
    } catch { this.markLifetime(tab, true); }
    finally { this.sessionBusy.set(false); }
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
    }, this.tabs().find(item => item.id === id)?.liveId ? 2000 : 350);
  }

  protected savedProfile(tab: SavedTab): ToolProfile | undefined {
    return this.terminalProfiles().find(profile => profile.id === tab.profileId);
  }

  protected replaceMissingProfile(tab: SavedTab, profile: ToolProfile | null): void {
    if (this.destroyed || !this.visible() || !this.repositoryActive() || this.activeTab() !== tab
      || this.opening() || this.sessionBusy() || this.historyBusy() || this.closingTabs.has(tab.id)
      || !tab.profileId || this.savedProfile(tab) || (profile && !this.terminalProfiles().includes(profile))
      || (tab.liveId && this.backend().get(tab.liveId) !== 'missing')) return;
    // Repair only the launch preference. The pin owns its folder and saved
    // output, and a separate explicit action still has to start the PTY.
    const prior = this.tabs();
    const title = this.nextTabTitle(profile?.name ?? 'Shell');
    this.tabs.set(prior.map(item => item === tab
      ? { ...tab, profileId: profile?.id ?? null, title: tab.customName ?? title, fallbackTitle: title } : item));
    if (!this.persistPins()) {
      this.tabs.set(prior);
      return;
    }
    afterNextRender(() => {
      if (!this.destroyed && this.visible() && this.repositoryActive() && this.activeId() === tab.id) {
        this.revealTab(tab.id);
        this.focusTab(tab.id);
      }
    }, { injector: this.injector });
  }

  protected startSaved(tab: SavedTab, atRoot = false): void {
    if (!this.tabs().includes(tab) || !this.visible() || !this.repositoryActive()
      || (tab.liveId && this.backend().get(tab.liveId) !== 'missing')) return;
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
      if (this.pendingOutput.has(payload.sessionId) || (this.pendingRequestId && this.pendingRequestId === payload.requestId)
        || this.tabs().some(tab => tab.id === payload.sessionId)) {
        this.receiveOutput(payload.sessionId, new Uint8Array(payload.data), payload.requestId);
      }
    });
    if (this.destroyed) { output(); return; }
    this.unlistenOutput = output;
    try {
      const exit = await events.terminalExit.listen(({ payload }) => {
        this.receiveExit(payload.sessionId, payload.requestId);
      });
      if (this.destroyed) exit();
      else this.unlistenExit = exit;
    } catch (cause) {
      this.unlistenOutput?.();
      this.unlistenOutput = undefined;
      throw cause;
    }
  }

  private readonly outputWindows = new Map<string, TerminalOutputWindow>();

  // Only one read is outstanding. Parsing may overlap delivery, but the
  // window must have credit for a read and drain completely before exit.
  private async consumeOutput(tab: TerminalTab, requestId: string): Promise<void> {
    const owns = () => !this.destroyed && this.tabs().some(item =>
      item.id === tab.id && !item.dormant && !item.ended && item.terminal === tab.terminal);
    const output = new TerminalOutputWindow(tab.terminal);
    this.outputWindows.set(tab.id, output);
    try {
      while (owns()) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const deadline = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Terminal output timed out.')), 15_000);
          });
          const body = await Promise.race([
            ipc.read_terminal_output({ sessionId: tab.id, requestId }), deadline,
          ]);
          if (!owns()) return;
          if (!(body instanceof ArrayBuffer) || !body.byteLength || body.byteLength > MAX_TERMINAL_BATCH + 1)
            throw new Error('Invalid terminal batch.');
          const bytes = new Uint8Array(body);
          const status = bytes[0];
          if (status === 0 && bytes.length === 1) {
            await Promise.race([output.wait('drain'), deadline]);
            continue;
          }
          if (![1, 2, 3].includes(status) || (status === 1 && bytes.length === 1))
            throw new Error('Invalid terminal status.');
          if (bytes.length > 1) {
            output.push(bytes.subarray(1));
            if (this.tabs().find(item => item.id === tab.id)?.pinId) this.scheduleDirectory(tab.id);
          }
          // Each xterm has its own parse queue but all share one UI thread.
          // Don't let inactive screens each enqueue a full window of work
          // ahead of the foreground prompt. Recheck after every response.
          const foreground = this.activeId() === tab.id && this.visible() && !this.minimized();
          const barrier = status !== 1 ? 'drain' : foreground ? 'foreground' : 'background';
          if (output.blocked(barrier)) {
            await Promise.race([output.wait(barrier), deadline]);
            if (!owns()) return;
          }
          if (status === 2) { this.receiveExit(tab.id); return; }
          if (status === 3) throw new Error('Terminal reader or cleanup failed.');
        } finally {
          clearTimeout(timer);
        }
      }
    } catch {
      if (!owns()) return;
      this.interrupted.add(tab.id);
      // A deliberate detach/close drops the native receiver before its
      // cleanup reply. Let the close path own any failure and retry UI.
      if (this.closingTabs.has(tab.id)) return;
      // Submit already accepted bytes before the interruption marker.
      output.flush();
      tab.terminal.write('\r\n[Terminal output interrupted]\r\n');
      this.error.set('Terminal output interrupted. Close this tab to stop the session.');
      this.failedCloseId.set(tab.id);
    } finally {
      output.dispose();
      this.outputWindows.delete(tab.id);
    }
  }

  private readonly interrupted = new Set<string>();

  private receiveOutput(id: string, bytes: Uint8Array, requestId?: string | null): void {
    if (this.destroyed) return;
    const pending = this.pendingOutput.get(id);
    if (pending) { pending.push(bytes); return; }
    const tab = this.tabs().find(candidate => candidate.id === id);
    if (tab && !tab.dormant && !tab.ended) {
      tab.terminal.write(bytes);
      if (tab.pinId) this.scheduleDirectory(id);
    } else if (!tab && this.pendingRequestId && this.pendingRequestId === requestId) this.pendingOutput.set(id, [bytes]);
  }

  private receiveExit(id: string, requestId?: string | null): void {
    if (this.destroyed) return;
    const tab = this.tabs().find(candidate => candidate.id === id);
    if (!tab) {
      if (this.pendingRequestId && requestId === this.pendingRequestId) this.pendingExits.add(id);
      return;
    }
    if (tab.dormant || tab.ended) return;
    if (tab.liveId && tab.pinId && !this.pendingOutput.has(id) && !this.closingTabs.has(id)) {
      this.disconnected(tab, false);
      return;
    }
    this.tabs.update(tabs => tabs.map(item => item === tab ? { ...tab, ended: true } : item));
    if (!this.pendingOutput.has(id)) tab.terminal.write(TERMINAL_EXIT_MESSAGE);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    for (const output of this.outputWindows.values()) output.dispose();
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
    if (this.sessionTab()) this.dismissSessions();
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

  protected async openTab(profile: ToolProfile | null = this.tools.defaultTerminal(), saved?: SavedTab, atRoot = false,
    live?: 'create' | 'attach' | 'restore'): Promise<void> {
    if (this.destroyed) return;
    if (!this.nativeAvailable()) {
      this.error.set('Terminal sessions are available in the desktop app.');
      return;
    }
    if (this.opening() || this.failedStartup() || this.historyBusy() || this.sessionBusy()) return;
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
      const binary = isTauri();
      if (!binary) await this.ensureListeners();
      if (this.destroyed || (saved && (!this.visible() || !this.repositoryActive() || !this.tabs().includes(saved)))
        || (live === 'restore' && (this.activeTab() !== saved || this.minimized()))) {
        if (live === 'create' && saved?.liveId) this.markBackend(saved.liveId, 'missing');
        if (live === 'restore' && saved?.liveId && !this.destroyed) this.forgetBackend(saved.liveId);
        return;
      }
      this.pendingRequestId = crypto.randomUUID();
      const args = {
        repoId: this.repositoryId(), rows: 24, cols: 80, requestId: this.pendingRequestId,
        binary,
        ...(saved && !atRoot && saved.cwd !== this.repositoryPath() ? { cwd: saved.cwd } : {}),
      };
      const info = live && saved?.liveId
        ? await ipc.open_live_terminal({ ...args, profile: selectedProfile, pinId: saved.liveId, attach: live !== 'create' })
        : selectedProfile ? await ipc.open_configured_terminal({ ...args, profile: selectedProfile })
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
        if (this.destroyed || !current || current.ended || this.closingTabs.has(info.id) || this.interrupted.has(info.id)) return;
        const epoch = inputEpoch;
        inputTail = inputTail.then(async () => {
          const tab = this.tabs().find((candidate) => candidate.id === info.id);
          if (epoch !== inputEpoch || this.destroyed || !tab || tab.ended || this.closingTabs.has(info.id) || this.interrupted.has(info.id)) return;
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
      const fallbackTitle = saved?.fallbackTitle ?? this.nextTabTitle(info.label);
      const titleChange = terminal.onTitleChange((title) => this.updateTabTitle(info.id, title));
      createdTitleChange = titleChange;
      const tab: TerminalTab = {
        ...info, dormant: false, liveId: live ? saved?.liveId : undefined,
        profileId: saved?.profileId ?? selectedProfile?.id ?? null, pinId: saved?.pinId ?? null, historyLimit: saved?.historyLimit,
        title: saved?.customName ?? fallbackTitle, customName: saved?.customName, fallbackTitle,
        terminal, fit, input, cancelQueuedInput: () => { inputEpoch += 1; },
        titleChange, ended: this.pendingExits.has(info.id),
      };
      this.pendingExits.clear();
      this.tabs.update(tabs => saved ? tabs.map(item => item === saved ? tab : item) : [...tabs, tab]);
      if (!saved || this.activeId() === saved.id) this.selectTab(tab.id);
      // Mount within this transaction, after Angular has created the host.
      // Destruction resolves the wait too; ngOnDestroy already owns cleanup.
      await new Promise<void>((resolve) => {
        this.finishPendingRender = resolve;
        afterNextRender(() => {
          this.finishPendingRender = undefined;
          resolve();
        }, { injector: this.injector });
      });
      if (!this.destroyed) {
        this.mount(tab, live !== 'restore');
        if (binary) void this.consumeOutput(tab, args.requestId);
      }
    } catch (cause: unknown) {
      if (live && saved?.liveId) this.markBackend(saved.liveId, 'unavailable');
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

  private checkpointActivePin(): void {
    const pinId = this.activeTab()?.pinId;
    if (pinId) this.journal.flushPin(pinId);
  }

  private selectTab(id: string): void {
    // A quick switch followed by quit can beat the periodic history save.
    // Queue only the outgoing pin; never wait for disk before changing tabs.
    if (this.activeId() !== id) this.checkpointActivePin();
    this.activeId.set(id);
  }

  private activateTab(id: string, focusTerminal: boolean): void {
    this.selectTab(id);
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
      if (tab.dormant || tab.customName || tab.id !== id) return tab;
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

  protected async closeTab(id: string, focusReplacementTab = false, confirmed?: 'end' | 'forget'): Promise<void> {
    const requested = this.tabs().find((tab) => tab.id === id);
    if (this.closingTabs.has(id) || (this.sessionBusy() && !confirmed)) return;
    if (!requested) {
      if (this.failedStartup()?.id === id) await this.closeFailedStartup();
      return;
    }
    // A refused close must not allow old queued keystrokes to become commands
    // once the closing flag is cleared. Only explicit new input may resume.
    if (this.restoringId() === id || this.historyBusy()) return;
    if (confirmed === 'forget' && !this.canForget(requested)) return;
    if (!confirmed && requested.liveId && (!requested.dormant || this.backend().get(requested.liveId) !== 'missing')) {
      this.showSessions(requested, true);
      return;
    }
    if (!requested.dormant) requested.cancelQueuedInput();
    this.closingTabs.add(id);
    if (this.failedCloseId() === id) {
      this.failedCloseId.set(null);
      this.error.set(null);
    }
    try {
      if (confirmed !== 'forget' && requested.liveId && (!requested.dormant || this.backend().get(requested.liveId) !== 'missing')) {
        await ipc.end_live_terminal({ repoId: this.repositoryId(), pinId: requested.liveId });
      }
      if (!requested.dormant) await ipc.close_terminal({ sessionId: id });
    } catch (cause: unknown) {
      this.closingTabs.delete(id);
      if (!this.destroyed && this.tabs().some((tab) => tab.id === id)) {
        this.failedCloseId.set(id);
        this.error.set(this.errorMessage(cause));
      }
      return;
    }
    const cleared = !requested.pinId || !requested.historyLimit
      || await this.clearHistory(requested.pinId);
    if (this.destroyed) { this.closingTabs.delete(id); return; }
    // Other tabs may have opened or closed while the native request was in flight.
    // Never restore a snapshot captured before that request.
    const tabs = this.tabs();
    const closingIndex = tabs.findIndex((candidate) => candidate.id === id);
    const tab = tabs[closingIndex];
    if (!tab) { this.closingTabs.delete(id); return; }
    this.outputWindows.get(tab.id)?.dispose();
    if (!tab.dormant) this.disposeResources([tab.input, tab.titleChange, tab.terminal]);
    const state = terminalTabStateAfterClose(tabs.map((candidate) => candidate.id), this.activeId(), id);
    const remaining = tabs.filter((candidate) => candidate.id !== id);
    this.closingTabs.delete(id);
    this.interrupted.delete(id);
    this.pendingOutput.delete(id);
    if (tab.pinId && (!cleared || !this.persistPins(remaining, state.activeId))) {
      // A refused forget must preserve recovery for a possibly running job.
      // After a successful end, retry only storage cleanup, never the PTY.
      const pending: SavedTab = confirmed === 'forget' && tab.dormant ? tab : {
        id, dormant: true, ended: false, title: tab.customName ?? tab.fallbackTitle, customName: tab.customName, fallbackTitle: tab.fallbackTitle,
        profileId: tab.profileId, cwd: tab.cwd, pinId: tab.pinId, historyLimit: tab.historyLimit,
      };
      if (tab.liveId && !pending.liveId) this.forgetBackend(tab.liveId);
      this.tabs.set(tabs.map(item => item.id === id ? pending : item));
      this.failedCloseId.set(id);
      this.error.set(cleared
        ? 'Could not remove the saved pin. Retry before quitting or the tab may return.'
        : 'Could not clear the saved output. Retry to remove this tab.');
      return;
    }
    if (tab.liveId) this.forgetBackend(tab.liveId);
    this.tabs.set(remaining);
    this.activeId.set(state.activeId);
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
    if (!this.minimized()) {
      const selected = this.activeId();
      setTimeout(() => {
        this.fitActive();
        if (this.activeId() === selected) this.focusActive();
      });
    }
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

  private mount(tab: TerminalTab, focus: boolean): void {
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
    if (tab.pinId && typeof tab.historyLimit === 'number') {
      this.journal.observe(tab.pinId, tab.terminal, tab.historyLimit, !!tab.liveId);
    }
    if (current.ended && tab.liveId && tab.pinId) {
      this.disconnected(tab, false);
      return;
    }
    if (current.ended) tab.terminal.write(TERMINAL_EXIT_MESSAGE);
    this.revealTab(tab.id);
    this.fitActive();
    if (focus && this.visible() && !this.minimized() && this.activeId() === tab.id) tab.terminal.focus();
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
    if (this.historyTab() || this.sessionTab()) return;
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
