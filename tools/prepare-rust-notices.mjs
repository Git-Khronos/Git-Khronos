import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync, readdirSync, readSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { collectRustNotices } from './collect-rust-notices.mjs';

function toolchainNotice(root, name, maximum) {
  const descriptor = openSync(join(root, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || stat.size < 1 || stat.size > maximum) throw new Error('Invalid toolchain notice size');
    const buffer = Buffer.alloc(stat.size + 1);
    let size = 0;
    while (size < buffer.length) {
      const read = readSync(descriptor, buffer, size, buffer.length - size, null);
      if (!read) break;
      size += read;
    }
    if (size !== stat.size) throw new Error('Toolchain notice changed while reading');
    const bytes = buffer.subarray(0, size);
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (bytes.includes(0)) throw new Error('Invalid toolchain notice text');
    return { file: name, sha256: createHash('sha256').update(bytes).digest('hex'), text: bytes.toString('utf8') };
  } finally {
    closeSync(descriptor);
  }
}

/** Preserve the compiler distribution's standard-library notices separately from Cargo packages. */
export function rustToolchainNotices(repositoryRoot, { rustc = process.env.RUSTC || 'rustc', run = execFileSync } = {}) {
  try {
    const options = { cwd: repositoryRoot, encoding: 'utf8', maxBuffer: 64 * 1024 };
    const identity = run(rustc, ['-vV'], options);
    const release = /^release: (\d+\.\d+\.\d+)$/m.exec(identity)?.[1];
    const commit = /^commit-hash: ([a-f0-9]{40})$/m.exec(identity)?.[1];
    const sysroot = run(rustc, ['--print', 'sysroot'], options).trim();
    if (!release || !commit || !isAbsolute(sysroot) || /[\r\n\0]/.test(sysroot)) {
      throw new Error('Expected an identified stable Rust toolchain');
    }
    const root = join(sysroot, 'share', 'doc', 'rust');
    const names = readdirSync(join(root, 'licenses')).sort();
    if (!names.includes('Apache-2.0.txt') || !names.includes('MIT.txt') || names.length > 64
        || names.some(name => !/^[A-Za-z0-9.+-]+\.txt$/.test(name))) {
      throw new Error('Incomplete Rust toolchain license library');
    }
    return {
      release, commit,
      sourceArchive: `https://static.rust-lang.org/dist/rustc-${release}-src.tar.xz`,
      sourceTree: `https://github.com/rust-lang/rust/tree/${commit}/library`,
      scope: 'Rust distribution standard-library copyright notice and companion license texts; not an exact linked-component list.',
      notices: [
        toolchainNotice(root, 'COPYRIGHT-library.html', 4 * 1024 * 1024),
        ...names.map(name => toolchainNotice(root, `licenses/${name}`, 128 * 1024)),
      ],
    };
  } catch {
    throw new Error('Cannot read stable Rust toolchain notice files');
  }
}

/** Create a reproducible notice payload; do not infer an exact linked-artifact SBOM. */
export function prepareRustNotices({ repositoryRoot, target, toolchain, run = execFileSync }) {
  if (typeof target !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(target)) {
    throw new Error('Rust notice preparation requires the explicit Tauri target triple');
  }
  let metadata;
  try {
    metadata = JSON.parse(run('cargo', [
      'metadata', '--locked', '--offline', '--format-version', '1', '--filter-platform', target,
    ], { cwd: repositoryRoot, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
  } catch {
    throw new Error('Cannot read locked offline Cargo metadata for package notices');
  }
  const catalog = collectRustNotices(metadata, {
    rootPackage: 'git-khronos-desktop', target,
    reviewedNotices: JSON.parse(readFileSync(join(repositoryRoot, 'packaging/licenses/reviewed-rust-notices.json'), 'utf8')),
    supplementalNotices: JSON.parse(readFileSync(join(repositoryRoot, 'packaging/licenses/supplemental-rust-notices.json'), 'utf8')),
    noticeRoot: join(repositoryRoot, 'packaging/licenses'),
  });
  return gzipSync(`${JSON.stringify(toolchain ? { ...catalog, toolchain } : catalog, null, 2)}\n`, { level: 9 });
}
