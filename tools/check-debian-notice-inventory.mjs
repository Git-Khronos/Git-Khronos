import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { compilerLibraries, debianStartupOrigins, linkRanges, toolchainOrigins } from './report-thin-link.mjs';
import { frontendIdentities, verifyFrontendSources } from './prepare-frontend-notices.mjs';
import { isCliEntry } from './cli-entry.mjs';
import { withDebianBuildEvidence } from './scope-debian-artifact-inventory.mjs';

const MiB = 1024 * 1024;
const cratesIo = 'registry+https://github.com/rust-lang/crates.io-index';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const utf8 = new TextDecoder('utf-8', { fatal: true });

function verifyTexts(notices) {
  if (!Array.isArray(notices) || !notices.length) throw new Error('Empty Rust notice list');
  const files = new Set();
  for (const { file, text, sha256: expected } of notices) {
    if (typeof file !== 'string' || !file || files.has(file) || typeof text !== 'string' || !text
        || sha256(text) !== expected) throw new Error('Invalid Rust notice text, path or digest');
    files.add(file);
  }
  return files.size;
}

// Keep the reference independent of both the archive and its build receipt.
// Offline review must not use the reviewer's currently active Rust installation.
export const releasePins = {
  registrySourcesSha256: 'ee70038efcb5ae30b5ad670b2b0f88117b752fc6c73d3fd1f8aabda1a69661d5',
  adapter: {
    name: 'faster-hex', version: '0.10.1+git-khronos.1', license: 'GPL-3.0-only',
    files: [
      { file: 'crates/git-hex/Cargo.toml', sha256: 'f0b3aea0d55ecff3cc65a91184d561c2b770ee44f022f33aed11cd83852a7f0d' },
      { file: 'crates/git-hex/lib.rs', sha256: 'fbb66791e76f97e4c7308350ea8e07d05affa2641f17b2abc660d2480134922d' },
    ],
  },
  // Reviewed Cargo rows, not a hash of the generated gzip or of the receipt.
  registrySha256: 'a9bba67b0a0c4a5554126a346af3ddad42c855a0b1c7c970809f950f43763424',
  toolchain: JSON.parse(readFileSync(new URL('./rust-toolchain-notice-pins.json', import.meta.url), 'utf8')),
  startup: JSON.parse(readFileSync(new URL('./jammy-startup-pins.json', import.meta.url), 'utf8')),
  frontend: JSON.parse(readFileSync(new URL('./frontend-notice-pins.json', import.meta.url), 'utf8')),
};

// Each line binds one verified text hash and its provenance to the crate
// that ships it. Reordering notices, packages or JSON keys is immaterial.
function sortedKeys(_, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
}

function verifyToolchain(toolchain, pins) {
  const count = verifyTexts(toolchain?.notices);
  const { release, commit, files } = pins;
  if (toolchain.release !== release || toolchain.commit !== commit
      || toolchain.sourceArchive !== `https://static.rust-lang.org/dist/rustc-${release}-src.tar.xz`
      || toolchain.sourceTree !== `https://github.com/rust-lang/rust/tree/${commit}/library`) {
    throw new Error('Rust toolchain source identity differs from the release pin');
  }
  // verifyTexts has already rejected repeated paths and recomputed every hash.
  if (count !== Object.keys(files).length
      || toolchain.notices.some(({ file, sha256 }) => !Object.hasOwn(files, file) || files[file] !== sha256)) {
    throw new Error('Rust toolchain notices differ from the pinned distribution');
  }
  return count;
}

// The release scans the whole source directory. A matching identity in
// an example's lockfile alone is not evidence for the shipped workspace.
function fromRootLock(properties, cargo) {
  if (!Array.isArray(properties)) return false;
  const has = (key, value) => properties.some(row => row.name === key && row.value === value);
  const path = cargo ? '/Cargo.lock' : '/pnpm-lock.yaml';
  return has('syft:package:foundBy', cargo ? 'rust-cargo-lock-cataloger' : 'javascript-lock-cataloger')
    && has('syft:package:type', cargo ? 'rust-crate' : 'npm')
    && properties.some(row => /^syft:location:\d+:path$/.test(row.name) && row.value === path);
}

// The package URL alone does not distinguish crates.io from another
// registry. Local Cargo inputs must not claim any distribution origin.
function matchesCargoOrigin(references = [], local = false) {
  if (!Array.isArray(references)) return false;
  const origins = references.filter(ref => ref.type === 'distribution');
  return local ? origins.length === 0 : origins.length === 1 && origins[0].url === cratesIo;
}

// A one-way coverage check. The source scan may also include dev-only packages
// and other versions; a conservative Cargo notice is not evidence of linkage.
export function reconcileNotices(source, version, rust, frontend, pins = releasePins) {
  const root = source?.metadata?.component;
  if (source?.bomFormat !== 'CycloneDX' || root?.name !== 'Git Khronos source dependencies'
      || root.type !== 'file' || root.version !== version || !Array.isArray(source.components)) {
    throw new Error('Expected the matching release source inventory');
  }
  const packages = new Map();
  for (const { type, purl, name, version, properties, externalReferences } of source.components) {
    if (type !== 'library' || typeof purl !== 'string' || !/^pkg:(cargo|npm)\//.test(purl)) continue;
    const prefix = purl.slice(0, purl.indexOf('/') + 1);
    if (typeof name !== 'string' || typeof version !== 'string') continue;
    const encoded = name.split('/').map(encodeURIComponent).join('/') + '@' + encodeURIComponent(version);
    if (purl === prefix + encoded && fromRootLock(properties, prefix === 'pkg:cargo/')) {
      const id = prefix + name + '@' + version;
      // A second record for the same root identity cannot erase a conflict.
      const matches = prefix !== 'pkg:cargo/' || matchesCargoOrigin(externalReferences);
      packages.set(id, packages.get(id) !== false && matches);
    }
  }
  if (rust?.schemaVersion !== 1 || rust.rootPackage !== 'git-khronos-desktop'
      || rust.target !== 'x86_64-unknown-linux-gnu' || !Array.isArray(rust.packages) || !rust.packages.length) {
    throw new Error('Invalid Linux Rust catalog');
  }
  // The adapter uses Cargo's dependency name, but is project source.
  // Never allow a registry copy to be counted as the reviewed local input.
  const adapter = source.components.filter(row => row.name === pins.adapter.name && fromRootLock(row.properties, true));
  if (adapter.length !== 1 || adapter[0].type !== 'library' || adapter[0].version !== pins.adapter.version
      || adapter[0].purl != null || !matchesCargoOrigin(adapter[0].externalReferences, true)
      || JSON.stringify(rust.adapter, sortedKeys) !== JSON.stringify(pins.adapter, sortedKeys)) {
    throw new Error('Missing or inconsistent project-owned Git hex adapter');
  }
  const crates = new Set();
  const rows = [];
  for (const { name, version, license, source, notices } of rust.packages) {
    const identity = name + '@' + version;
    if (!/^[\w-]+$/.test(name) || !/^\d+\.\d+\.\d+[\w.+-]*$/.test(version) || crates.has(identity)
        || source !== 'https://static.crates.io/crates/' + name + '/' + name + '-' + version + '.crate') {
      throw new Error('Invalid or duplicate Rust package identity');
    }
    crates.add(identity);
    verifyTexts(notices);
    for (const { text, ...metadata } of notices) {
      rows.push(JSON.stringify([name, version, license, source, metadata], sortedKeys));
    }
  }
  const toolchainNotices = verifyToolchain(rust.toolchain, pins.toolchain);
  const npm = frontendIdentities(frontend, pins.frontend);
  for (const [prefix, identities] of [['pkg:cargo/', crates], ['pkg:npm/', npm]]) {
    for (const identity of identities) {
      if (!packages.get(prefix + identity)) throw new Error('Source inventory does not cover ' + prefix + identity);
    }
  }
  const registrySha256 = sha256(rows.sort().join('\n') + '\n');
  if (registrySha256 !== pins.registrySha256) {
    throw new Error('Rust registry notice set differs from reviewed sources: ' + registrySha256);
  }
  return { rustPackages: crates.size, rustNotices: rows.length, toolchainNotices, frontendPackages: npm.size };
}

function boundedFile(path, limit) {
  const info = lstatSync(path);
  if (!info.isFile() || !info.size || info.size > limit) throw new Error('Invalid inventory or receipt file');
  return readFileSync(path);
}

function checkOutput(record, bytes, digest) {
  if (record?.bytes !== String(bytes) || record.sha256 !== digest) {
    throw new Error('Debian archive or notice payload differs from the build receipt');
  }
}

// Account for every regular data member, including assets the package scanner
// does not identify. Do not turn unexpected paths into public SBOM entries.
export function reconcileDebianPayload(archive, outputs, inventory,
  iconDirectory = resolve(import.meta.dirname, '../apps/desktop/src-tauri/icons')) {
  const script = fileURLToPath(new URL('./debian-payload-hashes.py', import.meta.url));
  const entries = JSON.parse(execFileSync('bash', ['-o', 'pipefail', '-c',
    'dpkg-deb --fsys-tarfile "$1" | python3 -I "$2"', 'payload-check', resolve(archive), script],
    { maxBuffer: MiB, timeout: 60000 }));
  const files = new Map(Object.entries(entries));
  function take(path) {
    const record = files.get(path);
    if (!files.delete(path)) throw new Error('Missing Debian payload file: ' + path);
    return record;
  }
  for (const component of inventory.components) {
    if (component['bom-ref'] !== 'payload:' + component.name) continue;
    if (take(component.name).sha256 !== component.hashes[0].content) {
      throw new Error('Debian payload hash differs from build evidence: ' + component.name);
    }
  }
  const additions = [];
  function add(name) {
    const record = take(name);
    additions.push({ type: 'file', name, 'bom-ref': 'payload:' + name,
      hashes: [{ alg: 'SHA-256', content: record.sha256 }] });
    return record;
  }
  const launcher = add('/usr/share/applications/git-khronos.desktop');
  const template = new URL('../packaging/linux/git-khronos.desktop.hbs', import.meta.url);
  if (launcher.sha256 !== sha256(boundedFile(template, MiB))) {
    throw new Error('Debian launcher differs from the static desktop template');
  }
  for (const [path, expected] of [
    ['/usr/share/doc/git-khronos/changelog.gz', outputs.changelog],
    ['/usr/share/man/man1/git-khronos.1.gz', outputs.manual],
  ]) {
    const record = add(path);
    checkOutput(expected, record.bytes, record.sha256);
  }
  for (const [size, input] of [['32x32', '32x32.png'], ['128x128', '128x128.png'], ['256x256@2', '128x128@2x.png']]) {
    const record = add('/usr/share/icons/hicolor/' + size + '/apps/git-khronos.png');
    if (record.sha256 !== sha256(boundedFile(join(iconDirectory, input), MiB))) {
      throw new Error('Debian icon differs from generated input: ' + input);
    }
  }
  if (files.size) throw new Error('Unreviewed Debian payload files');
  return { ...inventory, components: [...inventory.components, ...additions] };
}

async function checkArchive(path, record) {
  if (!lstatSync(path).isFile()) throw new Error('Expected a regular Debian archive');
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  const digest = hash.digest('hex');
  checkOutput(record, bytes, digest);
  return digest;
}

// Count linker inputs, not authorship: ThinLTO can inline across these
// boundaries. Bytes outside the recorded inputs need separate review.
function textCoverage({ section, ranges, toolchain, startup }, executableSize) {
  const { start: base, size: total } = section ?? {};
  if (!Number.isSafeInteger(base) || base < 0 || !Number.isSafeInteger(total)
      || total <= 0 || total > executableSize || !Number.isSafeInteger(base + total)) {
    throw new Error('Invalid link text section');
  }
  const bytes = { total, registry: 0, workspace: 0, toolchain: 0, startup: 0, unattributed: 0, gaps: 0 };
  const libraries = new Set(toolchain.flatMap(record => record.lines));
  const entries = new Set(startup.flatMap(record => record.lines));
  let end = base;
  let previousLine = 0;
  for (const { line, start, size, packageId } of ranges) {
    if (!Number.isSafeInteger(line) || line <= previousLine || !Number.isSafeInteger(start)
        || start < end || !Number.isSafeInteger(size) || size <= 0 || start + size > base + total) {
      throw new Error('Invalid link text range');
    }
    bytes.gaps += start - end;
    end = start + size;
    previousLine = line;
    if (packageId !== null) bytes[packageId.startsWith('path+file:') ? 'workspace' : 'registry'] += size;
    else if (libraries.has(line)) bytes.toolchain += size;
    else if (entries.has(line)) bytes.startup += size;
    else bytes.unattributed += size;
  }
  bytes.gaps += base + total - end;
  return bytes;
}

// Syft records path dependencies without a registry PURL. Require the
// root Cargo.lock entry, not a same-named npm package or a nested lock.
function workspaceInputs(report, source) {
  const local = new Map();
  for (const { type, purl, properties, name, version, externalReferences } of source.components) {
    if (type !== 'library' || purl != null || typeof name !== 'string' || typeof version !== 'string') continue;
    if (!fromRootLock(properties, true)) continue;
    const id = name + '@' + version;
    local.set(id, local.get(id) !== false && matchesCargoOrigin(externalReferences, true));
  }
  const inputs = new Set();
  for (const { packageId } of report.archives) {
    if (!packageId.startsWith('path+file:')) continue;
    const id = /^path\+file:\/\/\/[^#]+#([\w-]+@[\w.+-]+)$/.exec(packageId)?.[1];
    if (!id || !local.get(id)) throw new Error('Workspace archive missing or inconsistent in root Cargo inventory: ' + (id ?? 'invalid identity'));
    inputs.add(packageId);
  }
  return inputs;
}

// Only the first group belongs in the artifact inventory. The other
// groups let reviewers locate specific inputs without publishing build
// paths or treating a missing linker range as proof of absence.
export function registryOriginGroups(catalog, inputs, positive) {
  for (const id of positive) {
    if (!inputs.has(id)) throw new Error('Cargo archive list lacks a linked registry input');
  }
  const withoutRange = [];
  const withoutArchive = [];
  for (const id of inputs) {
    if (!catalog.has(id)) throw new Error('Registry archive missing from the Debian notice catalog');
    if (!positive.has(id)) withoutRange.push(id);
  }
  for (const id of catalog) {
    if (!inputs.has(id)) withoutArchive.push(id);
  }
  return {
    registryInputs: inputs.size,
    positiveRegistryOrigins: [...positive].sort(),
    registryInputsWithoutRange: withoutRange.sort(),
    registryNoticesWithoutArchive: withoutArchive.sort(),
  };
}

// The private report is generated inside the trusted build, not accepted
// from a downloaded candidate. Emit only hashes, counts and registry names.
function debianLinkedBytes(executable, bundled) {
  const marker = Buffer.from('__TAURI_BUNDLE_TYPE_VAR_DEB');
  const offset = bundled.indexOf(marker);
  if (offset < 0 || bundled.indexOf(marker, offset + 1) !== -1) {
    throw new Error('Expected one Debian bundle marker');
  }
  // Reverse only the one bundle-kind change made by Tauri. Compare the
  // entire result with both the fresh link and the package build receipt.
  Buffer.from('__TAURI_BUNDLE_TYPE_VAR_UNK').copy(bundled, offset);
  const executableSha256 = sha256(bundled);
  checkOutput(executable, bundled.length, executableSha256);
  return bundled;
}

function reconcileLink(report, linked, bundled, rust, toolchainPins, source) {
  const installedSha256 = sha256(bundled);
  const executableSha256 = sha256(linked);
  if (report.executableSha256 !== executableSha256
      || ![report.mapSha256, report.messagesSha256].every(hash => /^[a-f0-9]{64}$/.test(hash))) {
    throw new Error('Link evidence does not match the packaged executable');
  }
  const catalog = new Set(rust.packages.map(row => row.name + '@' + row.version));
  const prefix = cratesIo + '#';
  const registry = new Set();
  const workspace = workspaceInputs(report, source);
  const remaining = new Map();
  const startupNames = new Set(['Scrt1.o', 'crtbeginS.o']);
  for (const { line, object, packageId } of report.ranges) {
    if (startupNames.has(object) && packageId !== null) throw new Error('Conflicting Debian startup range');
    if (packageId === null) {
      if (!Number.isSafeInteger(line) || line < 1 || remaining.has(line)) throw new Error('Invalid link range');
      remaining.set(line, object);
      continue;
    }
    if (packageId.startsWith('path+file:')) {
      if (!workspace.has(packageId)) throw new Error('Workspace range lacks a matching archive');
      continue;
    }
    const id = packageId.slice(prefix.length);
    if (!packageId.startsWith(prefix) || !catalog.has(id)) {
      throw new Error('Linked registry crate missing from the Debian notice catalog');
    }
    registry.add(id);
  }
  if (!registry.size) throw new Error('No positive registry text attribution');
  // ThinLTO can import functions without retaining a separate text range.
  const registryInputs = new Set();
  for (const { packageId } of report.archives) {
    if (workspace.has(packageId)) continue;
    if (!packageId.startsWith(prefix)) throw new Error('Unexpected registry archive source');
    registryInputs.add(packageId.slice(prefix.length));
  }
  const toolchainOrigins = [];
  if (!report.toolchain?.length) throw new Error('Missing Rust toolchain link evidence');
  for (const { name, sha256, lines } of report.toolchain) {
    if (!Object.hasOwn(toolchainPins, name) || toolchainPins[name] !== sha256 || !lines.length) {
      throw new Error('Unreviewed Rust toolchain link origin');
    }
    for (const line of lines) {
      if (!Number.isSafeInteger(line) || startupNames.has(remaining.get(line)) || !remaining.delete(line)) {
        throw new Error('Conflicting link range');
      }
    }
    toolchainOrigins.push({ name, sha256, textRanges: lines.length });
  }
  const startupOrigins = [];
  const expected = new Set(startupNames);
  for (const { name, binary, version, source, sourceVersion, sha256, lines } of report.startup ?? []) {
    const major = typeof source === 'string' && /^gcc-([0-9]+)$/.exec(source)?.[1];
    const matches = name === 'Scrt1.o'
      ? binary === 'libc6-dev' && source === 'glibc'
      : major && binary === 'libgcc-' + major + '-dev';
    if (!matches || !expected.delete(name)
        || ![version, sourceVersion].every(v => typeof v === 'string' && /^[0-9][a-zA-Z0-9.+:~-]*$/.test(v))
        || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256) || !Array.isArray(lines) || !lines.length) {
      throw new Error('Unexpected Debian startup origin');
    }
    for (const line of lines) {
      if (remaining.get(line) !== name) {
        throw new Error('Conflicting Debian startup range');
      }
      remaining.delete(line);
    }
    startupOrigins.push({ name, binary, version, source, sourceVersion, sha256, textRanges: lines.length });
  }
  if (expected.size || [...remaining.values()].some(name => startupNames.has(name))) {
    throw new Error('Incomplete Debian startup origins');
  }
  return { installedSha256, executableSha256, mapSha256: report.mapSha256,
    messagesSha256: report.messagesSha256, textRanges: report.ranges.length,
    textBytes: textCoverage(report, linked.length),
    workspaceArchives: workspace.size, toolchainOrigins, startupOrigins,
    unattributedRanges: remaining.size, ...registryOriginGroups(catalog, registryInputs, registry) };
}

// Use fresh locked metadata for local paths. Never follow paths supplied
// by the package, an inventory, or the private link report.
function registrySources(rust, pin) {
  const cwd = resolve(import.meta.dirname, '..');
  const metadata = JSON.parse(execFileSync('cargo', [
    'metadata', '--offline', '--locked', '--format-version', '1', '--filter-platform', rust.target,
  ], { cwd, encoding: 'utf8', maxBuffer: 16 * MiB }));
  const manifests = new Map(metadata.packages.filter(pkg => pkg.source === cratesIo)
    .map(pkg => [pkg.name + '@' + pkg.version, pkg.manifest_path]));
  const packages = rust.packages.map(({ name, version }) => {
    const manifest = manifests.get(name + '@' + version);
    if (!manifest) throw new Error('Missing locked registry source for ' + name + '@' + version);
    return [name, version, manifest];
  });
  return JSON.parse(execFileSync('python3', ['-I', 'tools/check-registry-sources.py'], {
    cwd, input: JSON.stringify({ packages, pin }), encoding: 'utf8', timeout: 120000,
  }));
}

// ThinLTO may leave no separate text range for the project adapter. Require
// its compiler input anyway. Only read fixed paths under the builder root.
export function verifyAdapterInput(records, root, adapter = releasePins.adapter) {
  const directory = join(root, 'crates/git-hex');
  const id = 'path+' + pathToFileURL(directory).href + '#' + adapter.name + '@' + adapter.version;
  const matches = records.filter(row => row.reason === 'compiler-artifact'
    && (row.package_id === id || row.target.name === 'faster_hex'));
  const [record] = matches;
  if (matches.length !== 1 || record.package_id !== id || record.target.name !== 'faster_hex'
      || !isDeepStrictEqual(record.target.kind, ['lib']) || !isDeepStrictEqual(record.features, ['std'])
      || record.manifest_path !== join(directory, 'Cargo.toml') || record.target.src_path !== join(directory, 'lib.rs')
      || record.filenames.filter(file => file.endsWith('.rlib')).length !== 1) {
    throw new Error('Missing or inconsistent Git hex adapter compiler input');
  }
  for (const name of ['Cargo.toml', 'lib.rs']) {
    const expected = adapter.files.find(row => row.file === 'crates/git-hex/' + name);
    if (sha256(boundedFile(join(directory, name), MiB)) !== expected?.sha256) {
      throw new Error('Git hex adapter differs from reviewed source: ' + name);
    }
  }
}

// The private report, compiler messages and LLD map are siblings from the
// same build. Reconcile them before emitting a path-free coverage summary.
// Do not dereference paths recorded by Cargo: the build may have pruned them.
function verifyLinkInputs(report, directory, platform, bundled, adapter) {
  const cargo = boundedFile(join(directory, 'artifacts.jsonl'), 64 * MiB);
  const map = boundedFile(join(directory, 'final.map'), 256 * MiB);
  if (sha256(cargo) !== report.messagesSha256 || sha256(map) !== report.mapSha256) {
    throw new Error('Private link input digest mismatch');
  }
  const records = utf8.decode(cargo).trimEnd().split('\n').map(line => JSON.parse(line));
  verifyAdapterInput(records, platform.repositoryRoot ?? resolve(import.meta.dirname, '..'), adapter);
  const inputs = records.filter(record => record.reason === 'compiler-artifact'
      && record.target.kind.some(kind => kind === 'lib' || kind === 'rlib'))
    .flatMap(record => record.filenames.filter(file => file.endsWith('.rlib'))
      .map(file => [record.package_id, file]));
  if (inputs.length !== report.archives.length || inputs.some(([id, path], i) =>
    report.archives[i].packageId !== id || report.archives[i].file !== path)) {
    throw new Error('Cargo archive list disagrees with compiler messages');
  }
  const ranges = linkRanges(utf8.decode(map), report.archives, report.section, 'git_khronos', bundled);
  const fields = ['line', 'start', 'size', 'object', 'startupPath', 'packageId'];
  if (ranges.length !== report.ranges.length || ranges.some((range, i) =>
    fields.some(key => range[key] !== report.ranges[i][key]))) {
    throw new Error('Cargo member or range disagrees with linker map');
  }
  // A pinned archive digest alone doesn't bind that archive to any map
  // lines. Repeat attribution on the builder, using the replayed ranges.
  const libraries = platform.compilerLibraries(resolve(import.meta.dirname, '..'));
  if (!isDeepStrictEqual(toolchainOrigins(ranges, 'git_khronos', libraries), report.toolchain)) {
    throw new Error('Rust toolchain attribution disagrees with builder archives');
  }
  if (!isDeepStrictEqual(platform.debianStartupOrigins(ranges), report.startup)) {
    throw new Error('Debian startup attribution disagrees with builder packages');
  }
  return records;
}

// Supplement the object-level accounting; never promote line-table hits
// to ownership of a whole range or remove a crate with no reported lines.
export function launcherLines(result, reportHash, link, records, root, commit) {
  const { bytes, rangesWithoutLines, files, reportSha256 } = result;
  const { single, inline, unknown } = bytes ?? {};
  if (reportSha256 !== reportHash || !Array.isArray(files) || !files.length
      || new Set(files).size !== files.length
      || ![single, inline, unknown, rangesWithoutLines].every(n => Number.isSafeInteger(n) && n >= 0)
      || single + inline + unknown !== link.textBytes.unattributed || !(single + inline)
      || rangesWithoutLines >= link.unattributedRanges || rangesWithoutLines > unknown) {
    throw new Error('Inconsistent launcher line evidence');
  }
  // Keep the physical compilation units separate from package ownership.
  // Never copy raw map rows, paths or additional builder fields into the report.
  if (!Array.isArray(result.inputs) || !result.inputs.length
      || result.inputs.length > link.unattributedRanges) throw new Error('Missing launcher inputs');
  const objects = result.inputs.map(({ inputSha256, ranges, size, rangesWithoutLines, bytesInRangesWithoutLines }) => {
    if (typeof inputSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(inputSha256)
        || ![ranges, size, rangesWithoutLines, bytesInRangesWithoutLines].every(n => Number.isSafeInteger(n) && n >= 0)
        || !ranges || ranges > size || rangesWithoutLines > ranges
        || bytesInRangesWithoutLines < rangesWithoutLines
        || (rangesWithoutLines === 0) !== (bytesInRangesWithoutLines === 0)
        || (rangesWithoutLines === ranges) !== (bytesInRangesWithoutLines === size)
        || ranges - rangesWithoutLines > size - bytesInRangesWithoutLines) {
      throw new Error('Invalid launcher input');
    }
    return { inputSha256, ranges, size, rangesWithoutLines, bytesInRangesWithoutLines };
  });
  const sum = key => objects.reduce((total, obj) => total + obj[key], 0);
  if (new Set(objects.map(obj => obj.inputSha256)).size !== objects.length
      || sum('ranges') !== link.unattributedRanges || sum('size') !== link.textBytes.unattributed
      || sum('rangesWithoutLines') !== rangesWithoutLines || sum('bytesInRangesWithoutLines') > unknown) {
    throw new Error('Inconsistent launcher input coverage');
  }
  const inputs = new Set([...link.positiveRegistryOrigins, ...link.registryInputsWithoutRange]);
  const roots = new Map();
  for (const { reason, package_id: id, manifest_path: manifest } of records) {
    if (reason !== 'compiler-artifact' || !id.startsWith(cratesIo + '#') || !manifest) continue;
    const identity = id.slice(cratesIo.length + 1);
    if (inputs.has(identity)) roots.set(dirname(manifest), identity);
  }
  const registry = new Set();
  let standardLibrary = 0, compilerHashbrown = 0, workspace = 0;
  for (const path of files) {
    if (typeof path !== 'string' || !path.startsWith('/') || !path.endsWith('.rs')) {
      throw new Error('Invalid launcher source path');
    }
    const file = resolve(path);
    if (file === join(root, 'apps/desktop/src-tauri/src/main.rs')) workspace++;
    else if (file.startsWith('/rustc/' + commit + '/library/')) standardLibrary++;
    // Rust 1.100.1 library/Cargo.lock also pins hashbrown 0.17.1. Do not
    // confuse its remapped paths with this project's Cargo registry.
    else if (file.startsWith('/cargo/registry/25cdd57fae9f0462/hashbrown-0.17.1/src/')) compilerHashbrown++;
    else {
      const matches = [...roots].filter(([directory]) => file.startsWith(directory + '/'));
      if (matches.length !== 1) throw new Error('Unreviewed launcher line origin');
      registry.add(matches[0][1]);
    }
  }
  return { bytes: { single, inline, unknown }, rangesWithoutLines, objects, files: files.length,
    standardLibrary, compilerHashbrown, workspace, registry: [...registry].sort() };
}

// Reproduce only the observed packaging changes for our current Angular
// entry point. Keep inline scripts, style contents and asset URLs byte-exact.
function packagedIndex(bytes) {
  const html = utf8.decode(bytes);
  const start = '<!doctype html>\n<html lang="en" data-beasties-container>\n  <head>';
  const end = '</body>\n</html>\n';
  if (!Buffer.from(html).equals(bytes) || !html.startsWith(start) || !html.endsWith(end)
      || html.split('<style>').length !== 2) {
    throw new Error('Unreviewed renderer entry point format');
  }
  const middle = html.slice(start.length, -end.length).replace('<style>', '<style nonce="__TAURI_STYLE_NONCE__">');
  return Buffer.from('<!DOCTYPE html><html lang="en" data-beasties-container=""><head>' + middle + '\n\n</body></html>');
}

// Angular also reports component styles that aren't standalone browser files.
export function verifyEmbeddedRenderer(directory, statsSha256, ranges, bundled) {
  const stats = boundedFile(join(directory, 'browser-stats.json'), 2 * MiB);
  if (sha256(stats) !== statsSha256) throw new Error('Renderer metadata changed during verification');
  const { outputs } = JSON.parse(utf8.decode(stats));
  const browser = join(directory, 'browser');
  const names = readdirSync(browser).filter(name => name !== 'assets').sort();
  if (!names.includes('index.html') || names.some(name => name !== 'index.html' && !/\.(js|css)$/.test(name))
      || !lstatSync(join(browser, 'assets')).isDirectory()
      || !isDeepStrictEqual(readdirSync(join(browser, 'assets')), ['icon.svg'])) {
    throw new Error('Unreviewed renderer browser inventory');
  }
  names.push('assets/icon.svg');
  if (!names.some(name => name.endsWith('.js')) || names.length !== ranges?.length
      || Object.keys(outputs).some(name => name.endsWith('.js') && !names.includes(name))) {
    throw new Error('Incomplete embedded renderer inventory');
  }
  const expected = names.map(name => {
    const bytes = boundedFile(join(browser, name), 2 * MiB);
    if (name === 'index.html') return '.html:' + sha256(packagedIndex(bytes));
    if (name === 'assets/icon.svg') return '.svg:' + sha256(bytes);
    if (outputs[name]?.bytes !== bytes.length) throw new Error('Unconfirmed renderer output');
    return extname(name) + ':' + sha256(bytes);
  });
  let end = 0;
  const actual = ranges.map(({ extension, offset, size, sha256: digest }) => {
    if (!Number.isSafeInteger(offset) || offset < end || !Number.isSafeInteger(size)
        || size < 1 || offset + size > bundled.length) throw new Error('Invalid embedded renderer range');
    end = offset + size;
    const blob = bundled.subarray(offset, end);
    if (sha256(blob) !== digest) throw new Error('Packaged renderer chunk differs from link input');
    return extension + ':' + sha256(brotliDecompressSync(blob, { maxOutputLength: 2 * MiB }));
  });
  if (!isDeepStrictEqual(actual.sort(), [...expected].sort())) {
    throw new Error('Packaged renderer differs from browser output');
  }
  const records = names.map((name, i) => [name, expected[i]]);
  return { chunks: names.length, sha256: sha256(JSON.stringify(records)) };
}

// Each caller must first reproduce the exact packaging transformation.
// Replay linker addresses against the original ELF, but verify renderer
// bytes against the installed one. The two need not have the same size.
export function verifyLinuxLink({ linkPath, linked, bundled, rust, source }, pins = releasePins,
  platform = { compilerLibraries, debianStartupOrigins, registrySources, verifyFrontendSources, verifyEmbeddedRenderer }) {
  const reportBytes = boundedFile(linkPath, 64 * MiB);
  const report = JSON.parse(utf8.decode(reportBytes));
  const coverage = { link: reconcileLink(report, linked, bundled, rust, pins.toolchain.linuxX64Archives, source) };
  const records = verifyLinkInputs(report, dirname(linkPath), platform, linked, pins.adapter);
  const lines = JSON.parse(utf8.decode(boundedFile(join(dirname(linkPath), 'launcher-lines.json'), MiB)));
  coverage.link.launcherLines = launcherLines(lines, sha256(reportBytes), coverage.link, records,
    platform.repositoryRoot ?? resolve(import.meta.dirname, '..'), pins.toolchain.commit);
  coverage.link.textSha256 = report.section.sha256;
  coverage.registrySources = platform.registrySources(rust, pins.registrySourcesSha256);
  const root = resolve(import.meta.dirname, '..');
  const directory = join(root, 'dist/apps/desktop');
  const inputs = platform.verifyFrontendSources(directory, root, pins.frontend);
  coverage.frontendSources = inputs;
  coverage.embeddedRenderer = platform.verifyEmbeddedRenderer(directory, inputs.statsSha256, report.renderer, bundled);
  return coverage;
}

export async function checkDebianNoticeInventory(archive, receiptPath, sourcePath, pins = releasePins, linkPath,
  platform = { compilerLibraries, debianStartupOrigins, registrySources, verifyFrontendSources, verifyEmbeddedRenderer },
  artifactPath) {
  const receipt = JSON.parse(utf8.decode(boundedFile(receiptPath, MiB)));
  const sourceBytes = boundedFile(sourcePath, 64 * MiB);
  const source = JSON.parse(utf8.decode(sourceBytes));
  const version = /^Git-Khronos_(\d+\.\d+\.\d+)_amd64\.deb$/.exec(basename(archive))?.[1];
  if (!version || receipt?.version !== 1) throw new Error('Invalid release filename or build receipt');
  const archiveSha256 = await checkArchive(archive, receipt.outputs?.package);
  function member(path, maxBuffer) {
    // Read only fixed members. Never install, run, or unpack a package tree.
    return execFileSync('bash', ['-o', 'pipefail', '-c',
      'dpkg-deb --fsys-tarfile "$1" | tar -xOf - -- "$2"', 'notice-check', resolve(archive),
      path], { maxBuffer, timeout: 60000 });
  }
  function payload(filename, output, maxOutputLength) {
    const bytes = member('./usr/share/doc/git-khronos/' + filename, 16 * MiB);
    checkOutput(output, bytes.length, sha256(bytes));
    return utf8.decode(gunzipSync(bytes, { maxOutputLength }));
  }
  // The generated dependency catalogs do not contain the project's own
  // terms or all attributions for embedded components.
  const projectDocs = {};
  for (const [file, input] of [['copyright', '../packaging/debian/copyright'],
                               ['THIRD_PARTY_NOTICES.md', '../THIRD_PARTY_NOTICES.md']]) {
    const expected = boundedFile(new URL(input, import.meta.url), MiB);
    projectDocs[file] = member('./usr/share/doc/git-khronos/' + file, MiB);
    if (!projectDocs[file].equals(expected)) {
      throw new Error('Packaged project notice differs from the checkout: ' + file);
    }
  }
  const rust = JSON.parse(payload('rust-dependency-notices.json.gz', receipt.outputs.rustNotices, 64 * MiB));
  const frontend = payload('frontend-dependency-notices.txt.gz', receipt.outputs.frontendNotices, 2 * MiB);
  const coverage = reconcileNotices(source, version, rust, frontend, pins);
  if (linkPath !== undefined) {
    const bundled = member('./usr/bin/git-khronos', 128 * MiB);
    const linked = debianLinkedBytes(receipt.outputs.executable, Buffer.from(bundled));
    Object.assign(coverage, verifyLinuxLink({ linkPath, linked, bundled, rust, source }, pins, platform));
    checkOutput(receipt.outputs.frontendStats, coverage.frontendSources.statsBytes, coverage.frontendSources.statsSha256);
  }
  const result = { archiveSha256, sourceInventorySha256: sha256(sourceBytes), ...coverage };
  if (artifactPath !== undefined) {
    if (!result.link || resolve(artifactPath) !== resolve(archive).replace(/\.deb$/, '.cdx.json')) {
      throw new Error('Expected private link evidence and the matching Debian artifact inventory path');
    }
    const inventory = JSON.parse(utf8.decode(boundedFile(artifactPath, 64 * MiB)));
    if ([inventory.metadata?.component, ...inventory.components].some(c => c?.['bom-ref']?.startsWith('payload:'))) {
      throw new Error('Overlapping Debian artifact payload references');
    }
    const enriched = withDebianBuildEvidence(inventory, basename(archive), result, receipt.outputs,
      frontendIdentities(frontend, pins.frontend), pins.startup, projectDocs);
    const payload = reconcileDebianPayload(archive, receipt.outputs, enriched, platform.iconDirectory);
    await checkArchive(archive, receipt.outputs.package);
    const bytes = Buffer.from(JSON.stringify(payload, null, 2) + '\n');
    writeFileSync(artifactPath, bytes);
    result.artifactInventorySha256 = sha256(bytes);
  } else {
    await checkArchive(archive, receipt.outputs.package);
  }
  return result;
}

if (isCliEntry(import.meta)) {
  if (![5, 6, 7].includes(process.argv.length)) {
    throw new Error('Expected ARCHIVE.deb BUILD-RECEIPT.json SOURCE.cdx.json [PRIVATE-LINK.json [ARTIFACT.cdx.json]]');
  }
  console.log(JSON.stringify(await checkDebianNoticeInventory(...process.argv.slice(2, 5), releasePins,
    process.argv[5], undefined, process.argv[6])));
}
