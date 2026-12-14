import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { launcherLines, checkDebianNoticeInventory, reconcileDebianPayload, reconcileNotices, registryOriginGroups, verifyEmbeddedRenderer } from './check-debian-notice-inventory.mjs';
import { rendererRanges } from './report-thin-link.mjs';

const version = '0.2.0';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = bytes => ({ bytes: String(bytes.length), sha256: sha256(bytes) });
const counts = { rustPackages: 1, rustNotices: 1, toolchainNotices: 2, frontendPackages: 2 };

const toolchain = { release: '1.2.3', commit: 'a'.repeat(40),
  linuxX64Archives: { 'libstd-abc.rlib': sha256('library archive') },
  files: { 'COPYRIGHT-library.html': sha256('library'), 'licenses/MIT.txt': sha256('terms') } };

const pins = {
  registrySourcesSha256: sha256('reviewed catalog'),
  adapter: { name: 'faster-hex', version: '0.10.1+git-khronos.1', license: 'GPL-3.0-only',
    files: [{ file: 'crates/git-hex/Cargo.toml', sha256: sha256('manifest') },
      { file: 'crates/git-hex/lib.rs', sha256: sha256('adapter') }] },
  registrySha256: sha256(JSON.stringify(['sample', '1.0.0+build', 'MIT',
    'https://static.crates.io/crates/sample/sample-1.0.0+build.crate',
    { file: 'LICENSE', sha256: sha256('terms') }]) + '\n'),
  toolchain,
  frontend: {
    packages: {
      '@tauri-apps/api@2.0.0': { license: 'MIT', sha256: sha256('api terms') },
      'tslib@2.9.1': { license: 'MIT', sha256: sha256('helper terms') },
    },
    vendored: { '@tauri-apps/api@2.0.0/external/tslib/tslib.es6.js': '1'.repeat(64) },
    supplementSha256: sha256('extra terms'),
  },
};
const separator = '-'.repeat(80);
const registry = { type: 'distribution', url: 'registry+https://github.com/rust-lang/crates.io-index' };

function lockProperties(cargo) {
  return [
    { name: 'syft:package:foundBy', value: cargo ? 'rust-cargo-lock-cataloger' : 'javascript-lock-cataloger' },
    { name: 'syft:package:type', value: cargo ? 'rust-crate' : 'npm' },
    { name: 'syft:location:0:path', value: cargo ? '/Cargo.lock' : '/pnpm-lock.yaml' },
  ];
}

function fixture() {
  const source = {
    bomFormat: 'CycloneDX',
    metadata: { component: { name: 'Git Khronos source dependencies', version, type: 'file' } },
    components: [
      ['sample', '1.0.0+build', 'pkg:cargo/sample@1.0.0%2Bbuild'],
      ['@tauri-apps/api', '2.0.0', 'pkg:npm/%40tauri-apps/api@2.0.0'],
      ['tslib', '2.8.1', 'pkg:npm/tslib@2.8.1'],
      ['tslib', '2.9.1', 'pkg:npm/tslib@2.9.1'],
    ].map(([name, version, purl]) => ({ type: 'library', name, version, purl,
      externalReferences: purl.startsWith('pkg:cargo/') ? [registry] : undefined,
      properties: lockProperties(purl.startsWith('pkg:cargo/')) })),
  };
  const notices = [{ file: 'LICENSE', text: 'terms', sha256: sha256('terms') }];
  source.components.push({ type: 'library', name: pins.adapter.name, version: pins.adapter.version, properties: lockProperties(true) });
  const rust = {
    adapter: structuredClone(pins.adapter),
    schemaVersion: 1, rootPackage: 'git-khronos-desktop', target: 'x86_64-unknown-linux-gnu',
    packages: [{ name: 'sample', version: '1.0.0+build', license: 'MIT', notices,
      source: 'https://static.crates.io/crates/sample/sample-1.0.0+build.crate' }],
    toolchain: {
      release: toolchain.release, commit: toolchain.commit,
      sourceArchive: 'https://static.rust-lang.org/dist/rustc-1.2.3-src.tar.xz',
      sourceTree: 'https://github.com/rust-lang/rust/tree/' + toolchain.commit + '/library',
      notices: [
        { file: 'licenses/MIT.txt', text: 'terms', sha256: sha256('terms') },
        { file: 'COPYRIGHT-library.html', text: 'library', sha256: sha256('library') },
      ],
    },
  };
  const frontend = [
    '', separator, 'Package: @tauri-apps/api', 'License: "MIT"', '', 'api terms',
    separator, 'Package: tslib', 'License: "MIT"', '', 'helper terms', separator, 'extra terms', '',
    'Frontend package identities from the production build output metadata:',
    '- @tauri-apps/api@2.0.0', '- tslib@2.9.1', '',
    'Known vendored inputs (parent package identity; not a standalone npm version):',
    '- @tauri-apps/api@2.0.0/external/tslib/tslib.es6.js SHA-256 ' + '1'.repeat(64), '',
  ].join('\n');
  return { source, rust, frontend, check: (text = frontend) => reconcileNotices(source, version, rust, text, pins) };
}

test('requires a single local adapter identity and its reviewed source hashes', () => {
  for (const change of [
    (source, rust) => { delete rust.adapter; },
    (source, rust) => { rust.adapter.files[0].sha256 = sha256('changed'); },
    source => { source.components.pop(); },
    source => { source.components.at(-1).externalReferences = [registry]; },
    source => { source.components.push({ ...source.components.at(-1), purl: 'pkg:cargo/faster-hex@0.10.1', version: '0.10.1' }); },
  ]) {
    const { source, rust, check } = fixture();
    change(source, rust);
    assert.throws(() => check(), /hex adapter/);
  }
});

test('covers exact emitted versions without inferring vendored versions or rejecting source-only components', () => {
  const { source, check } = fixture();
  assert.deepEqual(check(), counts);
  source.components.splice(source.components.findIndex(row => row.purl === 'pkg:npm/tslib@2.9.1'), 1);
  assert.throws(() => check(), /npm\/tslib@2.9.1/);
});

test('rejects a different release, another ecosystem and inconsistent component fields', () => {
  const { source, check } = fixture();
  source.metadata.component.version = '0.1.9';
  assert.throws(() => check(), /matching release/);
  source.metadata.component.version = version;
  source.components[0].purl = 'pkg:npm/sample@1.0.0%2Bbuild';
  assert.throws(() => check(), /cargo\/sample/);
  source.components[0].purl = 'pkg:cargo/sample@1.0.0%2Bbuild';
  source.components[0].version = '1.0.1';
  assert.throws(() => check(), /cargo\/sample/);
});

test('requires a matching root lock location and scanner for each shipped dependency', () => {
  for (const index of [0, 1]) {
    const { source, check } = fixture();
    const row = source.components[index];
    const [scanner, type, path] = row.properties;
    for (const properties of [undefined, [scanner, type], lockProperties(index !== 0),
      [scanner, type, { ...path, value: '/example' + path.value }], [scanner, path], [type, path]]) {
      row.properties = properties;
      assert.throws(() => check(), /Source inventory does not cover/);
    }
    row.properties = [scanner, type, { ...path, value: '/example' + path.value },
      { ...path, name: 'syft:location:1:path' }];
    assert.deepEqual(check(), counts);
  }
});

test('registry notices require unambiguous crates.io distribution provenance', () => {
  const other = { ...registry, url: 'registry+https://example.invalid/index' };
  const website = { type: 'website', url: registry.url };
  for (const refs of [undefined, [], [website], [other], [registry, other], [registry, registry]]) {
    const { source, check } = fixture();
    source.components[0].externalReferences = refs;
    assert.throws(check, /Source inventory does not cover pkg:cargo/);
  }
  const { source, check } = fixture();
  const crate = source.components[0];
  crate.externalReferences = [website, registry];
  assert.deepEqual(check(), counts);
  source.components.push({ ...crate, externalReferences: [other] });
  assert.throws(check, /Source inventory does not cover pkg:cargo/);
  source.components.reverse();
  assert.throws(check, /Source inventory does not cover pkg:cargo/);
});

test('rejects missing roots, duplicate entries and corrupt registry or toolchain notices', () => {
  const { rust, check } = fixture();
  rust.toolchain.notices[0].text = 'changed';
  assert.throws(() => check(), /digest/);
  rust.toolchain.notices[0].text = 'terms';
  rust.packages.push(rust.packages[0]);
  assert.throws(() => check(), /duplicate Rust/);
  rust.packages.pop();
  rust.packages[0].notices[0].sha256 = '0'.repeat(64);
  assert.throws(() => check(), /digest/);
  rust.packages[0].notices = [];
  assert.throws(() => check(), /Empty Rust/);
  rust.packages = [];
  assert.throws(() => check(), /catalog/);
});

test('binds registry terms, paths, declarations and provenance beyond self-reported hashes', () => {
  for (const change of [
    p => p.license = 'ISC',
    p => p.notices[0].file = 'NOTICE',
    p => Object.assign(p.notices[0], { text: 'other', sha256: sha256('other') }),
    p => p.notices[0].authoredByProject = true,
    p => p.notices.push({ ...p.notices[0], file: 'extra' }),
  ]) {
    const { rust, check } = fixture();
    change(rust.packages[0]);
    assert.throws(() => check(), /registry notice set/);
  }
  const { rust, check } = fixture();
  rust.packages[0].notices[0] = { sha256: sha256('terms'), text: 'terms', file: 'LICENSE' };
  assert.deepEqual(check(), counts);
});

test('requires every reviewed supplement even when all package identities still match', () => {
  const { rust, frontend, source } = fixture();
  const pkg = rust.packages[0];
  const primary = pkg.notices[0];
  const supplement = { file: 'UNLICENSE', sha256: sha256('other'), text: 'other' };
  pkg.notices.unshift(supplement);
  const lines = [primary, supplement].map(({ file, sha256 }) =>
    JSON.stringify([pkg.name, pkg.version, pkg.license, pkg.source, { file, sha256 }]));
  const review = { ...pins, registrySha256: sha256(lines.join('\n') + '\n') };
  const check = () => reconcileNotices(source, version, rust, frontend, review);
  assert.equal(check().rustNotices, 2);
  pkg.notices.shift();
  assert.throws(check, /registry notice set/);
});

test('requires a complete distribution even when the remaining toolchain hashes are valid', () => {
  for (const change of [
    t => t.notices.pop(),
    t => t.notices[0].file = 'licenses/another.txt',
    t => Object.assign(t.notices[0], { text: 'different', sha256: sha256('different') }),
    t => t.notices.push({ file: 'extra', text: 'extra', sha256: sha256('extra') }),
  ]) {
    const { rust, check } = fixture();
    change(rust.toolchain);
    assert.throws(() => check(), /pinned distribution/);
  }
  for (const key of ['release', 'commit', 'sourceArchive', 'sourceTree']) {
    const { rust, check } = fixture();
    rust.toolchain[key] += 'x';
    assert.throws(() => check(), /source identity/);
  }
});

test('release notice pins follow the repository compiler and include the library terms', () => {
  const actual = JSON.parse(readFileSync(new URL('./rust-toolchain-notice-pins.json', import.meta.url)));
  const toml = readFileSync(new URL('../rust-toolchain.toml', import.meta.url), 'utf8');
  assert.equal(actual.release, /^channel = "([^"]+)"$/m.exec(toml)?.[1]);
  assert.match(actual.commit, /^[a-f0-9]{40}$/);
  for (const file of ['COPYRIGHT-library.html', 'licenses/Apache-2.0.txt', 'licenses/MIT.txt']) {
    assert.match(actual.files[file], /^[a-f0-9]{64}$/);
  }
  const { source, rust, frontend } = fixture();
  rust.adapter.files = ['crates/git-hex/Cargo.toml', 'crates/git-hex/lib.rs'].map(file => ({
    file, sha256: sha256(readFileSync(new URL('../' + file, import.meta.url))),
  }));
  assert.throws(() => reconcileNotices(source, version, rust, frontend), /source identity/);
});

test('rejects name-only legacy notices, unaccounted packages and unknown vendored parents', () => {
  const { check, frontend } = fixture();
  assert.throws(() => check('Package: tslib\n'), /versioned/);
  assert.throws(() => check(frontend.replace('- tslib@2.9.1\n', '')), /lacks/);
  assert.throws(() => check(frontend.replace('2.0.0/external', '3.0.0/external')), /vendored/);
  assert.throws(() => check(frontend + frontend), /versioned/);
});

test('checks frontend terms independently of ordering and refuses missing or substituted inputs', () => {
  const { check, frontend } = fixture();
  const parts = frontend.split('\n' + separator + '\n');
  assert.deepEqual(check([parts[0], parts[2], parts[1], parts[3]].join('\n' + separator + '\n')), counts);
  for (const [before, after] of [
    ['api terms', ''], ['helper terms', 'other'], ['"MIT"', '"ISC"'], ['extra terms', ''],
    ['tslib@2.9.1', 'tslib@2.8.1'], ['1'.repeat(64), '2'.repeat(64)],
  ]) {
    assert.throws(() => check(frontend.replace(before, after)), /pinned|supplement|vendored/);
  }
  const helper = frontend.slice(frontend.indexOf('- @tauri-apps/api@2.0.0/external'));
  assert.throws(() => check(frontend + helper), /vendored/);
  assert.throws(() => check(frontend.split('\n\nKnown vendored')[0]), /Missing vendored/);
  assert.throws(() => check(frontend.replace(parts[2], parts[1])), /duplicate frontend/);
});

test('builder checks the reviewed lock, compressed crate and unpacked sources separately',
  { skip: process.platform !== 'linux' }, t => {
    const root = mkdtempSync(join(tmpdir(), 'gk source review '));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const src = join(root, 'registry/src/index');
    const cache = join(root, 'registry/cache/index');
    const pkg = join(src, 'sample-1.0.0');
    mkdirSync(pkg, { recursive: true });
    mkdirSync(cache, { recursive: true });
    const manifest = join(pkg, 'Cargo.toml');
    const code = join(pkg, 'lib.rs');
    const archive = join(cache, 'sample-1.0.0.crate');
    writeFileSync(manifest, '[package]');
    writeFileSync(code, 'pub fn f() {}');
    const bytes = execFileSync('tar', ['czf', '-', 'sample-1.0.0/Cargo.toml', 'sample-1.0.0/lib.rs'], { cwd: src });
    writeFileSync(archive, bytes);
    writeFileSync(join(pkg, '.cargo-ok'), '{}');
    const lock = checksum => writeFileSync(join(root, 'Cargo.lock'),
      `[[package]]\nname="sample"\nversion="1.0.0"\nsource="${registry.url}"\nchecksum="${checksum}"\n`);
    const pin = sha256(JSON.stringify(['sample', '1.0.0', sha256(bytes)]) + '\n');
    const check = () => JSON.parse(execFileSync('python3',
      ['-I', fileURLToPath(new URL('./check-registry-sources.py', import.meta.url))],
      { cwd: root, input: JSON.stringify({ packages: [['sample', '1.0.0', manifest]], pin }), stdio: 'pipe' }));
    lock(sha256(bytes));
    assert.deepEqual(check(), { archives: 1, files: 2, sha256: pin });
    writeFileSync(archive, 'other');
    assert.throws(check, /Archive differs/);
    lock(sha256('other'));
    assert.throws(check, /Cargo.lock differs/);
    lock(sha256(bytes));
    writeFileSync(archive, bytes);
    writeFileSync(code, 'pub fn g() {}');
    assert.throws(check, /Unpacked file differs/);
    writeFileSync(code, 'pub fn f() {}');
    writeFileSync(join(pkg, 'extra.rs'), 'extra');
    assert.throws(check, /Extra unpacked/);
    rmSync(code);
    assert.throws(check, /Missing or unexpected/);
  });

test('partitions the reviewed catalog by archive and range evidence, not by crate name', () => {
  const positive = new Set(['sample@2.0.0']);
  const inputs = new Set(['tool@0.1.0', 'sample@1.0.0+build', ...positive]);
  const catalog = new Set(['tool@0.2.0', ...inputs, 'extra@1.0.0']);
  assert.deepEqual(registryOriginGroups(catalog, inputs, positive), {
    registryInputs: 3,
    positiveRegistryOrigins: ['sample@2.0.0'],
    registryInputsWithoutRange: ['sample@1.0.0+build', 'tool@0.1.0'],
    registryNoticesWithoutArchive: ['extra@1.0.0', 'tool@0.2.0'],
  });
  assert.throws(() => registryOriginGroups(catalog, inputs, new Set(['tool@0.2.0'])), /archive list/);
  assert.throws(() => registryOriginGroups(positive, inputs, positive), /Registry archive missing/);
});

test('reads exact archive members and rejects a substituted archive or stale notice receipt',
  { skip: process.platform !== 'linux' }, async t => {
    const { source, rust, frontend } = fixture();
    const root = mkdtempSync(join(tmpdir(), 'gk inventory '));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const payload = join(root, 'payload');
    const docs = join(payload, 'usr/share/doc/git-khronos');
    const deb = join(root, 'Git-Khronos_0.2.0_amd64.deb');
    const inventory = join(root, 'source.cdx.json');
    const workspaceId = 'path+file:///private/project#app@1.0.0';
    const local = { type: 'library', name: 'app', version: '1.0.0', properties: lockProperties(true) };
    source.components.push(local);
    const receipt = join(root, 'build-receipt.json');
    mkdirSync(docs, { recursive: true });
    const projectDocs = {
      copyright: readFileSync(new URL('../packaging/debian/copyright', import.meta.url)),
      'THIRD_PARTY_NOTICES.md': readFileSync(new URL('../THIRD_PARTY_NOTICES.md', import.meta.url)),
    };
    for (const [file, bytes] of Object.entries(projectDocs)) writeFileSync(join(docs, file), bytes);
    mkdirSync(join(payload, 'DEBIAN'));
    writeFileSync(join(payload, 'DEBIAN/control'), [
      'Package: git-khronos', 'Version: 0.2.0', 'Architecture: amd64',
      'Maintainer: Test <test@example.invalid>', 'Description: Notice fixture', '',
    ].join('\n'));
    const extraFiles = new Map([
      ['/usr/share/applications/git-khronos.desktop',
        readFileSync(new URL('../packaging/linux/git-khronos.desktop.hbs', import.meta.url))],
      ['/usr/share/doc/git-khronos/changelog.gz', gzipSync('changes')],
      ['/usr/share/man/man1/git-khronos.1.gz', gzipSync('manual')],
    ]);
    const iconDirectory = join(root, 'icons');
    mkdirSync(iconDirectory);
    for (const [size, file] of [['32x32', '32x32.png'], ['128x128', '128x128.png'], ['256x256@2', '128x128@2x.png']]) {
      writeFileSync(join(iconDirectory, file), size);
      extraFiles.set('/usr/share/icons/hicolor/' + size + '/apps/git-khronos.png', Buffer.from(size));
    }
    for (const [file, bytes] of extraFiles) {
      mkdirSync(dirname(join(payload, file)), { recursive: true });
      writeFileSync(join(payload, file), bytes);
    }
    const binary = join(payload, 'usr/bin/git-khronos');
    mkdirSync(join(payload, 'usr/bin'));
    const text = Buffer.alloc(30);
    text.fill(0xcc, 21, 23);
    const unbundled = Buffer.concat([text, Buffer.from('app__TAURI_BUNDLE_TYPE_VAR_UNKend')]);
    const bundled = Buffer.concat([text, Buffer.from('app__TAURI_BUNDLE_TYPE_VAR_DEBend')]);
    writeFileSync(binary, bundled);
    const cargo = gzipSync(JSON.stringify(rust)), npm = gzipSync(frontend);
    writeFileSync(join(docs, 'rust-dependency-notices.json.gz'), cargo);
    writeFileSync(join(docs, 'frontend-dependency-notices.txt.gz'), npm);
    execFileSync('dpkg-deb', ['--build', payload, deb]);
    const outputs = { package: digest(readFileSync(deb)), rustNotices: digest(cargo), frontendNotices: digest(npm) };
    writeFileSync(inventory, JSON.stringify(source));
    const verify = () => {
      writeFileSync(receipt, JSON.stringify({ version: 1, outputs }));
      return checkDebianNoticeInventory(deb, receipt, inventory, pins);
    };
    assert.deepEqual(await verify(), { ...counts, archiveSha256: outputs.package.sha256,
      sourceInventorySha256: sha256(readFileSync(inventory)) });
    for (const [file, bytes] of Object.entries(projectDocs)) {
      writeFileSync(join(docs, file), 'stale attribution');
      execFileSync('dpkg-deb', ['--build', payload, deb]);
      outputs.package = digest(readFileSync(deb));
      await assert.rejects(verify(), /Packaged project notice differs/);
      writeFileSync(join(docs, file), bytes);
    }
    execFileSync('dpkg-deb', ['--build', payload, deb]);
    outputs.package = digest(readFileSync(deb));
    for (const record of Object.values(outputs)) {
      const expected = record.sha256;
      record.sha256 = '0'.repeat(64);
      await assert.rejects(verify(), /build receipt/);
      record.sha256 = expected;
    }
    outputs.changelog = digest(extraFiles.get('/usr/share/doc/git-khronos/changelog.gz'));
    outputs.manual = digest(extraFiles.get('/usr/share/man/man1/git-khronos.1.gz'));
    const linkPath = join(root, 'report.json');
    outputs.frontendStats = digest('fixture stats');
    outputs.executable = digest(unbundled);
    writeFileSync(receipt, JSON.stringify({ version: 1, outputs }));
    const startupPins = JSON.parse(readFileSync(new URL('./jammy-startup-pins.json', import.meta.url), 'utf8'));
    startupPins['Scrt1.o'].sha256 = sha256('entry');
    startupPins['crtbeginS.o'].sha256 = sha256('startup');
    const startup = ['Scrt1.o', 'crtbeginS.o'].map((name, index) => {
      const { binary, source, version, sourceVersion, sha256 } = startupPins[name];
      return { name, binary, source, version, sourceVersion, sha256, lines: [6 + index] };
    });
    const workspaceArchive = { packageId: workspaceId, file: '/private/app.rlib', members: ['app-member.rcgu.o'] };
    const registryArchive = id => ({ file: '/private/sample.rlib', packageId: registry.url + '#' + id, members: ['sample-member.rcgu.o'] });
    const map = `VMA LMA Size Align Out In Symbol
65 65 1e 1 .text
65 65 1 1 git_khronos.app-member.rcgu.o.rcgu.o:(.text)
66 66 2 1 libstd-abc.rlib(std.rcgu.o):(.text)
68 68 3 1 unknown.o:(.text)
6b 6b 4 1 Scrt1.o:(.text)
6f 6f 5 1 crtbeginS.o:(.text)
74 74 6 1 git_khronos.sample-member.rcgu.o.rcgu.o:(.text)
7c 7c 7 4 git_khronos.sample-member.rcgu.o.rcgu.o:(.text)`;
    const hex = join(root, 'crates/git-hex');
    mkdirSync(hex, { recursive: true });
    writeFileSync(join(hex, 'Cargo.toml'), 'manifest');
    writeFileSync(join(hex, 'lib.rs'), 'adapter');
    const adapterArchive = { packageId: 'path+' + pathToFileURL(hex).href + '#faster-hex@' + pins.adapter.version,
      file: '/private/hex.rlib', members: ['hex-member.rcgu.o'] };
    const adapterRecord = { manifest_path: join(hex, 'Cargo.toml'), features: ['std'],
      target: { kind: ['lib'], name: 'faster_hex', src_path: join(hex, 'lib.rs') } };
    const compilerMessages = archives => archives.map(archive =>
      JSON.stringify({ reason: 'compiler-artifact', package_id: archive.packageId,
        filenames: [archive.file], target: { kind: ['lib'] },
        ...(archive.file === adapterArchive.file ? adapterRecord : {}) })).join('\n');
    const inputs = [workspaceArchive, adapterArchive, registryArchive('sample@1.0.0+build')];
    let messages = compilerMessages(inputs);
    writeFileSync(join(root, 'artifacts.jsonl'), messages);
    writeFileSync(join(root, 'final.map'), map);
    const file = join(root, 'libstd-abc.rlib');
    writeFileSync(file, 'library archive');
    const platform = {
      repositoryRoot: root, iconDirectory,
      verifyEmbeddedRenderer: (directory, hash, renderer, bytes) => {
        assert.equal(hash, sha256('fixture stats'));
        assert.deepEqual(bytes, bundled);
        return { chunks: 1, sha256: sha256('chunk') };
      },
      verifyFrontendSources: (renderer, root, reviewed) => {
        assert.equal(renderer, join(root, 'dist/apps/desktop'));
        assert.equal(reviewed, pins.frontend);
        return { files: 2, sha256: sha256('verified sources'), statsBytes: 13, statsSha256: sha256('fixture stats') };
      },
      registrySources: (catalog, pin) => {
        assert.deepEqual(catalog.packages, rust.packages);
        assert.equal(pin, pins.registrySourcesSha256);
        return { archives: 1, files: 2, sha256: pin };
      },
      compilerLibraries: () => [{ file, name: 'libstd-abc.rlib', members: ['std.rcgu.o'] }],
      debianStartupOrigins: () => startup,
    };
    let artifact;
    const linked = (id = 'sample@1.0.0+build', hash = outputs.executable.sha256,
      library = { name: 'libstd-abc.rlib', sha256: sha256('library archive'), lines: [4] }, origins = startup,
      section = { start: 101, size: 30, offset: 0, sha256: sha256(text) }, last = {}, archives = [workspaceArchive, adapterArchive, registryArchive(id)]) => {
      writeFileSync(linkPath, JSON.stringify({
        executableSha256: hash, mapSha256: sha256(map), messagesSha256: sha256(messages),
        toolchain: [library], startup: origins, section, archives,
        ranges: [{ object: 'git_khronos.app-member.rcgu.o.rcgu.o', packageId: workspaceId },
          { object: 'libstd-abc.rlib(std.rcgu.o)', packageId: null }, { object: 'unknown.o', packageId: null },
          { object: 'Scrt1.o', packageId: null }, { object: 'crtbeginS.o', packageId: null },
          ...Array(2).fill({ object: 'git_khronos.sample-member.rcgu.o.rcgu.o', packageId: registry.url + '#' + id })]
          .map((range, i) => ({ line: i + 3, start: [101, 102, 104, 107, 111, 116, 124][i],
            size: i + 1, ...range, ...(i === 6 ? last : {}) })),
      }));
      writeFileSync(join(root, 'launcher-lines.json'), JSON.stringify({
        bytes: { single: 1, inline: 1, unknown: 1 }, rangesWithoutLines: 0,
        inputs: [{ inputSha256: hash, ranges: 1, size: 3, rangesWithoutLines: 0, bytesInRangesWithoutLines: 0 }],
        files: [join(root, 'apps/desktop/src-tauri/src/main.rs')], reportSha256: sha256(readFileSync(linkPath)),
      }));
      return checkDebianNoticeInventory(deb, receipt, inventory, { ...pins, startup: startupPins }, linkPath, platform, artifact);
    };
    const coverage = await linked();
    assert.equal(coverage.embeddedRenderer.chunks, 1);
    assert.equal(coverage.frontendSources.files, 2);
    artifact = deb.replace(/\.deb$/, '.cdx.json');
    const scanner = { type: 'library', 'bom-ref': 'package', name: 'git-khronos' };
    const artifactScan = {
      bomFormat: 'CycloneDX', specVersion: '1.7', components: [scanner],
      metadata: { component: { type: 'file', 'bom-ref': 'archive', name: 'Git-Khronos_0.2.0_amd64.deb',
        version: 'sha256:' + outputs.package.sha256 } },
    };
    writeFileSync(artifact, JSON.stringify(artifactScan));
    await assert.rejects(checkDebianNoticeInventory(deb, receipt, inventory, pins, undefined, platform, artifact),
      /Expected private link/);
    writeFileSync(receipt, JSON.stringify({ version: 1, outputs: { ...outputs, frontendStats: digest('changed stats') } }));
    await assert.rejects(linked(), /build receipt/);
    assert.deepEqual(JSON.parse(readFileSync(artifact)), artifactScan);
    writeFileSync(receipt, JSON.stringify({ version: 1, outputs }));
    const reviewed = startupPins['crtbeginS.o'];
    for (const change of [{ version: '11.4-2' }, { sourceVersion: '11.4-2' },
      { sha256: sha256('different') }, { descriptorSha256: '' }, { copyrightSha256: undefined }]) {
      startupPins['crtbeginS.o'] = { ...reviewed, ...change };
      await assert.rejects(linked(), /Unreviewed Jammy startup object: crtbeginS.o/);
      assert.deepEqual(JSON.parse(readFileSync(artifact)), artifactScan);
    }
    for (const change of [{ noticeSha256: undefined }, { noticeSha256: sha256('other') },
      { descriptorSha256: sha256('other') }]) {
      startupPins['crtbeginS.o'] = { ...reviewed, ...change };
      await assert.rejects(linked(), /changed Jammy startup notice: crtbeginS.o/);
    }
    startupPins['crtbeginS.o'] = reviewed;
    const enrichedCoverage = await linked();
    assert.deepEqual(enrichedCoverage, { ...coverage, artifactInventorySha256: sha256(readFileSync(artifact)) });
    const published = JSON.parse(readFileSync(artifact));
    assert.deepEqual(published.components[0], scanner);
    assert.deepEqual(published.compositions, [{ aggregate: 'incomplete', assemblies: ['archive'] }]);
    const [, exe, rustFile, npmFile, notices, copyright, ...libraries] = published.components.slice(0, -6);
    const files = published.components.slice(-6);
    assert.deepEqual(files.map(c => [c['bom-ref'], c.hashes[0].content]),
      [...extraFiles].map(([path, bytes]) => ['payload:' + path, sha256(bytes)]));
    const base = { ...published, components: published.components.slice(0, -6) };
    const recheck = () => reconcileDebianPayload(deb, outputs, base, iconDirectory);
    const stale = structuredClone(base);
    stale.components[1].hashes[0].content = sha256('different');
    assert.throws(() => reconcileDebianPayload(deb, outputs, stale, iconDirectory), /hash differs/);
    assert.throws(() => reconcileDebianPayload(deb, { ...outputs, manual: outputs.changelog }, base, iconDirectory),
      /build receipt/);
    const large = join(iconDirectory, '128x128@2x.png');
    writeFileSync(large, 'different');
    assert.throws(recheck, /icon differs/);
    writeFileSync(large, '256x256@2');
    const unreviewed = join(payload, 'usr/bin/unreviewed');
    writeFileSync(unreviewed, 'another input');
    const other = join(root, 'other.deb');
    execFileSync('dpkg-deb', ['--build', payload, other]);
    assert.throws(() => reconcileDebianPayload(other, outputs, base, iconDirectory), /Unreviewed Debian payload/);
    rmSync(unreviewed);
    const entry = '/usr/share/applications/git-khronos.desktop';
    writeFileSync(join(payload, entry), 'old desktop entry');
    execFileSync('dpkg-deb', ['--build', payload, other]);
    assert.throws(() => reconcileDebianPayload(other, outputs, base, iconDirectory), /launcher differs/);
    rmSync(join(payload, entry));
    execFileSync('dpkg-deb', ['--build', payload, other]);
    assert.throws(() => reconcileDebianPayload(other, outputs, base, iconDirectory), /Missing Debian payload file/);
    writeFileSync(join(payload, entry), extraFiles.get(entry));
    for (const doc of [notices, copyright]) {
      assert.equal(doc.hashes[0].content, sha256(projectDocs[doc.name.split('/').at(-1)]));
    }
    const evidence = Object.fromEntries(exe.properties.map(p => [p.name, p.value]));
    assert.equal(evidence['gk:debian:startup:Scrt1.o:object-sha256'], sha256('entry'));
    assert.equal(evidence['gk:debian:startup:crtbeginS.o:source-descriptor'], 'gcc-11_' + reviewed.sourceVersion + '.dsc');
    assert.equal(evidence['gk:debian:startup:crtbeginS.o:dsc-sha256'], reviewed.descriptorSha256);
    assert.equal(evidence['gk:debian:startup:crtbeginS.o:copyright-sha256'], reviewed.copyrightSha256);
    assert.equal(evidence['gk:debian:startup:Scrt1.o:notice'], 'payload:/usr/share/doc/git-khronos/THIRD_PARTY_NOTICES.md');
    assert.equal(evidence['gk:debian:startup:crtbeginS.o:source-url'],
      'https://archive.ubuntu.com/ubuntu/pool/main/g/gcc-11/gcc-11_' + reviewed.sourceVersion + '.dsc');
    assert.deepEqual([exe, rustFile, npmFile].map(c => c.hashes[0].content), [bundled, cargo, npm].map(sha256));
    assert.deepEqual(libraries.map(c => c.purl), [
      'pkg:cargo/sample@1.0.0%2Bbuild', 'pkg:npm/%40tauri-apps/api@2.0.0', 'pkg:npm/tslib@2.9.1',
    ]);
    for (const lib of libraries) {
      const cargo = lib.purl.startsWith('pkg:cargo/');
      const props = Object.fromEntries(lib.properties.map(p => [p.name, p.value]));
      assert.equal(props['gk:debian:notice'], (cargo ? rustFile : npmFile)['bom-ref']);
      assert.equal(props['gk:debian:executable'], exe['bom-ref']);
      assert.equal(props['gk:debian:evidence'], cargo ? 'positive-linker-text-range' : 'production-renderer-input');
    }
    assert.ok(!JSON.stringify(published).includes('/private/'));
    await assert.rejects(linked(), /Overlapping Debian artifact/);
    assert.deepEqual(JSON.parse(readFileSync(artifact)), published);
    artifact = undefined;
    assert.equal(coverage.registrySources.sha256, pins.registrySourcesSha256);
    assert.equal(coverage.link.registryInputs, 1);
    // Both private records agree on a compiler input with no direct text range.
    const extra = [...inputs, { ...registryArchive('other@0.1.0'),
      file: '/private/other.rlib', members: ['other.rcgu.o'] }];
    messages = compilerMessages(extra);
    writeFileSync(join(root, 'artifacts.jsonl'), messages);
    await assert.rejects(linked(undefined, undefined, undefined, startup, undefined, {}, extra),
      /Registry archive missing/);
    messages = compilerMessages(inputs);
    writeFileSync(join(root, 'artifacts.jsonl'), messages);
    assert.equal(coverage.link.installedSha256, sha256(bundled));
    assert.deepEqual(coverage.link.positiveRegistryOrigins, ['sample@1.0.0+build']);
    assert.deepEqual(coverage.link.registryInputsWithoutRange, []);
    assert.deepEqual(coverage.link.registryNoticesWithoutArchive, []);
    assert.equal(coverage.link.workspaceArchives, 2);
    // Even matching compiler and archive reports must identify the reviewed checkout.
    for (const archives of [inputs.filter(a => a !== adapterArchive),
      [...inputs, adapterArchive],
      inputs.map(a => a === adapterArchive ? { ...a, packageId: a.packageId.replace('git-hex', 'other') } : a)]) {
      messages = compilerMessages(archives);
      writeFileSync(join(root, 'artifacts.jsonl'), messages);
      await assert.rejects(linked(undefined, undefined, undefined, startup, undefined, {}, archives), /Git hex adapter/);
    }
    for (const change of [{ features: [] }, { manifest_path: '/other/Cargo.toml' },
      { target: { ...adapterRecord.target, src_path: '/other/lib.rs' } }]) {
      messages = compilerMessages(inputs).split('\n').map(line => {
        const row = JSON.parse(line);
        return row.package_id === adapterArchive.packageId ? JSON.stringify({ ...row, ...change }) : line;
      }).join('\n');
      writeFileSync(join(root, 'artifacts.jsonl'), messages);
      await assert.rejects(linked(), /Git hex adapter/);
    }
    messages = compilerMessages(inputs);
    writeFileSync(join(root, 'artifacts.jsonl'), messages);
    for (const file of ['Cargo.toml', 'lib.rs']) {
      const path = join(hex, file);
      const original = readFileSync(path);
      writeFileSync(path, 'different');
      await assert.rejects(linked(), /Git hex adapter/);
      writeFileSync(path, original);
    }
    // ThinLTO may leave no separately attributed range for a local input.
    await assert.rejects(linked(undefined, undefined, undefined, startup, undefined, {},
      [{ packageId: workspaceId }, { packageId: 'path+file:///private/adapter#local-adapter@1.2.3' }]),
      /Workspace archive missing/);
    for (const change of [{ version: '1.0.1' }, { purl: 'pkg:cargo/app@1.0.0' }, { properties: [] },
      { externalReferences: [registry] },
      { properties: [...local.properties.slice(0, 2), { name: 'syft:location:0:path', value: '/other/Cargo.lock' }] }]) {
      writeFileSync(inventory, JSON.stringify({ ...source, components: [...source.components.slice(0, -1), { ...local, ...change }] }));
      await assert.rejects(linked(), /Workspace archive missing/);
    }
    writeFileSync(inventory, JSON.stringify(source));
    await assert.rejects(linked(undefined, undefined, undefined, startup, undefined,
      { packageId: 'path+file:///private/other#app@1.0.0' }), /Workspace range lacks/);
    // A real package ID and a real member are not evidence of each other.
    for (const change of [{ packageId: workspaceId }, { packageId: null },
      { object: 'git_khronos.app-member.rcgu.o.rcgu.o' }, { object: 'unknown.o' }]) {
      await assert.rejects(linked(undefined, undefined, undefined, startup, undefined, change), /Cargo member/);
    }
    await assert.rejects(linked(undefined, undefined, undefined, startup, undefined, {},
      [workspaceArchive]), /Cargo archive list/);
    await assert.rejects(linked(undefined, undefined, undefined, startup, undefined, {},
      [workspaceArchive, adapterArchive, { ...registryArchive('sample@1.0.0+build'), members: workspaceArchive.members }]), /Ambiguous/);
    for (const [file, text] of [['final.map', map], ['artifacts.jsonl', messages]]) {
      writeFileSync(join(root, file), text + '\n');
      await assert.rejects(linked(), /input digest mismatch/);
      writeFileSync(join(root, file), text);
    }
    assert.equal(coverage.link.unattributedRanges, 1);
    assert.equal(coverage.link.textSha256, sha256(text));
    for (const change of [{ offset: 1 }, { offset: -1 }, { sha256: sha256('wrong') }]) {
      await assert.rejects(linked(undefined, undefined, undefined, startup,
        { start: 101, size: 30, offset: 0, sha256: sha256(text), ...change }), /ELF text section/);
    }
    assert.deepEqual(coverage.link.textBytes, { total: 30, registry: 13, workspace: 1,
      toolchain: 2, startup: 9, unattributed: 3, gaps: 2 });
    for (const last of [{ line: 7 }, { start: 121 }, { start: 126 }, { size: 0 }, { size: 0.5 }]) {
      await assert.rejects(linked(undefined, undefined, undefined, startup, undefined, last), /link text range/);
    }
    for (const section of [null, { start: -1, size: 32 }, { start: 100, size: bundled.length + 1 },
      { start: Number.MAX_SAFE_INTEGER, size: 32 }]) {
      await assert.rejects(linked(undefined, undefined, undefined, startup, section), /link text section/);
    }
    assert.deepEqual(coverage.link.startupOrigins.map(item => item.source), ['glibc', 'gcc-11']);
    const checkStartup = rows => linked(undefined, undefined, undefined, rows);
    await assert.rejects(checkStartup([]), /Incomplete Debian/);
    await assert.rejects(checkStartup([...startup, startup[0]]), /Unexpected Debian/);
    for (const change of [{ binary: 'libgcc-12-dev' }, { sourceVersion: '' }, { sha256: 'bad' },
      { source: 'unknown' }, { lines: [5] }, { lines: [7, 7] }]) {
      await assert.rejects(checkStartup([startup[0], { ...startup[1], ...change }]), /Debian startup/);
    }
    const origin = coverage.link.toolchainOrigins[0];
    assert.equal(origin.textRanges, 1);
    await assert.rejects(linked(undefined, undefined,
      { name: origin.name, sha256: origin.sha256, lines: [5] }), /toolchain attribution/);
    await assert.rejects(checkStartup([{ ...startup[0], sha256: sha256('other') }, startup[1]]), /startup attribution/);
    await assert.rejects(linked(undefined, undefined, { ...origin, lines: [6] }), /Conflicting link range/);
    await assert.rejects(linked(undefined, undefined, { ...origin, lines: [4, 4] }), /Conflicting link range/);
    await assert.rejects(linked(undefined, undefined, { ...origin, lines: [4], sha256: sha256('changed') }), /Unreviewed/);
    assert.ok(!JSON.stringify(coverage).includes('/private'));
    await assert.rejects(linked('sample@1.0.0'), /missing from the Debian notice/);
    await assert.rejects(linked(undefined, sha256(bundled)), /Link evidence/);
    for (const [invalid, error] of [[Buffer.concat([bundled, Buffer.from('extra')]), /build receipt/],
      [Buffer.concat([bundled, bundled]), /bundle marker/], [unbundled, /bundle marker/]]) {
      writeFileSync(binary, invalid);
      execFileSync('dpkg-deb', ['--build', payload, deb]);
      outputs.package = digest(readFileSync(deb));
      writeFileSync(receipt, JSON.stringify({ version: 1, outputs }));
      await assert.rejects(linked(), error);
    }
    writeFileSync(binary, bundled);
    // An internally consistent rebuild and fresh receipt cannot establish
    // that the catalog contains all notices from the compiler distribution.
    rust.toolchain.notices.pop();
    const incomplete = gzipSync(JSON.stringify(rust));
    writeFileSync(join(docs, 'rust-dependency-notices.json.gz'), incomplete);
    execFileSync('dpkg-deb', ['--build', payload, deb]);
    outputs.package = digest(readFileSync(deb));
    outputs.rustNotices = digest(incomplete);
    await assert.rejects(verify(), /pinned distribution/);

    writeFileSync(join(docs, 'rust-dependency-notices.json.gz'), cargo);
    outputs.rustNotices = digest(cargo);
    const missingTerms = gzipSync(frontend.replace('api terms', ''));
    writeFileSync(join(docs, 'frontend-dependency-notices.txt.gz'), missingTerms);
    execFileSync('dpkg-deb', ['--build', payload, deb]);
    outputs.package = digest(readFileSync(deb));
    outputs.frontendNotices = digest(missingTerms);
    await assert.rejects(verify(), /pinned upstream package/);
  });

test('browser inventory matches the packaged scripts, styles, rewritten HTML and icon', t => {
  const root = mkdtempSync(join(tmpdir(), 'renderer-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = join(root, 'build/git-khronos-desktop/0123456789abcdef/out');
  const assets = join(out, 'tauri-codegen-assets');
  const browser = join(root, 'browser');
  mkdirSync(assets, { recursive: true });
  mkdirSync(join(browser, 'assets'), { recursive: true });
  const outputs = { 'component.css': { bytes: 42 } };
  function chunk(name, content, packaged = content) {
    const blob = brotliCompressSync(packaged);
    if (/\.(js|css)$/.test(name)) outputs[name] = { bytes: Buffer.byteLength(content) };
    writeFileSync(join(browser, name), content);
    writeFileSync(join(assets, name.split('/').at(-1)), blob);
    return blob;
  }
  const index = '<!doctype html>\n<html lang="en" data-beasties-container>\n  <head><style>p{}</style></head>'
    + '<body><script>run(1)</script></body>\n</html>\n';
  const packaged = '<!DOCTYPE html><html lang="en" data-beasties-container=""><head>'
    + '<style nonce="__TAURI_STYLE_NONCE__">p{}</style></head><body><script>run(1)</script>\n\n</body></html>';
  const binary = Buffer.concat([chunk('styles-X.css', 'p{color:red}'), chunk('fixture.js', 'run(1)'),
    chunk('index.html', index, packaged), chunk('assets/icon.svg', '<svg/>')]);
  const stats = JSON.stringify({ outputs });
  writeFileSync(join(root, 'browser-stats.json'), stats);
  const record = { reason: 'build-script-executed', package_id: 'desktop', out_dir: out };
  const collect = (records, bytes = binary) => rendererRanges(records, 'desktop', root, bytes);
  assert.throws(() => collect([record, record]), /one desktop/);
  assert.throws(() => collect([{ ...record, out_dir: root }]), /one desktop/);
  assert.throws(() => collect([record], binary.subarray(1)), /chunk missing/);
  const ranges = collect([record]);
  assert.deepEqual(ranges.map(range => range.extension), ['.css', '.js', '.html', '.svg']);
  const verify = (entries = ranges, bytes = binary, hash = sha256(stats)) =>
    verifyEmbeddedRenderer(root, hash, entries, bytes);
  assert.equal(verify().chunks, 4);
  assert.throws(() => verify(ranges, binary, sha256('other')), /metadata changed/);
  assert.throws(() => verify(undefined, Buffer.alloc(binary.length)), /differs from link input/);
  assert.throws(() => verify([]), /Incomplete/);
  assert.throws(() => verify([...ranges, ranges[0]]), /Incomplete/);
  for (const offset of [-1, 0, 1.5, binary.length]) {
    assert.throws(() => verify([ranges[0], { ...ranges[1], offset }, ...ranges.slice(2)]), /Invalid embedded/);
  }
  for (const change of [index.replace('run(1)', 'run(2)'), index.replace('p{}', 'q{}')]) {
    writeFileSync(join(browser, 'index.html'), change);
    assert.throws(() => verify(), /differs from browser output/);
  }
  writeFileSync(join(browser, 'index.html'), index.replace('<style>', '<style id="new">'));
  assert.throws(() => verify(), /entry point format/);
  writeFileSync(join(browser, 'index.html'), index);
  writeFileSync(join(browser, 'assets/icon.svg'), '<svg><g/></svg>');
  assert.throws(() => verify(), /differs from browser output/);
  writeFileSync(join(browser, 'assets/icon.svg'), '<svg/>');
  writeFileSync(join(browser, 'fixture.js'), 'run(2)');
  assert.throws(() => verify(), /differs from browser output/);
  writeFileSync(join(browser, 'extra.txt'), 'extra');
  assert.throws(() => verify(), /browser inventory/);
  writeFileSync(join(assets, 'extra.txt'), 'extra');
  assert.throws(() => collect([record]), /asset type/);
});

test('launcher line evidence binds exact coverage without exposing private paths or equating inline frames with archives', () => {
  const link = { textBytes: { unattributed: 20 }, unattributedRanges: 3,
    positiveRegistryOrigins: [], registryInputsWithoutRange: ['helper@1.2.3'] };
  const helper = '/private/registry/helper-1.2.3';
  const record = { reason: 'compiler-artifact', manifest_path: helper + '/Cargo.toml',
    package_id: 'registry+https://github.com/rust-lang/crates.io-index#helper@1.2.3' };
  const files = ['/private/app/apps/desktop/src-tauri/src/main.rs', helper + '/src/lib.rs',
    '/rustc/abc/library/core/src/../../stdarch/sse2.rs', '/cargo/registry/25cdd57fae9f0462/hashbrown-0.17.1/src/lib.rs'];
  const bytes = { single: 7, inline: 11, unknown: 2 };
  const obj = { inputSha256: 'a'.repeat(64), ranges: 3, size: 20, rangesWithoutLines: 1, bytesInRangesWithoutLines: 2 };
  const check = changes => launcherLines({ files, bytes, inputs: [{ ...obj, path: '/private' }], reportSha256: 'expected', rangesWithoutLines: 1, ...changes },
    'expected', link, [record], '/private/app', 'abc');
  assert.deepEqual(check(), { bytes, objects: [obj], rangesWithoutLines: 1, files: 4, registry: ['helper@1.2.3'],
    workspace: 1, standardLibrary: 1, compilerHashbrown: 1 });
  for (const mismatch of [{ inputs: [] }, { inputs: [obj, obj] }, ...[
    { inputSha256: 'bad' }, { ranges: 2 }, { size: 21 }, { rangesWithoutLines: 0 },
    { bytesInRangesWithoutLines: 3 }, { bytesInRangesWithoutLines: 0 },
  ].map(change => ({ inputs: [{ ...obj, ...change }] })), { files: [] }, { files: [...files, files[0]] }, { reportSha256: 'other' },
    { rangesWithoutLines: 3 }, { bytes: { ...bytes, unknown: 1 } }, { files: ['/rustc/other/library/lib.rs'] },
    { files: [helper + '/../elsewhere/file.rs'] }, { files: [helper + '-other/src/lib.rs'] }]) {
    assert.throws(() => check(mismatch), /launcher/);
  }
});
