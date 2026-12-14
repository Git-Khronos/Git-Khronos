// Private builder only. Never run link tools in signing or download jobs.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { nativeInventory, patchSha256 } from './appimage-native-inventory.mjs';
import { verifyLinuxLink } from './check-debian-notice-inventory.mjs';
import { isCliEntry } from './cli-entry.mjs';
import { prepareFrontendNotices } from './prepare-frontend-notices.mjs';

const root = resolve(import.meta.dirname, '..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function setRunpath(marked, tool) {
  const bytes = readFileSync(tool);
  if (sha(bytes) !== patchSha256) throw new Error('Unreviewed linuxdeploy patchelf');
  const dir = mkdtempSync(join(tmpdir(), 'gk-appimage-link-'));
  try {
    const patch = join(dir, 'patchelf');
    const target = join(dir, 'application');
    writeFileSync(patch, bytes, { mode: 0o700, flag: 'wx' });
    writeFileSync(target, marked, { mode: 0o600, flag: 'wx' });
    execFileSync(patch, ['--set-rpath', '$ORIGIN/../lib', target], { timeout: 30000 });
    return readFileSync(target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Reproduce the packaging changes forward. Never ignore ELF sections or
// rely on the build ID to attribute a modified executable.
export function verifyTransformation(linked, bundled, tool, transform = setRunpath) {
  const marker = Buffer.from('__TAURI_BUNDLE_TYPE_VAR_UNK');
  const offset = linked.indexOf(marker);
  if (offset < 0 || linked.indexOf(marker, offset + 1) !== -1) throw new Error('Expected one unbundled marker');
  const marked = Buffer.from(linked);
  Buffer.from('__TAURI_BUNDLE_TYPE_VAR_APP').copy(marked, offset);
  if (!transform(marked, tool).equals(bundled)) throw new Error('AppImage executable differs from packaging replay');
}

async function check(image, archiveSha256, receiptSha256, sourcePath, linkPath, releaseBinary, tool, output) {
  const linked = readFileSync(releaseBinary);
  const result = await nativeInventory(image, archiveSha256, receiptSha256, sourcePath, ({ bundled, rust, source, frontend }) => {
    verifyTransformation(linked, bundled, tool);
    const rendererDirectory = join(root, 'dist/apps/desktop');
    if (!readFileSync(join(rendererDirectory, 'browser/assets/icon.svg'))
      .equals(readFileSync(join(root, 'apps/desktop/src-tauri/icons/icon.svg')))) throw new Error('Changed renderer icon');
    const generated = prepareFrontendNotices(join(rendererDirectory, '3rdpartylicenses.txt'),
      { repositoryRoot: root, rendererDirectory });
    if (!frontend.equals(gunzipSync(generated))) throw new Error('Changed AppImage frontend notices');
    return verifyLinuxLink({ linkPath, linked, bundled, rust, source });
  });
  writeFileSync(output, result.bytes, { flag: 'wx' });
  return result.coverage;
}

if (isCliEntry(import.meta)) {
  if (process.argv.length !== 10) throw new Error('Expected IMAGE SHA256 RECEIPT_SHA256 SOURCE.cdx.json REPORT.json BINARY PATCHELF OUTPUT.cdx.json');
  console.log(JSON.stringify(await check(...process.argv.slice(2)), null, 2));
}
