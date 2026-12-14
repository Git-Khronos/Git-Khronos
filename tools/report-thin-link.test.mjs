import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { debianStartupOrigins, linkRanges, reportThinLink, toolchainOrigins } from './report-thin-link.mjs';

const archives = ['one', 'two'].map(packageId => ({ packageId, members: ['same-' + packageId + '.rcgu.o'] }));
const map = ` VMA LMA Size Align Out In Symbol
  100 100 8 16 .text
  100 100 4 1 /build/out/app.same-one.rcgu.o.rcgu.o:(.text.first)
  100 100 4 1 first
  104 104 3 1 /build/out/app.same-two.rcgu.o.rcgu.o:(.text.second)
  107 107 0 1 /build/out/app.same-two.rcgu.o.rcgu.o:(.text.empty)
  107 107 1 1 /build/out/app.unknown.rcgu.o.rcgu.o:(.text.unknown)
  108 108 2 1 /build/out/app.same-one.rcgu.o.rcgu.o:(.data)`;
const parse = (input, entries = archives, binary = Buffer.alloc(8)) => linkRanges(input, entries,
  { start: 256, offset: 0, size: binary.length, sha256: createHash('sha256').update(binary).digest('hex') },
  'app', binary);

test('accepts only exact amd64 alignment fill between inputs, with no trailing bytes', () => {
  const aligned = map.replace('104 104 3 1', '104 104 1 1').replace('107 107 1 1', '106 106 2 2');
  const bytes = Buffer.alloc(8);
  bytes[5] = 0xcc;
  assert.equal(parse(aligned, archives, bytes).length, 3);
  assert.throws(() => parse(aligned), /text gap/);
  for (const alignment of [0, 1, 3, 4]) {
    assert.throws(() => parse(aligned.replace('106 106 2 2', '106 106 2 ' + alignment), archives, bytes), /alignment/);
  }
  assert.throws(() => parse(map.replace('107 107 1 1', '107 107 0 1')), /trailing/);
});

test('distinguishes same-name crates by exact member and keeps unattributed text visible', () => {
  assert.deepEqual(parse(map).map(row => [row.line, row.packageId, row.size]),
    [[3, 'one', 4], [5, 'two', 3], [7, null, 1]]);
});

test('preserves the distribution object path and rejects ambiguous or relative startup inputs', () => {
  const name = '/build/out/app.unknown.rcgu.o.rcgu.o';
  const rows = parse(map.replace(name, '/usr/lib/gcc/arch/11/../../../arch/Scrt1.o'));
  assert.equal(rows.at(-1).startupPath, '/usr/lib/arch/Scrt1.o');
  assert.throws(() => debianStartupOrigins([...rows, { ...rows.at(-1), startupPath: '/usr/lib/Scrt1.o' }]),
    /ambiguous Debian/);
  assert.throws(() => debianStartupOrigins(parse(map.replace(name, 'Scrt1.o'))), /ambiguous Debian/);
});

test('rejects ambiguous members, malformed maps, overlapping ranges and different ELF bounds', () => {
  assert.throws(() => parse(map, [...archives, archives[0]]), /Ambiguous/);
  assert.throws(() => parse(map, []), /No positive/);
  assert.throws(() => parse(map.slice(5)), /header/);
  assert.throws(() => parse(map + '\nbroken'), /row/);
  assert.throws(() => parse(map.replace('104 104', '103 103')), /range/);
  assert.throws(() => parse(map.replace('8 16', 'e 16')), /ELF/);
  assert.throws(() => parse(map.replace('107 107 1', '107 107 9')), /range/);
});

test('matches only unique ThinLTO or direct Rust toolchain members', () => {
  const name = 'libstd-abc.rlib';
  const file = fileURLToPath(import.meta.url);
  const member = 'std-abc.std.0123.rcgu.o';
  const library = { name, file, members: [member] };
  const origins = (object, packageId = null, libs = [library]) =>
    toolchainOrigins([{ line: 3, object, packageId }], 'app', libs);
  const lto = 'app.' + member + '.rcgu.o';
  const direct = name + '(' + member + ')';
  assert.deepEqual(origins(lto), origins(direct));
  assert.deepEqual(origins(direct)[0].lines, [3]);
  assert.throws(() => origins(lto, 'workspace'), /Conflicting/);
  assert.throws(() => origins(direct.replace('libstd', 'libother')), /Conflicting/);
  assert.throws(() => origins(lto.replace('0123', 'dead')), /No positive/);
  assert.throws(() => origins(lto, null, [library, library]), /Ambiguous/);
});

test('collects an offline release rlib and refuses stale Cargo evidence', {
  skip: process.platform !== 'linux' || process.arch !== 'x64',
}, t => {
  const root = mkdtempSync(join(tmpdir(), 'gk-thin-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, 'src'));
  copyFileSync(new URL('../rust-toolchain.toml', import.meta.url), join(root, 'rust-toolchain.toml'));
  writeFileSync(join(root, 'Cargo.toml'), `[workspace]
[package]
name = "link-probe"
version = "1.0.0"
edition = "2024"
[lib]
crate-type = ["rlib"]
[profile.release]
lto = "thin"
codegen-units = 1
strip = true
`);
  writeFileSync(join(root, 'src/lib.rs'), '#[inline(never)] pub fn probe(x: u64) -> u64 { x.rotate_left(7) }');
  writeFileSync(join(root, 'src/main.rs'), 'fn main() { println!("{}", link_probe::probe(std::hint::black_box(42))); }');
  const target = join(root, 'target');
  const bin = join(target, 'release/link-probe');
  const evidence = join(root, 'private evidence');
  const messages = join(evidence, 'artifacts.jsonl');
  const link = join(evidence, 'final.map');
  const runner = fileURLToPath(new URL('./cargo-jammy-evidence.sh', import.meta.url));
  const options = { cwd: root, env: { ...process.env, CARGO_TARGET_DIR: target,
    GIT_KHRONOS_LINK_EVIDENCE: evidence }, encoding: 'utf8' };
  const args = ['build', '--offline', '--release', '--bins'];
  execFileSync('cargo', ['generate-lockfile', '--offline'], options);
  execFileSync(runner, args, options);
  assert.notEqual(spawnSync(runner, args, options).status, 0, 'must not reuse an old map');
  const cargo = readFileSync(messages, 'utf8');
  const collect = () => reportThinLink(root, bin, messages, link);
  const report = collect();
  assert.ok(report.toolchain.some(lib => lib.name.startsWith('libstd-') && lib.lines.length));
  assert.ok(report.ranges.some(row => row.packageId === report.archives[0].packageId));
  // Use only inputs from this fresh fixture. No downloaded candidate is
  // ever allowed to supply a linker response file.
  const replay = ['-I', fileURLToPath(new URL('./report-launcher-lines.py', import.meta.url)), evidence];
  const privateReport = join(evidence, 'report.json');
  const startup = [{ lines: report.ranges.filter(r => ['Scrt1.o', 'crtbeginS.o'].includes(r.object)).map(r => r.line) }];
  const run = overrides => {
    writeFileSync(privateReport, JSON.stringify({ ...report, startup, ...overrides }));
    return spawnSync('python3', replay, options);
  };
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const lines = JSON.parse(result.stdout);
  assert.ok(lines.files.some(path => path.endsWith('/src/main.rs')));
  assert.ok(lines.bytes.single + lines.bytes.inline > 0);
  const known = new Set([...startup, ...report.toolchain].flatMap(item => item.lines));
  const pending = report.ranges.filter(r => !r.packageId && !known.has(r.line));
  assert.equal(lines.inputs.reduce((n, obj) => n + obj.ranges, 0), pending.length);
  assert.equal(lines.inputs.reduce((n, obj) => n + obj.size, 0), pending.reduce((n, row) => n + row.size, 0));
  assert.equal(lines.inputs.reduce((n, obj) => n + obj.rangesWithoutLines, 0), lines.rangesWithoutLines);
  for (const obj of lines.inputs) assert.match(obj.inputSha256, /^[a-f0-9]{64}$/);
  assert.equal(lines.reportSha256, createHash('sha256').update(readFileSync(privateReport)).digest('hex'));
  const ranges = report.ranges.map(r => r === pending[0] ? { ...r, size: r.size + 1 } : r);
  assert.match(run({ ranges }).stderr, /Unexpected launcher map input/);
  assert.match(run({ mapSha256: '0'.repeat(64) }).stderr, /Changed Cargo or map/);
  assert.match(run({ executableSha256: '0'.repeat(64) }).stderr, /did not reproduce/);
  assert.match(run({ section: { ...report.section, sha256: '0'.repeat(64) } }).stderr, /changed executable text/);
  writeFileSync(messages, cargo.replaceAll('"fresh":false', '"fresh":true'));
  assert.throws(collect, /fresh/);
  writeFileSync(messages, cargo + cargo);
  assert.throws(collect, /single/);
  writeFileSync(messages, cargo.replace('src/lib.rs', 'src/wrong.rs'));
  assert.throws(collect, /source/);
  writeFileSync(messages, cargo.replace('path+file:', 'path+wrong:'));
  assert.throws(collect, /identity/);
});
