import { signal } from '@angular/core';
import { ipc, type TerminalHistory } from '@git-khronos/contracts';
import type { Terminal } from '@xterm/xterm';
import { captureTerminalHistory, mergeLiveDisplay, mergeTerminalHistory } from './terminal-history';

interface Watch {
  cancel: () => void;
  flush: () => void;
  readForDisplay: () => Promise<TerminalHistory | null>;
  detach: () => void;
}

/** One journal per checkout panel. Never pass terminal bytes or input to IPC. */
export class TerminalHistoryJournal {
  private readonly watches = new Map<string, Watch>();
  // A checkout can reopen with a different native ID before the final
  // snapshot finishes. Share only outstanding work, not terminal state.
  private static readonly pending = new Map<string, Promise<void>>();
  readonly failed = signal(new Set<string>());
  readonly saved = signal(new Set<string>());

  constructor(private readonly repoId: () => string, private readonly checkout = repoId) {}

  // Clear must follow any dispatched snapshot, including one still awaiting IPC.
  private run<T>(action: () => Promise<T>): Promise<T> {
    const key = this.checkout();
    const pending = TerminalHistoryJournal.pending;
    const next = (pending.get(key) ?? Promise.resolve()).then(action);
    const tail = next.then(() => undefined, () => undefined);
    pending.set(key, tail);
    void tail.then(() => {
      if (pending.get(key) === tail) pending.delete(key);
    });
    return next;
  }

  read(pinId: string): Promise<TerminalHistory | null> {
    return this.run(() => this.readNative(pinId));
  }

  private readNative(pinId: string): Promise<TerminalHistory | null> {
    return ipc.read_terminal_history({ repoId: this.repoId(), pinId });
  }

  readForDisplay(pinId: string): Promise<TerminalHistory | null> {
    // Queue behind both the initial read and any in-flight save. Recheck
    // dirty state there: output can arrive while a prior write is pending.
    const watch = this.watches.get(pinId);
    return watch ? this.run(watch.readForDisplay) : this.read(pinId);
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

  detach(pinId: string): void {
    this.watches.get(pinId)?.detach();
    this.stop(pinId);
  }

  observe(pinId: string, terminal: Terminal, limit: 100 | 500, live = false): void {
    this.stop(pinId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let previous: TerminalHistory | null = null;
    let lastDisplay: TerminalHistory | undefined;
    let dirty = true;
    let retryPending = false;
    let queued = false;
    let writing = false;
    let stopped = false;
    const fail = () => this.failed.update(ids => new Set(ids).add(pinId));
    const save = async (snapshot: TerminalHistory) => {
      // Resolve the baseline inside the queue, after any earlier live write.
      if (!previous) { fail(); return; }
      const history = live ? mergeLiveDisplay(previous, snapshot, limit, lastDisplay) : mergeTerminalHistory(previous, snapshot, limit);
      await ipc.write_terminal_history({ repoId: this.repoId(), pinId, history });
      if (live) {
        previous = history;
        lastDisplay = snapshot;
      }
      retryPending = false;
      if (this.failed().has(pinId)) this.failed.update(ids => {
        const remaining = new Set(ids);
        remaining.delete(pinId);
        return remaining;
      });
      if (!this.saved().has(pinId)) this.saved.update(ids => new Set(ids).add(pinId));
    };
    const savePending = async () => {
      if ((!dirty && !retryPending) || stopped || !previous) return;
      dirty = false;
      writing = true;
      try {
        await save(captureTerminalHistory(terminal, limit, live));
      } catch {
        // Keep the prior snapshot readable. Retry on explicit reopen or
        // detach, not on a recurring timer while storage is unavailable.
        retryPending = true;
        if (!stopped) fail();
      } finally {
        writing = false;
        if (dirty) schedule();
      }
    };
    const flush = () => {
      // Blur can arrive during the baseline read or a write. Reserve one
      // follow-up in the checkout queue instead of waiting for another timer.
      if (!dirty || stopped || queued) return;
      queued = true;
      void this.run(async () => {
        queued = false;
        if (dirty) await savePending();
      });
    };
    const schedule = () => {
      dirty = true;
      if (stopped || queued || writing || timer !== undefined || !previous) return;
      timer = setTimeout(() => { timer = undefined; flush(); }, 750);
    };
    const parsed = terminal.onWriteParsed(schedule);
    this.watches.set(pinId, {
      flush,
      readForDisplay: async () => {
        // Never replace unread history with an empty baseline.
        if (!previous && !stopped) {
          previous = await this.readNative(pinId);
          if (!previous || stopped) return null;
        }
        await savePending();
        return this.readNative(pinId);
      },
      detach: () => {
        if (!dirty && !writing && !retryPending) return;
        // The panel disposes xterm synchronously. Freeze the parsed display
        // now, but keep the write ordered before clear or reattachment.
        try {
          const snapshot = captureTerminalHistory(terminal, limit, live);
          void this.run(async () => {
            // A transient read failure must not discard the final display.
            // Recover only an existing record, before a queued clear or reattach.
            previous ??= await this.readNative(pinId);
            await save(snapshot);
          }).catch(fail);
        } catch { fail(); }
      },
      cancel: () => {
        stopped = true;
        clearTimeout(timer);
        parsed.dispose();
      },
    });
    void this.read(pinId).then(history => {
      previous = history;
      if (stopped) return;
      if (!history) { fail(); return; }
      schedule();
    }).catch(() => { if (!stopped) fail(); });
  }

  flushPin(pinId: string): void {
    this.watches.get(pinId)?.flush();
  }

  flush(): void {
    for (const watch of this.watches.values()) watch.flush();
  }

  destroy(): void {
    for (const pinId of this.watches.keys()) this.detach(pinId);
  }
}
