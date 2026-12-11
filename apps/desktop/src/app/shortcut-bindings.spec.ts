import { describe, expect, it } from 'vitest';
import {
  shortcutForEvent, shortcutBindings, shortcutChords, shortcutConflicts, type ShortcutId,
} from './shortcut-bindings';

const ids = Object.keys(shortcutBindings) as ShortcutId[];

describe.each(['other', 'apple'] as const)('registered shortcuts on %s', (platform) => {
  it('only displays chords that dispatch their advertised action', () => {
    for (const id of ids) {
      for (const { event, keys } of shortcutChords(id, platform)) {
        expect(shortcutForEvent(event, platform), `${id}: ${keys.join('+')}`).toBe(id);
      }
    }
  });

  it('does not assign a physical or logical chord to two registered actions', () => {
    const collisions = Object.fromEntries(ids.map((id) => [id, shortcutConflicts(id, platform)])
      .filter(([, conflicts]) => conflicts.length > 0));
    expect(collisions).toEqual({});
  });

  it('reserves the shifted number row even if it emits a different logical key', () => {
    const ctrl = { ctrlKey: true, metaKey: false, altKey: false };
    expect(shortcutForEvent({ ...ctrl, key: '+', code: 'Digit1', shiftKey: true }, platform)).toBe('workspace');
    expect(shortcutForEvent({ ...ctrl, key: '+', code: 'Equal', shiftKey: true }, platform)).toBe('zoomIn');
    expect(shortcutForEvent({ ...ctrl, key: '1', code: 'Digit1', shiftKey: false }, platform)).toBe('repoByNumber');
  });
});
