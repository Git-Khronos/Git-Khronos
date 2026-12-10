import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CancellableOperation } from './cancellable-operation';

const cancel = vi.hoisted(() => vi.fn<(request: { operationId: string }) => Promise<boolean>>());
vi.mock('@git-khronos/contracts', () => ({ ipc: { cancel_git_operation: cancel } }));

beforeEach(() => { vi.useFakeTimers(); cancel.mockReset(); });
afterEach(() => { vi.useRealTimers(); });

it('shares a pending cancellation and retires a late acknowledgement after timeout', async () => {
  let reply!: (accepted: boolean) => void;
  cancel.mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }));
  const read = new CancellableOperation('owned-read');
  const first = read.cancel();
  expect(read.cancel()).toBe(first);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await first).toBe('unacknowledged');
  reply(true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(read.accepted).toBe(false);
  cancel.mockResolvedValueOnce(true);
  expect(await read.cancel()).toBe('accepted');
  expect(await read.cancel()).toBe('accepted');
  expect(read.settled).toBe(false);
  expect(cancel).toHaveBeenCalledTimes(2);
  read.finish();
  expect(await read.cancel()).toBe('finished');
});

it('stops retrying a refused cancellation when the original work finishes', async () => {
  cancel.mockResolvedValue(false);
  const read = new CancellableOperation('owned-read');
  const pending = read.cancel();
  await vi.advanceTimersByTimeAsync(50);
  expect(cancel).toHaveBeenCalledTimes(2);
  read.finish();
  await vi.advanceTimersByTimeAsync(50);
  expect(await pending).toBe('finished');
  expect(read.accepted).toBe(false);
  expect(cancel).toHaveBeenCalledTimes(2);
});
