import { describe, expect, it, vi } from 'vitest';
import { FeatureActivation, featureModule } from './feature-activation';

describe('feature activation', () => {
  it('shares an inert load but not workspace lifetimes', async () => {
    const load = vi.fn(async () => class Dialog {});
    const module = featureModule(load);
    const first = new FeatureActivation(module);
    const second = new FeatureActivation(module);
    expect(first.status().phase).toBe('idle');
    expect(load).not.toHaveBeenCalled();
    const pending = first.open(() => true);
    expect(first.status().phase).toBe('loading');
    const other = second.open(() => true);
    first.dispose();
    await Promise.all([pending, other]);
    await first.open(() => true);
    expect(first.status().phase).toBe('disposed');
    expect(second.status().phase).toBe('ready');
    second.close();
    expect(second.status().phase).toBe('idle');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('ignores cancelled and superseded requests even when returning to the same checkout', async () => {
    const slot = new FeatureActivation(featureModule(async () => 'dialog'));
    const stale = vi.fn(() => true);
    const first = slot.open(stale);
    slot.close();
    const second = slot.open(stale);
    const last = slot.open(() => false);
    await Promise.all([first, second, last]);
    expect(stale).not.toHaveBeenCalled();
    expect(slot.status().phase).toBe('failed');
  });

  it('requires an explicit new request after a failed import', async () => {
    const load = vi.fn(async () => 'dialog').mockRejectedValueOnce(new Error('offline'));
    const slot = new FeatureActivation(featureModule(load));
    await slot.open(() => true);
    expect(slot.status().phase).toBe('failed');
    expect(load).toHaveBeenCalledTimes(1);
    slot.close();
    await slot.open(() => true);
    expect(slot.status()).toEqual({ phase: 'ready', component: 'dialog' });
    expect(load).toHaveBeenCalledTimes(2);
  });
});
