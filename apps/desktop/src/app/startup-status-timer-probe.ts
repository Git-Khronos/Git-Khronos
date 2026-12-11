// Only the owned startup diagnostic enables these bounded, payload-free marks.
const probeGlobal = globalThis as typeof globalThis & { __ownedStartupStatusTimerTrace?: boolean };
type TimerEvent = 'entry' | 'cancel' | 'stale' | 'rearm' | 'early-status' | 'metadata';
type TimerBlock = 'live-refresh' | 'busy' | 'details' | 'history' | 'changes' | 'fetch';
export type StartupStatusTimerProbe = (event: TimerEvent, reason?: TimerBlock) => void;

let sequence = 0;

export function armStartupStatusTimerProbe(delay: number): StartupStatusTimerProbe | undefined {
  if (probeGlobal.__ownedStartupStatusTimerTrace !== true || sequence >= 16) return undefined;
  const prefix = `gk:startup:status-timer-probe/${++sequence}`;
  const visibility = () => document.visibilityState === 'visible' ? 'visible' : 'hidden';
  performance.mark(`${prefix}/arm/${delay}/${visibility()}`);
  return (event, reason) => {
    performance.mark(`${prefix}/${event}/${visibility()}${reason ? `/${reason}` : ''}`);
  };
}
