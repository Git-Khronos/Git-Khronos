// Private builder only. Never run link tools in signing or download jobs.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { checkAppImageFile } from './check-linux-appimage.mjs';
import { reconcileNotices, verifyLinuxLink } from './check-debian-notice-inventory.mjs';
import { isCliEntry } from './cli-entry.mjs';
import { linkedLibraries, appendLibraries } from './scope-debian-artifact-inventory.mjs';
import { frontendIdentities, prepareFrontendNotices } from './prepare-frontend-notices.mjs';
import { replayAppImageNotices } from './qualify-appimage-notices.mjs';

const root = resolve(import.meta.dirname, '..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const MiB = 1024 * 1024;
// linuxdeploy-07333c6-x86_64.AppImage, usr/bin/patchelf 0.19.1.
const patchSha256 = '2967f749b3c3e584cc413e6859c31a0c0a2e533db5dc1f8f32f94da3822e348a';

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
  const version = JSON.parse(readFileSync(join(root, 'apps/desktop/src-tauri/tauri.conf.json'))).version;
  if (basename(image) !== `Git Khronos_${version}_amd64.AppImage`) throw new Error('Unexpected AppImage name or version');
  const inventory = await replayAppImageNotices(image, archiveSha256, receiptSha256);
  const sourceBytes = readFileSync(sourcePath);
  const source = JSON.parse(sourceBytes);
  const linked = readFileSync(releaseBinary);
  let result;
  await checkAppImageFile(image, (file, offset) => {
    const component = path => inventory.components.find(c => c['bom-ref'] === 'payload:' + path);
    function member(path) {
      const expected = component(path);
      const data = execFileSync('unsquashfs', ['-processors', '2', '-cat', '-o', String(offset),
        '/proc/self/fd/3', path], { stdio: ['ignore', 'pipe', 'pipe', file.fd], maxBuffer: 128 * MiB, timeout: 60000 });
      if (sha(data) !== expected?.hashes[0].content) throw new Error('Changed AppImage member: ' + path);
      return data;
    }
    const bundled = member('usr/bin/git-khronos');
    verifyTransformation(linked, bundled, tool);
    const docs = 'usr/share/doc/git-khronos/';
    for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
      if (!member(docs + name).equals(readFileSync(join(root, name)))) throw new Error('Changed notice: ' + name);
    }
    const rust = JSON.parse(gunzipSync(member(docs + 'rust-dependency-notices.json.gz'), { maxOutputLength: 64 * MiB }));
    const frontend = gunzipSync(member(docs + 'frontend-dependency-notices.txt.gz'), { maxOutputLength: 2 * MiB });
    const rendererDirectory = join(root, 'dist/apps/desktop');
    if (!readFileSync(join(rendererDirectory, 'browser/assets/icon.svg'))
      .equals(readFileSync(join(root, 'apps/desktop/src-tauri/icons/icon.svg')))) throw new Error('Changed renderer icon');
    const generated = prepareFrontendNotices(join(rendererDirectory, '3rdpartylicenses.txt'),
      { repositoryRoot: root, rendererDirectory });
    if (!frontend.equals(gunzipSync(generated))) throw new Error('Changed AppImage frontend notices');
    const notices = reconcileNotices(source, version, rust, frontend.toString('utf8'));
    const evidence = verifyLinuxLink({ linkPath, linked, bundled, rust, source });
    const startup = JSON.parse(readFileSync(join(root, 'tools/jammy-startup-pins.json')));
    const pins = JSON.parse(readFileSync(join(root, 'tools/frontend-notice-pins.json')));
    const coverage = { archiveSha256, receiptSha256, sourceInventorySha256: sha(sourceBytes), patchSha256,
      ...notices, ...evidence };
    const files = { executable: component('usr/bin/git-khronos'), notices: component(docs + 'THIRD_PARTY_NOTICES.md'),
      rust: component(docs + 'rust-dependency-notices.json.gz'), npm: component(docs + 'frontend-dependency-notices.txt.gz') };
    const additions = linkedLibraries(files, coverage, frontendIdentities(frontend.toString('utf8'), pins),
      startup, member(docs + 'THIRD_PARTY_NOTICES.md'), 'appimage');
    inventory.metadata.properties.find(p => p.name === 'gk:scope').value =
      'AppImage files, observed Cargo text origins and production renderer packages; incomplete dependency coverage.';
    const bytes = Buffer.from(JSON.stringify(appendLibraries(inventory, additions), null, 2) + '\n');
    result = { coverage, bytes };
  });
  writeFileSync(output, result.bytes, { flag: 'wx' });
  return { ...result.coverage, artifactInventorySha256: sha(result.bytes) };
}

if (isCliEntry(import.meta)) {
  if (process.argv.length !== 10) throw new Error('Expected IMAGE SHA256 RECEIPT_SHA256 SOURCE.cdx.json REPORT.json BINARY PATCHELF OUTPUT.cdx.json');
  console.log(JSON.stringify(await check(...process.argv.slice(2)), null, 2));
}
