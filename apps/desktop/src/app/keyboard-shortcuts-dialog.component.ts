import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { IconComponent } from './icon.component';
import {
  shortcutConflicts, shortcutChords, type DisplayChord, type ShortcutId, type ShortcutPlatform,
} from './shortcut-bindings';
import { customShortcutKey, effectiveShortcutOverrides, isConfigurableShortcut, saveShortcutOverrides } from './shortcut-customization';
import { isTabKey } from './tab-key';

type ShortcutSection = 'repository' | 'navigation' | 'interface' | 'tabs-view';

interface ShortcutHelp {
  label: string;
  ids: readonly ShortcutId[];
  context?: string;
  selection?: boolean;
}

interface ShortcutGroup {
  id: ShortcutSection;
  title: string;
  entries: ShortcutHelp[];
}

const help = (label: string, ids: ShortcutId | readonly ShortcutId[],
  context?: string, selection = false): ShortcutHelp =>
  ({ label, ids: typeof ids === 'string' ? [ids] : ids, context, selection });

const groups: ShortcutGroup[] = [
  { id: 'repository', title: 'Repository', entries: [
    help('Undo repository action', 'undo', 'Outside text fields; requires an undoable action'),
    help('Redo repository action', 'redo', 'Outside text fields; requires a redoable action'),
    help('Create branch', 'createBranch'),
    help('Check out focused local branch', 'checkoutBranch', 'Focus a non-current local branch'),
    help('Fetch all', 'fetchAll'),
    help('Stage selected file', 'stageFile', 'Select an unstaged file in Changes', true),
    help('Stage all', 'stageAll', 'Changes view'),
    help('Unstage selected file', 'unstageFile', 'Select a staged file in Changes', true),
    help('Unstage all', 'unstageAll', 'Changes view'),
    help('Commit staged files', 'commit', 'Changes view'),
    help('Stage all and commit', 'stageAndCommit', 'Changes view'),
  ] },
  { id: 'navigation', title: 'Navigation', entries: [
    help('Next / previous workspace region', ['nextRegion', 'previousRegion']),
    help('Older commit', 'olderCommit'),
    help('Newer commit', 'newerCommit'),
    help('Follow branch toward parent', 'branchParent', 'Outside text fields'),
    help('Follow branch toward child', 'branchChild', 'Outside text fields'),
    help('Extend commit selection', 'selectCommitRange', 'Focus a commit row', true),
    help('Connected commit to the left', 'connectedLeft'),
    help('Connected commit to the right', 'connectedRight'),
    help('First commit', 'firstCommit'),
    help('Last commit', 'lastCommit'),
    help('Previous / next changed file', ['previousFile', 'nextFile'], 'Open diff view'),
    help('Previous diff change', 'previousHunk', 'Open diff view'),
    help('Next diff change', 'nextHunk', 'Open diff view'),
    help('Next repository tab', 'nextRepo'),
    help('Previous repository tab', 'previousRepo'),
  ] },
  { id: 'interface', title: 'Interface', entries: [
    help('Command Palette', 'palette'),
    help('Filter loaded commits', 'filterCommits'),
    help('Search all repository history', 'searchHistory'),
    help('Find file history or blame', 'fileHistory'),
    help('Filter references', 'filterRefs'),
    help('Open diff view', 'diff', 'Requires an active diff', true),
    help('Toggle Left Panel', 'toggleLeft'),
    help('Toggle Commit Panel', 'toggleCommit'),
    help('Close focused panel', 'closePanel', 'Focus the left or commit panel'),
    help('Focus commit message', 'commitMessage'),
  ] },
  { id: 'tabs-view', title: 'Tabs and view', entries: [
    help('New repository tab', 'newRepo'),
    help('Reopen closed repository', 'reopenRepo'),
    help('Open repository', 'openRepo'),
    help('Close repository tab', 'closeRepo'),
    help('Move repository tab left / right', ['moveTabLeft', 'moveTabRight'], 'Focus a repository tab'),
    help('Repository tab 1–9', 'repoByNumber'),
    help('Workspace 1–9', 'workspace'),
    help('Favorite repository 1–9', 'favorite'),
    help('Repository terminal', 'toggleTerminal'),
    help('New terminal tab', 'terminalNew', 'Visible terminal'),
    help('Close terminal tab', 'terminalClose', 'Visible terminal'),
    help('Previous / next terminal', ['terminalPrevious', 'terminalNext'], 'Visible terminal'),
    help('Open repository folder', 'openFolder'),
    help('Toggle fullscreen', 'fullscreen'),
    help('Zoom in / out', ['zoomIn', 'zoomOut']),
    help('Reset zoom', 'zoomReset'),
    help('Shortcut reference', 'reference'),
  ] },
];

const namedKeys: Record<string, string> = {
  control: 'ctrl', cmd: 'meta', command: 'meta', '⌘': 'meta', option: 'alt', escape: 'esc',
  arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→',
  pageup: 'page↑', pagedown: 'page↓',
};
const normalizeKey = (key: string) => {
  const name = key.toLowerCase().replace(/\s/g, '');
  return namedKeys[name] ?? name;
};
const keySignature = (keys: string[]) => keys.map(normalizeKey)
  .map((key) => /^[1-9]$/.test(key) ? '1–9' : key).sort().join('+');

function searchText(entry: ShortcutHelp, chords: DisplayChord[]): string {
  return `${entry.label} ${entry.context ?? ''} ${entry.selection ? 'selection' : ''}
    ${chords.flatMap(({ keys }) => keys.flatMap((key) => [
      key, normalizeKey(key), ...Object.keys(namedKeys).filter((alias) => namedKeys[alias] === normalizeKey(key)),
    ])).join(' ')}`.toLowerCase();
}

const shortcutNames = new Map(groups.flatMap((group) => group.entries.flatMap((entry) =>
  entry.ids.map((id) => [id, entry.label] as const))));

const individualNames: Partial<Record<ShortcutId, string>> = {
  previousFile: 'Previous changed file', nextFile: 'Next changed file',
  terminalPrevious: 'Previous terminal tab', terminalNext: 'Next terminal tab',
};

/** Loaded on demand so the shortcut reference stays out of the startup bundle. */
@Component({
  selector: 'gk-keyboard-shortcuts-dialog',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="shortcuts-backdrop" (click)="closed.emit()">
    <section class="shortcuts-dialog" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title" (click)="$event.stopPropagation()" (keydown)="trapFocus($event)">
      <header><span><gk-icon name="keyboard" [size]="18" /></span><div><h2 id="shortcuts-title">Keyboard Shortcuts</h2><small>Fast paths through Git Khronos</small></div><button type="button" aria-label="Close keyboard shortcuts" title="Close keyboard shortcuts (Esc)" (click)="closed.emit()"><gk-icon name="x" [size]="14" /></button></header>
      <div class="shortcut-search-row">
        <div class="shortcut-search"><gk-icon name="search" [size]="15" /><input #searchInput type="text" role="searchbox" aria-label="Search keyboard shortcuts" placeholder="Search actions, context, or keys" autocomplete="off" [value]="query()" (input)="updateQuery($event)" />@if (query()) { <button type="button" aria-label="Clear shortcut search" title="Clear search" (click)="clearSearch()"><gk-icon name="x" [size]="12" /></button> }</div>
        <small role="status" aria-live="polite">{{ resultCount() }} {{ resultCount() === 1 ? 'shortcut' : 'shortcuts' }}</small>
      </div>
      <div class="shortcut-customize"><button type="button" [attr.aria-expanded]="customizing()" (click)="toggleCustomization()">Customize shortcuts</button></div>
      @if (editing(); as id) {
        <section class="shortcut-editor" aria-label="Change binding">
          <label for="shortcut-capture">New shortcut for {{ shortcutName(id) }}</label>
          <input #capture id="shortcut-capture" readonly [value]="captureKey()?.toUpperCase() ?? ''"
            placeholder="Press a chord" aria-describedby="shortcut-capture-policy" (keydown)="record($event)" />
          <small id="shortcut-capture-policy">Use {{ platform() === 'apple' ? '⌘' : 'Ctrl' }}+Shift with an available letter or function key. Standard shortcuts stay reserved.</small>
          @if (problem()) { <p role="alert">{{ problem() }}</p> }
          <div class="shortcut-editor-actions">
            <button type="button" [disabled]="!captureKey()" (click)="save(id)">Save shortcut</button>
            <button type="button" [disabled]="!overrides()?.[id]" (click)="restore(id)">Restore this default</button>
            <button type="button" (click)="finishEditing()">Cancel edit</button>
          </div>
        </section>
      }
      @if (!editing() && problem()) { <p class="shortcut-notice" role="alert">{{ problem() }}</p> }
      @if (notice()) { <p class="shortcut-notice" role="status">{{ notice() }}</p> }
      @if (filteredGroups().length) {
        <nav class="shortcut-section-nav" aria-label="Shortcut sections">
          <span>Jump to</span>
          <div>
            @for (group of filteredGroups(); track group.id) {
              <button type="button" [attr.aria-controls]="'shortcut-section-' + group.id" [class.active]="section() === group.id" [attr.aria-current]="section() === group.id ? 'location' : null" (click)="scrollTo($event, group.id)">{{ group.title }}</button>
            }
          </div>
        </nav>
      }
      <div class="shortcut-groups" (scroll)="syncSection($event)">
        @for (group of filteredGroups(); track group.id) {
          <section [id]="'shortcut-section-' + group.id">
            <h3>{{ group.title }}</h3>
            <dl>
              @for (entry of group.entries; track entry.label) {
                <div>
                  <dt>
                    {{ entry.label }}
                    @if (entry.context) {
                      <small class="shortcut-context">@if (entry.selection) { Selection: }{{ entry.context }}</small>
                    }
                    @if (entry.shared.length) {
                      <small class="shortcut-context">Shared keys: {{ entry.shared.join(', ') }}</small>
                    }
                  </dt>
                  <dd>
                    @for (chord of entry.chords; track $index) {
                      @if (!$first) { <span aria-hidden="true">/</span> }
                      <span class="shortcut-chord">@for (key of chord.keys; track $index) { <kbd>{{ key }}</kbd> }</span>
                    }
                    @for (id of entry.ids; track id) {
                      @if (customizing() && canEdit(id)) {
                        <button class="edit-shortcut" type="button" [attr.aria-label]="'Change shortcut for ' + shortcutName(id)"
                          (click)="beginEditing(id, $event)">Change</button>
                      }
                    }
                  </dd>
                </div>
              }
            </dl>
          </section>
        } @empty {
          <div class="shortcut-empty"><gk-icon name="search" [size]="23" /><strong>No matching shortcuts</strong><small>Try an action such as “branch” or a key such as “Ctrl”.</small><button type="button" (click)="clearSearch()"><gk-icon name="reset" [size]="13" /> Clear search</button></div>
        }
      </div>
      <footer><span>Search by action, context, or keys (e.g. Ctrl+T)</span>@if (hasOverrides()) { <button type="button" (click)="restoreAll()">Restore all defaults</button> }
        <span>Press <kbd>Esc</kbd> to close</span></footer>
    </section>
  </div>
  `,
  styles: [`
:host { display: contents; }
.shortcuts-backdrop { position: fixed; z-index: 56; inset: 0; display: grid; place-items: center; padding: 22px; background: var(--overlay-backdrop); backdrop-filter: blur(4px); }
.shortcuts-dialog { width: min(780px, 100%); max-height: calc(100vh - 44px); display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--overlay-border); border-radius: 7px; background: var(--overlay-surface); box-shadow: 0 30px 100px #000d; }
.shortcuts-dialog > header { display: grid; grid-template-columns: 34px minmax(0, 1fr) 30px; align-items: center; gap: 10px; padding: 13px 16px; border-bottom: 1px solid var(--overlay-header-border); background: var(--overlay-search); }
.shortcuts-dialog > header > span { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 50%; background: var(--overlay-icon); color: var(--accent); }
.shortcuts-dialog h2 { margin: 0; color: var(--overlay-strong); font-size: 15px; }
.shortcuts-dialog header small { color: var(--overlay-muted); font-size: 12px; }
.shortcuts-dialog header button { width: 30px; height: 30px; display: grid; place-items: center; align-self: start; border: 1px solid transparent; border-radius: 4px; background: transparent; color: var(--overlay-muted); }
.shortcuts-dialog header button:hover { border-color: var(--overlay-control-border); background: var(--overlay-hover); color: var(--overlay-strong); }
.shortcuts-dialog button:focus-visible, .shortcut-search:focus-within { outline: 2px solid var(--purple); outline-offset: 1px; }
.shortcut-search-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 9px 12px; border-bottom: 1px solid var(--overlay-divider); background: var(--overlay-search); }
.shortcut-search { min-width: 0; height: 34px; display: flex; align-items: center; gap: 8px; padding: 0 8px 0 10px; border: 1px solid var(--overlay-control-border); border-radius: 5px; background: var(--overlay-control); color: var(--accent); }
.shortcut-search input { min-width: 0; flex: 1; border: 0; outline: 0; background: transparent; color: var(--overlay-search-text); font: inherit; font-size: var(--font-size-body); }
.shortcut-search input::placeholder { color: var(--overlay-muted); }
.shortcut-search button { width: 25px; height: 25px; display: grid; place-items: center; border: 0; border-radius: 3px; background: transparent; color: var(--overlay-muted); }
.shortcut-search button:hover { background: var(--overlay-hover); color: var(--overlay-strong); }
.shortcut-search-row > small { min-width: 78px; color: var(--overlay-muted); font-size: var(--font-size-caption); font-variant-numeric: tabular-nums; text-align: right; }
.shortcut-section-nav { display: flex; align-items: center; gap: 9px; min-width: 0; padding: 7px 12px; border-bottom: 1px solid var(--overlay-divider); background: var(--overlay-surface); }
.shortcut-section-nav > span { flex: none; color: var(--overlay-muted); font-size: var(--font-size-caption); font-weight: 650; letter-spacing: .02em; }
.shortcut-section-nav > div { display: flex; gap: 5px; min-width: 0; overflow-x: auto; scrollbar-width: none; }
.shortcut-section-nav > div::-webkit-scrollbar { display: none; }
.shortcut-section-nav button { flex: none; padding: 5px 9px; border: 1px solid var(--overlay-control-border); border-radius: 4px; background: var(--overlay-control); color: var(--overlay-list-text); font-size: var(--font-size-body); }
.shortcut-section-nav button:hover, .shortcut-section-nav button:focus-visible { border-color: var(--overlay-border); background: var(--overlay-hover); color: var(--overlay-strong); }
.shortcut-section-nav button.active { border-color: color-mix(in srgb, var(--accent) 52%, var(--overlay-border)); background: color-mix(in srgb, var(--accent) 12%, var(--overlay-control)); color: var(--overlay-strong); box-shadow: inset 0 -2px var(--accent); }
.shortcut-groups { min-height: 0; overflow: auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; gap: 18px 24px; padding: 18px 20px 20px; }
.shortcut-groups > section { min-width: 0; scroll-margin-top: 18px; }
.shortcut-groups > section:only-child { grid-column: 1 / -1; width: min(100%, 560px); justify-self: center; }
.shortcut-groups h3 { margin: 0 0 7px; color: var(--overlay-muted); font-size: 12px; letter-spacing: .08em; text-transform: uppercase; }
.shortcut-groups dl { display: block !important; margin: 0; }
.shortcut-groups dl > div { min-height: 31px; display: flex; align-items: center; gap: 5px 12px; padding-block: 4px; flex-wrap: wrap; border-bottom: 1px solid var(--overlay-divider); }
.shortcut-groups dt { min-width: 0; flex: 1; color: var(--overlay-list-text); font-size: var(--font-size-body); }
.shortcut-context { display: block; color: var(--overlay-muted); font-size: var(--font-size-caption); }
.shortcut-groups dd { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; margin: 0; color: var(--overlay-muted); font-size: 12px; white-space: nowrap; }
.shortcut-chord { display: inline-flex; gap: 3px; }
.shortcuts-dialog kbd { min-width: 20px; padding: 3px 5px; border: 1px solid var(--overlay-control-border); border-bottom-color: var(--overlay-border); border-radius: 3px; background: var(--overlay-control); color: var(--overlay-kbd); font: 12px var(--font-mono); text-align: center; box-shadow: 0 1px 0 #11111b; }
.shortcut-empty { grid-column: 1 / -1; min-height: 210px; display: grid; place-items: center; align-content: center; gap: 8px; color: var(--overlay-muted); text-align: center; }
.shortcut-empty strong { color: var(--overlay-list-text); font-size: var(--font-size-body); }
.shortcut-empty small { color: var(--overlay-muted); font-size: var(--font-size-caption); }
.shortcut-empty button { min-height: 30px; display: inline-flex; align-items: center; gap: 6px; margin-top: 3px; padding: 5px 10px; border: 1px solid var(--overlay-control-border); border-radius: 4px; background: var(--overlay-control); color: var(--overlay-strong); font: inherit; font-weight: 650; }
.shortcut-empty button:hover { border-color: var(--overlay-border); background: var(--overlay-hover); }
.shortcuts-dialog > footer { display: flex; justify-content: space-between; gap: 16px; padding: 8px 16px; border-top: 1px solid var(--overlay-divider); background: var(--overlay-search); color: var(--overlay-muted); font-size: 12px; }
.shortcut-customize { padding: 4px 12px; }
.shortcut-customize button, .shortcut-editor { display: grid; }
.shortcut-customize button { font: inherit; color: var(--overlay-strong); background: var(--overlay-control); border: 1px solid var(--overlay-border); border-radius: 4px; padding: 4px 8px; min-height: 28px; }
.shortcut-editor { display: grid; grid-template-columns: minmax(0, 1fr) minmax(100px, 1fr); gap: 6px; padding: 8px 12px; color: var(--overlay-strong); }
.shortcut-editor small, .shortcut-editor p, .shortcut-editor-actions { grid-column: 1 / -1; margin: 0; }
.shortcut-editor-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.shortcut-editor input, .shortcut-editor button, .edit-shortcut, .shortcuts-dialog footer button { font: inherit; background: var(--overlay-control); color: var(--overlay-strong); border: 1px solid var(--overlay-border); border-radius: 4px; padding: 4px 8px; min-height: 28px; }
.shortcut-editor button:disabled { opacity: .5; }
.shortcut-notice { margin: 0; padding: 5px 12px; color: var(--overlay-strong); }
@media (max-width: 680px) { .shortcut-groups { grid-template-columns: 1fr; } .shortcut-search-row { grid-template-columns: 1fr; gap: 5px; } .shortcut-search-row > small { text-align: left; } }
  `],
})
export class KeyboardShortcutsDialogComponent {
  readonly platform = input.required<ShortcutPlatform>();
  readonly closed = output<void>();
  protected readonly section = signal<ShortcutSection>('repository');
  protected readonly query = signal('');
  private readonly searchInput = viewChild.required<ElementRef<HTMLInputElement>>('searchInput');

  private readonly capture = viewChild<ElementRef<HTMLInputElement>>('capture');
  private readonly injector = inject(Injector);
  private opener: HTMLElement | null = null;
  protected readonly canEdit = isConfigurableShortcut;
  protected readonly shortcutName = (id: ShortcutId) => individualNames[id] ?? shortcutNames.get(id) ?? id;
  protected readonly customizing = signal(false);
  protected toggleCustomization(): void {
    this.customizing.update(value => !value);
    if (!this.customizing()) { this.opener = null; this.editing.set(null); this.problem.set(''); }
  }
  protected readonly editing = signal<ShortcutId | null>(null);
  protected readonly captureKey = signal<string | null>(null);
  protected readonly problem = signal('');
  protected readonly notice = signal('');
  protected readonly overrides = computed(() => effectiveShortcutOverrides()?.overrides);
  protected readonly hasOverrides = computed(() => Object.keys(this.overrides() ?? {}).length > 0);

  protected beginEditing(id: ShortcutId, event: Event): void {
    this.opener = event.currentTarget as HTMLElement;
    this.editing.set(id);
    this.captureKey.set(null);
    this.problem.set('');
    this.notice.set('');
    afterNextRender(() => this.capture()?.nativeElement.focus(), { injector: this.injector });
  }

  protected record(event: KeyboardEvent): void {
    if (isTabKey(event) || event.isComposing || event.getModifierState('AltGraph')) return;
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.finishEditing(); return; }
    if (['Control', 'Meta', 'Shift', 'Alt'].includes(event.key)) return;
    const key = customShortcutKey(event, this.platform());
    this.captureKey.set(key);
    this.problem.set(key ? '' : 'This chord is reserved or is not supported.');
    if (key) event.preventDefault();
  }

  protected save(id: ShortcutId): void {
    const key = this.captureKey();
    if (key) this.apply({ ...this.overrides(), [id]: key }, 'Shortcut saved.');
  }

  protected restore(id: ShortcutId): void {
    const next = { ...this.overrides() };
    delete next[id];
    this.apply(next, 'Default shortcut restored.');
  }

  protected restoreAll(): void {
    this.apply({}, 'All default shortcuts restored.');
  }

  private apply(overrides: Parameters<typeof saveShortcutOverrides>[0], message: string): void {
    const result = saveShortcutOverrides(overrides, this.platform());
    if ('problem' in result) {
      this.problem.set(result.problem === 'conflict'
        ? 'Conflicts with ' + (result.conflicts ?? []).map(this.shortcutName).join(', ') + '.'
        : result.problem === 'storage' ? 'Shortcut settings could not be saved.' : 'Invalid shortcut.');
      return;
    }
    this.finishEditing();
    this.notice.set(message);
  }

  protected finishEditing(): void {
    this.editing.set(null);
    this.problem.set('');
    const opener = this.opener;
    this.opener = null;
    afterNextRender(() => (opener?.isConnected ? opener : this.searchInput().nativeElement).focus(), { injector: this.injector });
  }

  protected readonly groups = computed(() => {
    const platform = this.platform();
    return groups.map((group) => ({
      ...group,
      entries: group.entries.map((entry) => {
        const chords = entry.ids.flatMap((id) => shortcutChords(id, platform));
        const conflicts = entry.ids.flatMap((id) => shortcutConflicts(id, platform));
        const shared = [...new Set(conflicts.map((id) => shortcutNames.get(id) ?? id))];
        return { ...entry, chords, shared, searchable: `${group.title.toLowerCase()} ${searchText(entry, chords)}` };
      }),
    }));
  });

  protected readonly filteredGroups = computed(() => {
    const query = this.query().trim().toLowerCase();
    if (!query) return this.groups();
    const isChord = query.includes('+') && query !== '+';
    const parts = isChord ? query.replace(/\+$/, 'plus').split('+').map((part) =>
      part.trim() === 'plus' ? '+' : part.trim()) : [];
    const signature = keySignature(parts);
    const tokens = query.split(/\s+/);
    return this.groups().map((group) => ({
      ...group,
      entries: group.entries.filter((entry) => isChord
        ? entry.chords.some((chord) => keySignature(chord.keys) === signature)
        : tokens.every((token) => entry.searchable.includes(token))),
    })).filter((group) => group.entries.length > 0);
  });

  protected readonly resultCount = computed(() => this.filteredGroups()
    .reduce((total, group) => total + group.entries.length, 0));

  constructor() {
    afterNextRender(() => this.searchInput().nativeElement.focus());
  }

  protected updateQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
    const first = this.filteredGroups()[0]?.id;
    if (first) this.section.set(first);
  }

  protected clearSearch(): void {
    this.query.set('');
    this.section.set('repository');
    queueMicrotask(() => this.searchInput().nativeElement.focus());
  }

  protected scrollTo(event: Event, section: ShortcutSection): void {
    this.section.set(section);
    const dialog = (event.currentTarget as HTMLElement).closest<HTMLElement>('.shortcuts-dialog');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    dialog?.querySelector<HTMLElement>(`#shortcut-section-${section}`)
      ?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }

  protected syncSection(event: Event): void {
    const scroller = event.currentTarget as HTMLElement;
    const visibleGroups = this.filteredGroups();
    if (!visibleGroups.length) return;

    if (scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 2) {
      this.section.set(visibleGroups.at(-1)!.id);
      return;
    }

    const activationLine = scroller.getBoundingClientRect().top + 24;
    let active = visibleGroups[0].id;
    for (const group of visibleGroups) {
      const element = scroller.querySelector<HTMLElement>(`#shortcut-section-${group.id}`);
      if (element && element.getBoundingClientRect().top <= activationLine) active = group.id;
    }
    this.section.set(active);
  }

  protected trapFocus(event: KeyboardEvent): void {
    if (!isTabKey(event)) return;
    const dialog = event.currentTarget as HTMLElement;
    const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])')]
      .filter((element) => element.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
