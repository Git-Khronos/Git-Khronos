import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyAppImageAssetNotices } from './appimage-asset-notices.mjs';

const linux = { skip: process.platform !== 'linux' };
const cli = fileURLToPath(new URL('./appimage-asset-notices.mjs', import.meta.url));
const types = 'usr/lib/girepository-1.0/Test-1.0.typelib';
const original = 'usr/lib/x86_64-linux-gnu/girepository-1.0/Test-1.0.typelib';
const schema = 'usr/share/glib-2.0/schemas';
const copyright = 'usr/share/doc/shared-text/copyright';

function put(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

function fixture(t) {
  const temp = mkdtempSync(join(tmpdir(), 'gk-notice-test-'));
  t.after(() => rmSync(temp, { force: true, recursive: true }));
  const payload = join(temp, 'archive with spaces');
  const packages = join(temp, 'packages');
  put(join(payload, types), 'test typelib');
  put(join(packages, 'gir1.2-test', original), 'test typelib');
  for (const suffix of ['gschema.xml', 'gschema.override', 'dtd']) {
    const file = join(schema, 'schema.' + suffix);
    put(join(payload, file), suffix);
    put(join(packages, 'schema-test', file), suffix);
  }
  put(join(payload, schema, 'gschemas.compiled'), 'generated cache');
  for (const owner of ['gir1.2-test', 'schema-test']) {
    put(join(packages, owner, 'usr/share/doc', owner, 'copyright'), 'owned notice');
  }
  put(join(payload, copyright), 'owned notice');
  return { payload, packages, check: () => verifyAppImageAssetNotices(payload, packages) };
}

test('multiple packages may share a byte-identical notice; ignore the generated cache', linux, t => {
  const { check, payload, packages } = fixture(t);
  const report = check();
  assert.equal(report.ok, true);
  assert.equal(report.assetCount, 4);
  assert.equal(report.assets[0].path, types);
  assert.equal(report.assets[0].owners[0].package, 'gir1.2-test');
  assert.ok(report.assets.every(row => row.status === 'covered' && row.notice === copyright));
  const result = spawnSync(process.execPath, [cli, payload, packages], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), report);
});

test('a replaced or missing notice reports all affected assets and packages', linux, t => {
  const { check, payload, packages } = fixture(t);
  put(join(payload, copyright), 'similar notice');
  const report = check();
  assert.equal(report.ok, false);
  assert.equal(report.missingNoticeCount, 4);
  assert.deepEqual(report.missingPackages, ['gir1.2-test', 'schema-test']);
  rmSync(join(payload, copyright));
  const result = spawnSync(process.execPath, [cli, payload, packages], { encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), report);
});

test('missing source copyright is not proof of notice coverage', linux, t => {
  const { check, packages } = fixture(t);
  rmSync(join(packages, 'gir1.2-test/usr/share/doc/gir1.2-test/copyright'));
  const report = check();
  assert.equal(report.ok, false);
  assert.equal(report.assets[0].status, 'missing-source-notice');
});

test('rejects same-name different bytes and ambiguous owners, even with matching notices', linux, t => {
  const { check, payload, packages } = fixture(t);
  put(join(payload, types), 'other typelib');
  assert.equal(check().assets[0].status, 'unmatched-asset');
  put(join(payload, types), 'test typelib');
  put(join(packages, 'other-owner', original), 'test typelib');
  put(join(packages, 'other-owner/usr/share/doc/other-owner/copyright'), 'owned notice');
  const report = check();
  assert.equal(report.ok, false);
  assert.equal(report.assets[0].status, 'ambiguous-asset');
});

test('refuses symlinked roots, nested paths, assets and copyright files', linux, t => {
  const { check, payload, packages } = fixture(t);
  for (const path of [payload, join(payload, types), join(payload, copyright),
    join(packages, 'gir1.2-test/usr/lib'), join(packages, 'schema-test/usr/share/doc/schema-test/copyright')]) {
    const target = path + '.prior';
    renameSync(path, target);
    symlinkSync(target, path);
    assert.throws(check, /ENOTDIR|ELOOP|regular asset/);
    rmSync(path);
    renameSync(target, path);
  }
});

test('rejects missing inventory, unexpected assets, oversized files and invalid CLI arguments', linux, t => {
  const { check, payload } = fixture(t);
  assert.equal(spawnSync(process.execPath, [cli]).status, 2);
  const extra = join(payload, schema, 'unknown-data');
  put(extra, 'unclassified');
  assert.throws(check, /Unexpected asset/);
  rmSync(extra);
  truncateSync(join(payload, types), 16 * 1024 * 1024 + 1);
  assert.throws(check, /oversized/);
  rmSync(join(payload, 'usr/lib'), { recursive: true });
  assert.throws(check, /ENOENT/);
});
