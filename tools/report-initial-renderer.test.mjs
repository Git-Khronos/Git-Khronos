import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { budgetBytes, enforceSavedRestore, initialRendererReport } from './report-initial-renderer.mjs';

const budget = { maximumWarning: '100B', maximumError: '155B' };
const index = `<link rel="stylesheet" href="styles.css" media="print">
<link rel='stylesheet' href='styles.css'>
<link rel="modulepreload" href="./shared.js">
<link rel="preload" as="image" href="logo.svg">
<script type="module" src="main.js"></script>
<script>const inline = true;</script>`;

const metagraph = { outputs: {
  'main.js': { bytes: 80, imports: [{ kind: 'import-statement', path: 'shared.js' },
    { kind: 'dynamic-import', path: 'dialog.js' }, { kind: 'import-statement', path: '@outside', external: true }],
  inputs: { 'root.ts': { bytesInOutput: 59 } } },
  'shared.js': { bytes: 20, imports: [{ kind: 'import-statement', path: 'core.js' }],
    inputs: { 'root.ts': { bytesInOutput: 2 }, 'lib.ts': { bytesInOutput: 15 } } },
  'core.js': { bytes: 12, imports: [], inputs: { 'lib.ts': { bytesInOutput: 8 } } },
  'styles.css': { bytes: 25, imports: [{ kind: 'import-rule', path: 'tokens.css' },
    { kind: 'url-token', path: 'font.woff2' }] },
  'tokens.css': { bytes: 7, imports: [] },
  'dialog.js': { bytes: 850, imports: [{ kind: 'import-statement', path: 'shared.js' }] },
} };

test('reports unique emitted entry files and static imports, not lazily loaded dialogs', () => {
  const report = initialRendererReport(index, metagraph, budget);
  assert.equal(report.initialBytes, 144);
  assert.equal(report.warningOverageBytes, 44);
  assert.equal(report.errorHeadroomBytes, 11);
  assert.deepEqual(report.assets.map(asset => asset.path), ['core.js', 'main.js', 'shared.js', 'styles.css', 'tokens.css']);
  assert.deepEqual(report.inputAttribution, {
    kind: 'unverified-bundler-metadata',
    outputsOverAttributed: [],
    largestInputs: [{ path: 'root.ts', metadataInputBytes: 61 }, { path: 'lib.ts', metadataInputBytes: 23 }],
  });
});

test('rejects renderer specs in the lazy output graph or tree-shaken build inputs', () => {
  const path = 'apps/desktop/src/app/fixture.spec.ts';
  const lazy = structuredClone(metagraph);
  lazy.outputs['dialog.js'].inputs = { [path]: { bytesInOutput: 12 } };
  assert.throws(() => initialRendererReport(index, lazy, budget), /depends on a test module/);
  const unused = { ...metagraph, inputs: { [path.replaceAll('/', '\\')]: { bytes: 12 } } };
  assert.throws(() => initialRendererReport(index, unused, budget), /depends on a test module/);
});

test('flags input attribution larger than emitted chunks without inflating the budget', () => {
  const metadata = structuredClone(metagraph);
  metadata.outputs['main.js'].inputs['root.ts'].bytesInOutput = 99;
  metadata.outputs['dialog.js'].inputs = { 'dialog.ts': { bytesInOutput: 900 } };
  const report = initialRendererReport(index, metadata, budget);
  assert.equal(report.initialBytes, 144);
  assert.equal(report.errorHeadroomBytes, 11);
  assert.deepEqual(report.inputAttribution.outputsOverAttributed, [
    { path: 'main.js', emittedBytes: 80, metadataInputBytes: 99 },
  ]);
  assert.deepEqual(report.inputAttribution.largestInputs[0], { path: 'root.ts', metadataInputBytes: 101 });
  assert.ok(report.inputAttribution.largestInputs.every(({ path }) => path !== 'dialog.ts'));
});

test('matches decimal Angular budget units without changing the budgets', () => {
  assert.equal(budgetBytes('900kB'), 900_000);
  assert.equal(budgetBytes('1.45MB'), 1_450_000);
  for (const invalid of [undefined, '0kB', '3GiB', '-15kB', '0.1B']) {
    assert.throws(() => budgetBytes(invalid), /initial bundle budget/);
  }
});

test('refuses mismatched build metadata and nonlocal asset paths', () => {
  for (const source of ['', '<script src="./not-in-build.js"></script>', '<link rel="stylesheet" href="../outside.css">']) {
    assert.throws(() => initialRendererReport(source, metagraph, budget), /initial|local renderer/);
  }
  const incomplete = structuredClone(metagraph);
  delete incomplete.outputs['core.js'];
  assert.throws(() => initialRendererReport(index, incomplete, budget), /initial asset: core.js/);
});

test('CLI cross-checks file sizes against metadata in the selected output directory', () => {
  const root = mkdtempSync(join(tmpdir(), 'khronos-initial-renderer-'));
  try {
    const browser = join(root, 'browser');
    mkdirSync(browser);
    writeFileSync(join(browser, 'index.html'), '<script type="module" src="main.js"></script>');
    writeFileSync(join(root, 'browser-stats.json'), JSON.stringify({ outputs: { 'main.js': { bytes: 3, imports: [] } } }));
    const asset = join(browser, 'main.js');
    writeFileSync(asset, '123');
    const args = [fileURLToPath(new URL('./report-initial-renderer.mjs', import.meta.url)), root];
    const report = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
    assert.equal(report.initialBytes, 3);
    const recorded = join(root, 'initial-renderer.json');
    const receipt = execFileSync(process.execPath, [...args, '--record'], { encoding: 'utf8' });
    assert.match(receipt, /Initial renderer: 3 bytes/);
    assert.deepEqual(JSON.parse(readFileSync(recorded, 'utf8')), report);
    assert.deepEqual(readdirSync(browser).sort(), ['index.html', 'main.js']);
    assert.deepEqual(readdirSync(root).sort(), ['browser', 'browser-stats.json', 'initial-renderer.json']);
    rmSync(recorded);
    writeFileSync(asset, 'changed');
    const mismatch = spawnSync(process.execPath, [...args, '--record'], { encoding: 'utf8' });
    assert.equal(mismatch.status, 1);
    assert.match(mismatch.stderr, /asset size differ: main.js/);
    assert.equal(existsSync(recorded), false);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test('the production gate accepts its warning boundary but records and fails one byte above it', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'khronos-initial-renderer-budget-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const browser = join(root, 'browser');
  const cli = fileURLToPath(new URL('./report-initial-renderer.mjs', import.meta.url));
  mkdirSync(browser);
  writeFileSync(join(browser, 'index.html'), '<script type="module" src="main.js"></script>');
  for (const bytes of [350_000, 350_001]) {
    writeFileSync(join(browser, 'main.js'), Buffer.alloc(bytes));
    writeFileSync(join(root, 'browser-stats.json'), JSON.stringify({ outputs: { 'main.js': { bytes, imports: [] } } }));
    const result = spawnSync(process.execPath, [cli, root, '--record', '--enforce-warning'], { encoding: 'utf8' });
    assert.equal(result.status, bytes === 350_000 ? 0 : 1, result.stderr);
    if (bytes > 350_000) assert.match(result.stderr, /warning budget by 1 bytes/);
    const report = JSON.parse(readFileSync(join(root, 'initial-renderer.json'), 'utf8'));
    assert.equal(report.initialBytes, bytes);
    assert.equal(report.warningOverageBytes, bytes - 350_000);
    assert.equal(report.errorBytes, 400_000);
  }
});

test('the workspace gate bounds initial and immediate workspace assets together', t => {
  const root = mkdtempSync(join(tmpdir(), 'khronos-workspace-budget-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const browser = join(root, 'browser');
  const cli = fileURLToPath(new URL('./report-initial-renderer.mjs', import.meta.url));
  mkdirSync(browser);
  writeFileSync(join(browser, 'index.html'), '<script src="main.js"></script>');
  writeFileSync(join(browser, 'main.js'), Buffer.alloc(300_000));
  const stats = join(root, 'browser-stats.json');
  const metadata = { outputs: {
    'main.js': { bytes: 300_000, imports: [{ kind: 'dynamic-import', path: 'workspace.js' }] },
    'workspace.js': { entryPoint: 'apps/desktop/src/app/app.component.ts', bytes: 0, imports: [] },
  } };
  const args = [cli, root, '--record', '--enforce-warning', '--enforce-workspace'];
  for (const bytes of [1_100_000, 1_100_001]) {
    metadata.outputs['workspace.js'].bytes = bytes;
    writeFileSync(stats, JSON.stringify(metadata));
    writeFileSync(join(browser, 'workspace.js'), Buffer.alloc(bytes));
    const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.equal(result.status, Number(bytes > 1_100_000), result.stderr);
    if (result.status) assert.match(result.stderr, /Workspace startup exceeds.*by 1 bytes/);
    const report = JSON.parse(readFileSync(join(root, 'initial-renderer.json'), 'utf8'));
    assert.equal(report.initialBytes, 300_000);
    assert.equal(report.workspaceStartup.totalBytes, 300_000 + bytes);
  }
  delete metadata.outputs['workspace.js'];
  metadata.outputs['main.js'].imports = [];
  writeFileSync(stats, JSON.stringify(metadata));
  const missing = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /workspace import was not found/);
});

test('compares two emitted builds without counting lazy files or rewriting reports', () => {
  const root = mkdtempSync(join(tmpdir(), 'khronos-renderer-compare-'));
  try {
    const baseline = join(root, 'baseline');
    const candidate = join(root, 'candidate');
    for (const [directory, js, css] of [[baseline, 16, 9], [candidate, 11, 10]]) {
      const browser = join(directory, 'browser');
      mkdirSync(browser, { recursive: true });
      writeFileSync(join(browser, 'index.html'), '<script src="main.js"></script><link rel="stylesheet" href="styles.css">');
      writeFileSync(join(browser, 'main.js'), 'x'.repeat(js));
      writeFileSync(join(browser, 'styles.css'), 'x'.repeat(css));
      writeFileSync(join(browser, 'optional.js'), 'x'.repeat(80));
      writeFileSync(join(directory, 'browser-stats.json'), JSON.stringify({ outputs: {
        'main.js': { bytes: js, imports: [{ kind: 'dynamic-import', path: 'optional.js' }] },
        'styles.css': { bytes: css, imports: [] },
        'optional.js': { bytes: 80, imports: [] },
      } }));
    }
    const cli = fileURLToPath(new URL('./report-initial-renderer.mjs', import.meta.url));
    const args = [cli, '--compare', baseline, candidate];
    const result = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
    assert.equal(result.baseline.initialBytes, 25);
    assert.equal(result.candidate.initialBytes, 21);
    assert.equal(result.delta.initialBytes, -4);
    assert.equal(result.delta.javascriptBytes, -5);
    assert.equal(result.delta.stylesheetBytes, 1);
    assert.equal(result.delta.gzipBytes, result.candidate.gzipBytes - result.baseline.gzipBytes);
    assert.equal(result.delta.brotliBytes, result.candidate.brotliBytes - result.baseline.brotliBytes);
    assert.equal(result.warningBytes, 350_000);
    assert.equal(existsSync(join(candidate, 'initial-renderer.json')), false);
    writeFileSync(join(candidate, 'browser', 'main.js'), 'changed');
    const mismatch = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.equal(mismatch.status, 1);
    assert.match(mismatch.stderr, /asset size differ: main.js/);
    assert.equal(spawnSync(process.execPath, [cli, '--compare', baseline]).status, 1);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test('counts the immediate workspace import separately without counting optional features twice', () => {
  const metadata = structuredClone(metagraph);
  metadata.outputs['main.js'].imports.push({ kind: 'dynamic-import', path: 'workspace.js' });
  metadata.outputs['workspace.js'] = {
    entryPoint: 'apps/desktop/src/app/app.component.ts',
    bytes: 50,
    inputs: { 'workspace.ts': { bytesInOutput: 70 } },
    imports: [
      { kind: 'import-statement', path: 'main.js' },
      { kind: 'import-statement', path: './workspace-helper.js' },
      { kind: 'dynamic-import', path: 'dialog.js' },
    ],
  };
  metadata.outputs['workspace-helper.js'] = {
    bytes: 11, imports: [{ kind: 'import-statement', path: 'core.js' }],
  };
  const report = initialRendererReport(index, metadata, budget);
  assert.equal(report.initialBytes, 144);
  assert.equal(report.warningOverageBytes, 44);
  assert.deepEqual(report.workspaceStartup, {
    entry: 'workspace.js',
    additionalBytes: 61,
    totalBytes: 205,
    additionalAssets: [{ path: 'workspace-helper.js', bytes: 11 }, { path: 'workspace.js', bytes: 50 }],
    inputAttribution: {
      kind: 'unverified-bundler-metadata',
      outputsOverAttributed: [{ path: 'workspace.js', emittedBytes: 50, metadataInputBytes: 70 }],
      largestInputs: [{ path: 'workspace.ts', metadataInputBytes: 70 }],
    },
  });
  delete metadata.outputs['workspace-helper.js'];
  assert.throws(() => initialRendererReport(index, metadata, budget), /workspace-helper.js/);
});

test('startup includes native startup listeners and excludes optional workspace dialogs', () => {
  const metadata = structuredClone(metagraph);
  metadata.outputs['main.js'].imports.push({ kind: 'dynamic-import', path: 'workspace.js' });
  metadata.outputs['workspace.js'] = {
    entryPoint: 'apps/desktop/src/app/app.component.ts', bytes: 50, imports: [
      { kind: 'dynamic-import', path: 'authentication.js' },
      { kind: 'dynamic-import', path: 'incoming-links.js' },
      { kind: 'dynamic-import', path: 'dialog.js' },
    ],
  };
  metadata.outputs['authentication.js'] = {
    entryPoint: 'apps/desktop/src/app/authentication.component.ts', bytes: 20, imports: [
      { kind: 'import-statement', path: 'core.js' },
    ],
  };
  metadata.outputs['incoming-links.js'] = {
    entryPoint: 'apps/desktop/src/app/incoming-links-controller.ts',
    bytes: 8,
    imports: [{ kind: 'import-statement', path: 'shared.js' }],
  };
  metadata.outputs['main.js'].imports.push({ kind: 'dynamic-import', path: 'session.js' });
  metadata.outputs['session.js'] = {
    entryPoint: 'apps/desktop/src/app/git-khronos.service.ts', bytes: 11,
    imports: [{ kind: 'import-statement', path: 'shared.js' }],
  };
  const startup = initialRendererReport(index, metadata, budget).workspaceStartup;
  assert.equal(startup.totalBytes, 233);
  assert.deepEqual(startup.additionalAssets, [
    { path: 'authentication.js', bytes: 20 },
    { path: 'incoming-links.js', bytes: 8 },
    { path: 'session.js', bytes: 11 },
    { path: 'workspace.js', bytes: 50 },
  ]);
});

test('also verifies on-disk bytes for the workspace startup chunks', t => {
  const directory = mkdtempSync(join(tmpdir(), 'khronos-workspace-startup-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const browser = join(directory, 'browser');
  mkdirSync(browser);
  writeFileSync(join(browser, 'index.html'), '<script src="main.js"></script>');
  writeFileSync(join(browser, 'main.js'), '123');
  writeFileSync(join(browser, 'workspace.js'), '12345678');
  writeFileSync(join(directory, 'browser-stats.json'), JSON.stringify({ outputs: {
    'main.js': { bytes: 3, imports: [{ kind: 'dynamic-import', path: 'workspace.js' }] },
    'workspace.js': { bytes: 7, imports: [], entryPoint: 'apps/desktop/src/app/app.component.ts' },
  } }));
  const cli = fileURLToPath(new URL('./report-initial-renderer.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, directory], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /asset size differ: workspace.js/);
});

test('compares workspace startup across builds without treating missing graphs as zero', t => {
  const root = mkdtempSync(join(tmpdir(), 'khronos-workspace-compare-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const makeBuild = (name, size) => {
    const directory = join(root, name);
    const browser = join(directory, 'browser');
    mkdirSync(browser, { recursive: true });
    writeFileSync(join(browser, 'index.html'), '<script src="main.js"></script>');
    writeFileSync(join(browser, 'main.js'), 'main');
    const metadata = { outputs: {
      'main.js': { bytes: 4, imports: [] },
    } };
    if (size !== null) {
      metadata.outputs['main.js'].imports.push({ kind: 'dynamic-import', path: 'workspace.js' });
      metadata.outputs['workspace.js'] = {
        bytes: size, entryPoint: 'apps/desktop/src/app/app.component.ts', imports: [],
      };
      writeFileSync(join(browser, 'workspace.js'), 'w'.repeat(size));
    }
    writeFileSync(join(directory, 'browser-stats.json'), JSON.stringify(metadata));
    return directory;
  };
  const before = makeBuild('before', 120);
  const after = makeBuild('after', 100);
  const legacy = makeBuild('legacy', null);
  const cli = fileURLToPath(new URL('./report-initial-renderer.mjs', import.meta.url));
  const compare = baseline => JSON.parse(execFileSync(process.execPath, [cli, '--compare', baseline, after], { encoding: 'utf8' }));
  const report = compare(before);
  assert.equal(report.delta.initialBytes, 0);
  assert.equal(report.workspaceStartup.baseline.totalBytes, 124);
  assert.equal(report.workspaceStartup.candidate.totalBytes, 104);
  assert.equal(report.workspaceStartup.delta.totalBytes, -20);
  assert.equal(report.workspaceStartup.delta.additionalBytes, -20);
  assert.equal(report.workspaceStartup.delta.gzipBytes,
    report.workspaceStartup.candidate.gzipBytes - report.workspaceStartup.baseline.gzipBytes);
  assert.equal(compare(legacy).workspaceStartup.baseline, null);
  assert.equal(compare(legacy).workspaceStartup.delta, null);
});

function savedRestoreFixture() {
  const metadata = structuredClone(metagraph);
  const outputs = metadata.outputs;
  const dynamic = path => ({ kind: 'dynamic-import', path });
  const shared = { kind: 'import-statement', path: 'graph-shared.js' };
  const entry = name => 'apps/desktop/src/app/' + name + '.ts';
  outputs['main.js'].imports.push(dynamic('workspace.js'), dynamic('links.js'));
  outputs['workspace.js'] = {
    entryPoint: entry('app.component'), bytes: 100,
    imports: ['graph.js', 'auth.js', 'event.js', 'window.js', 'webview.js', 'wip.js'].map(dynamic),
  };
  for (const [file, name] of [
    ['graph', 'graph-viewport.component'], ['wip', 'worktree-graph-row.component'],
    ['auth', 'authentication.component'], ['links', 'incoming-links-controller'],
  ]) outputs[file + '.js'] = { entryPoint: entry(name), bytes: 10, imports: [] };
  for (const api of ['window', 'webview', 'event']) {
    outputs[api + '.js'] = {
      entryPoint: 'node_modules/.pnpm/sdk/node_modules/@tauri-apps/api/' + api + '.js', bytes: 2, imports: [],
    };
  }
  outputs['graph.js'].imports.push(shared);
  outputs['wip.js'].imports.push(shared);
  outputs['graph-shared.js'] = { bytes: 9, imports: [{ kind: 'import-statement', path: 'core.js' }] };
  return metadata;
}

test('saved restore follows shell imports and counts shared assets once, excluding optional dialogs', () => {
  const report = initialRendererReport(index, savedRestoreFixture(), budget);
  enforceSavedRestore(report);
  assert.equal(report.savedRestore.entryBytes, 100);
  assert.equal(report.savedRestore.totalBytes, 144 + 100 + 40 + 6 + 9);
  assert.deepEqual(report.savedRestore.otherDynamicEntries, ['dialog.js']);
  assert.equal(report.savedRestore.additionalAssets.filter(asset => asset.path === 'graph-shared.js').length, 1);
});

test('restore gate rejects missing roots, missing metadata and optional code in a shared chunk', () => {
  const metadata = savedRestoreFixture();
  const check = () => enforceSavedRestore(initialRendererReport(index, metadata, budget));
  const graph = metadata.outputs['graph.js'];
  delete metadata.outputs['graph.js'];
  assert.throws(check, /graph.js/);
  metadata.outputs['graph.js'] = { ...graph, entryPoint: 'other.ts' };
  assert.throws(check, /Missing saved restore roots: .*graph-viewport/);
  metadata.outputs['graph.js'] = graph;
  metadata.outputs['graph-shared.js'].inputs = {
    'apps/desktop/src/app/bisect-start-dialog.component.ts': { bytesInOutput: 1 },
  };
  assert.throws(check, /Optional implementations loaded at startup: .*bisect/);
});

test('restore limit is enforced independently of the unchanged workspace budget', () => {
  const metadata = savedRestoreFixture();
  const report = () => initialRendererReport(index, metadata, budget);
  const initial = report();
  metadata.outputs['graph.js'].bytes += 1_460_000 - initial.savedRestore.totalBytes;
  enforceSavedRestore(report());
  metadata.outputs['graph.js'].bytes++;
  assert.equal(report().workspaceStartup.totalBytes, initial.workspaceStartup.totalBytes);
  assert.throws(() => enforceSavedRestore(report()), /Saved restore exceeds.*by 1 bytes/);
});
