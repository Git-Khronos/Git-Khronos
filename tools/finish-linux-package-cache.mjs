// An isolated qualification checkout retains packages and evidence, not cache copies.
import { existsSync, lstatSync, readFileSync, realpathSync, rmSync, statfsSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const GiB = 1024n ** 3n;
const minimumCargoFreeSpace = 12n * GiB;
const minimumCheckoutFreeSpace = 2n * GiB;

export function requireLinuxPackageSpace(directory, targetDirectory, readStats = statfsSync, temporaryDirectory = process.env.TMPDIR) {
  // Hosted CI images have their own disk allocation policy. This safeguard
  // applies to developer builds and to locally launched archive builders.
  if (process.env.CI === 'true' || process.env.CI === '1') return;
  const check = (output, minimum, label) => {
    let path = resolve(directory, output);
    while (!existsSync(path)) path = dirname(path);
    const { bsize, bavail } = readStats(path, { bigint: true });
    const available = bsize * bavail;
    if (available < minimum) {
      throw new Error(`Only ${available / GiB} GiB free for the Linux package build (${label}: ${path}); need at least ${minimum / GiB} GiB. Use task clean:debug or task clean:archives first.`);
    }
  };
  check(targetDirectory || 'target', minimumCargoFreeSpace, 'Cargo output');
  // An external target directory doesn't relocate renderer/package assets.
  check('.', minimumCheckoutFreeSpace, 'checkout');
  if (targetDirectory) check('target', minimumCheckoutFreeSpace, 'package staging');
  check(temporaryDirectory || 'target/package-tmp', minimumCheckoutFreeSpace, 'package temporary files');
}

const linuxMountInfo = () => readFileSync('/proc/self/mountinfo', 'utf8');
const readMountPoints = readMountInfo => readMountInfo().trim().split('\n').map(line => {
  const encoded = line.split(' ')[4];
  if (!encoded?.startsWith('/')) throw new Error('Cannot verify package cache mount boundaries.');
  return encoded.replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)));
});

// A bind mount keeps the same realpath and may have the same device ID.
const crossesCacheMount = (root, path, mounts) => mounts.some(mount =>
  mount === path || mount.startsWith(path + sep)
  || (mount.startsWith(root + sep) && path.startsWith(mount + sep)));

function requireLocalRustCache(directory, incrementalOnly, readMountInfo) {
  const root = realpathSync(directory);
  const debug = join(root, 'target', 'debug');
  const cache = incrementalOnly ? join(debug, 'incremental') : debug;
  const checked = incrementalOnly ? [dirname(debug), debug, cache] : [dirname(debug), debug];
  let present = true;
  for (const path of checked) {
    try {
      if (!lstatSync(path).isDirectory() || realpathSync(path) !== path) {
        throw new Error(`Refusing Rust debug cleanup through a redirected or non-directory path: ${path}`);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      present = false;
    }
  }
  if (readMountInfo && crossesCacheMount(root, cache, readMountPoints(readMountInfo))) {
    throw new Error('Refusing Rust debug cleanup on or across a mount below the checkout.');
  }
  return present ? cache : null;
}

export function requireLocalDebugCleanup(directory, readMountInfo = process.platform === 'linux' ? linuxMountInfo : null) {
  requireLocalRustCache(directory, false, readMountInfo);
}

export function cleanLocalRustIncremental(directory, apply, readMountInfo = process.platform === 'linux' ? linuxMountInfo : null) {
  const cache = requireLocalRustCache(directory, true, readMountInfo);
  if (apply && cache) rmSync(cache, { recursive: true });
  return cache;
}

export function pruneIsolatedLinuxPackageCache(directory, targetDirectory, readMountInfo = linuxMountInfo) {
  const root = resolve(directory);
  const isolated = root === '/work/source' || /\/target\/local-review\/.+\/work\/source$/.test(root);
  // An explicit Cargo target may be a shared cache, even for an isolated run.
  if (!isolated || targetDirectory) return 0;
  // Failure to read mountinfo leaves all candidates untouched.
  const mountPoints = readMountPoints(readMountInfo);
  const disposable = [
    ...['deps', 'build', 'incremental', '.fingerprint', 'examples'].map(name => join('target/release', name)),
    join('target/package-tmp', 'node-compile-cache'),
  ];
  let pruned = 0;
  for (const name of disposable) {
    const path = join(root, name);
    try {
      if (realpathSync(path) !== path) continue;
      if (crossesCacheMount(root, path, mountPoints)) continue;
      rmSync(path, { recursive: true, force: true });
      pruned++;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return pruned;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv[2] === '--preflight') {
      requireLinuxPackageSpace(process.cwd(), process.env.CARGO_TARGET_DIR);
    } else if (process.argv[2] === '--preflight-debug-clean') {
      requireLocalDebugCleanup(process.cwd());
    } else if (process.argv[2] === '--clean-debug-incremental') {
      const options = process.argv.slice(3);
      const apply = options.length === 1 && options[0] === '--apply';
      if (options.length && !apply) throw new Error('Rust incremental cleanup accepts only --apply.');
      const cache = cleanLocalRustIncremental(process.cwd(), apply);
      if (!cache) console.log('No local Rust debug incremental cache.');
      else if (apply) console.log(`Removed ${cache}. Rust dependencies, package bundles and reports were left alone.`);
      else console.log(`Would remove ${cache}. Stop active Rust builds, then pass --apply to remove it.`);
    } else {
      const count = pruneIsolatedLinuxPackageCache(process.cwd(), process.env.CARGO_TARGET_DIR);
      if (count) console.log(`Removed ${count} regenerable Rust or Node cache directories from the isolated package build.`);
    }
  } catch (error) {
    console.error(`Linux package storage: ${error.message}`);
    process.exitCode = 1;
  }
}
