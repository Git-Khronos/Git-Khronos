import type { WorkingTreeChangeSummary } from '@git-khronos/contracts';

type Section = 'staged' | 'unstaged';

// These literals are substituted into the inline template by the Angular
// compiler. They are text only, not interpolated runtime input.
export const SUMMARY_UNAVAILABLE = 'Line counts unavailable';
export const SUMMARY_RETRY = 'Retry';
export const SUMMARY_PREVIEW_HINT = 'Line totals are calculated by Git in the desktop app.';

export function summaryDescription(section: Section, filtered: boolean, refreshing: boolean): string {
  const basis = section === 'staged'
    ? 'Staged line changes relative to the last commit, or an empty tree before the first commit.'
    : 'Unstaged line changes relative to the index, including untracked text files.';
  return `${basis} Binary or uncounted files are excluded from line totals.`
    + (filtered ? ' Totals cover the whole section, including files hidden by the filter.' : '')
    + (refreshing ? ' Updating; showing the last measured totals.' : '');
}

export function summaryLabel(value: WorkingTreeChangeSummary, section: Section, filtered: boolean, refreshing: boolean): string {
  const additions = `${value.additions} ${value.additions === 1 ? 'addition' : 'additions'}`;
  const deletions = `${value.deletions} ${value.deletions === 1 ? 'deletion' : 'deletions'}`;
  return `${additions} and ${deletions} in ${section} files`
    + (value.uncountedFiles ? `; ${value.uncountedFiles} binary or uncounted ${value.uncountedFiles === 1 ? 'file' : 'files'} excluded` : '')
    + (value.partial ? '; partial totals' : '')
    + (filtered ? '; totals include files hidden by the filter' : '')
    + (refreshing ? '; updating' : '');
}

export const SUMMARY_WAITING = 'Waiting for Git…';
export const SUMMARY_COUNTING = 'Counting lines…';
export const SUMMARY_FILTERED = 'All files';
export const SUMMARY_PARTIAL = '(partial)';
