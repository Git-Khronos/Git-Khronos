import { createRequire } from 'node:module';
import { ipc, type TerminalHistory } from '@git-khronos/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TerminalHistoryJournal } from './terminal-history-journal';

vi.mock('@git-khronos/contracts', () => ({
  ipc: {
    read_terminal_history: vi.fn(),
    enable_terminal_history: vi.fn(),
    clear_terminal_history: vi.fn(),
    write_terminal_history: vi.fn(),
  },
}));
const { Terminal } = createRequire(import.meta.url)('@xterm/xterm') as typeof import('@xterm/xterm');
const prior = { truncated: false, lines: [[{
  text: 'past', bold: false, italic: false, underline: false, fg: null, bg: null,
}]] };

afterEach(() => vi.resetAllMocks());

describe('terminal history lifecycle', () => {
  it('queues a blur checkpoint behind the initial read without waiting for the timer', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    vi.mocked(ipc.read_terminal_history).mockResolvedValue(prior);
    vi.mocked(ipc.write_terminal_history).mockResolvedValue(null);
    try {
      await new Promise<void>(resolve => terminal.write('last', resolve));
      journal.observe('one', terminal, 100);
      journal.flush();
      journal.flush();
      await journal.read('one');
      expect(ipc.write_terminal_history).toHaveBeenCalledOnce();
      const history = vi.mocked(ipc.write_terminal_history).mock.calls[0][0].history;
      expect(history.lines.map(line => line[0].text)).toEqual(['past', 'last']);
    } finally { journal.destroy(); terminal.dispose(); }
  });

  it('cancels a queued blur checkpoint when the user clears history', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    vi.mocked(ipc.read_terminal_history).mockResolvedValue(prior);
    try {
      journal.observe('one', terminal, 100);
      journal.flush();
      await journal.clear('one');
      expect(ipc.clear_terminal_history).toHaveBeenCalledOnce();
      expect(ipc.write_terminal_history).not.toHaveBeenCalled();
    } finally { journal.destroy(); terminal.dispose(); }
  });

  it('checkpoints new output on blur even while the previous write is pending', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    vi.mocked(ipc.read_terminal_history).mockResolvedValue(prior);
    vi.mocked(ipc.write_terminal_history).mockImplementationOnce(async () => {
      await pending;
      return null;
    }).mockResolvedValue(null);
    try {
      await new Promise<void>(resolve => terminal.write('first', resolve));
      journal.observe('one', terminal, 100, true);
      await journal.read('one');
      journal.flush();
      await vi.waitFor(() => expect(ipc.write_terminal_history).toHaveBeenCalledOnce());
      await new Promise<void>(resolve => terminal.write('\r\x1b[2Klast', resolve));
      journal.flush();
      release();
      await journal.read('one');
      expect(ipc.write_terminal_history).toHaveBeenCalledTimes(2);
      const history = vi.mocked(ipc.write_terminal_history).mock.calls[1][0].history;
      expect(history.lines.map(line => line[0].text)).toEqual(['past', 'first', 'last']);
    } finally { release(); journal.destroy(); terminal.dispose(); }
  });

  for (const live of [false, true]) {
    it(`saves the final ${live ? 'live' : 'ordinary'} display before a reopened checkout reads it`, async () => {
      const journal = new TerminalHistoryJournal(() => 'repo-A', () => '/checkout');
      const reopened = new TerminalHistoryJournal(() => 'repo-C', () => '/checkout');
      const terminal = new Terminal();
      let stored: TerminalHistory = prior;
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      vi.mocked(ipc.read_terminal_history).mockImplementation(async () => stored);
      vi.mocked(ipc.write_terminal_history).mockImplementation(async ({ history }) => {
        await pending;
        stored = history;
        return null;
      });
      await new Promise<void>(resolve => terminal.write('last', resolve));
      journal.observe('one', terminal, 100, live);
      journal.destroy();
      terminal.dispose();
      const next = reopened.readForDisplay('one');
      try {
        // An unrelated checkout must not be blocked by this checkout's save.
        await new TerminalHistoryJournal(() => 'repo-B').read('one');
        await vi.waitFor(() => expect(ipc.write_terminal_history).toHaveBeenCalledOnce());
        expect(ipc.read_terminal_history).toHaveBeenCalledTimes(2);
      } finally { release(); }
      expect((await next)?.lines.map(line => line[0].text)).toEqual(['past', 'last']);
    });
  }

  it('keeps older output when a live job repeatedly updates only the last row', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal({ cols: 40, rows: 8 });
    let stored: TerminalHistory = prior;
    vi.mocked(ipc.read_terminal_history).mockImplementation(async () => stored);
    vi.mocked(ipc.write_terminal_history).mockImplementation(async ({ history }) => { stored = history; return null; });
    const display = (text: string) => new Promise<void>(resolve => terminal.write(text, resolve));
    try {
      journal.observe('one', terminal, 100, true);
      await display('\x1b[?1049hheading\r\nstep 1');
      await journal.readForDisplay('one');
      for (let i = 2; i <= 3; i++) {
        await display('\r\x1b[2Kstep ' + i);
        await journal.readForDisplay('one');
      }
      await display('\r\ndone');
      await journal.readForDisplay('one');
      expect(stored.lines.map(line => line[0].text)).toEqual(['past', 'heading', 'step 1', 'step 2', 'step 3', 'done']);
    } finally { journal.destroy(); terminal.dispose(); }
  });

  it('refreshes only the requested pin after an outstanding live save', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    const other = new Terminal();
    let stored: TerminalHistory = prior;
    let release!: () => void;
    vi.mocked(ipc.read_terminal_history).mockImplementation(async () => stored);
    vi.mocked(ipc.write_terminal_history).mockImplementationOnce(({ history }) => new Promise(resolve => {
      release = () => { stored = history; resolve(null); };
    })).mockImplementation(async ({ history }) => { stored = history; return null; });
    try {
      journal.observe('one', terminal, 100, true);
      await new Promise<void>(resolve => terminal.write('first', resolve));
      journal.flush();
      await vi.waitFor(() => expect(ipc.write_terminal_history).toHaveBeenCalledOnce());
      journal.observe('other', other, 100);
      await new Promise<void>(resolve => terminal.write('\r\x1b[2Klast', resolve));
      const refresh = journal.readForDisplay('one');
      release();
      const history = await refresh;
      expect(history?.lines.map(line => line[0].text)).toEqual(['past', 'first', 'last']);
      await journal.readForDisplay('one');
      expect(vi.mocked(ipc.write_terminal_history).mock.calls.map(([args]) => args.pinId)).toEqual(['one', 'one']);
    } finally { journal.destroy(); terminal.dispose(); other.dispose(); }
  });

  it('shows the prior snapshot and reports failure when the requested save fails', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    vi.mocked(ipc.read_terminal_history).mockResolvedValue(prior);
    vi.mocked(ipc.write_terminal_history).mockRejectedValueOnce(new Error('Unavailable'));
    try {
      journal.observe('one', terminal, 100);
      expect(await journal.readForDisplay('one')).toEqual(prior);
      expect(journal.failed().has('one')).toBe(true);
      expect(ipc.enable_terminal_history).not.toHaveBeenCalled();
    } finally { journal.destroy(); terminal.dispose(); }
  });

  for (const action of ['reopen', 'detach'] as const) {
    it(`retries a failed snapshot on ${action} without needing more shell output`, async () => {
      const journal = new TerminalHistoryJournal(() => 'repo-A');
      const terminal = new Terminal();
      let stored: TerminalHistory = prior;
      vi.mocked(ipc.read_terminal_history).mockImplementation(async () => stored);
      vi.mocked(ipc.write_terminal_history).mockRejectedValueOnce(new Error('Unavailable'))
        .mockImplementation(async ({ history }) => { stored = history; return null; });
      try {
        await new Promise<void>(resolve => terminal.write('last', resolve));
        journal.observe('one', terminal, 100, action === 'detach');
        expect(await journal.readForDisplay('one')).toEqual(prior);
        expect(journal.failed().has('one')).toBe(true);
        if (action === 'detach') journal.detach('one');
        const history = await journal.readForDisplay('one');
        expect(ipc.write_terminal_history).toHaveBeenCalledTimes(2);
        expect(history?.lines.map(line => line[0].text)).toEqual(['past', 'last']);
        expect(journal.failed().has('one')).toBe(false);
        expect(ipc.enable_terminal_history).not.toHaveBeenCalled();
      } finally { journal.destroy(); terminal.dispose(); }
    });
  }

  it('does not retry a failed write on a timer or after clearing', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    vi.mocked(ipc.read_terminal_history).mockResolvedValue(prior);
    vi.mocked(ipc.write_terminal_history).mockRejectedValue(new Error('Unavailable'));
    vi.useFakeTimers();
    try {
      journal.observe('one', terminal, 100, true);
      await journal.read('one');
      await vi.advanceTimersByTimeAsync(3000);
      expect(ipc.write_terminal_history).toHaveBeenCalledOnce();
      expect(journal.failed().has('one')).toBe(true);
      await journal.clear('one');
      journal.detach('one');
      await journal.readForDisplay('one');
      expect(ipc.write_terminal_history).toHaveBeenCalledOnce();
      expect(journal.failed().has('one')).toBe(false);
    } finally { vi.useRealTimers(); journal.destroy(); terminal.dispose(); }
  });

  it('freezes a detached display before disposal even while the initial read is pending', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    vi.mocked(ipc.read_terminal_history).mockResolvedValue(prior);
    await new Promise<void>(resolve => terminal.write('last', resolve));
    journal.observe('one', terminal, 100, true);
    journal.detach('one');
    terminal.dispose();
    await journal.read('one');
    expect(ipc.write_terminal_history).toHaveBeenCalledOnce();
    const history = vi.mocked(ipc.write_terminal_history).mock.calls[0][0].history;
    expect(history.lines.map(line => line[0].text)).toEqual(['past', 'last']);
  });

  for (const available of [true, false]) {
    it(`retries a refused baseline on detach when the prior record is ${available ? 'available' : 'missing'}`, async () => {
      const journal = new TerminalHistoryJournal(() => 'repo-A');
      const terminal = new Terminal();
      vi.mocked(ipc.read_terminal_history).mockRejectedValueOnce(new Error('Busy'))
        .mockResolvedValue(available ? prior : null);
      vi.mocked(ipc.write_terminal_history).mockResolvedValue(null);
      await new Promise<void>(resolve => terminal.write('last', resolve));
      journal.observe('one', terminal, 100, true);
      await vi.waitFor(() => expect(journal.failed().has('one')).toBe(true));
      journal.detach('one');
      terminal.dispose();
      await journal.read('one');
      expect(ipc.enable_terminal_history).not.toHaveBeenCalled();
      expect(journal.failed().has('one')).toBe(!available);
      if (available) {
        expect(ipc.write_terminal_history).toHaveBeenCalledOnce();
        const history = vi.mocked(ipc.write_terminal_history).mock.calls[0][0].history;
        expect(history.lines.map(line => line[0].text)).toEqual(['past', 'last']);
      } else {
        expect(ipc.write_terminal_history).not.toHaveBeenCalled();
      }
    });
  }

  it('merges the final display after an in-flight live save and before a queued clear', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    vi.mocked(ipc.read_terminal_history).mockResolvedValue(prior);
    let release!: () => void;
    vi.mocked(ipc.write_terminal_history).mockImplementationOnce(() => new Promise(resolve => {
      release = () => resolve(null);
    }));
    journal.observe('one', terminal, 100, true);
    await new Promise<void>(resolve => terminal.write('first', resolve));
    journal.flush();
    await vi.waitFor(() => expect(ipc.write_terminal_history).toHaveBeenCalledOnce());
    await new Promise<void>(resolve => terminal.write('\r\x1b[2Klast', resolve));
    journal.detach('one');
    terminal.dispose();
    const cleared = journal.clear('one');
    expect(ipc.clear_terminal_history).not.toHaveBeenCalled();
    release();
    await cleared;
    expect(ipc.write_terminal_history).toHaveBeenCalledTimes(2);
    const history = vi.mocked(ipc.write_terminal_history).mock.calls[1][0].history;
    expect(history.lines.map(line => line[0].text)).toEqual(['past', 'first', 'last']);
    expect(ipc.write_terminal_history).toHaveBeenCalledBefore(ipc.clear_terminal_history);
    expect(journal.saved().size).toBe(0);
  });

  it('coalesces repeated snapshots against the prior session without duplicating live lines', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    vi.mocked(ipc.read_terminal_history).mockResolvedValue(prior);
    try {
      journal.observe('one', terminal, 100);
      for (const text of ['one', 'two']) {
        await new Promise<void>(resolve => terminal.write(text + '\r\n', resolve));
        journal.flush();
        await journal.read('one');
      }
      const saves = vi.mocked(ipc.write_terminal_history).mock.calls;
      expect(saves).toHaveLength(2);
      expect(saves[1][0].history.lines.map(row => row.map(run => run.text).join(''))).toEqual(['past', 'one', 'two']);
      expect(saves[1][0]).toMatchObject({ repoId: 'repo-A', pinId: 'one' });
    } finally { journal.destroy(); terminal.dispose(); }
  });

  it('serializes clear behind an outstanding save and stops subsequent snapshots', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-B');
    const terminal = new Terminal();
    vi.mocked(ipc.read_terminal_history).mockResolvedValue(prior);
    let release!: () => void;
    vi.mocked(ipc.write_terminal_history).mockImplementation(() => new Promise(resolve => { release = () => resolve(null); }));
    try {
      journal.observe('two', terminal, 500);
      await journal.read('two');
      journal.flush();
      await vi.waitFor(() => expect(ipc.write_terminal_history).toHaveBeenCalledOnce());
      const clear = journal.clear(null);
      expect(ipc.clear_terminal_history).not.toHaveBeenCalled();
      release();
      await clear;
      expect(ipc.clear_terminal_history).toHaveBeenCalledWith({ repoId: 'repo-B', pinId: null });
      await new Promise<void>(resolve => terminal.write('after', resolve));
      journal.flush();
      await journal.read('two');
      expect(ipc.write_terminal_history).toHaveBeenCalledOnce();
      expect(journal.saved().size).toBe(0);
    } finally { journal.destroy(); terminal.dispose(); }
  });

  it('recovers the initial baseline on explicit reopen and keeps saving new output', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    let stored: TerminalHistory = prior;
    vi.mocked(ipc.read_terminal_history).mockRejectedValueOnce(new Error('Busy')).mockImplementation(async () => stored);
    vi.mocked(ipc.write_terminal_history).mockImplementation(async ({ history }) => { stored = history; return null; });
    try {
      await new Promise<void>(resolve => terminal.write('first', resolve));
      journal.observe('one', terminal, 100);
      journal.flush();
      await vi.waitFor(() => expect(journal.failed().has('one')).toBe(true));
      expect(ipc.read_terminal_history).toHaveBeenCalledOnce();
      expect(ipc.write_terminal_history).not.toHaveBeenCalled();
      const history = await journal.readForDisplay('one');
      expect(history?.lines.map(line => line[0].text)).toEqual(['past', 'first']);
      expect(journal.failed().has('one')).toBe(false);
      await new Promise<void>(resolve => terminal.write(' second', resolve));
      journal.flush();
      await journal.read('one');
      expect(stored.lines.map(line => line[0].text)).toEqual(['past', 'first second']);
      expect(ipc.enable_terminal_history).not.toHaveBeenCalled();
    } finally { journal.destroy(); terminal.dispose(); }
  });

  it('cancels a baseline retry when retention is cleared during the read', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    let release!: (history: TerminalHistory) => void;
    const pending = new Promise<TerminalHistory>(resolve => { release = resolve; });
    vi.mocked(ipc.read_terminal_history).mockRejectedValueOnce(new Error('Busy')).mockReturnValueOnce(pending);
    try {
      journal.observe('one', terminal, 100);
      const refresh = journal.readForDisplay('one');
      await vi.waitFor(() => expect(ipc.read_terminal_history).toHaveBeenCalledTimes(2));
      const cleared = journal.clear('one');
      release(prior);
      expect(await refresh).toBeNull();
      await cleared;
      expect(ipc.clear_terminal_history).toHaveBeenCalledOnce();
      expect(ipc.enable_terminal_history).not.toHaveBeenCalled();
      expect(ipc.write_terminal_history).not.toHaveBeenCalled();
      expect(journal.failed().has('one')).toBe(false);
    } finally { release(prior); journal.destroy(); terminal.dispose(); }
  });

  it('does not silently enable storage on a missing or unreadable native record', async () => {
    const journal = new TerminalHistoryJournal(() => 'repo-A');
    const terminal = new Terminal();
    vi.mocked(ipc.read_terminal_history).mockResolvedValue(null);
    try {
      journal.observe('one', terminal, 100);
      await journal.read('one');
      journal.flush();
      await journal.read('one');
      expect(journal.failed().has('one')).toBe(true);
      expect(await journal.readForDisplay('one')).toBeNull();
      expect(ipc.enable_terminal_history).not.toHaveBeenCalled();
      expect(ipc.write_terminal_history).not.toHaveBeenCalled();
    } finally { journal.destroy(); terminal.dispose(); }
  });
});
