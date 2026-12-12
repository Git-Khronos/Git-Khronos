import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { checkAssetPayload, configuredNotices, planDigest, verifyAppImageNotices } from './qualify-appimage-notices.mjs';

const linux = { skip: process.platform !== 'linux' };
const sha = value => createHash('sha256').update(value).digest('hex');
const typ = 'usr/lib/girepository-1.0/Test.typelib';
const schema = 'usr/share/glib-2.0/schemas/one.xml';
const notice = 'usr/share/doc/example/copyright';

function fixture(t) {
  const bundle = mkdtempSync(join(tmpdir(), 'gk-notice-'));
  t.after(() => rmSync(bundle, { recursive: true, force: true }));
  const root = join(bundle, 'tree');
  const put = (path, body) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  };
  put(typ, 'typelib');
  put(schema, 'schema');
  put(notice, 'terms');
  const item = (dest, data) => ({ owner: 'example', arch: 'all', version: '1',
    copyrightSha256: sha('terms'), dest, sha256: sha(data) });
  const assets = { [schema]: item(schema, 'schema'), [typ]: item(typ, 'typelib') };
  return { root, bundle, put, plan: { assets }, check: () => checkAssetPayload(root, assets) };
}

test('reconciles all input bytes and excludes only the generated schema cache', linux, t => {
  const { root, put, check } = fixture(t);
  put('usr/share/glib-2.0/schemas/gschemas.compiled', 'generated');
  check();
  put(schema, 'replacement');
  assert.throws(check, /changed AppImage asset/);
  put(schema, 'schema');
  put(schema + '.override', 'new');
  assert.throws(check, /Unplanned/);
  rmSync(join(root, schema + '.override'));
  rmSync(join(root, typ));
  assert.throws(check, /Missing AppImage asset/);
});

test('requires a regular byte-identical notice under the selected owner, not a shared copy', linux, t => {
  const { root, put, check } = fixture(t);
  const other = 'usr/share/doc/other/copyright';
  renameSync(join(root, notice), join(root, 'terms'));
  put(other, 'terms');
  assert.throws(check, /notice for example/);
  put(notice, 'different');
  assert.throws(check, /notice for example/);
  rmSync(join(root, notice));
  symlinkSync(join(root, other), join(root, notice));
  assert.throws(check, /regular asset/);
  rmSync(dirname(join(root, notice)), { recursive: true });
  assert.throws(check, /notice for example/);
});

test('rejects duplicate destinations, unsafe owners and conflicting notice identities', linux, t => {
  const { root, plan: { assets } } = fixture(t);
  assert.throws(() => checkAssetPayload(root, {}), /Empty/);
  for (const change of [{ dest: typ }, { owner: '../other' }, { copyrightSha256: sha('other') }, { sha256: '' }]) {
    const invalid = { ...assets, [schema]: { ...assets[schema], ...change } };
    assert.throws(() => checkAssetPayload(root, invalid), /Invalid or inconsistent/);
  }
});

test('requires a nonempty static notice mapping and compares original bytes under their own names', linux, t => {
  const { root, plan } = fixture(t);
  const path = '/' + notice;
  const source = join(root, notice);
  assert.throws(() => configuredNotices({}), /Empty/);
  assert.throws(() => configuredNotices({ '/usr/share/doc/../copyright': source }), /Invalid/);
  assert.deepEqual(configuredNotices({ [path]: source }), { [path]: sha('terms') });
  assert.throws(() => checkAssetPayload(root, plan.assets, { [path]: sha('wrong') }), /changed configured/);
});

test('checks a real SquashFS at the validated offset and binds its receipt to the exact image', linux, async t => {
  if (['mksquashfs', 'unsquashfs'].some(cmd => spawnSync(cmd, ['-version']).error?.code === 'ENOENT')) {
    return t.skip('requires squashfs-tools');
  }
  const { root, bundle, plan, put } = fixture(t);
  const license = 'usr/share/doc/git-khronos/LICENSE';
  const files = { ['/' + license]: join(bundle, 'source-license') };
  writeFileSync(files['/' + license], 'project');
  const verify = () => verifyAppImageNotices(bundle, planDigest(plan), plan, files);
  const image = join(bundle, 'owned fixture.AppImage');
  const receipt = image + '.asset-notices.json';
  // A non-runnable header exercises Type 2 offset validation without a runtime.
  const header = Buffer.alloc(144);
  header.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, 0x41, 0x49, 2]);
  header.writeUInt16LE(2, 16);
  header.writeUInt16LE(62, 18);
  header.writeBigUInt64LE(64n, 40);
  header.writeUInt16LE(64, 58);
  header.writeUInt16LE(1, 60);
  header.writeBigUInt64LE(128n, 88);
  header.writeBigUInt64LE(16n, 96);
  function pack() {
    const fs = join(bundle, 'payload');
    execFileSync('mksquashfs', [root, fs, '-processors', '1', '-noappend', '-no-progress']);
    writeFileSync(image, Buffer.concat([header, readFileSync(fs)]), { mode: 0o755 });
  }
  pack();
  await assert.rejects(verifyAppImageNotices(bundle, 'f'.repeat(64), plan, files), /inputs changed/);
  await assert.rejects(verify(), /configured AppImage notice/);
  put(license, 'project');
  pack();
  assert.equal(await verify(), image);
  const proof = JSON.parse(readFileSync(receipt));
  assert.deepEqual(proof, { schema: 1, archiveSha256: sha(readFileSync(image)),
    planSha256: planDigest(plan), assets: plan.assets, configured: { ['/' + license]: sha('project') } });
  put(notice, 'changed');
  pack();
  await assert.rejects(verify(), /changed AppImage notice/);
  assert.notEqual(proof.archiveSha256, sha(readFileSync(image)));
  assert.deepEqual(JSON.parse(readFileSync(receipt)), proof);
});
