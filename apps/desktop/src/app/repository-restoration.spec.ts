import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RepositorySnapshot } from '@git-khronos/contracts';
import { GitKhronosService, type RepositoryWorkspace } from './git-khronos.service';
import { createRepositoryPreview } from './repository-preview';

const native = vi.hoisted(() => ({ open: vi.fn(), refresh: vi.fn() }));
vi.mock('@git-khronos/contracts', () => ({
  ipc: { open_repository: native.open, refresh_repository: native.refresh },
}));

const WORKSPACES = 'git-khronos.workspaces.v1';
const OPEN = 'git-khronos.open-repositories.v1';
const workspace = (id: string, paths: string[]): RepositoryWorkspace => ({
  id, name: id, repositoryPaths: paths, activeRepositoryPath: paths[0] ?? null,
});
const snapshot = (path: string): RepositorySnapshot => ({
  ...createRepositoryPreview(), id: path, path, name: path.slice(1),
});
function heldRead() {
  let finish!: (snapshot: RepositorySnapshot) => void;
  let fail!: (error: Error) => void;
  const promise = new Promise<RepositorySnapshot>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  return { promise, finish, fail };
}

// Exhaust the small schedule space rather than sampling seeds that could miss
// a specific ordering. Vitest identifies the exact schedule on failure.
const replyOutcomes = ['success', 'failure'] as const;
const revisitSchedules = (['older first', 'current first'] as const).flatMap(order =>
  replyOutcomes.flatMap(older => replyOutcomes.flatMap(current =>
    (['keep', 'remove'] as const).map(membership => ({ order, older, current, membership })))));

describe('deferred restoration of saved repository tabs', () => {
  const storage = new Map<string, string>();
  beforeEach(() => {
    vi.useFakeTimers();
    storage.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    vi.stubGlobal('window', { setTimeout, clearTimeout });
    storage.set(WORKSPACES, JSON.stringify([workspace('empty', []), workspace('saved', ['/a', '/b', '/c'])]));
    native.open.mockReset().mockImplementation(async ({ path }) => snapshot(path));
    native.refresh.mockReset().mockRejectedValue(new Error('Optional metadata unavailable'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const loaded = (service: GitKhronosService) => service.repositories().map(tab => tab.path);
  const saved = () => (JSON.parse(storage.get(WORKSPACES)!) as RepositoryWorkspace[])
    .find(item => item.id === 'saved')?.repositoryPaths;

  it('defers LFS executable discovery only for the active saved open on a first workspace visit', async () => {
    const service = new GitKhronosService();
    await service.switchWorkspace('saved');
    expect(native.open).toHaveBeenNthCalledWith(1, { path: '/a', deferLfsAvailability: true });
    expect(service.repository()?.path).toBe('/a');

    await service.openRepository('/manual');
    expect(native.open).toHaveBeenNthCalledWith(2, { path: '/manual' });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(native.open).toHaveBeenNthCalledWith(3, { path: '/b' });
    expect(native.open).toHaveBeenNthCalledWith(4, { path: '/c' });
  });

  it('preserves unloaded tabs on disk before the timer even when the visible tabs change', async () => {
    const service = new GitKhronosService();
    await service.switchWorkspace('saved');
    expect(loaded(service)).toEqual(['/a']);

    await service.openRepository('/new');
    service.closeRepository('/a');
    expect(saved()).toEqual(['/b', '/c', '/new']);
    expect(JSON.parse(storage.get(OPEN)!)).toEqual(saved());

    await vi.advanceTimersByTimeAsync(3_000);
    expect(loaded(service)).toEqual(['/b', '/c', '/new']);
    expect(service.repository()?.path).toEqual('/new');
    expect(saved()).toEqual(loaded(service));
  });

  it('resumes missing tabs when switching back to a partially cached workspace', async () => {
    const service = new GitKhronosService();
    await service.switchWorkspace('saved');
    await service.switchWorkspace('empty');
    expect(saved()).toEqual(['/a', '/b', '/c']);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(native.open).toHaveBeenCalledTimes(1);

    await service.switchWorkspace('saved');
    expect(loaded(service)).toEqual(['/a']);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(loaded(service)).toEqual(['/a', '/b', '/c']);
  });

  it('does not resurrect a tab explicitly opened and closed while its deferred read was in flight', async () => {
    const deferred = heldRead();
    const service = new GitKhronosService();
    await service.switchWorkspace('saved');
    native.open.mockImplementationOnce(() => deferred.promise);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(native.open).toHaveBeenLastCalledWith({ path: '/b' });

    await service.openRepository('/b');
    service.closeRepository('/b');
    deferred.finish(snapshot('/b'));
    await vi.advanceTimersByTimeAsync(0);
    expect(loaded(service)).toEqual(['/a', '/c']);
    expect(saved()).toEqual(['/a', '/c']);
  });

  it('ignores a reply from an earlier visit even after returning to the same workspace', async () => {
    const deferred = heldRead();
    const service = new GitKhronosService();
    await service.switchWorkspace('saved');
    native.open.mockImplementationOnce(() => deferred.promise);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(native.open).toHaveBeenLastCalledWith({ path: '/b' });
    await service.switchWorkspace('empty');
    expect(service.savedRepositoryRestorePaths().size).toBe(0);
    await service.switchWorkspace('saved');

    deferred.finish(snapshot('/b'));
    await vi.advanceTimersByTimeAsync(0);
    expect(loaded(service)).toEqual(['/a']);
    expect([...service.savedRepositoryRestorePaths()]).toEqual([['/b', 'opening'], ['/c', 'opening']]);
    expect(saved()).toEqual(['/a', '/b', '/c']);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(loaded(service)).toEqual(['/a', '/b', '/c']);
  });

  it('preserves the user’s visible tab order when delayed tabs fill saved slots', async () => {
    const service = new GitKhronosService();
    await service.switchWorkspace('saved');
    await service.openRepository('/new');
    service.reorderRepository('/new', '/a');
    expect(loaded(service)).toEqual(['/new', '/a']);
    expect(saved()).toEqual(['/new', '/b', '/c', '/a']);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(loaded(service)).toEqual(['/new', '/b', '/c', '/a']);
    expect(service.repository()?.path).toEqual('/new');
  });

  it('preserves a missing saved path while restoring the other tabs and reports the failure', async () => {
    const service = new GitKhronosService();
    native.open.mockImplementation(async ({ path }) => {
      if (path === '/a') throw new Error('No such directory');
      return snapshot(path);
    });
    await service.switchWorkspace('saved');
    expect(service.repository()?.path).toEqual('/b');
    expect(saved()).toEqual(['/a', '/b', '/c']);
    expect([...service.savedRepositoryRestorePaths()]).toEqual([['/a', 'failed'], ['/c', 'opening']]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(loaded(service)).toEqual(['/b', '/c']);
    expect(saved()).toEqual(['/a', '/b', '/c']);
    expect([...service.savedRepositoryRestorePaths()]).toEqual([['/a', 'failed']]);
    expect(service.error()).toBeNull();
    expect(service.removeUnopenedWorkspaceRepositories('saved', ['/a'])).toBe(true);
    expect(service.savedRepositoryRestorePaths().size).toBe(0);
    expect(saved()).toEqual(['/b', '/c']);
  });

  it('never restores a saved entry removed while its read is in flight', async () => {
    const deferred = heldRead();
    const service = new GitKhronosService();
    await service.switchWorkspace('saved');
    native.open.mockImplementationOnce(() => deferred.promise);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(native.open).toHaveBeenLastCalledWith({ path: '/b' });
    expect(service.removeUnopenedWorkspaceRepositories('saved', ['/b'])).toBe(true);
    expect(service.savedRepositoryRestorePaths().has('/b')).toBe(false);
    deferred.finish(snapshot('/b'));
    await vi.advanceTimersByTimeAsync(0);
    expect(loaded(service)).toEqual(['/a', '/c']);
    expect(saved()).toEqual(['/a', '/c']);
    expect(service.repository()?.path).toBe('/a');
  });

  it.each(revisitSchedules)(
    'keeps restore ownership with $order, older=$older, current=$current, membership=$membership',
    async ({ order, older, current, membership }) => {
      const service = new GitKhronosService();
      const firstRead = heldRead();
      const secondRead = heldRead();
      const reads = [firstRead, secondRead];
      let dispatched = 0;
      native.open.mockImplementation(({ path }: { path: string }) => {
        if (path !== '/b') return Promise.resolve(snapshot(path));
        const read = reads[dispatched++];
        if (!read) throw new Error('Unexpected extra open for /b');
        return read.promise;
      });

      await service.switchWorkspace('saved');
      await vi.advanceTimersByTimeAsync(3_000);
      expect(dispatched).toBe(1);
      await service.switchWorkspace('empty');
      expect(service.savedRepositoryRestorePaths().size).toBe(0);
      await service.switchWorkspace('saved');
      await vi.advanceTimersByTimeAsync(3_000);
      expect(dispatched).toBe(2);
      expect((await service.openRepository('/chosen')).status).toBe('success');
      const removed = membership === 'remove';
      if (removed) expect(service.removeUnopenedWorkspaceRepositories('saved', ['/b'])).toBe(true);

      const deliver = async (read: ReturnType<typeof heldRead>, outcome: (typeof replyOutcomes)[number]) => {
        if (outcome === 'success') read.finish(snapshot('/b'));
        else read.fail(new Error('Checkout unavailable'));
        await vi.advanceTimersByTimeAsync(0);
      };
      const assertState = (currentDelivered: boolean) => {
        const opened = currentDelivered && current === 'success' && !removed;
        const paths = removed ? ['/a', '/c', '/chosen'] : ['/a', '/b', '/c', '/chosen'];
        expect(loaded(service)).toEqual(paths.filter(path =>
          (path !== '/b' || opened) && (path !== '/c' || currentDelivered)));
        expect(saved()).toEqual(paths);
        expect(JSON.parse(storage.get(OPEN)!)).toEqual(paths);
        expect(service.repository()?.path).toBe('/chosen');
        expect(service.savedRepositoryRestorePaths().get('/b'))
          .toBe(removed || opened ? undefined : currentDelivered ? 'failed' : 'opening');
      };

      assertState(false);
      if (order === 'older first') {
        await deliver(firstRead, older);
        assertState(false);
      }
      await deliver(secondRead, current);
      assertState(true);
      if (order === 'current first') {
        await deliver(firstRead, older);
        assertState(true);
      }
      expect(dispatched).toBe(2);
    },
  );
});
