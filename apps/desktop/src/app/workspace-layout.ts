const FORMAT = 'git-khronos.workspace-layout';
const VERSION = 1;
export const MAX_LAYOUT_REPOSITORIES = 50;
export const MAX_LAYOUT_TEXT = 24 * 1024;
const MAX_LAYOUT_LABEL = 60;

// Identifiers have no filesystem or remote meaning. Mapping is always supplied
// locally, by the recipient, after reading the document.
export interface PortableWorkspaceEntry {
  id: string;
  label: string;
}
export interface PortableWorkspaceLayout {
  repositories: readonly PortableWorkspaceEntry[];
  activeId: string | null;
}

type LayoutRead = { layout: PortableWorkspaceLayout; error?: never } | { error: string; layout?: never };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

export function validPortableWorkspaceLabel(label: string): boolean {
  // A short display hint, not a local path, remote URL, or user/account ID.
  return label === label.trim() && label.length <= MAX_LAYOUT_LABEL
    && /^(?=.*[\p{L}\p{N}])[\p{L}\p{M}\p{N} _()-]+$/u.test(label);
}

export function readPortableWorkspaceLayout(text: string): LayoutRead {
  if (text.length > MAX_LAYOUT_TEXT || new TextEncoder().encode(text).length > MAX_LAYOUT_TEXT) {
    return { error: 'The workspace layout is too large.' };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { error: 'The workspace layout is not valid JSON.' };
  }
  if (!record(value) || !exactlyKeys(value, ['format', 'version', 'repositories', 'activeId'])
      || value['format'] !== FORMAT || value['version'] !== VERSION) {
    return { error: 'This is not a supported Git Khronos workspace layout.' };
  }
  const input = value['repositories'];
  if (!Array.isArray(input) || !input.length || input.length > MAX_LAYOUT_REPOSITORIES) {
    return { error: `A workspace layout needs between 1 and ${MAX_LAYOUT_REPOSITORIES} repositories.` };
  }
  const repositories: PortableWorkspaceEntry[] = [];
  const ids = new Set<string>();
  for (const entry of input) {
    if (!record(entry) || !exactlyKeys(entry, ['id', 'label'])
        || typeof entry['id'] !== 'string' || !/^repo-[1-9][0-9]{0,8}$/.test(entry['id'])
        || typeof entry['label'] !== 'string' || !validPortableWorkspaceLabel(entry['label'])) {
      return { error: 'The workspace layout contains an invalid repository ID or label.' };
    }
    const id = entry['id'], label = entry['label'];
    if (ids.has(id)) return { error: 'The workspace layout repeats a repository ID.' };
    ids.add(id);
    repositories.push({ id, label });
  }
  const activeId = value['activeId'];
  if (activeId !== null && (typeof activeId !== 'string' || !ids.has(activeId))) {
    return { error: 'The preferred tab is not included in the workspace layout.' };
  }
  return { layout: { repositories, activeId } };
}

export function writePortableWorkspaceLayout(layout: PortableWorkspaceLayout): string | null {
  // Construct a closed document instead of serializing a workspace or UI model.
  // Additional caller-owned properties (such as paths) cannot be published.
  const text = JSON.stringify({
    format: FORMAT,
    version: VERSION,
    repositories: layout.repositories.map(({ id, label }) => ({ id, label })),
    activeId: layout.activeId,
  }, null, 2);
  return readPortableWorkspaceLayout(text).layout ? text : null;
}

export interface PortableWorkspaceMapping {
  repositoryPaths: string[];
  activeRepositoryPath: string;
  omittedIds: string[];
}

type MappingRead = { mapping: PortableWorkspaceMapping; error?: never } | { error: string; mapping?: never };

/** A null mapping is a deliberate omission. Missing mappings are unfinished. */
export function reviewPortableWorkspaceMapping(
  layout: PortableWorkspaceLayout,
  destinations: ReadonlyMap<string, string | null>,
): MappingRead {
  const repositoryPaths: string[] = [];
  const omittedIds: string[] = [];
  const selected = new Set<string>();
  let activeRepositoryPath: string | null = null;
  for (const { id, label } of layout.repositories) {
    const path = destinations.get(id);
    if (path === undefined || path === '') return { error: `Choose a local folder for ${label} or explicitly omit it.` };
    if (path === null) {
      omittedIds.push(id);
      continue;
    }
    // Inputs have already been resolved by the native checkout path reader.
    if (selected.has(path)) return { error: 'Assign each local checkout to just one repository entry.' };
    selected.add(path);
    repositoryPaths.push(path);
    if (id === layout.activeId) activeRepositoryPath = path;
  }
  if (!repositoryPaths.length) return { error: 'Choose at least one local checkout.' };
  return { mapping: { repositoryPaths, activeRepositoryPath: activeRepositoryPath ?? repositoryPaths[0], omittedIds } };
}
