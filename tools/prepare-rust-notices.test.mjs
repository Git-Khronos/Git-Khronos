import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { checkWindowsLoaderOutput, prepareRustNotices, rustToolchainNotices } from './prepare-rust-notices.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'git-khronos-notice-preparation-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'packaging/licenses'), { recursive: true });
  writeFileSync(join(root, 'packaging/licenses/reviewed-rust-notices.json'), '[]');
  writeFileSync(join(root, 'packaging/licenses/supplemental-rust-notices.json'), '[]');
  mkdirSync(join(root, 'dependency'));
  writeFileSync(join(root, 'dependency/Cargo.toml'), '[package]\n');
  writeFileSync(join(root, 'dependency/LICENSE'), 'Owned license fixture terms\r\n');
  const path = join(root, 'crates/git-hex');
  mkdirSync(path, { recursive: true });
  for (const file of ['Cargo.toml', 'lib.rs']) writeFileSync(join(path, file), file);
  const id = 'path+' + pathToFileURL(path).href + '#faster-hex@0.10.1+git-khronos.1';
  const adapter = { id, name: 'faster-hex', version: '0.10.1+git-khronos.1', license: 'GPL-3.0-only',
    source: null, publish: [], manifest_path: join(path, 'Cargo.toml'), targets: [{ src_path: join(path, 'lib.rs') }] };
  const callers = ['gix-hash@0.28.1', 'gix-packetline@0.24.1'].map(caller => ({
    id: 'registry+https://github.com/rust-lang/crates.io-index#' + caller, deps: [{ pkg: id }],
  }));
  const metadata = {
    workspace_members: ['app', id],
    packages: [adapter,
      { id: 'app', name: 'git-khronos-desktop' },
      { id: 'dependency', name: 'owned-fixture', version: '1.0.0', license: 'MIT',
        source: 'registry+https://github.com/rust-lang/crates.io-index', manifest_path: join(root, 'dependency/Cargo.toml') },
    ],
    resolve: { nodes: [
      { id, deps: [], features: ['std'] }, ...callers,
      { id: 'app', deps: [{ pkg: 'dependency', dep_kinds: [{ kind: null }] }] },
      { id: 'dependency', deps: [] },
    ] },
  };
  const target = 'aarch64-unknown-linux-gnu';
  const run = (command, args, options) => {
    assert.equal(command, 'cargo');
    assert.deepEqual(args, ['metadata', '--locked', '--offline', '--format-version', '1', '--filter-platform', target]);
    assert.equal(options.cwd, root);
    assert.equal(options.maxBuffer, 16 * 1024 * 1024);
    return JSON.stringify(metadata);
  };
  return { root, target, run, metadata };
}

test('requires a separate static loader identity for Windows x64, not just Rust notices', t => {
  const { root, metadata } = fixture(t);
  const prepare = () => prepareRustNotices({ repositoryRoot: root, target: 'x86_64-pc-windows-msvc',
    run: () => JSON.stringify(metadata) });
  assert.throws(prepare, /WebView2 binding identity/);
  const pkg = metadata.packages.find(pkg => pkg.id === 'dependency');
  pkg.name = 'webview2-com-sys';
  pkg.version = '0.39.1';
  mkdirSync(join(root, 'dependency/x64'));
  writeFileSync(join(root, 'dependency/x64/WebView2LoaderStatic.lib'), Buffer.alloc(10500472));
  assert.throws(prepare, /changed WebView2 static loader/);
});

test('rejects missing, changed and ambiguous native WebView2 build outputs', t => {
  const { root } = fixture(t);
  const check = () => checkWindowsLoaderOutput(root);
  const units = join(root, 'webview2-com-sys');
  mkdirSync(join(units, 'fabc/out'), { recursive: true });
  mkdirSync(join(units, 'bcde/out'), { recursive: true });
  assert.throws(check, /one WebView2 build output/);
  const dir = join(units, 'abcd/out/x64');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(units, 'abcd/run'));
  writeFileSync(join(dir, 'WebView2LoaderStatic.lib'), 'changed');
  assert.throws(check, /changed WebView2 static loader/);
  mkdirSync(join(units, 'fabc/run'));
  assert.throws(check, /one WebView2 build output/);
});

test('prepares deterministic compressed notices for the explicit build target without leaking host paths', t => {
  const f = fixture(t);
  const options = { repositoryRoot: f.root, target: f.target, run: f.run };
  const first = prepareRustNotices(options);
  assert.deepEqual(first, prepareRustNotices(options));
  const text = gunzipSync(first).toString('utf8');
  const catalog = JSON.parse(text);
  assert.equal(catalog.target, f.target);
  assert.equal(catalog.packages.length, 1);
  assert.equal(catalog.packages[0].notices[0].text, 'Owned license fixture terms\r\n');
  assert.ok(!text.includes(f.root));
});

test('package preparation refuses a substituted or expanded private hex adapter', t => {
  for (const change of [
    pkg => { pkg.source = 'registry'; },
    pkg => { pkg.publish = null; },
    pkg => { pkg.targets[0].src_path = 'other.rs'; },
    (_, node) => { node.features.push('extra'); },
    (_, node) => { node.deps.push({ pkg: 'dependency' }); },
    (_, node, graph) => { graph.resolve.nodes.push({ id: 'other', deps: [{ pkg: node.id }] }); },
    (_, node, graph) => { graph.resolve.nodes[1].id += '-new'; },
    (pkg, node, graph) => { graph.packages.push({ ...pkg, id: 'other' }); },
  ]) {
    const f = fixture(t);
    change(f.metadata.packages[0], f.metadata.resolve.nodes[0], f.metadata);
    assert.throws(() => prepareRustNotices({ repositoryRoot: f.root, target: f.target, run: f.run }), /hex adapter/);
  }
});

test('preparation verifies supplemental pins for the selected version before compressing', t => {
  const f = fixture(t);
  const options = { repositoryRoot: f.root, target: f.target, run: f.run };
  const text = 'Fixture alternative terms\n';
  const pin = { name: 'owned-fixture', version: '1.0.0', path: 'UNLICENSE',
    sha256: createHash('sha256').update(text).digest('hex') };
  writeFileSync(join(f.root, 'dependency/UNLICENSE'), text);
  writeFileSync(join(f.root, 'packaging/licenses/supplemental-rust-notices.json'), JSON.stringify([pin]));
  const catalog = JSON.parse(gunzipSync(prepareRustNotices(options)));
  assert.deepEqual(catalog.packages[0].notices[1], { file: pin.path, sha256: pin.sha256, text });
  writeFileSync(join(f.root, 'dependency/UNLICENSE'), 'changed');
  assert.throws(() => prepareRustNotices(options), /digest changed/);
});

test('missing or invalid build targets fail before running Cargo', () => {
  for (const target of [undefined, '', '--help', 'target; command']) {
    assert.throws(() => prepareRustNotices({ target, run() { assert.fail('must not run'); } }), /explicit Tauri target/);
  }
});

test('Cargo metadata failures are redacted and never emit a partial notice payload', t => {
  const f = fixture(t);
  for (const run of [() => { throw new Error('fixture-secret-path'); }, () => '{fixture-secret-invalid-json}']) {
    assert.throws(() => prepareRustNotices({ repositoryRoot: f.root, target: f.target, run }), error =>
      /locked offline Cargo metadata/.test(error.message) && !error.message.includes('fixture-secret'));
  }
});

test('missing upstream terms and incomplete graphs fail package preparation', t => {
  const f = fixture(t);
  const options = { repositoryRoot: f.root, target: f.target, run: f.run };
  rmSync(join(f.root, 'dependency/LICENSE'));
  assert.throws(() => prepareRustNotices(options), /No upstream license/);
  f.metadata.resolve.nodes.pop();
  assert.throws(() => prepareRustNotices(options), /Incomplete dependency closure/);
});

function toolchainFixture(t) {
  const f = fixture(t);
  const root = join(f.root, 'owned-sysroot', 'share', 'doc', 'rust');
  mkdirSync(join(root, 'licenses'), { recursive: true });
  const upstream = {
    'COPYRIGHT-library.html': '<p>Owned fixture library copyright</p>\r\n',
    'licenses/Apache-2.0.txt': 'Owned fixture Apache terms\n',
    'licenses/MIT.txt': 'Owned fixture MIT terms\r\n',
  };
  for (const [file, text] of Object.entries(upstream)) writeFileSync(join(root, file), text);
  const commit = 'a'.repeat(40);
  const run = (binary, args, { cwd }) => {
    assert.equal(binary, 'owned-rustc');
    assert.equal(cwd, f.root);
    return args[0] === '-vV' ? `release: 1.100.1\ncommit-hash: ${commit}\n` : join(f.root, 'owned-sysroot');
  };
  return { ...f, docRoot: root, upstream, commit, collect: () => rustToolchainNotices(f.root, { rustc: 'owned-rustc', run }) };
}

test('keeps compiler distribution notices byte-identical and identity separate from registry notices', t => {
  const f = toolchainFixture(t);
  const toolchain = f.collect();
  assert.equal(toolchain.commit, f.commit);
  assert.match(toolchain.sourceArchive, /\/rustc-1\.100\.1-src\.tar\.xz$/);
  assert.match(toolchain.sourceTree, new RegExp(`/${f.commit}/library$`));
  assert.equal(toolchain.notices.length, Object.keys(f.upstream).length);
  for (const { file, sha256, text } of toolchain.notices) {
    assert.equal(text, f.upstream[file]);
    assert.equal(sha256, createHash('sha256').update(text).digest('hex'));
  }
  const output = prepareRustNotices({ repositoryRoot: f.root, target: f.target, run: f.run, toolchain });
  const decoded = gunzipSync(output).toString('utf8');
  assert.ok(!decoded.includes(f.root));
  assert.deepEqual(JSON.parse(decoded).toolchain, toolchain);
  assert.equal(JSON.parse(decoded).packages.length, 1);
});

test('refuses incomplete, linked, or non-text toolchain notices', { skip: process.platform === 'win32' }, t => {
  const f = toolchainFixture(t);
  const copyright = join(f.docRoot, 'COPYRIGHT-library.html');
  const mit = join(f.docRoot, 'licenses/MIT.txt');
  rmSync(mit);
  assert.throws(f.collect, /stable Rust toolchain notice files/);
  symlinkSync(copyright, mit);
  assert.throws(f.collect, /stable Rust toolchain notice files/);
  rmSync(mit);
  writeFileSync(mit, Buffer.from([0]));
  assert.throws(f.collect, /stable Rust toolchain notice files/);
});
