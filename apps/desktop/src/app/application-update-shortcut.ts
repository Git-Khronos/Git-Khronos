import type { ApplicationUpdateStatus } from '@git-khronos/contracts';

type ShortcutState = Pick<ApplicationUpdateStatus,
  'configured' | 'phase' | 'installedVersion' | 'runningVersion' | 'offerId' | 'offeredVersion' |
  'verified' | 'installBlocker' | 'canInstall'>;
type ShortcutKind = 'available' | 'downloading' | 'blocked' | 'ready' | 'restart';

const labels: Record<ShortcutKind, string> = {
  available: 'Review available update v',
  downloading: 'Downloading update v',
  blocked: 'Review update installation blocker for v',
  ready: 'Verified update ready to install v',
  restart: 'Restart required to use v',
};
const paths: Record<Exclude<ShortcutKind, 'restart'>, string> = {
  available: 'M8 11V5m-2.4 2.4L8 5l2.4 2.4',
  downloading: 'M8 5v6m-2.4-2.4L8 11l2.4-2.4',
  blocked: 'M8 4.7v3.9m0 2.3v.2',
  ready: 'M4.8 8.2l2 2L11.2 6',
};

/** Presents native state without granting download or install authority. */
export function applicationUpdateShortcut(state: ShortcutState | null, native: boolean, stale: boolean) {
  if (!native || !state?.configured || stale) return null;
  if (state.phase === 'installed') {
    return state.installedVersion && state.installedVersion !== state.runningVersion
      ? { label: labels.restart + state.installedVersion, iconPath: null } : null;
  }
  if (!state.offerId || !state.offeredVersion) return null;
  const kind = state.phase === 'downloading' ? 'downloading'
    : state.verified && state.installBlocker ? 'blocked'
    : state.phase === 'ready' && state.verified && state.canInstall ? 'ready'
    : 'available';
  return { label: labels[kind] + state.offeredVersion, iconPath: paths[kind] };
}
