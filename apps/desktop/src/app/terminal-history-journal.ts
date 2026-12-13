import { signal } from '@angular/core';
import { ipc, type TerminalHistory } from '@git-khronos/contracts';
import type { Terminal } from '@xterm/xterm';
import { captureTerminalHistory, mergeLiveDisplay, mergeTerminalHistory } from './terminal-history';

interface Watch {
  cancel: () => void;
  flush: () => void;
}

/** One journal per checkout panel. Never pass terminal bytes or input to IPC. */
export class TerminalHistoryJournal {
  private readonly watches = new Map<string, Watch>();
  private queue = Promise.resolve();
  readonly failed = signal(new Set<string>());
  readonly saved = signal(new Set<string>());

  constructor(private readonly repoId: () => string) {}

  // Clear must follow any dispatched snapshot, including one still awaiting IPC.
  private run<T>(action: () => Promise<T>): Promise<T> {
    const next = this.queue.then(action);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }

  read(pinId: string): Promise<TerminalHistory | null> {
    return this.run(() => ipc.read_terminal_history({ repoId: this.repoId(), pinId }));
  }

  enable(pinId: string): Promise<null> {
    return this.run(() => ipc.enable_terminal_history({ repoId: this.repoId(), pinId }));
  }

  async clear(pinId: string | null): Promise<void> {
    if (pinId) this.stop(pinId);
    else for (const id of this.watches.keys()) this.stop(id);
    await this.run(() => ipc.clear_terminal_history({ repoId: this.repoId(), pinId }));
    for (const state of [this.saved, this.failed]) {
      state.update(values => new Set([...values].filter(id => pinId && id !== pinId)));
    }
  }

  stop(pinId: string): void {
    this.watches.get(pinId)?.cancel();
    this.watches.delete(pinId);
  }

  observe(pinId: string, terminal: Terminal, limit: 100 | 500, live = false): void {
    this.stop(pinId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let previous: TerminalHistory | null = null;
    let dirty = true;
    let writing = false;
    let stopped = false;
    const fail = () => {
      if (!stopped) this.failed.update(ids => new Set(ids).add(pinId));
    };
    const flush = () => {
      if (!dirty || stopped || writing || !previous) return;
      dirty = false;
      writing = true;
      // Ordinary PTYs have their own scrollback. A tmux client instead
      // redraws a moving viewport, so only that mode advances the baseline.
      const prior = previous;
      void this.run(async () => {
        if (stopped) return;
        const snapshot = captureTerminalHistory(terminal, limit, live);
        const history = live ? mergeLiveDisplay(prior, snapshot, limit) : mergeTerminalHistory(prior, snapshot, limit);
        await ipc.write_terminal_history({ repoId: this.repoId(), pinId, history });
        if (live) previous = history;
        if (!stopped && !this.saved().has(pinId)) this.saved.update(ids => new Set(ids).add(pinId));
      }).catch(fail).finally(() => {
        writing = false;
        if (dirty) schedule();
      });
    };
    const schedule = () => {
      dirty = true;
      if (stopped || writing || timer !== undefined || !previous) return;
      timer = setTimeout(() => { timer = undefined; flush(); }, 750);
    };
    const parsed = terminal.onWriteParsed(schedule);
    this.watches.set(pinId, {
      flush,
      cancel: () => {
        stopped = true;
        clearTimeout(timer);
        parsed.dispose();
      },
    });
    void this.read(pinId).then(history => {
      if (stopped) return;
      if (!history) { fail(); return; }
      previous = history;
      schedule();
    }).catch(fail);
  }

  flush(): void {
    for (const watch of this.watches.values()) watch.flush();
  }

  destroy(): void {
    for (const pinId of this.watches.keys()) this.stop(pinId);
  }
}
