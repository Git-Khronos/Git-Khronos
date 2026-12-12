import { signal } from '@angular/core';
import { shortcutChords, defaultShortcutForEvent, installShortcutRemap, shortcutPlatform, type ShortcutEvent, type ShortcutId,
  type ShortcutPlatform, type ShortcutScope } from './shortcut-bindings';

// This compiler is used only for edited or saved preferences, never per keypress.
export const shortcutStorageKey = 'gk.shortcut-overrides.v1';
export type ShortcutContext = 'workspace' | 'changes' | 'diff' | 'terminal';
export type ShortcutOverrides = Partial<Record<ShortcutId, string>>;

// Keep unmodified text, IME, accessibility navigation, indexed chords and
// reserved defaults outside the custom binding editor.
export const configurableShortcuts = {
  undo: 'workspace',
  redo: 'workspace',
  palette: 'workspace',
  createBranch: 'workspace',
  fetchAll: 'workspace',
  filterCommits: 'workspace',
  searchHistory: 'workspace',
  filterRefs: 'workspace',
  fileHistory: 'workspace',
  commitMessage: 'workspace',
  toggleLeft: 'workspace',
  toggleCommit: 'workspace',
  newRepo: 'workspace',
  reopenRepo: 'workspace',
  openRepo: 'workspace',
  closeRepo: 'workspace',
  diff: 'workspace',
  stageAll: 'changes',
  unstageAll: 'changes',
  commit: 'changes',
  stageAndCommit: 'changes',
  previousFile: 'diff',
  nextFile: 'diff',
  previousHunk: 'diff',
  nextHunk: 'diff',
  terminalNew: 'terminal',
  terminalClose: 'terminal',
  terminalPrevious: 'terminal',
  terminalNext: 'terminal',
} as const satisfies Partial<Record<ShortcutId, ShortcutContext>>;

export const isConfigurableShortcut = (id: string): id is keyof typeof configurableShortcuts =>
  Object.hasOwn(configurableShortcuts, id);

// Leave standard browser/devtools/editor shortcuts alone when introducing
// new bindings. This is a conservative in-app policy, not an OS shortcut scan.
const reserved = new Set('b c d i j m n o p q r s t v w z f1 f3 f4 f5 f11 f12'.split(' '));
const keyName = (key: string) => key.toLowerCase();
const allowed = (key: string) => /^(?:[a-z]|f(?:[2-9]|10))$/.test(key) && !reserved.has(key);

export function customShortcutKey(event: ShortcutEvent, platform: ShortcutPlatform): string | null {
  const apple = platform === 'apple';
  const key = keyName(event.key);
  return event.shiftKey && !event.altKey && event.ctrlKey === !apple && event.metaKey === apple
    && allowed(key) ? key : null;
}

function customEvent(key: string, platform: ShortcutPlatform): ShortcutEvent {
  return { key: /^f\d/.test(key) ? key.toUpperCase() : key, ctrlKey: platform !== 'apple',
    metaKey: platform === 'apple', shiftKey: true, altKey: false };
}

const contexts: readonly ShortcutContext[] = ['workspace', 'changes', 'diff', 'terminal'];

function contextsOverlap(a: ShortcutContext, b: ShortcutContext): boolean {
  if (a === 'terminal' || b === 'terminal') return a === b;
  return a === b || a === 'workspace' || b === 'workspace';
}

export interface CompiledShortcutOverrides {
  /** Overrides replace every default alias of that action. */
  readonly overrides: ShortcutOverrides;
  readonly indexes: Readonly<Record<ShortcutContext, ReadonlyMap<string, ShortcutId>>>;
}

type Validation =
  | { compiled: CompiledShortcutOverrides }
  | { problem: 'invalid' | 'conflict'; id?: ShortcutId; conflicts?: ShortcutId[] };

export function compileShortcutOverrides(value: unknown, platform: ShortcutPlatform): Validation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { problem: 'invalid' };
  const entries = Object.entries(value);
  if (entries.length > Object.keys(configurableShortcuts).length) return { problem: 'invalid' };
  const overrides: ShortcutOverrides = {};
  const indexes = { workspace: new Map<string, ShortcutId>(), changes: new Map<string, ShortcutId>(),
    diff: new Map<string, ShortcutId>(), terminal: new Map<string, ShortcutId>() };
  for (const [id, key] of entries) {
    if (!isConfigurableShortcut(id) || typeof key !== 'string' || !allowed(key)) return { problem: 'invalid' };
    overrides[id] = key;
  }
  for (const [id, key] of Object.entries(overrides) as [keyof typeof configurableShortcuts, string][]) {
    const context = configurableShortcuts[id];
    const conflicts: ShortcutId[] = [];
    // Fixed/default dispatch remains unchanged. If a default is not replaced,
    // reserve it even when its active scope cannot be inferred by the compiler.
    const original = defaultShortcutForEvent(customEvent(key, platform), platform);
    if (original && !Object.hasOwn(overrides, original)) conflicts.push(original);
    for (const other of contexts) {
      const owner = indexes[other].get(key);
      if (owner && contextsOverlap(context, other)) conflicts.push(owner);
    }
    if (conflicts.length) return { problem: 'conflict', id, conflicts };
    indexes[context].set(key, id);
  }
  return { compiled: { overrides, indexes } };
}

export function customDisplayChord(key: string, platform: ShortcutPlatform) {
  return { keys: [platform === 'apple' ? '⌘' : 'Ctrl', 'Shift', key.toUpperCase()],
    event: customEvent(key, platform) };
}

export function effectiveShortcutChords(id: ShortcutId, platform: ShortcutPlatform, compiled: CompiledShortcutOverrides | null) {
  const key = compiled?.overrides[id];
  return key ? [customDisplayChord(key, platform)] : shortcutChords(id, platform);
}

export const effectiveShortcutOverrides = signal<CompiledShortcutOverrides | null>(null);

function install(compiled: CompiledShortcutOverrides, platform: ShortcutPlatform): void {
  effectiveShortcutOverrides.set(compiled);
  installShortcutRemap((event, activePlatform, scope, original) => {
    if (platform !== activePlatform) return original;
    return configuredShortcut(compiled, event, platform, scope, original);
  }, (id, activePlatform) => {
    const key = effectiveShortcutOverrides()?.overrides[id];
    return key ? customDisplayChord(key, activePlatform) : undefined;
  });
}

export function configuredShortcut(compiled: CompiledShortcutOverrides, event: ShortcutEvent,
  platform: ShortcutPlatform, scope: ShortcutScope, original: ShortcutId | undefined): ShortcutId | undefined {
  // A physical default (for example the numbered workspace keys) can emit
  // a different logical character with Shift on a non-US layout.
  if (original && !Object.hasOwn(compiled.overrides, original)) return original;
  const key = scope === 'editing' ? null : customShortcutKey(event, platform);
  if (key && scope !== 'editing') {
    const replacement = compiled.indexes[scope].get(key)
      ?? (scope === 'terminal' ? undefined : compiled.indexes.workspace.get(key));
    if (replacement) return replacement;
  }
  return undefined;
}

export function loadShortcutOverrides(raw: string): void {
  try {
    const platform = shortcutPlatform(navigator.platform);
    const result = raw.length < 4096 ? compileShortcutOverrides(JSON.parse(raw), platform) : null;
    if (result && 'compiled' in result) install(result.compiled, platform);
  } catch { /* Corrupt preferences must not suppress the default shortcuts. */ }
}

export function saveShortcutOverrides(value: ShortcutOverrides, platform: ShortcutPlatform): Validation | { problem: 'storage' } {
  const result = compileShortcutOverrides(value, platform);
  if (!('compiled' in result)) return result;
  try {
    if (Object.keys(value).length) localStorage.setItem(shortcutStorageKey, JSON.stringify(value));
    else localStorage.removeItem(shortcutStorageKey);
  } catch { return { problem: 'storage' }; }
  install(result.compiled, platform);
  return result;
}
