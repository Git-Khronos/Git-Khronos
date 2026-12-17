import type { Terminal } from '@xterm/xterm';

export const MAX_TERMINAL_BATCH = 256 * 1024;
// Stop issuing reads above 1 MiB. The single in-flight response can
// add at most one more batch, for a hard limit of 1.25 MiB per PTY.
const HIGH_WATER_BYTES = 1024 * 1024;
const MAX_PENDING_BATCHES = 32;
type ReadBarrier = 'foreground' | 'background' | 'drain';
const BULK_BYTES = 1024;
const BURST_WINDOW_MS = 24;
const PARSE_SLICE = 32 * 1024;

// One window per mounted PTY. Credit includes both queued and submitted
// bytes. Return it only from xterm's parse callback, never on IPC delivery.
export class TerminalOutputWindow {
  private queued: Uint8Array[] = [];
  private bytes = 0;
  private batches = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private wake?: () => void;
  private failed = false;

  constructor(private readonly terminal: Pick<Terminal, 'write'>) {}

  get full(): boolean {
    return this.failed || this.bytes > HIGH_WATER_BYTES
      || this.batches >= MAX_PENDING_BATCHES;
  }

  push(data: Uint8Array): void {
    if (this.full || data.length > MAX_TERMINAL_BATCH) throw new Error('Terminal output window full.');
    this.bytes += data.length;
    this.batches++;
    this.queued.push(data);
    // Prompts and keystroke echoes never wait to fill a batch. For bulk output,
    // group IPC arrivals into one xterm scheduling turn, even in hidden tabs.
    if (data.length < BULK_BYTES || this.full) this.flush();
    else this.timer ??= setTimeout(() => this.flush(), BURST_WINDOW_MS);
  }

  flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const queued = this.queued;
    this.queued = [];
    try {
      for (const data of queued) {
        // xterm can yield between writes, not within a large write. Use
        // views, not copies, and acknowledge only the last ordered slice.
        let offset = 0;
        while (data.length - offset > PARSE_SLICE) {
          this.terminal.write(data.subarray(offset, offset + PARSE_SLICE));
          offset += PARSE_SLICE;
        }
        this.terminal.write(data.subarray(offset), () => {
          this.bytes -= data.length;
          this.batches--;
          this.wake?.();
        });
      }
    } catch {
      this.failed = true;
      this.wake?.();
    }
  }

  // The sole reader waits for credit at high water, or for every callback
  // at idle/EOF. Never wait for a whole window when one credit will do.
  blocked(barrier: ReadBarrier): boolean {
    if (barrier === 'drain') return this.batches > 0;
    // Keep one response ahead of the parser in background tabs. Only the
    // foreground terminal needs the entire burst window.
    return this.full || (barrier === 'background' && this.batches >= 2);
  }

  async wait(barrier: ReadBarrier): Promise<void> {
    this.flush();
    while (!this.failed && this.blocked(barrier)) {
      await new Promise<void>(resolve => { this.wake = resolve; });
      this.wake = undefined;
    }
    if (this.failed) throw new Error('Terminal output interrupted.');
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.queued = [];
    this.failed = true;
    this.wake?.();
  }
}
