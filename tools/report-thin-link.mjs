// Private build diagnostic, not a complete SBOM. Run on trusted local Cargo
// outputs before cache pruning. Never infer absence of code from a missing row.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isCliEntry } from './cli-entry.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const utf8 = new TextDecoder('utf-8', { fatal: true });
function read(file) {
  const stat = lstatSync(file);
  if (!stat.isFile() || !stat.size) throw new Error('Missing regular evidence file: ' + file);
  return readFileSync(file);
}

function checkIdentity(record, workspace) {
  const root = dirname(record.manifest_path);
  const registry = /^registry\+https:\/\/github\.com\/rust-lang\/crates\.io-index#([\w-]+)@([\w.+-]+)$/.exec(record.package_id);
  const matches = registry
    ? basename(root) === registry[1] + '-' + registry[2]
    : (root === workspace || root.startsWith(workspace + '/'))
      && record.package_id.startsWith('path+' + pathToFileURL(root).href + '#');
  if (!matches || basename(record.manifest_path) !== 'Cargo.toml'
      || !resolve(record.target.src_path).startsWith(root + '/')) {
    throw new Error('Cargo identity disagrees with source manifest');
  }
}

function launcherMember(object, launcher) {
  return object.startsWith(launcher + '.') && object.endsWith('.rcgu.o.rcgu.o')
    ? object.slice(launcher.length + 1, -'.rcgu.o'.length) : null;
}

function rustMembers(file) {
  return execFileSync('ar', ['t', file], { encoding: 'utf8' }).split('\n')
    .filter(name => name.endsWith('.rcgu.o'));
}

function archiveEvidence(record, workspace, release) {
  const files = record.filenames.filter(file => file.endsWith('.rlib'));
  if (!files.length) return;
  checkIdentity(record, workspace);
  const [file] = files;
  const stem = basename(file, '.rlib').slice(3);
  const target = record.target;
  if (files.length !== 1 || !file.startsWith(release + '/build/') || resolve(file) !== file
      || !basename(file).startsWith('lib' + target.name + '-')
      || !/^[0-9a-f]{16}$/.test(stem.slice(target.name.length + 1))) {
    throw new Error('Unexpected release archive: ' + file);
  }
  const dep = read(join(dirname(file), stem + '.d'));
  const sources = [target.src_path, relative(workspace, target.src_path)];
  const lines = utf8.decode(dep).split('\n');
  if (!lines.some(line => sources.some(src =>
    (line + ' ').startsWith(file + ': ' + src.replaceAll(' ', '\\ ') + ' ')))) {
    throw new Error('Unconfirmed archive source: ' + file);
  }
  const members = rustMembers(file);
  if (members.some(name => !name.startsWith(stem + '.'))) throw new Error('Archive member identity mismatch');
  return { packageId: record.package_id, file, archiveSha256: sha(read(file)), depSha256: sha(dep), members };
}

export function linkRanges(map, archives, section, launcher, executable) {
  const { offset, size: length } = section;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length)
      || length <= 0 || offset + length > executable.length
      || sha(executable.subarray(offset, offset + length)) !== section.sha256) {
    throw new Error('ELF text section does not match executable');
  }
  const owners = new Map();
  for (const archive of archives) {
    for (const member of archive.members) {
      if (owners.has(member)) throw new Error('Ambiguous archive member: ' + member);
      owners.set(member, archive);
    }
  }
  const lines = map.trimEnd().split('\n');
  if (lines[0].trim().split(/\s+/).join(' ') !== 'VMA LMA Size Align Out In Symbol') {
    throw new Error('Expected LLD map header');
  }
  const ranges = [];
  let found = false;
  let end = section.start;
  for (let i = 1; i < lines.length; i++) {
    const row = /^\s*([a-f0-9]+)\s+[a-f0-9]+\s+([a-f0-9]+)\s+(\d+)\s+(.+)$/.exec(lines[i]);
    if (!row) throw new Error('Invalid LLD row ' + (i + 1));
    const start = Number.parseInt(row[1], 16);
    const size = Number.parseInt(row[2], 16);
    const input = row[4];
    if (input === '.text') {
      if (found || start !== section.start || size !== section.size) {
        throw new Error('Map disagrees with ELF .text');
      }
      found = true;
    }
    const match = /^(.+):\(\.text(?:\.[^)]*)?\)$/.exec(input);
    if (!match || !size) continue;
    if (!found || start < end || start + size > section.start + section.size) {
      throw new Error('Invalid text range at line ' + (i + 1));
    }
    // The pinned amd64 LLD leaves 0xcc bytes up to the next input's
    // alignment. A missing input must not silently become an arbitrary gap.
    const alignment = Number(row[3]);
    if (!Number.isSafeInteger(alignment) || alignment < 1 || !Number.isInteger(Math.log2(alignment))
        || start !== Math.ceil(end / alignment) * alignment) {
      throw new Error('Unexpected text input alignment at line ' + (i + 1));
    }
    for (let address = end; address < start; address++) {
      if (executable[offset + (address - section.start)] !== 0xcc) {
        throw new Error('Unexplained text gap at line ' + (i + 1));
      }
    }
    end = start + size;
    const object = basename(match[1]);
    const member = launcherMember(object, launcher);
    const owner = owners.get(member);
    const startupPath = ['Scrt1.o', 'crtbeginS.o'].includes(object) && match[1].startsWith('/')
      ? resolve(match[1]) : undefined;
    ranges.push({ line: i + 1, start, size, object, startupPath, packageId: owner?.packageId ?? null });
  }
  if (!ranges.some(range => range.packageId)) throw new Error('No positive Cargo text attribution');
  if (end !== section.start + length) throw new Error('Unexplained trailing text bytes');
  return ranges;
}

// Standard-library rlibs are not Cargo dependencies. Match full member
// identities, not crate names (e.g. memchr can occur in both inventories).
export function toolchainOrigins(ranges, launcher, libraries) {
  const members = new Map();
  for (const library of libraries) {
    for (const member of library.members) {
      if (members.has(member)) throw new Error('Ambiguous Rust toolchain member');
      members.set(member, library);
    }
  }
  const origins = new Map();
  for (const { line, object, packageId } of ranges) {
    const direct = /^(lib[\w-]+\.rlib)\((.+\.rcgu\.o)\)$/.exec(object);
    const member = direct ? direct[2] : launcherMember(object, launcher);
    const library = members.get(member);
    if (!library) continue;
    if (packageId !== null || (direct && direct[1] !== library.name)) {
      throw new Error('Conflicting Rust archive identity');
    }
    const { name, file } = library;
    if (!origins.has(name)) origins.set(name, { name, sha256: sha(read(file)), lines: [] });
    origins.get(name).lines.push(line);
  }
  if (!origins.size) throw new Error('No positive Rust toolchain attribution');
  return [...origins.values()];
}

// The Jammy linker also takes startup objects directly from distribution
// packages. Keep their source identities distinct from Cargo and rustc.
export function debianStartupOrigins(ranges) {
  const query = (...args) => execFileSync('dpkg-query', args, { encoding: 'utf8' }).trimEnd();
  return ['Scrt1.o', 'crtbeginS.o'].map(name => {
    const rows = ranges.filter(row => row.object === name);
    const file = rows[0]?.startupPath;
    if (!file || !/^\/usr\/lib\/[a-zA-Z0-9_./+-]+$/.test(file) || basename(file) !== name
        || rows.some(row => row.startupPath !== file || row.packageId !== null)) {
      throw new Error('Missing or ambiguous Debian startup object: ' + name);
    }
    const owner = query('-S', file);
    const id = owner.split(': ')[0];
    if (!/^[a-z0-9.+-]+(?::amd64)?$/.test(id) || owner !== id + ': ' + file) {
      throw new Error('Ambiguous Debian startup package: ' + name);
    }
    const fields = query('-W', '-f=${db:Status-Status}\t${Package}\t${Architecture}\t${Version}\t${source:Package}\t${source:Version}', id);
    const [status, binary, architecture, version, source, sourceVersion] = fields.split('\t');
    const bytes = read(file);
    // Compare with dpkg's local drift check, not as a publisher trust pin.
    const expected = createHash('md5').update(bytes).digest('hex') + '  ' + file.slice(1);
    if (status !== 'installed' || architecture !== 'amd64'
        || !query('--control-show', id, 'md5sums').split('\n').includes(expected)) {
      throw new Error('Debian startup object disagrees with installed package: ' + name);
    }
    return { name, binary, version, source, sourceVersion, sha256: sha(bytes), lines: rows.map(row => row.line) };
  });
}

export function compilerLibraries(workspace) {
  const dir = execFileSync(process.env.RUSTC || 'rustc', ['--print', 'target-libdir'],
    { cwd: workspace, encoding: 'utf8' }).trim();
  if (resolve(dir) !== dir) throw new Error('Invalid Rust target library path');
  return readdirSync(dir).filter(name => name.endsWith('.rlib')).map(name => {
    const file = join(dir, name);
    return { name, file, members: rustMembers(file) };
  });
}

// Capture positions before the isolated builder can prune Cargo's build
// directory. The notice replay reads the bytes from the Debian payload.
export function rendererRanges(records, packageId, release, binary) {
  const outputs = records.filter(record => record.reason === 'build-script-executed'
    && record.package_id === packageId);
  const out = outputs[0]?.out_dir;
  if (outputs.length !== 1 || typeof out !== 'string' || resolve(out) !== out
      || dirname(dirname(out)) !== join(release, 'build/git-khronos-desktop')
      || !/^[a-f0-9]{16}$/.test(basename(dirname(out))) || basename(out) !== 'out') {
    throw new Error('Expected one desktop build script output');
  }
  const assets = join(out, 'tauri-codegen-assets');
  const ranges = [];
  for (const name of readdirSync(assets).sort()) {
    const extension = extname(name);
    if (!['.js', '.css', '.html', '.svg'].includes(extension)) {
      throw new Error('Unreviewed embedded renderer asset type: ' + extension);
    }
    const bytes = read(join(assets, name));
    const offset = binary.indexOf(bytes);
    if (offset < 0) throw new Error('Generated renderer chunk missing from fresh executable');
    ranges.push({ extension, offset, size: bytes.length, sha256: sha(bytes) });
  }
  if (!ranges.length) throw new Error('No embedded renderer chunks');
  return ranges.sort((a, b) => a.offset - b.offset);
}

export function elfTextSection(executable, binary) {
  const elf = execFileSync('readelf', ['-SW', executable], {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, timeout: 30000,
  });
  const sections = [...elf.matchAll(/\]\s+\.text\s+PROGBITS\s+([\da-f]+)\s+([\da-f]+)\s+([\da-f]+)\s+\w+\s+AX\s/gi)];
  if (sections.length !== 1) throw new Error('Expected one executable ELF text section');
  const [start, offset, size] = sections[0].slice(1).map(value => Number.parseInt(value, 16));
  if (!Number.isSafeInteger(start + size) || !size || offset + size > binary.length) {
    throw new Error('Invalid ELF text section bounds');
  }
  return { start, offset, size, sha256: sha(binary.subarray(offset, offset + size)) };
}

export function reportThinLink(workspace, executable, messages, mapPath) {
  const cargo = read(messages);
  const records = utf8.decode(cargo).trimEnd().split('\n').map(line => JSON.parse(line));
  const finished = records.filter(record => record.reason === 'build-finished');
  const artifacts = records.filter(record => record.reason === 'compiler-artifact');
  const bins = artifacts.filter(record => record.target.kind.includes('bin'));
  if (finished.length !== 1 || finished[0] !== records.at(-1) || finished[0].success !== true
      || bins.length !== 1 || bins[0].fresh !== false || bins[0].executable !== executable
      || bins[0].target.name !== basename(executable) || basename(dirname(executable)) !== 'release') {
    throw new Error('Expected a single successful fresh release link');
  }
  checkIdentity(bins[0], workspace);
  const archives = artifacts.filter(record => record.target.kind.some(kind => ['lib', 'rlib'].includes(kind)))
    .map(record => archiveEvidence(record, workspace, dirname(executable))).filter(Boolean);
  const binary = read(executable);
  const section = elfTextSection(executable, binary);
  const map = read(mapPath);
  const launcher = basename(executable).replaceAll('-', '_');
  const ranges = linkRanges(utf8.decode(map), archives, section, launcher, binary);
  const toolchain = toolchainOrigins(ranges, launcher, compilerLibraries(workspace));
  const renderer = bins[0].target.name === 'git-khronos'
    ? rendererRanges(records, bins[0].package_id, dirname(executable), binary) : undefined;
  return { executableSha256: sha(binary), messagesSha256: sha(cargo), mapSha256: sha(map),
    section, archives, ranges, toolchain, renderer };
}

if (isCliEntry(import.meta)) {
  if (process.argv.length !== 6) throw new Error('Expected WORKSPACE RELEASE_BIN CARGO.jsonl LLD.map');
  const report = reportThinLink(...process.argv.slice(2).map(file => resolve(file)));
  report.startup = debianStartupOrigins(report.ranges);
  console.log(JSON.stringify(report));
}
