import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { groups, reader, withDirectory } from './appimage-asset-notices.mjs';
import { appImageInventory, checkInventory } from './appimage-file-inventory.mjs';
import { checkAppImage } from './check-linux-appimage.mjs';
import { isCliEntry } from './cli-entry.mjs';
import { planAppImageNotices } from './plan-appimage-notices.mjs';

export function planDigest(plan) {
  return createHash('sha256').update(JSON.stringify(plan)).digest('hex');
}

// The project catalogs are generated during the build. Check these and the
// original library mappings after bundling, independently of config merge order.
const noticePath = /^\/usr\/share\/doc\/[a-z0-9][a-z0-9+.-]+\/[A-Za-z0-9][A-Za-z0-9_.+-]+$/;

export function configuredNotices(files) {
  const { digest } = reader();
  const result = {};
  for (const [dest, source] of Object.entries(files)) {
    if (!noticePath.test(dest)) {
      throw new Error('Invalid configured AppImage notice destination');
    }
    const path = resolve('apps/desktop/src-tauri', source);
    result[dest] = withDirectory('', dirname(path), false, dir => digest(dir + '/' + basename(path)));
  }
  if (!Object.keys(result).length) throw new Error('Empty AppImage notice configuration');
  return result;
}

export function checkAssetPayload(payload, assets, configured = {}) {
  const { names, digest } = reader();
  const expected = new Map();
  const notices = new Map();
  for (const { dest, owner, sha256, copyrightSha256 } of Object.values(assets)) {
    if (typeof owner !== 'string' || !/^[a-z0-9][a-z0-9+.-]{1,127}$/.test(owner)
        || ![sha256, copyrightSha256].every(hash => /^[a-f0-9]{64}$/.test(hash))
        || expected.has(dest) || (notices.has(owner) && notices.get(owner) !== copyrightSha256)) {
      throw new Error('Invalid or inconsistent AppImage asset plan');
    }
    expected.set(dest, sha256);
    notices.set(owner, copyrightSha256);
  }
  if (!expected.size) throw new Error('Empty AppImage asset plan');
  withDirectory('', resolve(payload), false, root => {
    for (const group of groups) {
      withDirectory(root, group.payload, false, dir => {
        for (const name of names(dir, 1024)) {
          const path = group.payload + '/' + name;
          const actual = digest(dir + '/' + name);
          if (path === 'usr/share/glib-2.0/schemas/gschemas.compiled') continue;
          if (expected.get(path) !== actual) throw new Error('Unplanned or changed AppImage asset: ' + path);
          expected.delete(path);
        }
      });
    }
    if (expected.size) throw new Error('Missing AppImage asset: ' + expected.keys().next().value);
    for (const [owner, hash] of notices) {
      const actual = withDirectory(root, 'usr/share/doc/' + owner, true, dir => digest(dir + '/copyright', true));
      if (actual !== hash) throw new Error('Missing or changed AppImage notice for ' + owner);
    }
    for (const [path, hash] of Object.entries(configured)) {
      if (!noticePath.test(path)) throw new Error('Invalid configured AppImage notice destination');
      const actual = withDirectory(root, dirname(path), true, dir => digest(dir + '/' + basename(path), true));
      if (actual !== hash) throw new Error('Missing or changed configured AppImage notice: ' + path);
    }
  });
}

const runtimeNotice = 'usr/share/doc/git-khronos/AppImage-Type2-Runtime-LICENSE.txt';
const launcherNotice = 'usr/share/doc/git-khronos/AppImageKit-AppRun-LICENSE.txt';
const gtkHook = 'apprun-hooks/linuxdeploy-plugin-gtk.sh';
const application = 'usr/bin/git-khronos';
const launcherPins = JSON.parse(readFileSync(new URL('../packaging/linux/appimage-launcher.json', import.meta.url), 'utf8'));

function qualifiedInventory(image, archiveSha256, pin) {
  return appImageInventory(image, archiveSha256, async (file, offset) => {
    const field = pin?.digestOffset;
    if (offset !== pin?.bytes || offset > 2 * 1024 * 1024
        || !Number.isSafeInteger(field) || field < 0 || field + 16 > offset) {
      throw new Error('Unexpected AppImage runtime layout');
    }
    const runtime = Buffer.alloc(offset);
    const { bytesRead } = await file.read(runtime, 0, offset, 0);
    // The pinned upstream ELF has a zero-filled .digest_md5 field.
    // Restore only that field for comparison; inventory the raw bytes.
    runtime.fill(0, field, field + 16);
    if (bytesRead !== offset || createHash('sha256').update(runtime).digest('hex') !== pin.sha256) {
      throw new Error('Changed AppImage runtime; review the upstream asset before updating its pin');
    }
  }, (name, mode) => {
    // The mounted files belong to root. The GTK hook is sourced, not executed.
    const required = name === gtkHook ? 0o444 : 0o555;
    if ([gtkHook, 'AppRun', 'AppRun.wrapped', application].includes(name) && (mode & required) !== required) {
      throw new Error('Missing AppImage launch permissions: ' + name);
    }
  });
}

// The launcher is supplied by the bundler, not an installed dpkg package.
// Check the final payload, not just the tool cache or a configured mapping.
function checkLauncher(inventory, configured, pins) {
  const component = path => inventory.components.find(file => file['bom-ref'] === 'payload:' + path);
  for (const [path, digest] of [['AppRun', pins.wrapperSha256], [gtkHook, pins.gtkHookSha256]]) {
    const script = component(path);
    if (!script || script.hashes[0].content !== digest) {
      throw new Error('Missing or changed AppImage launch script: ' + path);
    }
  }
  if (!component(application)) throw new Error('Missing AppImage executable: ' + application);
  const launcher = component('AppRun.wrapped');
  if (!launcher || launcher.hashes[0].content !== pins.sha256) {
    throw new Error('Missing or changed AppImage launcher; review its source and notices');
  }
  const notices = [
    ['launcher', launcherNotice, pins.noticeSha256],
    ['runtime', runtimeNotice, pins.runtime.noticeSha256],
  ];
  const inputs = Object.entries(pins.runtime.inputs ?? {});
  if (!inputs.length) throw new Error('Missing AppImage runtime inputs');
  const runtimeInputs = [];
  for (const [name, input] of inputs) {
    const prefix = 'gk:runtime:input:' + name + ':';
    const files = Object.entries(input.notices ?? {});
    if (!files.length || !input.version || !input.source || !/^[a-f0-9]{64}$/.test(input.sourceSha256)) {
      throw new Error('Incomplete AppImage runtime input: ' + name);
    }
    for (const key of ['version', 'source', 'sourceSha256', 'recipe', 'patch', 'package']) {
      if (input[key]) runtimeInputs.push({ name: prefix + key, value: input[key] });
    }
    for (const [file, digest] of files) {
      const path = 'usr/share/doc/git-khronos/' + file;
      if (!noticePath.test('/' + path)) throw new Error('Invalid runtime notice path');
      notices.push(['runtime ' + name, path, digest]);
      runtimeInputs.push({ name: prefix + 'notice:' + file, value: 'payload:' + path });
    }
  }
  for (const [kind, path, digest] of notices) {
    if (!/^[a-f0-9]{64}$/.test(digest) || configured['/' + path] !== digest
        || component(path)?.hashes[0].content !== digest) {
      throw new Error('Missing or changed AppImage ' + kind + ' notice');
    }
  }
  // Neither a configuration edit nor a self-consistent receipt can drop
  // a required project notice. Bind the actual files to the application,
  // not to the unrelated libraries packaged by linuxdeploy.
  const projectNotices = ['LICENSE', 'THIRD_PARTY_NOTICES.md',
    'frontend-dependency-notices.txt.gz', 'rust-dependency-notices.json.gz'].map(file => {
    const path = 'usr/share/doc/git-khronos/' + file;
    const digest = pins.projectNotices?.[file];
    if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)
        || configured['/' + path] !== digest || component(path)?.hashes[0].content !== digest) {
      throw new Error('Missing or changed AppImage project notice: ' + file);
    }
    return { name: 'gk:application:notice:' + file, value: 'payload:' + path };
  });
  return { launcher, runtimeInputs, projectNotices };
}

// For the owned Jammy build only. Inspect the final filesystem, not the
// intermediate AppDir. Never execute the runtime to discover or unpack it.
export async function verifyAppImageNotices(bundle, expectedDigest, plan, files, pins = launcherPins) {
  if (expectedDigest !== planDigest(plan)) throw new Error('AppImage notice inputs changed during packaging');
  const configured = configuredNotices(files);
  let archiveSha256;
  const artifact = await checkAppImage(bundle, async (file, offset) => {
    const scratch = mkdtempSync(join(tmpdir(), 'gk-appimage-notices-'));
    try {
      const payload = join(scratch, 'payload');
      execFileSync('unsquashfs', [
        '-no-progress', '-no-xattrs', '-processors', '2', '-o', String(offset), '-d', payload,
        '/proc/self/fd/3', ...groups.map(group => group.payload), 'usr/share/doc',
      ], { stdio: ['ignore', 'pipe', 'pipe', file.fd], maxBuffer: 1024 * 1024, timeout: 60000 });
      checkAssetPayload(payload, plan.assets, configured);
      const hash = createHash('sha256');
      for await (const chunk of file.createReadStream({ start: 0, autoClose: false })) hash.update(chunk);
      archiveSha256 = hash.digest('hex');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
  // Inspect the entire payload only if it matches the archive checked above.
  const payload = await qualifiedInventory(artifact, archiveSha256, pins.runtime);
  checkLauncher(payload, configured, pins);
  const inventory = JSON.stringify(payload, null, 2) + '\n';
  const inventorySha256 = createHash('sha256').update(inventory).digest('hex');
  const receipt = { schema: 1, archiveSha256, inventorySha256, planSha256: expectedDigest, assets: plan.assets, configured };
  const temp = mkdtempSync(join(dirname(artifact), '.notice-receipt-'));
  try {
    const path = join(temp, 'receipt.json');
    const inventoryPath = join(temp, 'inventory.cdx.json');
    writeFileSync(inventoryPath, inventory, { flag: 'wx' });
    writeFileSync(path, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    // Publish the binding receipt last so an interrupted pair is detectable.
    renameSync(inventoryPath, artifact + '.cdx.json');
    renameSync(path, artifact + '.asset-notices.json');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return artifact;
}

// The archive cannot establish package versions. Require a separate trusted
// receipt digest and keep the raw file inventory independently reproducible.
function pinnedJson(path, expected, label) {
  const bytes = readFileSync(path);
  if (createHash('sha256').update(bytes).digest('hex') !== expected) {
    throw new Error('AppImage ' + label + ' SHA-256 mismatch');
  }
  return JSON.parse(bytes);
}

export async function replayAppImageNotices(image, archiveSha256, receiptSha256, pins = launcherPins) {
  const proof = pinnedJson(image + '.asset-notices.json', receiptSha256, 'receipt');
  if (proof.schema !== 1 || proof.archiveSha256 !== archiveSha256) {
    throw new Error('Unsupported receipt or different archive');
  }
  const recorded = pinnedJson(image + '.cdx.json', proof.inventorySha256, 'inventory');
  const actual = await qualifiedInventory(image, archiveSha256, pins.runtime);
  checkInventory(actual, recorded);
  const { launcher, runtimeInputs, projectNotices } = checkLauncher(actual, proof.configured, pins);
  actual.components.find(c => c['bom-ref'] === 'payload:' + application).properties = projectNotices;
  actual.components.find(c => c['bom-ref'] === 'runtime').properties = [
    { name: 'gk:runtime:asset', value: pins.runtime.asset },
    { name: 'gk:runtime:notice-source', value: pins.runtime.noticeSource },
    { name: 'gk:runtime:notice', value: 'payload:' + runtimeNotice },
    { name: 'gk:runtime:upstream-sha256', value: pins.runtime.sha256 },
    ...runtimeInputs,
  ];
  launcher.properties = [
    { name: 'gk:launcher:asset', value: pins.asset },
    { name: 'gk:launcher:notice-source', value: pins.noticeSource },
    { name: 'gk:launcher:notice', value: 'payload:' + launcherNotice },
  ];
  const files = new Map(actual.components.map(c => [c['bom-ref'], c]));
  const match = (path, hash) => {
    const file = files.get('payload:' + path);
    if (!file || file.hashes[0].content !== hash) throw new Error('Missing or unmatched AppImage file: ' + path);
    return file;
  };
  if (!Object.keys(proof.configured).length) throw new Error('Empty AppImage notice configuration');
  for (const [path, hash] of Object.entries(proof.configured)) {
    if (!noticePath.test(path)) throw new Error('Invalid configured AppImage notice destination');
    match(path.slice(1), hash);
  }

  const pending = new Map();
  for (const { name } of actual.components) {
    const group = groups.find(g => dirname(name) === g.payload);
    if (!group || name === 'usr/share/glib-2.0/schemas/gschemas.compiled') continue;
    if (!group.suffix.test(basename(name))) throw new Error('Unrecognized AppImage asset: ' + name);
    pending.set(name, group.source + '/' + basename(name));
  }
  const owners = new Map();
  for (const [source, { owner, version, arch, dest, sha256, copyrightSha256 }] of Object.entries(proof.assets)) {
    const previous = owners.get(owner);
    if (typeof owner !== 'string' || !/^[a-z0-9][a-z0-9+.-]{1,127}$/.test(owner)
        || typeof version !== 'string' || !/^[0-9][A-Za-z0-9.+:~-]{0,255}$/.test(version)
        || !['amd64', 'all'].includes(arch) || pending.get(dest) !== source
        || (previous && (previous.version !== version || previous.arch !== arch))) {
      throw new Error('Invalid or inconsistent AppImage owner or asset');
    }
    pending.delete(dest);
    owners.set(owner, { version, arch });
    const notice = match('usr/share/doc/' + owner + '/copyright', copyrightSha256);
    match(dest, sha256).properties = [
      { name: 'gk:deb:package', value: owner },
      { name: 'gk:deb:version', value: version },
      { name: 'gk:deb:architecture', value: arch },
      { name: 'gk:deb:source-path', value: source },
      { name: 'gk:deb:copyright', value: notice['bom-ref'] },
    ];
  }
  if (!owners.size || pending.size) throw new Error('Unattributed AppImage asset');
  actual.metadata.properties.push({ name: 'gk:asset-receipt:sha256', value: receiptSha256 });
  return actual;
}

if (isCliEntry(import.meta)) {
  try {
    const [mode, expected, bundle] = process.argv.slice(2);
    if (mode === 'plan' && process.argv.length === 3) {
      const plan = planAppImageNotices();
      console.log(planDigest(plan) + ' ' + JSON.stringify(plan.config));
    } else if (mode === 'verify' && process.argv.length === 5 && bundle) {
      const config = JSON.parse(readFileSync('packaging/linux/appimage-notices.conf.json', 'utf8'));
      console.log(await verifyAppImageNotices(bundle, expected, planAppImageNotices(), config.bundle.linux.appimage.files));
    } else if (mode === 'replay' && process.argv.length === 6) {
      const [, image, archiveHash, receiptHash] = process.argv.slice(2);
      console.log(JSON.stringify(await replayAppImageNotices(image, archiveHash, receiptHash), null, 2));
    } else throw new Error('Expected plan, verify PLAN_SHA256 BUNDLE_DIRECTORY or replay IMAGE ARCHIVE_SHA256 RECEIPT_SHA256');
  } catch (error) {
    console.error('Git Khronos: ' + error.message);
    process.exitCode = 1;
  }
}
