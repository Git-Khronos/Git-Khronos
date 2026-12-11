import { afterEach, describe, expect, it, vi } from 'vitest';

async function prepareProbe(enabled?: boolean) {
  vi.resetModules();
  const mark = vi.spyOn(performance, 'mark').mockReturnValue(new PerformanceMark('test'));
  const document = { visibilityState: 'visible' };
  vi.stubGlobal('document', document);
  vi.stubGlobal('__ownedStartupStatusTimerTrace', enabled);
  return { mark, document, ...(await import('./startup-status-timer-probe')) };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('owned startup status timer diagnostic', () => {
  it('does not make timing entries in ordinary startup', async () => {
    const { mark, armStartupStatusTimerProbe } = await prepareProbe();
    expect(armStartupStatusTimerProbe(150)).toBeUndefined();
    expect(mark).not.toHaveBeenCalled();
  });

  it('preserves timer lineage across delivery, rearm and cancellation', async () => {
    const { mark, document, armStartupStatusTimerProbe } = await prepareProbe(true);
    const first = armStartupStatusTimerProbe(150);
    expect(first).toBeDefined();
    document.visibilityState = 'hidden';
    first?.('entry');
    first?.('rearm', 'history');
    const second = armStartupStatusTimerProbe(1_200);
    expect(second).toBeDefined();
    second?.('cancel');
    expect(mark.mock.calls.map(([name]) => name)).toEqual([
      'gk:startup:status-timer-probe/1/arm/150/visible',
      'gk:startup:status-timer-probe/1/entry/hidden',
      'gk:startup:status-timer-probe/1/rearm/hidden/history',
      'gk:startup:status-timer-probe/2/arm/1200/hidden',
      'gk:startup:status-timer-probe/2/cancel/hidden',
    ]);
  });

  it('bounds the number of observed timers', async () => {
    const { mark, armStartupStatusTimerProbe } = await prepareProbe(true);
    for (let i = 0; i < 16; i++) expect(armStartupStatusTimerProbe(150)).toBeDefined();
    expect(armStartupStatusTimerProbe(150)).toBeUndefined();
    expect(mark).toHaveBeenCalledTimes(16);
  });
});
