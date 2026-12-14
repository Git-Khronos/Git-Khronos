import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { groups, reader, withDirectory } from './appimage-asset-notices.mjs';
import { appImageInventory } from './appimage-file-inventory.mjs';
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

// For the owned Jammy build only. Inspect the final filesystem, not the
// intermediate AppDir. Never execute the runtime to discover or unpack it.
export async function verifyAppImageNotices(bundle, expectedDigest, plan, files) {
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
  const inventory = JSON.stringify(await appImageInventory(artifact, archiveSha256), null, 2) + '\n';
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

if (isCliEntry(import.meta)) {
  try {
    const [mode, expected, bundle] = process.argv.slice(2);
    if (mode === 'plan' && process.argv.length === 3) {
      const plan = planAppImageNotices();
      console.log(planDigest(plan) + ' ' + JSON.stringify(plan.config));
    } else if (mode === 'verify' && process.argv.length === 5 && bundle) {
      const config = JSON.parse(readFileSync('packaging/linux/appimage-notices.conf.json', 'utf8'));
      console.log(await verifyAppImageNotices(bundle, expected, planAppImageNotices(), config.bundle.linux.appimage.files));
    } else throw new Error('Expected plan or verify PLAN_SHA256 BUNDLE_DIRECTORY');
  } catch (error) {
    console.error('Git Khronos: ' + error.message);
    process.exitCode = 1;
  }
}
