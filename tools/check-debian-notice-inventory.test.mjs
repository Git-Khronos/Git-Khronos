import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { checkDebianNoticeInventory, reconcileNotices } from './check-debian-notice-inventory.mjs';

const version = '0.2.0';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = bytes => ({ bytes: String(bytes.length), sha256: sha256(bytes) });
const counts = { rustPackages: 1, rustNotices: 1, toolchainNotices: 1, frontendPackages: 2 };

function fixture() {
  const source = {
    bomFormat: 'CycloneDX',
    metadata: { component: { name: 'Git Khronos source dependencies', version, type: 'file' } },
    components: [
      ['sample', '1.0.0+build', 'pkg:cargo/sample@1.0.0%2Bbuild'],
      ['@tauri-apps/api', '2.0.0', 'pkg:npm/%40tauri-apps/api@2.0.0'],
      ['tslib', '2.8.1', 'pkg:npm/tslib@2.8.1'],
      ['tslib', '2.9.1', 'pkg:npm/tslib@2.9.1'],
    ].map(([name, version, purl]) => ({ type: 'library', name, version, purl })),
  };
  const notices = [{ file: 'LICENSE', text: 'terms', sha256: sha256('terms') }];
  const rust = {
    schemaVersion: 1, rootPackage: 'git-khronos-desktop', target: 'x86_64-unknown-linux-gnu',
    packages: [{ name: 'sample', version: '1.0.0+build', notices,
      source: 'https://static.crates.io/crates/sample/sample-1.0.0+build.crate' }],
    toolchain: { notices: structuredClone(notices) },
  };
  const frontend = [
    'Package: @tauri-apps/api', 'Package: tslib', '',
    'Frontend package identities from the production build output metadata:',
    '- @tauri-apps/api@2.0.0', '- tslib@2.9.1', '',
    'Known vendored inputs (parent package identity; not a standalone npm version):',
    '- @tauri-apps/api@2.0.0/external/tslib/tslib.es6.js SHA-256 ' + '1'.repeat(64), '',
  ].join('\n');
  return { source, rust, frontend, check: (text = frontend) => reconcileNotices(source, version, rust, text) };
}

test('covers exact emitted versions without inferring vendored versions or rejecting source-only components', () => {
  const { source, check } = fixture();
  assert.deepEqual(check(), counts);
  source.components.pop();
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

test('rejects name-only legacy notices, unaccounted packages and unknown vendored parents', () => {
  const { check, frontend } = fixture();
  assert.throws(() => check('Package: tslib\n'), /versioned/);
  assert.throws(() => check(frontend.replace('- tslib@2.9.1\n', '')), /lacks/);
  assert.throws(() => check(frontend.replace('2.0.0/external', '3.0.0/external')), /vendored/);
  assert.throws(() => check(frontend + frontend), /versioned/);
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
    const receipt = join(root, 'build-receipt.json');
    mkdirSync(docs, { recursive: true });
    mkdirSync(join(payload, 'DEBIAN'));
    writeFileSync(join(payload, 'DEBIAN/control'), [
      'Package: git-khronos', 'Version: 0.2.0', 'Architecture: amd64',
      'Maintainer: Test <test@example.invalid>', 'Description: Notice fixture', '',
    ].join('\n'));
    const cargo = gzipSync(JSON.stringify(rust)), npm = gzipSync(frontend);
    writeFileSync(join(docs, 'rust-dependency-notices.json.gz'), cargo);
    writeFileSync(join(docs, 'frontend-dependency-notices.txt.gz'), npm);
    execFileSync('dpkg-deb', ['--build', payload, deb]);
    const outputs = { package: digest(readFileSync(deb)), rustNotices: digest(cargo), frontendNotices: digest(npm) };
    writeFileSync(inventory, JSON.stringify(source));
    const verify = () => {
      writeFileSync(receipt, JSON.stringify({ version: 1, outputs }));
      return checkDebianNoticeInventory(deb, receipt, inventory);
    };
    assert.deepEqual(await verify(), { ...counts, archiveSha256: outputs.package.sha256,
      sourceInventorySha256: sha256(readFileSync(inventory)) });
    for (const record of Object.values(outputs)) {
      const expected = record.sha256;
      record.sha256 = '0'.repeat(64);
      await assert.rejects(verify(), /build receipt/);
      record.sha256 = expected;
    }
  });
