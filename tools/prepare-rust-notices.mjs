import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, readSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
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

// The workspace patch is deliberately not a general replacement for the
// registry crate. Revisit the compatibility surface on any caller change.
function gitHexAdapter(metadata, repositoryRoot) {
  const name = 'faster-hex';
  const version = '0.10.1+git-khronos.1';
  const path = join(repositoryRoot, 'crates/git-hex');
  const id = 'path+' + pathToFileURL(path).href + '#' + name + '@' + version;
  const matches = metadata.packages.filter(pkg => pkg.name === name);
  const pkg = matches[0];
  const nodes = metadata.resolve.nodes;
  const node = nodes.find(row => row.id === id);
  const callers = nodes.filter(row => row.deps.some(edge => edge.pkg === id)).map(row => row.id).sort();
  const registry = 'registry+https://github.com/rust-lang/crates.io-index#';
  if (matches.length !== 1 || pkg.id !== id || pkg.version !== version || pkg.source !== null
      || pkg.license !== 'GPL-3.0-only' || pkg.publish?.length !== 0 || !metadata.workspace_members.includes(id)
      || pkg.manifest_path !== join(path, 'Cargo.toml') || pkg.targets.length !== 1
      || pkg.targets[0].src_path !== join(path, 'lib.rs') || !node || node.deps.length
      || node.features.length !== 1 || node.features[0] !== 'std'
      || callers.length !== 2 || callers[0] !== registry + 'gix-hash@0.28.1'
      || callers[1] !== registry + 'gix-packetline@0.24.1') {
    throw new Error('Review the private Git hex adapter identity, features and callers');
  }
  return {
    name, version, license: pkg.license,
    files: ['Cargo.toml', 'lib.rs'].map(file => ({
      file: 'crates/git-hex/' + file,
      sha256: createHash('sha256').update(readFileSync(join(path, file))).digest('hex'),
    })),
  };
}

// A binding's MIT notice does not identify its separate native SDK input.
// See docs/provenance/third-party-code.md for the NuGet archive comparison.
function checkLoader(root) {
  const file = 'x64/WebView2LoaderStatic.lib';
  const path = join(root, file);
  const stat = lstatSync(path);
  const sha256 = '89c6b872783b8f6c3cedbff618adb42082d455c615453ae10cfc753f1e8f25d8';
  if (!stat.isFile() || stat.size !== 10500472 || createHash('sha256').update(readFileSync(path)).digest('hex') !== sha256) {
    throw new Error('Review changed WebView2 static loader against the upstream SDK');
  }
  return { sdk: 'Microsoft.Web.WebView2', version: '1.0.3800.47', file, sha256 };
}

function windowsLoader(metadata, catalog) {
  const name = 'webview2-com-sys';
  const matches = metadata.packages.filter(pkg => pkg.name === name);
  if (matches.length !== 1 || matches[0].version !== '0.39.1'
      || matches[0].source !== 'registry+https://github.com/rust-lang/crates.io-index'
      || !catalog.packages.some(pkg => pkg.name === name && pkg.version === matches[0].version)) {
    throw new Error('Review Windows x64 WebView2 binding identity');
  }
  return checkLoader(dirname(matches[0].manifest_path));
}

// Only for the clean, single-target MSVC rehearsal. Refuse stale alternatives.
export function checkWindowsLoaderOutput(build) {
  // Cargo 1.100.1 gives the script compiler, script execution and library
  // separate unit directories, each with its own out/. Only execution has run/.
  const root = join(build, 'webview2-com-sys');
  const outputs = readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => join(root, entry.name))
    .filter(path => readdirSync(path, { withFileTypes: true })
      .some(entry => entry.name === 'run' && entry.isDirectory()));
  if (outputs.length !== 1) throw new Error('Expected one WebView2 build output');
  return checkLoader(join(outputs[0], 'out'));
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
  if (target === 'x86_64-pc-windows-msvc') catalog.webview2Loader = windowsLoader(metadata, catalog);
  const adapter = gitHexAdapter(metadata, repositoryRoot);
  return gzipSync(`${JSON.stringify({ ...catalog, adapter, toolchain }, null, 2)}\n`, { level: 9 });
}
