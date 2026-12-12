const prefix = 'git-khronos.commit-draft.v1:';

export interface CommitDraftText {
  readonly summary: string;
  readonly description: string;
  readonly coAuthors: readonly { readonly name: string; readonly email: string }[];
}

/** Native checkout paths are canonical; workspace IDs survive renames and restarts. */
export function commitDraftKey(workspaceId: string, repositoryPath: string): string {
  return prefix + JSON.stringify([workspaceId, repositoryPath]);
}

export function commitDraftWorkspacePrefix(workspaceId: string): string {
  return prefix + JSON.stringify([workspaceId]).slice(0, -1) + ',';
}

export function loadCommitDraftText(key: string): CommitDraftText | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CommitDraftText> | null;
    if (!value || typeof value.summary !== 'string' || typeof value.description !== 'string'
      || !Array.isArray(value.coAuthors)) return null;
    const coAuthors = value.coAuthors.filter(author => author && typeof author.name === 'string'
      && typeof author.email === 'string' && /^[^<>\r\n\0]+$/.test(author.name)
      && /^[^\s<>@\0]+@[^\s<>@\0]+$/.test(author.email))
      .map(({ name, email }) => ({ name, email }));
    return { summary: value.summary, description: value.description, coAuthors };
  } catch {
    return null;
  }
}

export function persistCommitDraftText(key: string, value: CommitDraftText | null): void {
  try {
    if (value && (value.summary || value.description || value.coAuthors.length)) {
      localStorage.setItem(key, JSON.stringify(value));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // The live form and in-session drafts still work without device storage.
  }
}

export function removeWorkspaceCommitDraftText(workspaceId: string): void {
  const match = commitDraftWorkspacePrefix(workspaceId);
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith(match)) localStorage.removeItem(key);
    }
  } catch {
    // Removing a workspace does not depend on device storage availability.
  }
}
