/** Source-language catalog for restoration and the launcher fallback.
 * Named parameters are part of the message, not concatenated fragments. */
export const STARTUP_WORKSPACE_MESSAGES = {
  restoringSavedRepository: 'Restoring saved repository…',
  openingRepository: (repository: string): string => `Opening ${repository}…`,
  openingSavedRepository: 'Opening a saved repository…',
  showRepositoryLauncher: 'Show repository launcher',
  launcherUnavailable: 'Repository launcher unavailable',
  launcherLoadFailed: 'The launcher could not load. You can still open a local repository or restart Git Khronos.',
  openRepository: 'Open repository…',
  reviewSavedRepositories: 'Review saved repositories',
  failedSavedRepositories: (count: number): string => count === 1
    ? '1 saved repository couldn’t open. See Repository overview.'
    : `${count} saved repositories couldn’t open. See Repository overview.`,
} as const;
