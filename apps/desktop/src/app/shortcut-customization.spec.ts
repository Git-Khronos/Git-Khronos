import { describe, expect, it } from 'vitest';
import { compileShortcutOverrides, configuredShortcut, customShortcutKey, effectiveShortcutChords } from './shortcut-customization';

describe('custom shortcuts', () => {
  it('rejects duplicate chords in overlapping contexts and accepts disjoint contexts', () => {
    expect(compileShortcutOverrides({ palette: 'f8', stageAll: 'f8' }, 'other')).toEqual({
      problem: 'conflict', id: 'stageAll', conflicts: ['palette'],
    });
    const result = compileShortcutOverrides({ stageAll: 'f8', nextHunk: 'f8', terminalNew: 'f8' }, 'other');
    expect('compiled' in result && result.compiled.indexes.changes.get('f8')).toBe('stageAll');
    expect('compiled' in result && result.compiled.indexes.diff.get('f8')).toBe('nextHunk');
    expect('compiled' in result && result.compiled.indexes.terminal.get('f8')).toBe('terminalNew');
  });

  it('rejects unsupported, fixed and browser bindings on load', () => {
    for (const value of [null, [], { notACommand: 'f8' }, { nextRegion: 'f8' }, { palette: 'i' }, { palette: '!' }]) {
      expect(compileShortcutOverrides(value, 'other')).toEqual({ problem: 'invalid' });
    }
    expect(compileShortcutOverrides({ palette: 'h' }, 'other')).toEqual({
      problem: 'conflict', id: 'palette', conflicts: ['fileHistory'],
    });
  });

  it('uses the platform modifier and preserves ordinary input and AltGr', () => {
    const event = { key: 'G', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true };
    expect(customShortcutKey(event, 'other')).toBe('g');
    expect(customShortcutKey(event, 'apple')).toBeNull();
    expect(customShortcutKey({ ...event, ctrlKey: false, metaKey: true }, 'apple')).toBe('g');
    expect(customShortcutKey({ ...event, altKey: true }, 'other')).toBeNull();
    expect(customShortcutKey({ ...event, ctrlKey: false }, 'other')).toBeNull();
    expect(customShortcutKey({ ...event, key: 'I' }, 'other')).toBeNull();
  });

  it('dispatches the same chord only in its active context and retires old aliases', () => {
    const result = compileShortcutOverrides({ stageAll: 'f8', nextHunk: 'f8', terminalNew: 'f8' }, 'other');
    if (!('compiled' in result)) throw new Error('Owned configuration must compile');
    const event = { key: 'F8', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true };
    expect(configuredShortcut(result.compiled, event, 'other', 'changes', undefined)).toBe('stageAll');
    expect(configuredShortcut(result.compiled, event, 'other', 'diff', undefined)).toBe('nextHunk');
    expect(configuredShortcut(result.compiled, event, 'other', 'terminal', undefined)).toBe('terminalNew');
    expect(configuredShortcut(result.compiled, event, 'other', 'editing', undefined)).toBeUndefined();
    expect(configuredShortcut(result.compiled, event, 'other', 'workspace', undefined)).toBeUndefined();
    expect(configuredShortcut(result.compiled, { ...event, key: 's' }, 'other', 'changes', 'stageAll')).toBeUndefined();
  });

  it('does not shadow a fixed physical binding with a logical key on another layout', () => {
    const result = compileShortcutOverrides({ palette: 'g' }, 'other');
    if (!('compiled' in result)) throw new Error('Owned configuration must compile');
    const event = { key: 'G', code: 'Digit1', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true };
    expect(configuredShortcut(result.compiled, event, 'other', 'workspace', 'workspace')).toBe('workspace');
  });

  it('displays the effective chord but leaves untouched actions at their default', () => {
    const result = compileShortcutOverrides({ palette: 'g' }, 'apple');
    if (!('compiled' in result)) throw new Error('Owned configuration must compile');
    expect(effectiveShortcutChords('palette', 'apple', result.compiled)[0].keys).toEqual(['⌘', 'Shift', 'G']);
    expect(effectiveShortcutChords('reference', 'apple', result.compiled)[0].keys).toEqual(['⌘', '/']);
  });
});
