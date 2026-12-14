import { customTerminalTabName, normalizeTerminalTabTitle } from './terminal-tab-navigation';

/** Display metadata only: neither a PTY handle nor permission to start a program. */
export interface TerminalPin {
  id: string;
  profileId: string | null;
  /** Use a stable label, never a shell-supplied title that can include the current command. */
  title: string;
  customName?: string;
  cwd: string;
  /** Only a numeric limit permits saving. A failed deletion must remain retryable. */
  historyLimit?: 100 | 500 | 'clear-pending';
  background?: true;
}

export interface TerminalPins {
  tabs: TerminalPin[];
  activeId: string | null;
  visible: boolean;
  minimized: boolean;
  height: number;
}

const MAX_RECORD_LENGTH = 131072;
const MAX_TABS = 64;

function isPath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 32768
    && /^(?:\/|[a-z]:[\\/]|\\\\)/i.test(value) && !value.includes('\0');
}

function isTabId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9._:-]{1,128}$/i.test(value);
}

// Project into a fresh record on write too: runtime tabs can contain unrelated
// fields such as terminal instances, callbacks and native session state.
function metadata(value: unknown): TerminalPins | null {
  if (!value || typeof value !== 'object') return null;
  const { tabs, activeId, visible, minimized, height } = value as Partial<TerminalPins>;
  if (!Array.isArray(tabs) || !tabs.length || tabs.length > MAX_TABS
    || (activeId !== null && !isTabId(activeId))
    || typeof visible !== 'boolean' || typeof minimized !== 'boolean'
    || typeof height !== 'number' || !Number.isInteger(height) || height < 150 || height > 32768) return null;

  const ids = new Set<string>();
  const pins: TerminalPin[] = [];
  for (const tab of tabs) {
    if (!tab || typeof tab !== 'object') return null;
    const { id, profileId, title, cwd } = tab;
    if (!isTabId(id) || ids.has(id) || !isPath(cwd)
      || (profileId !== null && (typeof profileId !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(profileId)))
      || typeof title !== 'string' || title.length > 1024) return null;
    ids.add(id);
    const historyLimit = tab.historyLimit;
    const customName = customTerminalTabName(tab.customName);
    pins.push({ id, profileId, title: normalizeTerminalTabTitle(title, 'Terminal'), cwd,
      ...(customName ? { customName } : {}),
      ...(tab.background === true ? { background: true as const } : {}),
      ...(historyLimit === 100 || historyLimit === 500 || historyLimit === 'clear-pending' ? { historyLimit } : {}) });
  }
  return { tabs: pins, activeId: activeId && ids.has(activeId) ? activeId : null, visible, minimized, height };
}

// Use the native checkout path verbatim: linked worktrees and case-distinct
// repositories must not share pins. Never scan other worktrees during restore.
function key(path: string): string {
  return `git-khronos.terminal.pins.v1:${path}`;
}

export function readTerminalPins(path: string): TerminalPins | null {
  if (!isPath(path)) return null;
  try {
    const raw = localStorage.getItem(key(path));
    return raw && raw.length <= MAX_RECORD_LENGTH ? metadata(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeTerminalPins(path: string, value: TerminalPins): boolean {
  if (!isPath(path)) return false;
  try {
    if (Array.isArray(value.tabs) && !value.tabs.length) {
      localStorage.removeItem(key(path));
      return true;
    }
    const pins = metadata(value);
    if (!pins) return false;
    const raw = JSON.stringify(pins);
    if (raw.length > MAX_RECORD_LENGTH) return false;
    localStorage.setItem(key(path), raw);
    return true;
  } catch {
    return false;
  }
}
