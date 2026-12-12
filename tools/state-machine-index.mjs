// Offline navigation over the inventory, not a detector or a behavioral gate.
import { globSync, readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const sourceRefs = text => [...new Set(Array.from(text.matchAll(/`([^\s`]+\.(?:ts|rs|mjs|py|sh|html))`/g), m => m[1]))];

// Keep source-only exports usable. Do not descend into build outputs, restored
// archives, Rust targets or dependency directories when looking up basenames.
export function inventoryPaths(cwd) {
  const sources = ['*', 'apps/desktop/src/**/*', 'apps/desktop/src-tauri/*',
    'apps/desktop/src-tauri/{src,tests,examples}/**/*', 'crates/git-core/{src,tests}/**/*',
    'libs/contracts/src/**/*', 'e2e/**/*', 'tools/**/*'];
  return globSync(sources, { cwd, withFileTypes: true, exclude: ['**/node_modules/**', '**/__pycache__/**'] })
    .filter(entry => entry.isFile() && /\.(?:ts|rs|mjs|py|sh|html)$/.test(entry.name))
    .map(entry => relative(cwd, resolve(entry.parentPath, entry.name)).split(sep).join('/'));
}

export function indexInventory(markdown, paths) {
  markdown = markdown.replace(/\r\n/g, '\n');
  const issues = [];
  const byName = Map.groupBy(paths, path => path.split('/').at(-1));
  const resolveRef = ref => (byName.get(ref.split('/').at(-1)) ?? [])
    .filter(path => path === ref || path.endsWith('/' + ref)).sort();
  for (const ref of sourceRefs(markdown)) {
    if (!resolveRef(ref).length) issues.push('Missing source or test: ' + ref);
  }

  const families = new Map();
  for (const line of markdown.split('\n')) {
    const row = /^\| ([FND]\d+[a-z]?) ([^|]+) \| (.+) \| (.+) \| (.+) \|$/.exec(line);
    if (!row) {
      if (/^\| [FND]\d/.test(line)) issues.push('Malformed inventory row: ' + line);
      continue;
    }
    const [, id, title, owner, transitions, coverage] = row;
    if (families.has(id)) issues.push('Duplicate family: ' + id);
    const files = text => sourceRefs(text).map(reference => ({ reference, paths: resolveRef(reference) }));
    families.set(id, { id, title: title.trim(), owner, transitions, coverage,
      ownerFiles: files(owner), coverageFiles: files(coverage) });
  }
  if (!families.size) issues.push('No inventory families found');
  // Crosswalk rows name surfaces (including pure presentation), not authorities.
  const componentPath = /^apps\/desktop\/src\/app\/(.+)\.component\.ts$/;
  const components = new Set(paths.map(path => componentPath.exec(path)?.[1]).filter(Boolean));
  const section = markdown.split(/^## Desktop component crosswalk$/m)[1]?.split(/^## /m)[0] ?? '';
  const routes = new Map();
  for (const line of section.split('\n')) {
    if (!line.startsWith('| `')) continue;
    const [, stems, refs] = line.split('|').map(cell => cell.trim());
    const ids = refs === '—' ? [] : (refs ?? '').split(', ');
    for (const id of ids) if (!families.has(id)) issues.push('Unknown crosswalk family: ' + id);
    for (const stem of stems.split(', ').map(cell => cell.replace(/^`|`$/g, ''))) {
      if (!components.has(stem)) issues.push('Unknown component: ' + stem);
      if (routes.has(stem)) issues.push('Duplicate component: ' + stem);
      routes.set(stem, ids);
    }
  }
  for (const stem of components) if (!routes.has(stem)) issues.push('Unmapped component: ' + stem);
  function moduleRoutes({ heading, roots, extension, include, label }) {
    const expected = new Set(paths.filter(path => roots.some(root => path.startsWith(root))
      && path.endsWith(extension) && include(path)));
    const block = ('\n' + markdown).split('\n### ' + heading + '\n')[1]?.split(/^#{1,3} /m)[0] ?? '';
    const result = new Map();
    const names = cell => cell === '—' ? [] : cell.split(', ').map(value => value.replace(/^`|`$/g, ''));
    for (const line of block.split('\n')) {
      if (!line.startsWith('| `') && !line.startsWith('| — |')) continue;
      const [, refs, ...columns] = line.split('|').map(cell => cell.trim());
      if (columns.length !== roots.length + 1) { issues.push('Malformed ' + label + ' crosswalk row: ' + line); continue; }
      const ids = names(refs);
      for (const id of ids) if (!families.has(id)) issues.push('Unknown crosswalk family: ' + id);
      roots.forEach((root, index) => {
        for (const stem of names(columns[index])) {
          const path = root + stem + extension;
          if (!expected.has(path)) issues.push('Unknown ' + label + ' module: ' + path);
          if (result.has(path)) issues.push('Duplicate ' + label + ' module: ' + path);
          result.set(path, ids);
        }
      });
    }
    for (const path of expected) if (!result.has(path)) issues.push('Unmapped ' + label + ' module: ' + path);
    return result;
  }
  const nativeRoutes = moduleRoutes({ heading: 'Native module crosswalk', label: 'native',
    roots: ['apps/desktop/src-tauri/src/', 'crates/git-core/src/'], extension: '.rs',
    include: path => !/(?:_|\/)tests\.rs$/.test(path) });
  const rendererRoutes = moduleRoutes({ heading: 'Renderer and contract module crosswalk', label: 'renderer/contract',
    roots: ['apps/desktop/src/', 'libs/contracts/src/'], extension: '.ts',
    include: path => !/\.(?:spec|d|component)\.ts$/.test(path) && path !== 'libs/contracts/src/contract-typecheck.ts' });
  const sources = new Map([...nativeRoutes, ...rendererRoutes, ...Array.from(routes,
    ([stem, ids]) => ['apps/desktop/src/app/' + stem + '.component.ts', ids])]);
  return { families, issues, routes, nativeRoutes, rendererRoutes, sources };
}

// The adapter emits one named function binding per CommandMap entry. Refuse an
// unfamiliar shape rather than accidentally validating an incomplete registry.
export function indexCommands(markdown, bindings, families) {
  const issues = [];
  const source = bindings.replace(/\r\n/g, '\n');
  const registry = /^export type CommandMap = (DeferredHostingCommandMap & )?\{\n([\s\S]*?)^\};/m.exec(source);
  const commands = new Set();
  function collect(body, pattern) {
    for (const line of body.trim().split('\n').filter(Boolean)) {
      const entry = pattern.exec(line.trim());
      if (!entry || commands.has(entry[1])) issues.push('Unexpected CommandMap entry: ' + line.trim());
      else commands.add(entry[1]);
    }
  }
  if (registry?.[1]) {
    const deferred = /^export type DeferredHostingCommandMap = \{\n([\s\S]*?)^\};/m.exec(source);
    if (!deferred?.[1].trim()) issues.push('Missing deferred hosting commands');
    else collect(deferred[1], /^(\w+): \(args: \{ .* \}\) => Promise<.+>;$/);
  }
  if (registry) collect(registry[2], /^(\w+): typeof \1;$/);
  if (!commands.size) issues.push('No generated commands found');
  const routes = new Map();
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.startsWith('| `')) continue;
    const cols = /^\| (.+?) \| (.+?) \|$/.exec(line);
    if (!cols) { issues.push('Malformed command row: ' + line); continue; }
    const names = cell => cell.split(', ').map(value => value.replace(/^`|`$/g, ''));
    const ids = names(cols[1]);
    for (const id of ids) if (!families.has(id)) issues.push('Unknown crosswalk family: ' + id);
    for (const name of names(cols[2])) {
      if (!commands.has(name)) issues.push('Unknown command: ' + name);
      if (routes.has(name)) issues.push('Duplicate command: ' + name);
      routes.set(name, ids);
    }
  }
  for (const name of commands) if (!routes.has(name)) issues.push('Unmapped command: ' + name);
  return { routes, issues };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = {
    list: { type: 'boolean' }, family: { type: 'string' }, source: { type: 'string' },
    command: { type: 'string' }, component: { type: 'string' }, native: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  };
  const usage = 'Usage: node tools/state-machine-index.mjs [--list | --family ID | --source PATH | --command NAME | --component STEM | --native PATH]';
  let values;
  try {
    ({ values } = parseArgs({ options }));
  } catch (error) {
    console.error(error.message + '\n' + usage);
    process.exit(2);
  }
  if (values.help) {
    console.log(usage + '\nWithout options, checks the inventory and source crosswalks. Lookups print JSON; paths are repository-relative.');
    process.exit(0);
  }
  const cwd = fileURLToPath(new URL('../', import.meta.url));
  const { families, issues, routes, nativeRoutes, rendererRoutes, sources } = indexInventory(readFileSync(resolve(cwd, 'docs/state-machines.md'), 'utf8'),
    inventoryPaths(cwd));
  const commands = indexCommands(readFileSync(resolve(cwd, 'docs/state-machine-commands.md'), 'utf8'),
    readFileSync(resolve(cwd, 'libs/contracts/src/native.ts'), 'utf8'), families);
  issues.push(...commands.issues);
  if (values.command !== undefined && !commands.routes.has(values.command)) issues.push('Unknown command: ' + values.command);
  if (values.family !== undefined && !families.has(values.family)) issues.push('Unknown family: ' + values.family);
  if (values.component !== undefined && !routes.has(values.component)) issues.push('Unknown component: ' + values.component);
  if (values.native !== undefined && !nativeRoutes.has(values.native)) issues.push('Unknown native module: ' + values.native);
  if (values.source !== undefined && !sources.has(values.source)) issues.push('Unknown source: ' + values.source);
  if ([values.list, values.family, values.component, values.native, values.source, values.command].filter(value => value !== undefined).length > 1) issues.push('Choose one lookup mode');
  if (issues.length) {
    console.error(issues.join('\n'));
    process.exitCode = 1;
  } else if (values.family !== undefined) {
    console.log(JSON.stringify(families.get(values.family), null, 2));
  } else if (values.component !== undefined) {
    console.log(JSON.stringify({ component: values.component, families: routes.get(values.component) }, null, 2));
  } else if (values.native !== undefined) {
    console.log(JSON.stringify({ native: values.native, families: nativeRoutes.get(values.native) }, null, 2));
  } else if (values.source !== undefined) {
    console.log(JSON.stringify({ source: values.source, families: sources.get(values.source) }, null, 2));
  } else if (values.command !== undefined) {
    console.log(JSON.stringify({ command: values.command,
      families: commands.routes.get(values.command).map(id => families.get(id)) }, null, 2));
  } else if (values.list) {
    console.log(JSON.stringify(Array.from(families.values(), ({ id, title }) => ({ id, title })), null, 2));
  } else {
    console.log(families.size + ' inventory families; ' + routes.size + ' components, ' + rendererRoutes.size + ' other renderer/contract modules and ' + nativeRoutes.size + ' native modules mapped; ' + commands.routes.size + ' commands mapped; quoted source and test references resolve. No behavior tested.');
  }
}
