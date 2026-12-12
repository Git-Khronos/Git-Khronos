/** Source-language catalog for the first-paint shell. Keep this entry independent
 * of the workspace catalog so no launcher or checkout code enters startup. */
export const STARTUP_SHELL_MESSAGES = {
  workspaceUnavailable: 'The workspace could not be loaded.',
  retry: 'Retry',
  loadingWorkspace: 'Loading your workspace…',
} as const;
