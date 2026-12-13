import { createRequire } from 'node:module';
import type { TerminalHistory, TerminalHistoryRun } from '@git-khronos/contracts';
import { describe, expect, it } from 'vitest';
import { captureTerminalHistory, mergeLiveDisplay, mergeTerminalHistory } from './terminal-history';
import { terminalTheme } from './terminal-theme';

// Use the package's Node entry point, with no DOM, shell or terminal input listener.
const { Terminal } = createRequire(import.meta.url)('@xterm/xterm') as typeof import('@xterm/xterm');

async function snapshot(output: string, limit = 100, cols = 80): Promise<TerminalHistory> {
  const terminal = new Terminal({
    cols, rows: 4, scrollback: 5_000, allowProposedApi: false, theme: terminalTheme('midnight'),
  });
  try {
    await new Promise<void>(resolve => terminal.write(output, resolve));
    return captureTerminalHistory(terminal, limit);
  } finally {
    terminal.dispose();
  }
}

function plain(text: string): TerminalHistoryRun {
  return { text, bold: false, italic: false, underline: false, fg: null, bg: null };
}

describe('pinned terminal history', () => {
  it('keeps rendered normal rows, not hidden text, erased text, titles, links or alternate screens', async () => {
    const saved = await snapshot(
      'erased\r\x1b[2K\x1b]0;title\x07A\x1b[8msecret\x1b[28mB\r\n\r\n' +
      '\x1b]8;;https://example.invalid\x07中e\u0301\x1b]8;;\x07\x1b[?1049hprivate screen',
    );
    expect(saved).toEqual({ truncated: false, lines: [[plain('A      B')], [], [{ ...plain('中e\u0301'), underline: true }]] });
  });

  it('groups styles and resolves theme, bright bold, indexed, inverse and RGB colors', async () => {
    const saved = await snapshot(
      '\x1b[31mred\x1b[1;3;4mstrong\x1b[0;38;5;202;48;5;245mcolor\x1b[0;38;2;1;2;3;7mreverse',
    );
    expect(saved.lines).toEqual([[
      { ...plain('red'), fg: '#ff7890' },
      { ...plain('strong'), bold: true, italic: true, underline: true, fg: '#ff94a7' },
      { ...plain('color'), fg: '#ff5f00', bg: '#8a8a8a' },
      { ...plain('reverse'), fg: '#080d14', bg: '#010203' },
    ]]);
  });

  it('ignores viewport padding, preserves wraps, and limits the newest display rows', async () => {
    expect(await snapshot('')).toEqual({ truncated: false, lines: [] });
    expect(await snapshot('abcdef', 100, 4)).toEqual({ truncated: false, lines: [[plain('abcd')], [plain('ef')]] });
    const output = Array.from({ length: 501 }, (_, i) => String(i)).join('\r\n');
    for (const [limit, count] of [[100, 100], [500, 500], [999, 500]]) {
      const saved = await snapshot(output, limit);
      expect(saved.truncated).toBe(true);
      expect(saved.lines).toHaveLength(count);
      expect(saved.lines[0]).toEqual([plain(String(501 - count))]);
      expect(saved.lines.at(-1)).toEqual([plain('500')]);
    }
  });

  it('counts UTF-8 bytes and keeps the newest complete rows up to the exact byte bound', async () => {
    const row = 'é'.repeat(200);
    const saved = await snapshot(['older', ...Array(160).fill(row)].join('\r\n'), 500, 201);
    expect(saved.truncated).toBe(true);
    expect(saved.lines).toEqual(Array(160).fill([plain(row)]));
  });

  it('bounds total formatting runs across sessions without mutating earlier snapshots', () => {
    const line = Array.from({ length: 100 }, (_, i) => ({ ...plain('x'), bold: i % 2 === 0 }));
    const previous = { truncated: false, lines: Array(40).fill(line) };
    const current = { truncated: false, lines: [[plain('new')]] };
    const saved = mergeTerminalHistory(previous, current, 100);
    expect(saved.truncated).toBe(true);
    expect(saved.lines).toHaveLength(40);
    expect(saved.lines.at(-1)).toEqual([plain('new')]);
    expect(previous.lines).toHaveLength(40);
    expect(previous.truncated).toBe(false);
  });

  it('carries forward previous truncation but never joins across a gap in the current snapshot', () => {
    const previous = { truncated: true, lines: [[plain('old')]] };
    const current = { truncated: false, lines: [[plain('new')]] };
    expect(mergeTerminalHistory(previous, current, 100)).toEqual({
      truncated: true, lines: [[plain('old')], [plain('new')]],
    });
    expect(mergeTerminalHistory(previous, { ...current, truncated: true }, 100))
      .toEqual({ truncated: true, lines: current.lines });
    expect(mergeTerminalHistory(null, current, 0)).toEqual({ truncated: true, lines: [] });
  });
});

it('captures only opted-in tmux displays and coalesces overlapping viewport redraws', async () => {
  const terminal = new Terminal({ cols: 40, rows: 4, allowProposedApi: false });
  try {
    await new Promise<void>(resolve => terminal.write('\x1b[?1049hfirst\r\nsecond', resolve));
    expect(captureTerminalHistory(terminal, 100).lines).toEqual([]);
    const first = captureTerminalHistory(terminal, 100, true);
    expect(first.lines).toEqual([[plain('first')], [plain('second')]]);
    expect(mergeLiveDisplay(first, first, 100)).toEqual(first);
    const second = { truncated: false, lines: [[plain('second')], [plain('third')]] };
    expect(mergeLiveDisplay(first, second, 2)).toEqual({ ...second, truncated: true });
  } finally { terminal.dispose(); }
});

it('matches a scroll against the last live display, not the accumulated sample log', () => {
  const view = (...rows: string[]) => ({ truncated: false, lines: rows.map(row => [plain(row)]) });
  const history = view('older', 'heading', 'progress', 'done');
  const last = view('heading', 'done');
  expect(mergeLiveDisplay(history, view('done', 'next'), 4, last))
    .toEqual({ ...view('heading', 'progress', 'done', 'next'), truncated: true });
  expect(mergeLiveDisplay(history, last, 4, last)).toEqual(history);
  expect(mergeLiveDisplay(history, view('older', 'new'), 6)).toEqual(view('older', 'heading', 'progress', 'done', 'older', 'new'));
  const truncated = { ...view('heading', 'new'), truncated: true };
  expect(mergeLiveDisplay(history, truncated, 4, last)).toEqual(truncated);
});
