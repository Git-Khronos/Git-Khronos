import { describe, expect, it } from 'vitest';
import { applicationUpdateShortcut } from './application-update-shortcut';

type State = NonNullable<Parameters<typeof applicationUpdateShortcut>[0]>;
const offer: State = {
  configured: true, phase: 'available', installedVersion: null, runningVersion: '0.1.8',
  offerId: 'owned-offer', offeredVersion: '0.2.0', verified: false, canInstall: false,
};
const shortcut = (patch: Partial<State> = {}) => applicationUpdateShortcut({ ...offer, ...patch }, true, false);

describe('application update shortcut', () => {
  it('does not show an offer in preview, with stale native status, without trust, or without a complete offer', () => {
    expect(applicationUpdateShortcut(offer, false, false)).toBeNull();
    expect(applicationUpdateShortcut(offer, true, true)).toBeNull();
    expect(applicationUpdateShortcut(null, true, false)).toBeNull();
    expect(shortcut({ configured: false })).toBeNull();
    expect(shortcut({ offerId: null })).toBeNull();
    expect(shortcut({ offeredVersion: null })).toBeNull();
  });

  it('gives downloading, blocked, and ready states distinct names and icons', () => {
    const available = shortcut();
    const downloading = shortcut({ phase: 'downloading' });
    const blocked = shortcut({ phase: 'ready', verified: true, canInstall: true, installBlocker: 'Busy' });
    const ready = shortcut({ phase: 'ready', verified: true, canInstall: true });
    expect(available?.label).toBe('Review available update v0.2.0');
    expect(downloading?.label).toBe('Downloading update v0.2.0');
    expect(blocked?.label).toBe('Review update installation blocker for v0.2.0');
    expect(ready?.label).toBe('Verified update ready to install v0.2.0');
    expect(new Set([available?.iconPath, downloading?.iconPath, blocked?.iconPath, ready?.iconPath]).size).toBe(4);
    expect(shortcut({ phase: 'ready', canInstall: true })).toEqual(available);
    expect(shortcut({ phase: 'ready', verified: true })).toEqual(available);
  });

  it('prefers a confirmed restart over the previous offer and retires it after relaunch', () => {
    expect(shortcut({ phase: 'installed', installedVersion: '0.2.0' }))
      .toEqual({ label: 'Restart required to use v0.2.0', iconPath: null });
    expect(shortcut({ phase: 'installed', installedVersion: '0.1.8' })).toBeNull();
    expect(shortcut({ phase: 'installed', installedVersion: null })).toBeNull();
  });
});
