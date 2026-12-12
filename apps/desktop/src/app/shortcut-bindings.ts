/** Registered chords only. Focus, modal precedence and Git authority stay with their handlers. */
import { signal } from '@angular/core';

type CommandModifier = 'either' | 'ctrl' | 'both' | 'none';
type Modifier = boolean | 'any';

interface ChordOptions {
  command?: CommandModifier;
  alt?: Modifier;
  shift?: Modifier;
  appleOnly?: boolean;
  useCode?: boolean;
}

export type ShortcutPlatform = 'apple' | 'other';
export type ShortcutEvent = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'> & { code?: string };

interface Chord {
  keys: readonly string[];
  command: CommandModifier;
  alt: Modifier;
  shift: Modifier;
  appleOnly: boolean;
  useCode: boolean;
}

function chord(key: string | readonly string[], { command = 'none', alt = false, shift = false,
  appleOnly = false, useCode = false }: ChordOptions = {}): Chord {
  return { keys: typeof key === 'string' ? [key] : key, command, alt, shift, appleOnly, useCode };
}

const command = (key: string, shift: Modifier = false, alt = false) =>
  chord(key, { command: 'either', shift, alt });
const navigation = (letter: string, arrow: string, shift: Modifier) => chord([letter, arrow], { shift });
const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export const shortcutBindings = {
  undo: [chord('z', { command: 'either' })],
  redo: [chord('y', { command: 'either' }), chord('z', { command: 'either', shift: true })],
  createBranch: [command('b')],
  checkoutBranch: [chord('Enter', { shift: true })],
  fetchAll: [command('l')],
  stageFile: [chord('s')],
  stageAll: [command('s', true)],
  unstageFile: [chord('u')],
  unstageAll: [command('u', true)],
  commit: [command('Enter', false)],
  stageAndCommit: [command('Enter', true)],
  nextRegion: [chord('F6')],
  previousRegion: [chord('F6', { shift: true })],
  olderCommit: [navigation('j', 'ArrowDown', false)],
  newerCommit: [navigation('k', 'ArrowUp', false)],
  branchParent: [chord('j', { shift: true })],
  branchChild: [chord('k', { shift: true })],
  selectCommitRange: [chord(['ArrowUp', 'ArrowDown'], { shift: true })],
  connectedLeft: [navigation('h', 'ArrowLeft', false)],
  connectedRight: [navigation('l', 'ArrowRight', false)],
  firstCommit: [command('Home'), chord('ArrowUp', { command: 'either', appleOnly: true })],
  lastCommit: [command('End'), chord('ArrowDown', { command: 'either', appleOnly: true })],
  previousFile: [chord('ArrowUp', { alt: true })],
  nextFile: [chord('ArrowDown', { alt: true })],
  previousHunk: [chord('F7', { shift: true })],
  nextHunk: [chord('F7')],
  nextRepo: [command('Tab')],
  previousRepo: [command('Tab', true)],
  palette: [command('p')],
  filterCommits: [command('f', false, false)],
  searchHistory: [command('f', true, false)],
  fileHistory: [command('h', true)],
  filterRefs: [command('f', false, true)],
  diff: [command('d')],
  toggleLeft: [command('j')],
  toggleCommit: [command('k')],
  closePanel: [chord('Escape')],
  commitMessage: [command('m', true)],
  newRepo: [command('t', false)],
  reopenRepo: [command('t', true)],
  openRepo: [command('o', true)],
  closeRepo: [command('w')],
  moveTabLeft: [command('PageUp', true)],
  moveTabRight: [command('PageDown', true)],
  workspace: [chord(digits, { command: 'either', shift: true, useCode: true })],
  favorite: [chord(digits, { command: 'ctrl', alt: true }),
    chord(digits, { command: 'both', appleOnly: true })],
  repoByNumber: [chord(digits, { command: 'either' })],
  toggleTerminal: [chord('t', { alt: true }), command('`')],
  terminalNew: [chord('F9', { command: 'ctrl' })],
  terminalClose: [chord('F9', { command: 'ctrl', shift: true })],
  terminalPrevious: [chord('PageUp', { command: 'ctrl' })],
  terminalNext: [chord('PageDown', { command: 'ctrl' })],
  openFolder: [chord('o', { alt: true })],
  fullscreen: [chord('F11'),
    chord('f', { command: 'both' })],
  zoomIn: [command('+', 'any'), command('=')],
  zoomOut: [command('-')],
  zoomReset: [command('0')],
  reference: [command('/')],
} satisfies Record<string, readonly Chord[]>;

export type ShortcutId = keyof typeof shortcutBindings;

// One bit for each Control/Meta combination (neither, Control, Meta, both).
const commandMasks = { none: 1, ctrl: 2, either: 6, both: 8 };

interface ShortcutIndex {
  key: Map<string, ShortcutId[]>;
  code: Map<string, ShortcutId[]>;
}

const indexes = new Map<ShortcutPlatform, ShortcutIndex>();
const modifierMask = ({ ctrlKey, metaKey, altKey, shiftKey }: ShortcutEvent) =>
  (ctrlKey ? 1 : 0) | (metaKey ? 2 : 0) | (altKey ? 4 : 0) | (shiftKey ? 8 : 0);
const normalizedKey = (key: string) => key.length === 1 ? key.toLowerCase() : key;

function bindingsOn(id: ShortcutId, platform: ShortcutPlatform): readonly Chord[] {
  const bindings = shortcutBindings[id];
  if (id === 'favorite') return [bindings[platform === 'apple' ? 1 : 0]];
  return bindings.filter((binding) => !binding.appleOnly || platform === 'apple');
}

function shortcutIndex(platform: ShortcutPlatform): ShortcutIndex {
  const existing = indexes.get(platform);
  if (existing) return existing;
  const index: ShortcutIndex = { key: new Map(), code: new Map() };
  for (const id of Object.keys(shortcutBindings) as ShortcutId[]) {
    for (const binding of bindingsOn(id, platform)) {
      const byChord = binding.useCode ? index.code : index.key;
      for (let mask = 0; mask < 16; mask += 1) {
        if (!(commandMasks[binding.command] & (1 << (mask & 3)))
          || (binding.shift !== 'any' && binding.shift !== !!(mask & 8))
          || (binding.alt !== 'any' && binding.alt !== !!(mask & 4))) continue;
        for (const key of binding.keys) {
          const chordKey = `${mask}:${binding.useCode ? 'Digit' + key : normalizedKey(key)}`;
          const ids = byChord.get(chordKey);
          if (!ids) byChord.set(chordKey, [id]);
          else if (!ids.includes(id)) ids.push(id);
        }
      }
    }
  }
  indexes.set(platform, index);
  return index;
}

function shortcutOwners(event: ShortcutEvent, platform: ShortcutPlatform): readonly ShortcutId[] | undefined {
  const index = shortcutIndex(platform);
  const mask = modifierMask(event);
  // A workspace chord uses the physical number row: shifted keys can have
  // a punctuation event.key (even "+" on some layouts). Never dispatch both.
  return (event.code && index.code.get(`${mask}:${event.code}`))
    || index.key.get(`${mask}:${normalizedKey(event.key)}`);
}

export function defaultShortcutForEvent(event: ShortcutEvent, platform: ShortcutPlatform = 'other'): ShortcutId | undefined {
  const owners = shortcutOwners(event, platform);
  // A newly introduced collision is reported in help and never dispatches both commands.
  return owners?.length === 1 ? owners[0] : undefined;
}

export type ShortcutScope = 'workspace' | 'changes' | 'diff' | 'terminal' | 'editing';
type RemappedShortcut = (event: ShortcutEvent, platform: ShortcutPlatform, scope: ShortcutScope,
  original: ShortcutId | undefined) => ShortcutId | undefined;
const remap = signal<{ resolve: RemappedShortcut; display: (id: ShortcutId, platform: ShortcutPlatform) => DisplayChord | undefined } | null>(null);
export function installShortcutRemap(resolve: RemappedShortcut, display: NonNullable<ReturnType<typeof remap>>['display']): void {
  remap.set({ resolve, display });
}
export const customShortcutChord = (id: ShortcutId, platform: ShortcutPlatform) => remap()?.display(id, platform);

export function shortcutForEvent(event: ShortcutEvent, platform: ShortcutPlatform = 'other',
  scope: ShortcutScope = 'workspace'): ShortcutId | undefined {
  const original = defaultShortcutForEvent(event, platform);
  const configured = remap();
  return configured ? configured.resolve(event, platform, scope, original) : original;
}

export function matchesShortcut(id: ShortcutId, event: ShortcutEvent, platform: ShortcutPlatform = 'other'): boolean {
  return shortcutForEvent(event, platform) === id;
}

export function shortcutConflicts(id: ShortcutId, platform: ShortcutPlatform): readonly ShortcutId[] {
  const { key, code } = shortcutIndex(platform);
  return [...new Set([...key.values(), ...code.values()].filter(ids => ids.includes(id)).flat())]
    .filter(other => other !== id);
}

export function shortcutPlatform(platform: string): ShortcutPlatform {
  return /mac|iphone|ipad|ipod/i.test(platform) ? 'apple' : 'other';
}

const keyNames: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  PageUp: 'Page ↑', PageDown: 'Page ↓', Escape: 'Esc',
};

export interface DisplayChord {
  keys: string[];
  event: ShortcutEvent;
}

export function shortcutChords(id: ShortcutId, platform: ShortcutPlatform): DisplayChord[] {
  const replacement = customShortcutChord(id, platform);
  if (replacement) return [replacement];
  const apple = platform === 'apple';
  const bindings = bindingsOn(id, platform);
  const chords = id === 'fullscreen' && apple ? [bindings[1]] : bindings;
  return chords.flatMap((binding) => {
    const metaKey = binding.command === 'both'
      || (apple && binding.command === 'either' && id !== 'nextRepo' && id !== 'previousRepo');
    const ctrlKey = binding.command === 'ctrl' || binding.command === 'both'
      || (!metaKey && binding.command === 'either');
    const altKey = binding.alt === true;
    const shiftKey = binding.shift === true;
    const modifiers = [
      ...(ctrlKey ? [apple ? 'Control' : 'Ctrl'] : []),
      ...(metaKey ? ['⌘'] : []),
      ...(altKey ? [apple ? 'Option' : 'Alt'] : []),
      ...(shiftKey ? ['Shift'] : []),
    ];
    const numbered = binding.keys === digits;
    return (numbered ? ['1'] : binding.keys).map((key) => ({
      keys: [...modifiers, numbered ? '1–9' : keyNames[key] ?? (key.length === 1 ? key.toUpperCase() : key)],
      event: { key, ctrlKey, metaKey, altKey, shiftKey, ...(numbered ? { code: 'Digit' + key } : {}) },
    }));
  });
}

/** Machine-readable value for a button's aria-keyshortcuts. */
export function shortcutAria(id: ShortcutId, platform: ShortcutPlatform = 'other'): string {
  return shortcutChords(id, platform).map(({ event }) => [
    ...(event.ctrlKey ? ['Control'] : []),
    ...(event.metaKey ? ['Meta'] : []),
    ...(event.altKey ? ['Alt'] : []),
    ...(event.shiftKey ? ['Shift'] : []),
    event.key.length === 1 ? event.key.toUpperCase() : event.key,
  ].join('+')).join(' ');
}
