import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { appImageInventory, checkInventory } from './appimage-file-inventory.mjs';
import { verifyTransformation } from './check-appimage-link.mjs';
import { verifyAppImageText, verifyNativeOrigins } from './appimage-native-inventory.mjs';
import { checkAssetPayload, configuredNotices, planDigest, replayAppImageNotices, verifyAppImageNotices } from './qualify-appimage-notices.mjs';

test('AppImage native coverage must match the installed executable, notice groups and reviewed inputs', () => {
  const binary = Buffer.from('installed');
  const hash = createHash('sha256').update(binary).digest('hex');
  const pins = { registrySourcesSha256: hash, frontend: { sourcesSha256: hash },
    startup: { crt: {} }, toolchain: { linuxX64Archives: { lib: hash } } };
  const rust = { packages: ['one', 'two', 'three'].map(name => ({ name, version: '1' })) };
  const coverage = {
    registrySources: { archives: 3, files: 4, sha256: hash },
    frontendSources: { files: 5, sha256: hash, statsSha256: hash },
    embeddedRenderer: { chunks: 2, sha256: hash },
    link: {
      installedSha256: hash, executableSha256: hash, messagesSha256: hash, mapSha256: hash,
      textSha256: hash, textRanges: 5, registryInputs: 2, positiveRegistryOrigins: ['one@1'],
      registryInputsWithoutRange: ['two@1'], registryNoticesWithoutArchive: ['three@1'],
      startupOrigins: [{ name: 'crt', textRanges: 1 }],
      toolchainOrigins: [{ name: 'lib', sha256: hash, textRanges: 1 }],
    },
  };
  const check = (report, bytes = binary) => verifyNativeOrigins(report, bytes, rust, pins);
  check(coverage);
  assert.throws(() => check(coverage, Buffer.from('changed')), /executable/);
  for (const change of [
    { registryInputs: 1 }, { positiveRegistryOrigins: ['one@1', 'one@1'] },
    { registryNoticesWithoutArchive: [] }, { registryInputsWithoutRange: ['other@1'] },
    { startupOrigins: [] }, { startupOrigins: [...coverage.link.startupOrigins, ...coverage.link.startupOrigins] },
    { toolchainOrigins: [{ name: 'lib', sha256: '0'.repeat(64), textRanges: 1 }] },
    { mapSha256: null },
  ]) {
    assert.throws(() => check({ ...coverage, link: { ...coverage.link, ...change } }), /AppImage|Registry archive/);
  }
});

test('AppImage packaging replay binds every byte and requires a unique original marker', () => {
  const raw = Buffer.from('before__TAURI_BUNDLE_TYPE_VAR_UNKafter');
  const marked = Buffer.from('before__TAURI_BUNDLE_TYPE_VAR_APPafter');
  const installed = Buffer.concat([marked, Buffer.from('runpath')]);
  function transform(bytes) {
    assert.deepEqual(bytes, marked);
    return Buffer.concat([bytes, Buffer.from('runpath')]);
  }
  verifyTransformation(raw, installed, null, transform);
  for (const bad of [marked, Buffer.concat([raw, raw])]) {
    assert.throws(() => verifyTransformation(bad, installed, null, transform), /one unbundled marker/);
  }
  for (const pos of [0, installed.length - 1]) {
    const changed = Buffer.from(installed);
    changed[pos] ^= 1;
    assert.throws(() => verifyTransformation(raw, changed, null, transform), /differs from packaging replay/);
  }
  assert.throws(() => verifyTransformation(raw, installed, fileURLToPath(import.meta.url)), /Unreviewed linuxdeploy/);
});

const linux = { skip: process.platform !== 'linux' };
test('AppImage replay checks linked code and byte totals against the packaged ELF', linux, t => {
  if (['cc', 'objcopy', 'readelf'].some(cmd => spawnSync(cmd, ['--version']).error?.code === 'ENOENT')) {
    return t.skip('requires Linux packaging tools');
  }
  const cwd = mkdtempSync(join(tmpdir(), 'gk-text-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  execFileSync('cc', ['-x', 'c', '-', '-o', 'app'], { cwd, input: 'int main(void) { return 0; }' });
  execFileSync('objcopy', ['--dump-section', '.text=code', 'app', 'copy'], { cwd });
  const app = readFileSync(join(cwd, 'app'));
  const code = readFileSync(join(cwd, 'code'));
  const textBytes = { total: code.length, registry: 0, workspace: code.length, toolchain: 0,
    startup: 0, unattributed: 0, gaps: 0 };
  const link = { textBytes, textRanges: 1, textSha256: createHash('sha256').update(code).digest('hex') };
  verifyAppImageText(link, app);
  for (const change of [
    { textSha256: '0'.repeat(64) }, { textRanges: code.length + 1 },
    { textBytes: { ...textBytes, total: code.length + 1 } },
    { textBytes: { ...textBytes, gaps: 1 } },
    { textBytes: { ...textBytes, registry: -1, workspace: code.length + 1 } },
  ]) {
    assert.throws(() => verifyAppImageText({ ...link, ...change }, app), /text evidence/);
  }
});

const sha = value => createHash('sha256').update(value).digest('hex');
const typ = 'usr/lib/girepository-1.0/Test.typelib';
const typSource = 'usr/lib/x86_64-linux-gnu/girepository-1.0/Test.typelib';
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
  const assets = { [schema]: item(schema, 'schema'), [typSource]: item(typ, 'typelib') };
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

test('the AppImage overlay includes the reviewed launcher and runtime notices', () => {
  const linux = new URL('../packaging/linux/', import.meta.url);
  const pins = JSON.parse(readFileSync(new URL('appimage-launcher.json', linux)));
  const config = JSON.parse(readFileSync(new URL('appimage-notices.conf.json', linux)));
  for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    assert.equal(pins.projectNotices[file], sha(readFileSync(new URL('../../' + file, linux))));
  }
  for (const [file, pin] of [
    ['AppImageKit-AppRun-LICENSE.txt', pins],
    ['AppImage-Type2-Runtime-LICENSE.txt', pins.runtime],
  ]) {
    const path = '/usr/share/doc/git-khronos/' + file;
    const src = new URL(config.bundle.linux.appimage.files[path], new URL('../apps/desktop/src-tauri/', import.meta.url));
    assert.equal(sha(readFileSync(src)), pin.noticeSha256);
    assert.match(pin.sha256, /^[a-f0-9]{64}$/);
    assert.match(pin.asset, /\/releases\/assets\/\d+$/);
    assert.match(pin.noticeSource, /\/blob\/[a-f0-9]{40}\//);
  }
  const inputs = pins.runtime.inputs;
  assert.deepEqual(Object.keys(inputs).sort(), ['gcc', 'libfuse', 'mimalloc', 'musl', 'squashfuse', 'zlib', 'zstd']);
  for (const [name, input] of Object.entries(inputs)) {
    assert.match(input.source, /^https:\/\//);
    assert.ok(input.source.includes(input.version));
    assert.match(input.sourceSha256, /^[a-f0-9]{64}$/);
    if (name === 'libfuse') assert.match(input.patch, /mount\.c\.diff$/);
    else if (name !== 'squashfuse') {
      assert.match(input.recipe, /aports\/blob\/[a-f0-9]{40}\/.*\/APKBUILD$/);
      assert.ok(input.package.includes('@' + input.version + '-r'));
    }
    assert.equal(Object.keys(input.notices).length, ({ gcc: 3, libfuse: 2 })[name] ?? 1);
    for (const [file, hash] of Object.entries(input.notices)) {
      const src = config.bundle.linux.appimage.files['/usr/share/doc/git-khronos/' + file];
      assert.equal(sha(readFileSync(new URL(src, new URL('../apps/desktop/src-tauri/', import.meta.url)))), hash);
    }
  }
});

function imageBuilder(root, bundle, image) {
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
  return { pack, header };
}

test('inventories the exact runtime, regular files and internal links without launching', linux, async t => {
  if (['mksquashfs', 'unsquashfs'].some(cmd => spawnSync(cmd, ['-version']).error?.code === 'ENOENT')) {
    return t.skip('requires squashfs-tools');
  }
  const { root, bundle, put } = fixture(t);
  const image = join(bundle, 'owned fixture.AppImage');
  const { pack, header } = imageBuilder(root, bundle, image);
  put('usr/bin/program', 'binary');
  put('extra file', 'also bundled');
  symlinkSync('usr/bin/program', join(root, 'AppRun'));
  symlinkSync('../AppRun', join(root, 'usr/alias'));
  pack();
  const digest = sha(readFileSync(image));
  await assert.rejects(appImageInventory(image, '0'.repeat(64)), /SHA-256 mismatch/);
  const result = await appImageInventory(image, digest);
  assert.equal(result.metadata.component.hashes[0].content, digest);
  assert.equal(result.compositions[0].aggregate, 'incomplete');
  const hashes = new Map(result.components.map(c => [c.name, c.hashes[0].content]));
  assert.equal(hashes.get('outer-runtime.elf'), sha(header));
  assert.equal(hashes.get('extra file'), sha('also bundled'));
  assert.equal(hashes.get('usr/bin/program'), sha('binary'));
  assert.deepEqual(result.metadata.properties.filter(p => p.name === 'gk:symlink').map(p => JSON.parse(p.value)),
    [['AppRun', 'usr/bin/program'], ['usr/alias', '../AppRun']]);
  checkInventory(await appImageInventory(image, digest), result);
  for (const change of [
    bom => bom.components.pop(),
    bom => bom.components.push(bom.components[0]),
    bom => { bom.components[1].hashes[0].content = 'f'.repeat(64); },
    bom => bom.metadata.properties.pop(),
  ]) {
    const edited = structuredClone(result);
    change(edited);
    assert.throws(() => checkInventory(result, edited), /inventory differs/);
  }
  for (const target of ['../outside', '/absolute', 'missing', 'loop']) {
    symlinkSync(target, join(root, 'loop'));
    pack();
    await assert.rejects(appImageInventory(image, sha(readFileSync(image))), /AppImage link/);
    rmSync(join(root, 'loop'));
  }
});

test('checks a real SquashFS at the validated offset and binds its receipt to the exact image', linux, async t => {
  if (['mksquashfs', 'unsquashfs'].some(cmd => spawnSync(cmd, ['-version']).error?.code === 'ENOENT')) {
    return t.skip('requires squashfs-tools');
  }
  const { root, bundle, plan, put } = fixture(t);
  const license = 'usr/share/doc/git-khronos/LICENSE';
  const files = { ['/' + license]: join(bundle, 'source-license') };
  writeFileSync(files['/' + license], 'project');
  const runtimeNotice = 'usr/share/doc/git-khronos/AppImage-Type2-Runtime-LICENSE.txt';
  const attribution = 'usr/share/doc/git-khronos/AppImageKit-AppRun-LICENSE.txt';
  const pins = { sha256: sha('launcher'), noticeSha256: sha('credits'), asset: 'fixture', noticeSource: 'header' };
  const verify = () => verifyAppImageNotices(bundle, planDigest(plan), plan, files, pins);
  const image = join(bundle, 'owned fixture.AppImage');
  const receipt = image + '.asset-notices.json';
  const inventoryPath = image + '.cdx.json';
  const { pack, header } = imageBuilder(root, bundle, image);
  pins.runtime = { asset: 'runtime fixture', noticeSource: 'runtime license', noticeSha256: sha('runtime terms'),
    bytes: header.length, digestOffset: 128, sha256: sha(header) };
  const terms = 'usr/share/doc/git-khronos/AppImage-example.txt';
  pins.runtime.inputs = { example: { version: '1', source: 'https://example.invalid/release',
    sourceSha256: sha('release'), notices: { 'AppImage-example.txt': sha('static terms') } } };
  header.fill(3, 128, 144);
  pack();
  await assert.rejects(verifyAppImageNotices(bundle, 'f'.repeat(64), plan, files), /inputs changed/);
  await assert.rejects(verify(), /configured AppImage notice/);
  put(license, 'project');
  put('usr/bin/git-khronos', 'application');
  const hook = 'apprun-hooks/linuxdeploy-plugin-gtk.sh';
  pins.wrapperSha256 = sha('wrapper');
  pins.gtkHookSha256 = sha('hook');
  put(hook, 'hook');
  chmodSync(join(root, hook), 0o644);
  put('AppRun', 'wrapper');
  put('AppRun.wrapped', 'launcher');
  const executables = ['AppRun', 'AppRun.wrapped', 'usr/bin/git-khronos'];
  for (const path of executables) chmodSync(join(root, path), 0o755);
  pack();
  await assert.rejects(verify(), /launcher notice/);
  files['/' + attribution] = join(bundle, 'source-credits');
  writeFileSync(files['/' + attribution], 'credits');
  put(attribution, 'credits');
  pack();
  await assert.rejects(verify(), /runtime notice/);
  files['/' + runtimeNotice] = join(bundle, 'source-runtime');
  for (const text of ['substitute', 'runtime terms']) {
    writeFileSync(files['/' + runtimeNotice], text);
    put(runtimeNotice, text);
    if (text === 'substitute') {
      pack();
      await assert.rejects(verify(), /runtime notice/);
    }
  }
  put('AppRun.wrapped', 'replacement');
  pack();
  await assert.rejects(verify(), /changed AppImage launcher/);
  put('AppRun.wrapped', 'launcher');
  header[127] ^= 1;
  pack();
  await assert.rejects(verify(), /Changed AppImage runtime/);
  header[127] ^= 1;
  pack();
  await assert.rejects(verify(), /runtime example notice/);
  files['/' + terms] = join(bundle, 'static-license');
  put(terms, 'substitute');
  pack();
  writeFileSync(files['/' + terms], 'substitute');
  await assert.rejects(verify(), /runtime example notice/);
  writeFileSync(files['/' + terms], 'static terms');
  await assert.rejects(verify(), /configured AppImage notice: .*AppImage-example/);
  put(terms, 'static terms');
  pack();
  pins.projectNotices = { LICENSE: sha('project') };
  await assert.rejects(verify(), /project notice: THIRD_PARTY_NOTICES/);
  const projectFiles = {};
  for (const file of ['THIRD_PARTY_NOTICES.md', 'frontend-dependency-notices.txt.gz', 'rust-dependency-notices.json.gz']) {
    const path = '/usr/share/doc/git-khronos/' + file;
    files[path] = join(bundle, file);
    writeFileSync(files[path], file);
    put(path.slice(1), file);
    projectFiles[path] = pins.projectNotices[file] = sha(file);
  }
  pack();
  const catalog = 'rust-dependency-notices.json.gz';
  pins.projectNotices[catalog] = sha('previous catalog');
  await assert.rejects(verify(), /project notice: rust-dependency/);
  pins.projectNotices[catalog] = sha(catalog);
  assert.equal(await verify(), image);
  const proof = JSON.parse(readFileSync(receipt));
  const inventory = readFileSync(inventoryPath);
  assert.deepEqual(proof, { schema: 1, archiveSha256: sha(readFileSync(image)), inventorySha256: sha(inventory),
    planSha256: planDigest(plan), assets: plan.assets, configured: { ['/' + license]: sha('project'), ['/' + attribution]: sha('credits'),
      ['/' + runtimeNotice]: sha('runtime terms'), ['/' + terms]: sha('static terms'), ...projectFiles } });
  const recorded = JSON.parse(inventory);
  checkInventory(await appImageInventory(image, proof.archiveSha256), recorded);
  assert.equal(recorded.components.find(c => c.name === 'usr/bin/git-khronos').hashes[0].content, sha('application'));

  const pinned = sha(readFileSync(receipt));
  const replay = () => replayAppImageNotices(image, proof.archiveSha256, pinned, pins);
  await assert.rejects(replayAppImageNotices(image, proof.archiveSha256, pinned), /runtime layout/);
  const wrongRuntime = { ...pins, runtime: { ...pins.runtime, sha256: sha('different') } };
  await assert.rejects(replayAppImageNotices(image, proof.archiveSha256, pinned, wrongRuntime), /Changed AppImage runtime/);
  await assert.rejects(replayAppImageNotices(image, proof.archiveSha256, pinned,
    { ...pins, sha256: sha('replacement') }), /changed AppImage launcher/);
  await assert.rejects(replayAppImageNotices(image, proof.archiveSha256, pinned,
    { ...pins, gtkHookSha256: sha('replacement') }), /AppImage launch script/);
  const enriched = await replay();
  const runtime = enriched.components.find(c => c['bom-ref'] === 'runtime');
  assert.equal(runtime.hashes[0].content, sha(header));
  assert.deepEqual(runtime.properties, [
    { name: 'gk:runtime:asset', value: 'runtime fixture' },
    { name: 'gk:runtime:notice-source', value: 'runtime license' },
    { name: 'gk:runtime:notice', value: 'payload:' + runtimeNotice },
    { name: 'gk:runtime:upstream-sha256', value: pins.runtime.sha256 },
    { name: 'gk:runtime:input:example:version', value: '1' },
    { name: 'gk:runtime:input:example:source', value: 'https://example.invalid/release' },
    { name: 'gk:runtime:input:example:sourceSha256', value: sha('release') },
    { name: 'gk:runtime:input:example:notice:AppImage-example.txt', value: 'payload:' + terms },
  ]);
  assert.deepEqual(enriched.components.find(c => c.name === 'AppRun.wrapped').properties, [
    { name: 'gk:launcher:asset', value: 'fixture' },
    { name: 'gk:launcher:notice-source', value: 'header' },
    { name: 'gk:launcher:notice', value: 'payload:' + attribution },
  ]);
  for (const path of [schema, typ]) {
    const component = enriched.components.find(c => c.name === path);
    assert.deepEqual(Object.fromEntries(component.properties.map(p => [p.name, p.value])), {
      'gk:deb:package': 'example', 'gk:deb:version': '1', 'gk:deb:architecture': 'all',
      'gk:deb:source-path': path === typ ? typSource : schema,
      'gk:deb:copyright': 'payload:' + notice,
    });
  }
  assert.deepEqual(enriched.components.find(c => c.name === 'usr/bin/git-khronos').properties,
    Object.keys(pins.projectNotices).map(file => ({
      name: 'gk:application:notice:' + file, value: 'payload:usr/share/doc/git-khronos/' + file,
    })));
  assert.equal(enriched.compositions[0].aggregate, 'incomplete');
  const original = readFileSync(receipt);
  writeFileSync(receipt, original + ' ');
  await assert.rejects(replay(), /receipt SHA-256/);
  const altered = async (change, message) => {
    const value = structuredClone(proof);
    change(value);
    writeFileSync(receipt, JSON.stringify(value));
    await assert.rejects(replayAppImageNotices(image, proof.archiveSha256, sha(readFileSync(receipt)), pins), message);
  };
  await altered(p => delete p.configured['/' + terms], /runtime example notice/);
  await altered(p => delete p.configured['/' + runtimeNotice], /runtime notice/);
  await altered(p => delete p.configured['/' + attribution], /launcher notice/);
  await altered(p => p.archiveSha256 = 'f'.repeat(64), /different archive/);
  await altered(p => p.assets[typSource].version = '2', /inconsistent AppImage owner/);
  await altered(p => p.assets[typSource].arch = 'arm64', /inconsistent AppImage owner/);
  await altered(p => { p.assets[typ] = p.assets[typSource]; delete p.assets[typSource]; }, /inconsistent AppImage owner/);
  await altered(p => delete p.assets[typSource], /Unattributed AppImage asset/);
  await altered(p => p.assets[typSource].sha256 = '0'.repeat(64), /unmatched AppImage file/);
  for (const file of Object.keys(pins.projectNotices)) {
    await altered(p => delete p.configured['/usr/share/doc/git-khronos/' + file], /project notice/);
  }
  await altered(p => p.configured['/' + license] = 'f'.repeat(64), /project notice/);
  await altered(p => Object.values(p.assets).forEach(a => a.copyrightSha256 = 'f'.repeat(64)), /unmatched AppImage file/);
  writeFileSync(receipt, original);
  writeFileSync(inventoryPath, inventory + ' ');
  await assert.rejects(replay(), /inventory SHA-256/);
  writeFileSync(inventoryPath, inventory);

  // The notice trees are intact, but a broken launcher must block both receipts.
  const executable = join(root, 'usr/bin/git-khronos');
  renameSync(executable, executable + '.old');
  pack();
  await assert.rejects(verify(), /Missing AppImage executable/);
  renameSync(executable + '.old', executable);
  for (const path of executables) {
    chmodSync(join(root, path), 0o644);
    pack();
    await assert.rejects(verify(), /AppImage launch permissions/);
    chmodSync(join(root, path), 0o755);
  }
  for (const [path, original] of [[hook, 'hook'], ['AppRun', 'wrapper']]) {
    put(path, 'changed');
    pack();
    await assert.rejects(verify(), /AppImage launch script/);
    put(path, original);
  }
  rmSync(join(root, 'AppRun'));
  pack();
  await assert.rejects(verify(), /AppImage launch script/);
  symlinkSync('missing', join(root, 'AppRun'));
  pack();
  await assert.rejects(verify(), /Missing AppImage link target/);
  assert.deepEqual(JSON.parse(readFileSync(receipt)), proof);
  assert.deepEqual(readFileSync(inventoryPath), inventory);
  rmSync(join(root, 'AppRun'));
  put(notice, 'changed');
  pack();
  await assert.rejects(verify(), /changed AppImage notice/);
  assert.notEqual(proof.archiveSha256, sha(readFileSync(image)));
  assert.deepEqual(JSON.parse(readFileSync(receipt)), proof);
  assert.deepEqual(readFileSync(inventoryPath), inventory);
});

test('Jammy library replay distinguishes code, metadata and notice changes', linux, t => {
  if (process.arch !== 'x64' || ['cc', 'readelf', 'dpkg-deb'].some(cmd =>
    spawnSync(cmd, ['--version']).error?.code === 'ENOENT')) {
    return t.skip('requires Linux amd64 packaging tools');
  }
  execFileSync('python3', ['-I', fileURLToPath(new URL('./appimage_libraries_test.py', import.meta.url))]);
});
