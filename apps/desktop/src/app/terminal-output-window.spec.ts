import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_TERMINAL_BATCH, TerminalOutputWindow } from './terminal-output-window';

function slowScreen() {
  const submitted: Uint8Array[] = [];
  const callbacks: (() => void)[] = [];
  const output = new TerminalOutputWindow({
    write(data, callback) {
      submitted.push(data as Uint8Array);
      if (callback) callbacks.push(callback);
    },
  });
  return { output, submitted, callbacks };
}

describe('bounded PTY parse window', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('reserves one worst-case read and resumes after one credit, not a full drain', async () => {
    const { output, callbacks } = slowScreen();
    const block = new Uint8Array(MAX_TERMINAL_BATCH);
    for (let i = 0; i < 5; i++) output.push(block);
    expect(output.full).toBe(true);
    expect(() => output.push(block)).toThrow();
    const room = output.wait('foreground');
    callbacks.shift()!();
    await room;
    expect(output.full).toBe(false);
    output.push(block);
    let exited = false;
    const finish = output.wait('drain').then(() => { exited = true; });
    while (callbacks.length > 1) callbacks.shift()!();
    await Promise.resolve();
    expect(exited).toBe(false);
    callbacks.shift()!();
    await finish;
    expect(exited).toBe(true);
  });

  it('keeps only one extra batch ahead of a background parser', async () => {
    const { output, callbacks } = slowScreen();
    const block = new Uint8Array(MAX_TERMINAL_BATCH);
    output.push(block);
    expect(output.blocked('background')).toBe(false);
    output.push(block);
    expect(output.blocked('background')).toBe(true);
    expect(output.blocked('foreground')).toBe(false);
    const room = output.wait('background');
    callbacks.shift()!();
    await room;
    expect(output.blocked('background')).toBe(false);
    expect(output.blocked('drain')).toBe(true);
    callbacks.shift()!();
    await output.wait('drain');
  });

  it('bounds tiny batches and wakes a blocked reader when the tab is disposed', async () => {
    const { output } = slowScreen();
    for (let i = 0; i < 32; i++) output.push(Uint8Array.of(i));
    expect(output.full).toBe(true);
    const room = output.wait('foreground');
    output.dispose();
    await expect(room).rejects.toThrow('interrupted');
  });

  it('submits interactive bytes immediately without overtaking bulk or splitting the byte stream', () => {
    vi.useFakeTimers();
    const { output, submitted } = slowScreen();
    const bulk = new Uint8Array(8192).fill(65);
    bulk[8191] = 0xcf;
    const tail = Uint8Array.of(0x80);
    output.push(bulk);
    expect(submitted).toHaveLength(0);
    output.push(tail);
    expect(submitted).toEqual([bulk, tail]);
    output.push(bulk);
    vi.advanceTimersByTime(24);
    expect(submitted).toHaveLength(3);
    output.push(bulk);
    output.dispose();
    vi.runAllTimers();
    expect(submitted).toHaveLength(3);
  });

  it('slices large writes without copying and returns one credit on the last slice', async () => {
    const { output, submitted, callbacks } = slowScreen();
    const block = new Uint8Array(65537);
    output.push(block);
    const drain = output.wait('drain');
    expect(submitted.map(slice => slice.byteOffset)).toEqual([0, 32768, 65536]);
    expect(submitted.every(slice => slice.buffer === block.buffer)).toBe(true);
    expect(submitted.at(-1)?.length).toBe(1);
    expect(callbacks).toHaveLength(1);
    callbacks[0]();
    await drain;
  });

  it('reports deferred write failures instead of claiming exit', async () => {
    vi.useFakeTimers();
    const output = new TerminalOutputWindow({ write() { throw new Error('disposed'); } });
    output.push(new Uint8Array(8192));
    vi.runAllTimers();
    await expect(output.wait('drain')).rejects.toThrow('interrupted');
  });
});
