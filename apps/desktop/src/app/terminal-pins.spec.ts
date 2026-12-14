import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readTerminalPins, writeTerminalPins, type TerminalPins } from './terminal-pins';

const checkout = '/work/My repo';
const pins: TerminalPins = {
  tabs: [
    { id: 'tab-2', title: 'Build', cwd: checkout + '/app', profileId: 'shell_2' },
    { id: 'tab-1', title: 'Shell 1', cwd: checkout, profileId: null },
  ],
  activeId: 'tab-1', visible: true, minimized: false, height: 325,
};
const records = new Map<string, string>();
beforeEach(() => {
  records.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
    removeItem: (key: string) => records.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('pinned terminal metadata', () => {
  it('keeps deletion pending separately from numeric output limits across reloads', () => {
    const tabs: TerminalPins['tabs'] = [
      { ...pins.tabs[0], historyLimit: 'clear-pending', background: true },
      { ...pins.tabs[1], historyLimit: 500 },
    ];
    expect(writeTerminalPins(checkout, { ...pins, tabs })).toBe(true);
    expect(readTerminalPins(checkout)?.tabs).toEqual(tabs);
  });

  it('preserves order, selection and panel state per worktree, and removes only the last unpinned record', () => {
    const other = { ...pins, activeId: 'unpinned', visible: false, minimized: true, height: 150 };
    expect(writeTerminalPins(checkout, pins)).toBe(true);
    expect(writeTerminalPins(checkout + '-linked', other)).toBe(true);
    expect(readTerminalPins(checkout)).toEqual(pins);
    expect(readTerminalPins(checkout.toLowerCase())).toBeNull();
    expect(writeTerminalPins(checkout, { ...pins, tabs: [] })).toBe(true);
    expect(records.size).toBe(1);
    expect(readTerminalPins(checkout)).toBeNull();
    expect(readTerminalPins(checkout + '-linked')).toEqual({ ...other, activeId: null });
  });

  it('persists only named display fields, with bounded titles and literal Windows paths', () => {
    const path = 'C:\\work\\project';
    const tab = {
      ...pins.tabs[0], cwd: path, title: '\u001b\u202e' + '🚀'.repeat(120),
      customName: '  API\u202e   logs\u001b ',
      command: 'not persisted', output: 'not persisted', env: { KEY: 'not persisted' },
    };
    const panel = { ...pins, tabs: [tab], activeId: tab.id, sessionId: 'not persisted' };
    expect(writeTerminalPins(path, panel)).toBe(true);
    expect([...records.values()][0]).not.toContain('not persisted');
    expect(readTerminalPins(path)?.tabs).toEqual([
      { ...pins.tabs[0], cwd: path, title: '🚀'.repeat(95) + '…', customName: 'API logs' },
    ]);
  });

  it('rejects malformed or oversized data without partially restoring or overwriting good pins', () => {
    expect(writeTerminalPins(checkout, pins)).toBe(true);
    const [key] = records.keys();
    const tab = pins.tabs[0];
    for (const invalid of [
      { ...pins, height: 1 }, { ...pins, height: 150.25 }, { ...pins, height: 40000 },
      { ...pins, tabs: [tab, tab] }, { ...pins, tabs: [{ ...tab, cwd: 'relative' }] },
      { ...pins, tabs: [{ ...tab, cwd: '/bad\0path' }] }, { ...pins, tabs: [{ ...tab, profileId: 'bad id' }] },
      { ...pins, tabs: Array.from({ length: 65 }, (_, i) => ({ ...tab, id: String(i) })) },
      { ...pins, tabs: Array.from({ length: 5 }, (_, i) => ({ ...tab, id: String(i), cwd: '/'.repeat(32768) })) },
    ]) {
      expect(writeTerminalPins(checkout, invalid)).toBe(false);
      expect(readTerminalPins(checkout)).toEqual(pins);
    }
    for (const raw of [
      '{', 'null', JSON.stringify({ ...pins, visible: 'false' }), JSON.stringify({ ...pins, tabs: [tab, null] }),
      JSON.stringify({ ...pins, tabs: [{ id: 'tab' }] }), JSON.stringify(pins) + ' '.repeat(131072),
    ]) {
      records.set(key, raw);
      expect(readTerminalPins(checkout)).toBeNull();
      expect(records.get(key)).toBe(raw);
    }
  });

  it('does not claim persistence when storage is unavailable or the checkout is missing', () => {
    expect(writeTerminalPins('', pins)).toBe(false);
    expect(records.size).toBe(0);
    vi.stubGlobal('localStorage', undefined);
    expect(readTerminalPins(checkout)).toBeNull();
    expect(writeTerminalPins(checkout, pins)).toBe(false);
    expect(writeTerminalPins(checkout, { ...pins, tabs: [] })).toBe(false);
  });
});
