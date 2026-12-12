export const MERGE_PARENT_MESSAGES = {
  label: 'Compare against merge parent',
  explanation: 'Files, line counts, and patches are relative to this parent.',
  option: (index: number, oid: string): string => index === 0
    ? `Parent 1 · first parent (${oid})` : `Parent ${index + 1} (${oid})`,
  unchanged: 'This merge has no file changes relative to the selected parent.',
  incomplete: 'The file list is incomplete; the selected parent may have changes.',
} as const;
