import { compareNaturalNames } from './natural-name-order';

type PathItem = { readonly path: string };
type Kind = 'directory' | 'file';
type Node<T extends PathItem, R> = {
  directories: Map<string, Node<T, R>>;
  files: T[];
  prepared?: { directories: { path: string; row: R; child: Node<T, R> }[]; files: R[] };
};

export function prepareFileTree<T extends PathItem, R>(
  items: readonly T[],
  ascending: boolean,
  makeRow: (kind: Kind, path: string, label: string, depth: number, item: T | null) => R,
): (collapsed: ReadonlySet<string>) => R[] {
  const root: Node<T, R> = { directories: new Map(), files: [] };
  for (const item of items) {
    const parts = item.path.split('/').filter(Boolean);
    let node = root;
    for (const directory of parts.slice(0, -1)) {
      let child = node.directories.get(directory);
      if (!child) {
        child = { directories: new Map(), files: [] };
        node.directories.set(directory, child);
      }
      node = child;
    }
    node.files.push(item);
  }
  const compare = (left: string, right: string) =>
    ascending ? compareNaturalNames(left, right) : -compareNaturalNames(left, right);
  const prepare = (node: Node<T, R>, parentPath: string, depth: number) => {
    // A collapse/expand changes only the traversal. Unvisited children
    // remain unsorted until someone expands their parent for the first time.
    if (node.prepared) return node.prepared;
    const directories = [...node.directories].sort(([left], [right]) => compare(left, right)).map(([name, child]) => {
      const path = parentPath ? `${parentPath}/${name}` : name;
      return { path, row: makeRow('directory', path, name, depth, null), child };
    });
    const files = node.files.sort((left, right) => compare(left.path, right.path)).map(item =>
      makeRow('file', item.path, item.path.split('/').at(-1) ?? item.path, depth, item));
    node.directories.clear();
    node.files.length = 0;
    return node.prepared = { directories, files };
  };
  return collapsed => {
    const rows: R[] = [];
    const append = (node: Node<T, R>, parent: string, depth: number) => {
      const children = prepare(node, parent, depth);
      for (const { path, row, child } of children.directories) {
        rows.push(row);
        if (!collapsed.has(path)) append(child, path, depth + 1);
      }
      for (const file of children.files) rows.push(file);
    };
    append(root, '', 0);
    return rows;
  };
}
