import { invokeCommand, type CommandResult } from '@git-khronos/contracts/dispatch';
import { isTauri } from '@tauri-apps/api/core';

let pending: Promise<CommandResult<'system_info'>> | undefined;

// Only the read-only capability probe can overlap workspace loading.
// The service still owns failure handling, incoming links and restoration.
export function startSystemInfo(): void {
  if (!isTauri() || pending) return;
  pending = invokeCommand('system_info', {});
  // Warm the inert module only. The service must still own the listener.
  void import('./incoming-links-controller').catch(() => undefined);
  // A fast rejection may precede workspace creation. Keep the original
  // promise for the service so a failure is reported exactly once.
  void pending.catch(() => undefined);
}

export function takeSystemInfo(): Promise<CommandResult<'system_info'>> {
  const request = pending;
  pending = undefined;
  return request ?? invokeCommand('system_info', {});
}
