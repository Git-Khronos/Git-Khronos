import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { cleanLocalRustIncremental, pruneIsolatedLinuxPackageCache, requireLinuxPackageSpace, requireLocalDebugCleanup } from './finish-linux-package-cache.mjs';

const repositoryRoot = dirname(dirname(fileURLToPath(import.meta.url)));

test('debug cleanup preflight refuses redirected caches and mounts but allows an empty local cache', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-debug-clean-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const target = join(root, 'target'), debug = join(target, 'debug');
  const mount = path => () => `42 30 8:1 / ${path} rw - ext4 /dev/owned rw`;
  assert.doesNotThrow(() => requireLocalDebugCleanup(root, mount('/')));
  await mkdir(target);
  await symlink(join(root, 'not-present'), debug, 'dir');
  assert.throws(() => requireLocalDebugCleanup(root, mount('/')), /redirected or non-directory/);
  await rm(debug);
  await mkdir(debug);
  for (const blocked of [target, debug, join(debug, 'deps')]) {
    assert.throws(() => requireLocalDebugCleanup(root, mount(blocked)), /across a mount/);
  }
  assert.throws(() => requireLocalDebugCleanup(root, () => ''), /mount boundaries/);
  assert.doesNotThrow(() => requireLocalDebugCleanup(root, mount(join(target, 'release'))));
});

test('incremental cleanup previews and removes just the local cache, not Rust dependencies or packages', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-incremental-clean-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cache = join(root, 'target/debug/incremental');
  const deps = join(root, 'target/debug/deps');
  const release = join(root, 'target/release/bundle/deb');
  const mount = path => () => `42 30 8:1 / ${path} rw - ext4 /dev/owned rw`;
  assert.equal(cleanLocalRustIncremental(root, false, mount('/')), null);
  await Promise.all([mkdir(cache, { recursive: true }), mkdir(deps, { recursive: true }), mkdir(release, { recursive: true })]);
  await writeFile(join(cache, 'object'), 'disposable');
  await writeFile(join(deps, 'dependency'), 'reusable');
  await writeFile(join(release, 'candidate.deb'), 'qualified');
  assert.equal(cleanLocalRustIncremental(root, false, mount('/')), cache);
  assert.equal(await readFile(join(cache, 'object'), 'utf8'), 'disposable');
  assert.throws(() => cleanLocalRustIncremental(root, true, mount(join(cache, 'mounted'))), /across a mount/);
  assert.equal(cleanLocalRustIncremental(root, true, mount(deps)), cache);
  await assert.rejects(stat(cache), { code: 'ENOENT' });
  assert.equal(await readFile(join(deps, 'dependency'), 'utf8'), 'reusable');
  assert.equal(await readFile(join(release, 'candidate.deb'), 'utf8'), 'qualified');
  await symlink(deps, cache, 'dir');
  assert.throws(() => cleanLocalRustIncremental(root, true, mount('/')), /redirected or non-directory/);
});

test('isolated build cleanup keeps Debian and AppImage bundles, evidence, and shared caches', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gk-isolated-cache-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, 'target/local-review/run/work/source');
  const release = join(root, 'target/release');
  const nodeCache = join(root, 'target/package-tmp/node-compile-cache');
  const localNodeCache = join(directory, 'target/package-tmp/node-compile-cache');
  const outside = join(directory, 'shared');
  await mkdir(join(release, 'deps'), { recursive: true });
  await mkdir(join(release, 'bundle/deb'), { recursive: true });
  await mkdir(outside);
  await mkdir(nodeCache, { recursive: true });
  await mkdir(localNodeCache, { recursive: true });
  await symlink(outside, join(release, 'build'), 'dir');
  const packageFile = join(release, 'bundle/deb/candidate.deb');
  await writeFile(packageFile, 'retained');
  await writeFile(join(outside, 'keep'), 'shared');
  const tempEvidence = join(root, 'target/package-tmp/build-diagnostic');
  await writeFile(tempEvidence, 'keep this adjacent file');
  assert.equal(pruneIsolatedLinuxPackageCache(directory), 0);
  assert.ok(await stat(localNodeCache));
  assert.equal(pruneIsolatedLinuxPackageCache(root, outside), 0);
  assert.ok(await stat(join(release, 'deps')));
  assert.ok(await stat(nodeCache));
  assert.equal(pruneIsolatedLinuxPackageCache(root), 2);
  await assert.rejects(stat(join(release, 'deps')), { code: 'ENOENT' });
  await assert.rejects(stat(nodeCache), { code: 'ENOENT' });
  assert.equal(await readFile(tempEvidence, 'utf8'), 'keep this adjacent file');
  assert.equal(await readFile(packageFile, 'utf8'), 'retained');
  assert.equal(await readFile(join(outside, 'keep'), 'utf8'), 'shared');
});

test('isolated package cleanup preserves bind mounts and fails closed when mount boundaries are unavailable', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gk-cache-mounts-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, 'target/local-review/run/work/source');
  const release = join(source, 'target/release');
  const temporary = join(source, 'target/package-tmp/node-compile-cache');
  const deps = join(release, 'deps');
  const nested = join(release, 'build', 'shared data');
  await Promise.all([mkdir(deps, { recursive: true }), mkdir(nested, { recursive: true }), mkdir(temporary, { recursive: true })]);
  const marker = join(nested, 'keep');
  await writeFile(marker, 'shared');
  assert.throws(() => pruneIsolatedLinuxPackageCache(source, null, () => ''), /mount boundaries/);
  assert.ok(await stat(temporary));
  assert.equal(pruneIsolatedLinuxPackageCache(source, null, () =>
    `40 30 8:1 / ${join(source, 'target')} rw - ext4 /dev/owned rw`), 0);
  assert.ok(await stat(temporary));
  const mountInfo = [deps, nested].map((path, n) =>
    `${42 + n} 30 8:1 / ${path.replaceAll(' ', '\\040')} rw - ext4 /dev/owned rw`).join('\n');
  assert.equal(pruneIsolatedLinuxPackageCache(source, null, () => mountInfo), 1);
  assert.ok(await stat(deps));
  assert.equal(await readFile(marker, 'utf8'), 'shared');
  await assert.rejects(stat(temporary), { code: 'ENOENT' });
});

test('local package preflight refuses insufficient build space before allocating anything', () => {
  const ci = process.env.CI;
  try {
    delete process.env.CI;
    const stats = gib => () => ({ bsize: 1024n ** 3n, bavail: BigInt(gib) });
    assert.throws(() => requireLinuxPackageSpace(repositoryRoot, null, stats(11)), /need at least 12 GiB/);
    assert.doesNotThrow(() => requireLinuxPackageSpace(repositoryRoot, null, stats(12)));
  } finally {
    if (ci === undefined) delete process.env.CI;
    else process.env.CI = ci;
  }
});
test('an external Cargo target does not bypass the checkout and package staging storage checks', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-package-space-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const checkout = join(root, 'checkout');
  const staging = join(checkout, 'target');
  const cargo = join(root, 'external-cargo');
  await Promise.all([mkdir(staging, { recursive: true }), mkdir(cargo)]);
  const ci = process.env.CI;
  try {
    delete process.env.CI;
    const available = new Map([[checkout, 1n], [staging, 2n], [cargo, 12n]]);
    const stats = path => ({ bsize: 1024n ** 3n, bavail: available.get(path) });
    assert.throws(() => requireLinuxPackageSpace(checkout, cargo, stats, ''), /checkout:.*need at least 2 GiB/);
    available.set(checkout, 2n);
    available.set(staging, 1n);
    assert.throws(() => requireLinuxPackageSpace(checkout, cargo, stats, ''), /package staging:.*need at least 2 GiB/);
    available.set(staging, 2n);
    assert.doesNotThrow(() => requireLinuxPackageSpace(checkout, cargo, stats, ''));
  } finally {
    if (ci === undefined) delete process.env.CI;
    else process.env.CI = ci;
  }
});

test('a custom temporary directory must have enough space independently of the checkout', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-package-tmp-space-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const checkout = join(root, 'checkout');
  const temporary = join(root, 'external-tmp');
  await Promise.all([mkdir(checkout), mkdir(temporary)]);
  const ci = process.env.CI;
  try {
    delete process.env.CI;
    const stats = path => ({ bsize: 1024n ** 3n, bavail: path === temporary ? 1n : 12n });
    assert.throws(() => requireLinuxPackageSpace(checkout, null, stats, join(temporary, 'new')),
      /package temporary files:.*need at least 2 GiB/);
  } finally {
    if (ci === undefined) delete process.env.CI;
    else process.env.CI = ci;
  }
});
