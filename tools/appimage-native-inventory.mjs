// Shared inventory reconstruction. No linker, patcher or downloaded code runs here.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { basename, join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { checkAppImageFile } from './check-linux-appimage.mjs';
import { reconcileNotices, registryOriginGroups, releasePins } from './check-debian-notice-inventory.mjs';
import { isCliEntry } from './cli-entry.mjs';
import { linkedLibraries, appendLibraries } from './scope-debian-artifact-inventory.mjs';
import { frontendIdentities } from './prepare-frontend-notices.mjs';
import { elfTextSection } from './report-thin-link.mjs';
import { replayAppImageNotices } from './qualify-appimage-notices.mjs';

const root = resolve(import.meta.dirname, '..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const MiB = 1024 * 1024;
// linuxdeploy-07333c6-x86_64.AppImage, usr/bin/patchelf 0.19.1.
export const patchSha256 = '2967f749b3c3e584cc413e6859c31a0c0a2e533db5dc1f8f32f94da3822e348a';

export async function nativeInventory(image, archiveSha256, receiptSha256, sourcePath, evidenceFor) {
  const version = JSON.parse(readFileSync(join(root, 'apps/desktop/src-tauri/tauri.conf.json'))).version;
  if (basename(image) !== `Git Khronos_${version}_amd64.AppImage`) throw new Error('Unexpected AppImage name or version');
  const inventory = await replayAppImageNotices(image, archiveSha256, receiptSha256);
  const sourceBytes = readFileSync(sourcePath);
  const source = JSON.parse(sourceBytes);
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
    const docs = 'usr/share/doc/git-khronos/';
    for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
      if (!member(docs + name).equals(readFileSync(join(root, name)))) throw new Error('Changed notice: ' + name);
    }
    const rust = JSON.parse(gunzipSync(member(docs + 'rust-dependency-notices.json.gz'), { maxOutputLength: 64 * MiB }));
    const frontend = gunzipSync(member(docs + 'frontend-dependency-notices.txt.gz'), { maxOutputLength: 2 * MiB });
    const notices = reconcileNotices(source, version, rust, frontend.toString('utf8'));
    const evidence = evidenceFor({ bundled, rust, source, frontend });
    const startup = releasePins.startup;
    const pins = releasePins.frontend;
    const coverage = { archiveSha256, receiptSha256, sourceInventorySha256: sha(sourceBytes), patchSha256,
      ...notices, ...evidence };
    verifyNativeOrigins(coverage, bundled, rust);
    verifyAppImageText(coverage.link, bundled);
    const files = { executable: component('usr/bin/git-khronos'), notices: component(docs + 'THIRD_PARTY_NOTICES.md'),
      rust: component(docs + 'rust-dependency-notices.json.gz'), npm: component(docs + 'frontend-dependency-notices.txt.gz') };
    const additions = linkedLibraries(files, coverage, frontendIdentities(frontend.toString('utf8'), pins),
      startup, member(docs + 'THIRD_PARTY_NOTICES.md'), 'appimage');
    inventory.metadata.properties.find(p => p.name === 'gk:scope').value =
      'AppImage files, observed Cargo text origins and production renderer packages; incomplete dependency coverage.';
    const bytes = Buffer.from(JSON.stringify(appendLibraries(inventory, additions), null, 2) + '\n');
    result = { coverage, bytes };
  });
  return { bytes: result.bytes, coverage: { ...result.coverage, artifactInventorySha256: sha(result.bytes) } };
}

// Packaging changes the ELF layout, but not the linked .text bytes.
export function verifyAppImageText(link, bundled) {
  const dir = mkdtempSync(join(tmpdir(), 'gk-appimage-text-'));
  try {
    const file = join(dir, 'application');
    writeFileSync(file, bundled, { flag: 'wx', mode: 0o600 });
    const section = elfTextSection(file, bundled);
    const bytes = link.textBytes;
    const counts = ['registry', 'workspace', 'toolchain', 'startup', 'unattributed', 'gaps'].map(k => bytes?.[k]);
    if (section.sha256 !== link.textSha256 || section.size !== bytes?.total
        || !counts.every(n => Number.isSafeInteger(n) && n >= 0)
        || counts.reduce((a, b) => a + b) !== section.size || link.textRanges > section.size - bytes.gaps) {
      throw new Error('AppImage text evidence disagrees with packaged ELF');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Bind public observations to the reviewed catalogs and the installed ELF.
// The publisher still attests to the private map, line tables and renderer build.
export function verifyNativeOrigins(coverage, bundled, rust, pins = releasePins) {
  const { link, registrySources, frontendSources, embeddedRenderer } = coverage;
  const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const positive = n => Number.isSafeInteger(n) && n > 0;
  if (link.installedSha256 !== sha(bundled) || registrySources.archives !== rust.packages.length
      || registrySources.sha256 !== pins.registrySourcesSha256 || frontendSources.sha256 !== pins.frontend.sourcesSha256
      || ![link.executableSha256, link.mapSha256, link.messagesSha256, link.textSha256,
        embeddedRenderer.sha256, frontendSources.statsSha256].every(digest)
      || ![link.textRanges, registrySources.files, frontendSources.files, embeddedRenderer.chunks].every(positive)) {
    throw new Error('AppImage build evidence disagrees with executable or reviewed inputs');
  }
  const catalog = new Set(rust.packages.map(row => row.name + '@' + row.version));
  const inputs = new Set([...link.positiveRegistryOrigins, ...link.registryInputsWithoutRange]);
  const groups = registryOriginGroups(catalog, inputs, new Set(link.positiveRegistryOrigins));
  if (!groups.positiveRegistryOrigins.length || Object.keys(groups).some(k => !isDeepStrictEqual(groups[k], link[k]))) {
    throw new Error('Inconsistent AppImage Cargo origin groups');
  }
  const startup = new Set(Object.keys(pins.startup));
  for (const row of link.startupOrigins) {
    if (!startup.delete(row.name) || !positive(row.textRanges)) throw new Error('Invalid AppImage startup origins');
  }
  const tools = new Set();
  for (const row of link.toolchainOrigins) {
    if (tools.has(row.name) || !positive(row.textRanges) || !Object.hasOwn(pins.toolchain.linuxX64Archives, row.name)
        || pins.toolchain.linuxX64Archives[row.name] !== row.sha256) throw new Error('Invalid AppImage toolchain origin');
    tools.add(row.name);
  }
  if (startup.size || !tools.size) throw new Error('Missing AppImage startup or toolchain origins');
}

// The signed-set verifier supplies private snapshots with fixed sibling names.
// Never treat a downloaded report as a linker input or an executable path.
if (isCliEntry(import.meta)) {
  if (process.argv.length !== 5) throw new Error('Expected IMAGE SHA256 RECEIPT_SHA256');
  const [image, archive, receipt] = process.argv.slice(2);
  const report = readFileSync(image + '.coverage.json');
  const { link, registrySources, frontendSources, embeddedRenderer } = JSON.parse(report);
  const result = await nativeInventory(image, archive, receipt, image + '.source.cdx.json',
    () => ({ link, registrySources, frontendSources, embeddedRenderer }));
  if (!report.equals(Buffer.from(JSON.stringify(result.coverage, null, 2) + '\n'))) {
    throw new Error('AppImage coverage does not match reconstructed evidence');
  }
  if (!result.bytes.equals(readFileSync(image + '.native.cdx.json'))) {
    throw new Error('AppImage native inventory differs from replay');
  }
}
