import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { indexCommands, indexInventory, inventoryPaths } from './state-machine-index.mjs';

const row = '| F02 Navigation | `view.ts` | Select or retire | `app/view.spec.ts` |';
const paths = ['desktop/view.ts', 'core/view.ts', 'desktop/app/view.spec.ts', 'unrelated/view.spec.ts'];
test('lookup preserves shared basenames without guessing an owner, and scopes path-qualified evidence', () => {
  const { families, issues } = indexInventory(row, paths);
  assert.deepEqual(issues, []);
  assert.deepEqual(families.get('F02').ownerFiles[0].paths, ['core/view.ts', 'desktop/view.ts']);
  assert.deepEqual(families.get('F02').coverageFiles[0].paths, ['desktop/app/view.spec.ts']);
});
test('reports broken references outside the tables, duplicate IDs and malformed rows', () => {
  const { issues } = indexInventory([row, row, '| N04 Partial |', 'See `removed.rs`.'].join('\n'), paths);
  assert.deepEqual(issues, ['Missing source or test: removed.rs', 'Duplicate family: F02', 'Malformed inventory row: | N04 Partial |']);
});
test('checks component routes in both directions, including presentation-only entries', () => {
  const section = [row, '## Desktop component crosswalk', '| `dialog`, `retired` | F02 |',
    '| `icon` | — |', '| `dialog` | F98 |', '## Another section', '| `ignored` | N99 |'].join('\n');
  const { routes, issues } = indexInventory(section, [...paths,
    ...['dialog', 'icon', 'new'].map(stem => 'apps/desktop/src/app/' + stem + '.component.ts')]);
  assert.deepEqual(routes.get('icon'), []);
  assert.deepEqual(issues, ['Unknown component: retired', 'Unknown crosswalk family: F98',
    'Duplicate component: dialog', 'Unmapped component: new']);
});

test('source archives resolve local files without mistaking artifacts for owners', t => {
  const root = mkdtempSync(join(tmpdir(), 'gk-inventory-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const path of ['apps/desktop/src/app/view.html', 'target/old/view.html', 'tools/node_modules/vendor/view.html']) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), '');
  }
  mkdirSync(join(root, 'tools/missing.ts'), { recursive: true });
  assert.deepEqual(inventoryPaths(root), ['apps/desktop/src/app/view.html']);
});
test('native navigation separates crate roots and nested modules on a CRLF checkout', () => {
  const modules = ['apps/desktop/src-tauri/src/lib.rs', 'crates/git-core/src/lib.rs',
    'crates/git-core/src/folder/resource.rs', 'crates/git-core/src/folder/tests.rs',
    'crates/git-core/src/resource_tests.rs'];
  const doc = [row, '### Native module crosswalk', '| `F02` | `lib` | `lib`, `folder/resource` |',
    '### Next section', '| `F99` | `ignore` | — |'].join('\r\n');
  const { nativeRoutes, issues } = indexInventory(doc, [...paths, ...modules]);
  assert.deepEqual(issues, []);
  assert.deepEqual([...nativeRoutes.keys()], modules.slice(0, 3));
  assert.deepEqual(indexInventory(doc.replace('`folder/resource`', '`removed`'), [...paths, ...modules]).issues,
    ['Unknown native module: crates/git-core/src/removed.rs', 'Unmapped native module: crates/git-core/src/folder/resource.rs']);
});
test('source lookup includes nested views and non-component runtime modules, not specs or type checks', () => {
  const view = 'apps/desktop/src/app/nested/view.component.ts';
  const module = 'apps/desktop/src/app/draft.ts';
  const shape = 'libs/contracts/src/shape.ts';
  const doc = [row, '## Desktop component crosswalk', '| `nested/view` | F02 |',
    '## Helpers', '### Renderer and contract module crosswalk', '| `F02` | `app/draft` | — |',
    '| — | — | `shape` |'].join('\n');
  const { sources, issues } = indexInventory(doc, [...paths, view, module, shape,
    'apps/desktop/src/build-flags.d.ts', 'apps/desktop/src/app/draft.spec.ts', 'libs/contracts/src/contract-typecheck.ts']);
  assert.deepEqual(issues, []);
  assert.deepEqual(Object.fromEntries(sources), { [view]: ['F02'], [module]: ['F02'], [shape]: [] });
  assert.deepEqual(indexInventory(doc, [...paths, module, shape, 'apps/desktop/src/new-service.ts']).issues, [
    'Unknown component: nested/view', 'Unmapped renderer/contract module: apps/desktop/src/new-service.ts',
  ]);
});

test('command navigation uses registered bindings, not any exported helper, and reports drift', () => {
  const generated = 'export function helper() {}\r\nexport type CommandMap = {\r\n  read: typeof read;\r\n  run: typeof run;\r\n};';
  const families = new Set(['F04']);
  const good = indexCommands('| `F04` | `read`, `run` |', generated, families);
  assert.deepEqual(good.issues, []);
  assert.deepEqual(good.routes.get('run'), ['F04']);
  assert.deepEqual(indexCommands('| `F98` | `read`, `read`, `helper` |', generated, families).issues,
    ['Unknown crosswalk family: F98', 'Duplicate command: read', 'Unknown command: helper', 'Unmapped command: run']);
  assert.match(indexCommands('', generated.replace('read: typeof read', 'read: typeof changed'), families).issues[0],
    /Unexpected CommandMap entry/);
  assert.deepEqual(indexCommands('', '', families).issues, ['No generated commands found']);
});

test('indexes deferred hosting bindings only when included and rejects incomplete or overlapping maps', () => {
  const local = 'export type CommandMap = {\n  run: typeof run;\n};';
  const combined = local.replace('= {', '= DeferredHostingCommandMap & {');
  const deferred = 'export type DeferredHostingCommandMap = {\n  review: (args: { id: string }) => Promise<string>;\n};\n';
  const families = new Set(['F28']);
  const check = (bindings, commands = '`run`') => indexCommands('| `F28` | ' + commands + ' |', bindings, families).issues;
  assert.deepEqual(check(deferred + local), []);
  assert.deepEqual(check(deferred + combined, '`run`, `review`'), []);
  assert.deepEqual(check(combined), ['Missing deferred hosting commands']);
  assert.match(check(deferred.replace('review:', 'run:') + combined)[0], /Unexpected CommandMap entry/);
  assert.match(check(deferred.replace('Promise<string>', 'unknown') + combined)[0], /Unexpected CommandMap entry/);
});
