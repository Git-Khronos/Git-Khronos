import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, copyFile, mkdir, mkdtemp, open, readFile, readdir, readlink, realpath, rename, rm, stat, symlink, unlink, utimes, writeFile } from 'node:fs/promises';
import { homedir, tmpdir, userInfo } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { checkPackage, verifyGlibcBaseline } from './check-linux-abi.mjs';
import { checkEvidence } from './check-debian-update-evidence.mjs';
import { checkInstalledDeb, findReplacedProcesses } from './check-installed-deb.mjs';
import { checkLinuxPackageWatcher } from './check-linux-package-watcher.mjs';
import { reportInstalledAcceptance } from './report-installed-acceptance.mjs';
import { jammyCiBuildRecipe } from './jammy-ci-build-recipe.mjs';

const repositoryRoot = dirname(dirname(fileURLToPath(import.meta.url)));

async function preparePackageIdentityFixture(root) {
  await mkdir(join(root, 'tools'));
  await copyFile(join(repositoryRoot, 'tools/desktop-ci-package-identity.sh'), join(root, 'tools/desktop-ci-package-identity.sh'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('-c', 'user.name=Owned Fixture', '-c', 'user.email=fixture@example.test',
    '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-qm', 'Producer fixture');
  return git('rev-parse', 'HEAD');
}

function expectJammyContainer(job) {
  assert.match(job, /^    runs-on: ubuntu-24\.04[ \t]*$/m);
  const image = job.match(/^    container:\n(?:      #[^\n]*\n)*      image: (buildpack-deps:jammy-curl@sha256:[a-f0-9]{64})[ \t]*$/m)?.[1];
  assert.ok(image, 'use a digest-pinned Jammy container with CA certificates already installed');
  assert.match(job, /test "\$ID:\$VERSION_ID:\$\(dpkg --print-architecture\)" = ubuntu:22\.04:amd64/);
  assert.match(job, /test -s \/etc\/ssl\/certs\/ca-certificates\.crt\n[^\n]*signed-by=\/usr\/share\/keyrings\/ubuntu-archive-keyring\.gpg\] https:\/\/azure\.archive\.ubuntu\.com\/ubuntu\/[\s\S]*?apt-get -o APT::Update::Error-Mode=any update/);
  return image;
}

test('Desktop CI package identity trusts only the runner checkout for the HEAD read', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-package-identity-workspace-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const commit = await preparePackageIdentityFixture(root);
  const bin = join(root, 'bin');
  const artifact = join(root, 'artifact');
  await mkdir(bin);
  await mkdir(artifact);
  await writeFile(join(artifact, 'Git-Khronos_0.2.0_amd64.deb'), 'owned archive');
  await writeFile(join(bin, 'git'), '#!/bin/sh\nprintf "%s\\n" "$@" > "$GIT_ARGUMENT_LOG"\nexec "$REAL_FIXTURE_GIT" "$@"\n', { mode: 0o755 });
  const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const argsFile = join(root, 'git-arguments');
  for (const [ci, workspace, extra] of [
    ['true', root, ['-c', `safe.directory=${await realpath(root)}`]],
    ['true', artifact, []],
    ['false', root, []],
  ]) {
    const result = spawnSync('bash', ['tools/desktop-ci-package-identity.sh', 'seal', 'artifact', commit, 'producer-output'],
      { cwd: root, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: ci, GITHUB_WORKSPACE: workspace,
        PATH: bin + delimiter + process.env.PATH, GIT_ARGUMENT_LOG: argsFile, REAL_FIXTURE_GIT: realGit } });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(await readFile(argsFile, 'utf8'), [...extra, 'rev-parse', '--verify', 'HEAD', ''].join('\n'));
  }
});

test('task run follows the Cargo output directory without falling back to an old executable', { skip: process.platform === 'win32' }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-cargo-launch-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await copyFile(join(repositoryRoot, 'Taskfile.yml'), join(root, 'Taskfile.yml'));
  const bin = join(root, 'bin');
  await mkdir(bin);
  for (const tool of ['node', 'pnpm', 'rustc', 'git']) {
    await writeFile(join(bin, tool), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  }

  for (const [name, target, directory] of [
    ['default', '', join(root, 'target')],
    ['relative', 'reuse cache $literal', join(root, 'reuse cache $literal')],
    ['absolute', join(root, 'absolute cache'), join(root, 'absolute cache')],
  ]) {
    const release = join(directory, 'release');
    await mkdir(release, { recursive: true });
    await writeFile(join(release, 'git-khronos'), `#!/bin/sh\nprintf '%s\\n' 'ran-${name}'\n`, { mode: 0o755 });
    const result = spawnSync('task', ['run'], {
      cwd: root, encoding: 'utf8', timeout: 10_000,
      env: { ...process.env, PATH: bin + delimiter + process.env.PATH, CARGO_TARGET_DIR: target },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), `ran-${name}`);
  }
});

test('launcher probe help describes archive verification without starting a desktop', () => {
  const script = join(repositoryRoot, 'tools', 'check-installed-x11-launch.sh');
  for (const flag of ['--help', '-h']) {
    const result = spawnSync('bash', [script, flag], { encoding: 'utf8', timeout: 3000 });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /With PACKAGE\.deb, also requires Node/);
    assert.match(result.stdout, /does not verify installed bytes/);
    assert.match(result.stdout, /GIT_KHRONOS_ACCEPTANCE_PYTHON/);
    assert.match(result.stdout, /not a host-specific pinned shortcut or WSLg/);
    assert.equal(result.stderr, '');
  }
  const missingArchive = spawnSync('bash', [script, '--renderer-recovery'], { encoding: 'utf8', timeout: 3000 });
  assert.equal(missingArchive.status, 2, missingArchive.stderr);
  assert.match(missingArchive.stderr, /^Usage:/);
});

test('installed status and release verifiers do not silently skip checks through a symlink', async t => {
  const root = await mkdtemp(join(tmpdir(), 'git-khronos-status-cli-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [name, args, diagnostic] of [
    ['check-installed-deb', [], /Usage: node tools\/check-installed-deb\.mjs PACKAGE\.deb/],
    ['report-installed-acceptance', [], /Usage: node tools\/report-installed-acceptance\.mjs/],
    ['check-debian-update-evidence', [], /Usage: check-debian-update-evidence/],
    ['check-debian-candidate-run', [join(root, 'missing-run.json'), '10'], /ENOENT/],
    ['check-linux-abi', [], /Usage: node tools\/check-linux-abi\.mjs/],
    ['check-linux-package-watcher', [], /Expected the package Cargo manifest path/],
    ['run-focused-installed-acceptance', [], /Usage: node tools\/run-focused-installed-acceptance\.mjs/],
  ]) {
    const cli = join(root, `${name}.mjs`);
    await symlink(join(repositoryRoot, 'tools', `${name}.mjs`), cli);
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 1, `${name}: ${result.stderr}`);
    assert.match(result.stderr, diagnostic);
  }
});

const outputs = [
  'target/release/git-khronos',
  'target/release/bundle/deb/Git-Khronos_0.1.0_amd64.deb',
  'target/package-assets/changelog.gz',
  'target/package-assets/git-khronos.1.gz',
  'target/package-assets/rust-dependency-notices.json.gz',
  'target/package-assets/frontend-dependency-notices.txt.gz',
  'dist/apps/desktop/3rdpartylicenses.txt',
  'dist/apps/desktop/browser/index.html',
  'dist/apps/desktop/browser-stats.json',
];

test('detects an owned running executable replaced on disk without stopping it', {
  skip: process.platform !== 'linux', timeout: 10_000,
}, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'git-khronos-stale-process-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'owned-process');
  const build = spawnSync('cc', ['-x', 'c', '-o', path, '-'], {
    encoding: 'utf8',
    input: '#include <unistd.h>\nint main(void) { if (write(1, "R", 1) != 1) return 1; for (;;) pause(); }',
  });
  assert.equal(build.status, 0, build.stderr);
  const child = spawn(path, [], { stdio: ['ignore', 'pipe', 'ignore'] });
  const exited = new Promise(resolve => child.once('exit', resolve));
  t.after(async () => {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      child.kill();
      await exited;
    }
  });
  await new Promise((resolve, reject) => {
    child.stdout.once('data', chunk => {
      if (chunk.toString() === 'R') resolve();
      else reject(new Error('Unexpected readiness marker from the owned fixture'));
    });
    child.once('exit', code => reject(new Error(`Owned fixture exited before readiness: ${code}`)));
    child.once('error', reject);
  });
  assert.equal(await readlink(`/proc/${child.pid}/exe`), path);
  assert.deepEqual(findReplacedProcesses(path), []);
  const replacement = join(root, 'replacement');
  await copyFile(path, replacement);
  await rename(replacement, path);
  assert.equal(await readlink(`/proc/${child.pid}/exe`), path + ' (deleted)');
  assert.deepEqual(findReplacedProcesses(path), [child.pid]);
  assert.deepEqual(findReplacedProcesses(path + '-different'), []);
  assert.deepEqual(findReplacedProcesses(path, '/proc', process.getuid() + 1), []);
  assert.equal(child.exitCode, null);
});

test('the no-install preview isolates app settings and rejects an unreviewed archive', {
  skip: process.getuid?.() === 0 || process.arch !== 'x64' ? 'requires an unprivileged amd64 desktop user' : false,
}, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'git-khronos-launch-preview-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const payload = join(root, 'payload');
  const caller = join(root, 'caller');
  const temporary = join(root, 'temporary');
  for (const path of [join(payload, 'DEBIAN'), join(payload, 'usr/bin'), caller, temporary]) {
    await mkdir(path, { recursive: true });
  }
  await writeFile(join(caller, '.Xauthority'), 'not used to connect in this fixture');
  await writeFile(join(payload, 'DEBIAN/control'),
    'Package: git-khronos\nVersion: 0.1.6\nArchitecture: amd64\nMaintainer: Fixture <fixture@example.test>\nDescription: Owned test archive\n');
  await writeFile(join(payload, 'usr/bin/git-khronos'), `#!/bin/bash
set -eu
test -d "$HOME"
test "$HOME" = "$PWD"
test "$HOME" != "$CALLER_HOME"
test "$XAUTHORITY" = "$CALLER_HOME/.Xauthority"
test "$XDG_RUNTIME_DIR" -ef "$HOME/../runtime"
test "$(stat -c '%u:%a' "$XDG_RUNTIME_DIR")" = "$(id -u):700"
test "$WAYLAND_DISPLAY" = "$EXPECTED_DISPLAY"
mkdir "$XDG_RUNTIME_DIR/at-spi"
touch "$XDG_RUNTIME_DIR/at-spi/bus"
for name in AT_SPI_BUS_ADDRESS DBUS_STARTER_ADDRESS DBUS_STARTER_BUS_TYPE XDG_CONFIG_HOME XDG_DATA_HOME XDG_STATE_HOME XDG_CACHE_HOME; do
  ! [[ -v $name ]] || exit 91
done
test -n "$DBUS_SESSION_BUS_ADDRESS"
test "$DBUS_SESSION_BUS_ADDRESS" != "$CALLER_BUS"
printf 'fixture executable ran\\n'
exit 17
`, { mode: 0o755 });
  const archive = join(root, 'preview with spaces.deb');
  const build = spawnSync('dpkg-deb', ['--root-owner-group', '--build', payload, archive], { encoding: 'utf8' });
  assert.equal(build.status, 0, build.stderr);
  const sha = createHash('sha256').update(await readFile(archive)).digest('hex');
  const { XAUTHORITY: _ignored, ...env } = process.env;
  const options = {
    cwd: repositoryRoot, encoding: 'utf8', timeout: 10000,
    env: { ...env, HOME: caller, TMPDIR: temporary, DISPLAY: ':999', CALLER_HOME: caller,
      CALLER_BUS: 'unix:path=/unusable-caller-bus',
      DBUS_STARTER_ADDRESS: 'inherited', DBUS_STARTER_BUS_TYPE: 'session',
      XDG_RUNTIME_DIR: caller, WAYLAND_DISPLAY: 'wayland-7', EXPECTED_DISPLAY: join(caller, 'wayland-7'),
      DBUS_SESSION_BUS_ADDRESS: 'unix:path=/unusable-caller-bus', AT_SPI_BUS_ADDRESS: 'inherited',
      XDG_CONFIG_HOME: caller, XDG_DATA_HOME: caller, XDG_STATE_HOME: caller, XDG_CACHE_HOME: caller },
  };
  const call = (digest, packagePath = archive) => spawnSync('bash',
    ['tools/preview-linux-package.sh', packagePath, digest], options);
  const fifo = join(root, 'not-a-package.deb');
  assert.equal(spawnSync('mkfifo', [fifo]).status, 0);
  for (const path of [fifo, root, join(root, 'missing.deb')]) {
    const refused = call(sha, path);
    assert.equal(refused.status, 2, refused.stderr);
    assert.match(refused.stderr, /Choose a readable regular Debian archive/);
    assert.doesNotMatch(refused.stdout, /fixture executable ran/);
  }
  assert.deepEqual(await readdir(temporary), []);
  const refused = call('0'.repeat(64));
  assert.equal(refused.status, 1, refused.stderr);
  assert.match(refused.stderr, /Archive checksum does not match/);
  assert.doesNotMatch(refused.stdout, /fixture executable ran/);
  assert.deepEqual(await readdir(temporary), []);
  const opened = spawnSync('task', ['--exit-code', 'install:linux:preview', '--', archive, sha], options);
  assert.equal(opened.status, 17, opened.stderr);
  assert.match(opened.stdout, /fixture executable ran/);
  options.env.WAYLAND_DISPLAY = options.env.EXPECTED_DISPLAY = join(root, 'absolute-display');
  const absolute = call(sha);
  assert.equal(absolute.status, 17, absolute.stderr);
  assert.deepEqual(await readdir(temporary), []);
  assert.deepEqual(await readdir(caller), ['.Xauthority']);
});

test('checks the installed launcher and executable bytes even when the package versions match', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'git-khronos-installed-check-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const candidate = join(root, 'candidate');
  const installed = join(root, 'installed');
  const database = join(root, 'dpkg');
  const executable = 'usr/bin/git-khronos';
  const launcher = 'usr/share/applications/git-khronos.desktop';
  for (const directory of [candidate, installed]) {
    for (const [file, data, mode] of [[executable, 'new build', 0o755], [launcher, 'new launcher', 0o644]]) {
      const path = join(directory, file);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, data, { mode });
    }
  }
  await mkdir(database);
  await mkdir(join(candidate, 'DEBIAN'));
  const metadata = (version, architecture) =>
    `Package: git-khronos\nVersion: ${version}\nArchitecture: ${architecture}\nMaintainer: Fixture <fixture@example.test>\nDescription: Owned test archive\n`;
  await writeFile(join(candidate, 'DEBIAN/control'), metadata('0.1.6', 'amd64'));
  const packagePath = join(root, 'Git-Khronos_0.1.6_amd64.deb');
  const build = spawnSync('dpkg-deb', ['--root-owner-group', '--build', candidate, packagePath], { encoding: 'utf8' });
  assert.equal(build.status, 0, build.stderr);
  const status = join(database, 'status');
  const setStatus = (version = '0.1.6', state = 'installed') =>
    writeFile(status, metadata(version, 'amd64') + `Status: install ok ${state}\n\n`);
  const userDataDirectory = join(root, 'user-data');
  const desktopDataDirectory = join(root, 'local-share');
  const installedExecutable = join(installed, executable);
  const shadow = join(root, 'private-bin', 'git-khronos');
  const searchPath = [dirname(shadow), dirname(installedExecutable)].join(delimiter);
  const check = () => checkInstalledDeb(packagePath, {
    root: installed, administrativeDirectory: database, userDataDirectory, searchPath,
    desktopDataDirectories: ['relative-dir-is-ignored', desktopDataDirectory, join(installed, 'usr/share')],
  });

  await setStatus();
  assert.equal(check().version, '0.1.6');
  assert.deepEqual(check().files, [join(installed, executable), join(installed, launcher)]);
  assert.equal(check().userLauncher, null);
  assert.equal(check().desktopSearchLauncher, null);
  const localLauncher = join(desktopDataDirectory, 'applications', 'git-khronos.desktop');
  await mkdir(dirname(localLauncher), { recursive: true });
  await writeFile(localLauncher, 'stale local launcher');
  assert.deepEqual(check().desktopSearchLauncher, { path: localLauncher, state: 'differs' });
  assert.deepEqual(check().shellExecutable, { path: installedExecutable, state: 'matches' });
  await mkdir(dirname(shadow));
  await writeFile(shadow, 'different executable', { mode: 0o644 });
  assert.deepEqual(check().shellExecutable, { path: installedExecutable, state: 'matches' });
  await chmod(shadow, 0o755);
  assert.deepEqual(check().shellExecutable, { path: shadow, state: 'differs' });
  await writeFile(shadow, '');
  assert.deepEqual(check().shellExecutable, { path: shadow, state: 'unverified' });
  await rm(shadow);
  await symlink(installedExecutable, shadow);
  assert.deepEqual(check().shellExecutable, { path: shadow, state: 'matches' });
  const userLauncher = join(userDataDirectory, 'applications', 'git-khronos.desktop');
  await mkdir(dirname(userLauncher), { recursive: true });
  await writeFile(userLauncher, 'old user launcher');
  assert.deepEqual(check().userLauncher, { path: userLauncher, state: 'differs' });
  assert.equal(check().desktopSearchLauncher, null, 'a higher-priority user launcher wins');
  await writeFile(userLauncher, 'new launcher');
  assert.deepEqual(check().userLauncher, { path: userLauncher, state: 'matches' });
  await rm(userLauncher);
  await symlink(join(candidate, launcher), userLauncher);
  assert.deepEqual(check().userLauncher, { path: userLauncher, state: 'unverified' });
  await writeFile(join(installed, executable), 'old build');
  await writeFile(join(installed, launcher), 'old launcher');
  assert.throws(check, /Version 0\.1\.6 matches, but .*usr\/bin\/git-khronos differs \(SHA-256 prefixes: .*\); .*git-khronos\.desktop differs/);
  const fingerprint = value => createHash('sha256').update(value).digest('hex').slice(0, 12);
  assert.throws(check, error => [
    ['old build', 'new build'], ['old launcher', 'new launcher'],
  ].every(([actual, expected]) => error.message.includes(`installed ${fingerprint(actual)}, archive ${fingerprint(expected)}`)));
  assert.throws(check, error => error.message.includes(JSON.stringify(packagePath))
    && error.message.includes('then quit and relaunch Git Khronos'));
  await writeFile(join(installed, executable), 'new build');
  await writeFile(join(installed, launcher), 'new launcher');
  await chmod(join(installed, executable), 0o644);
  assert.throws(check, /Expected a regular, bounded executable/);
  await chmod(join(installed, executable), 0o755);
  await rm(join(installed, launcher));
  await symlink(join(candidate, launcher), join(installed, launcher));
  assert.throws(check, /git-khronos\.desktop could not be checked/);
  await setStatus('0.1.5');
  assert.throws(check, /Installed 0\.1\.5 \(amd64\) does not match package 0\.1\.6/);
  await setStatus('0.1.6', 'unpacked');
  assert.throws(check, /is unpacked, not installed/);
  await writeFile(status, '');
  assert.throws(check, /is not installed/);
});

test('packaged CI gates the native lanes on one verified archive and not on each other', async t => {
  const ci = (await readFile(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8')).replaceAll('\r\n', '\n');
  const [, build] = ci.split('\n  packaged-build:\n');
  const [producer, toolAndNative] = build.split('\n  jammy-lfs:\n');
  const [tool, driverAndNative] = toolAndNative.split('\n  jammy-webdriver:\n');
  const [driver, tail] = driverAndNative.split('\n  packaged-native-lanes:\n');
  const [native, remaining] = tail.split('\n  packaged-native:\n');
  const [aggregate, installed] = remaining.split('\n  linux-runtime:\n');
  assert.match(ci, /group: desktop-ci-.*github\.event_name == 'workflow_dispatch' && 'manual' \|\| 'source'/);
  assert.match(ci, /cancel-in-progress: \$\{\{ github\.event_name != 'workflow_dispatch' \}\}/);
  const regressionJob = ci.split('\n  packaged-regressions:\n')[1]?.split('\n  packaged-build:\n')[0];
  assert.ok(regressionJob);
  assert.match(regressionJob, /runs-on: ubuntu-24\.04/);
  assert.doesNotMatch(regressionJob, /jammy-git/);
  assert.match(regressionJob, /actions\/setup-python@v7\.1\.0\n\s+with:\n\s+python-version-file: \.github\/python-version/);
  const checks = await readFile(join(repositoryRoot, '.github/actions/linux-ci-checks/action.yml'), 'utf8');
  for (const job of [regressionJob, checks]) {
    assert.ok(job.includes('sources="$(bash tools/ci-ubuntu-sources.sh 24.04)"'));
    assert.ok(job.includes('Dir::Etc::sourcelist=$sources" -o Dir::Etc::sourceparts=-'));
  }
  assert.match(regressionJob, /sudo apt-get "\$\{apt_sources\[@\]\}" install --yes[^\n]*\bfile\b[^\n]*\bdbus\b[^\n]*\bdpkg-dev\b[^\n]*\bbuild-essential\b[^\n]*\bjq\b[^\n]*\blibatomic1\b/);
  assert.ok(regressionJob.indexOf('Install package fixture prerequisites') < regressionJob.indexOf('actions/setup-node@v6'));
  assert.match(regressionJob, /uses: \.\/\.github\/actions\/debian-package-regressions/);
  assert.doesNotMatch(producer, /debian-package-regressions|needs: packaged-regressions/);
  const buildImage = expectJammyContainer(producer);
  assert.match(producer, /defaults:\n\s+run:\n\s+shell: bash/);
  assert.ok(producer.indexOf('Bootstrap the Jammy build container') < producer.indexOf('actions/checkout@v6'));
  assert.match(producer, /id: jammy-system-key[\s\S]*?dpkg-query -W -f=.*\| LC_ALL=C sort \| sha256sum/);
  assert.match(producer, /prefix-key: packaged-jammy-container-v2\n\s+key: \$\{\{ steps\.jammy-system-key\.outputs\.key \}\}\n\s+env-vars: CARGO CC CFLAGS CXX CMAKE RUST PKG_CONFIG OPENSSL/);
  assert.match(producer, /id: jammy-cache-verify[\s\S]*?run: task package:ubuntu:verify-cache/);
  assert.match(producer, /uses: Swatinem\/rust-cache@v2\n\s+id: jammy-rust-cache\n\s+if: \$\{\{ steps\.jammy-cache-verify\.outcome != 'success' \}\}/);
  assert.match(producer, /name: Prefetch locked Cargo metadata for offline package notices\n\s+if: \$\{\{ steps\.jammy-cache-verify\.outcome != 'success' \}\}/);
  assert.ok(producer.indexOf('Install Linux package prerequisites') < producer.indexOf('uses: Swatinem/rust-cache@v2'));
  assert.match(producer, /name: Build and verify Debian package\n\s+if: \$\{\{ steps\.jammy-cache-verify\.outcome != 'success' \}\}/);
  assert.match(producer, /name: Restore exact Jammy build outputs\n[^\n]*!inputs\.diagnose-rust-cache/);
  assert.match(producer, /name: Save verified Jammy build outputs\n[^\n]*!inputs\.diagnose-rust-cache/);
  assert.match(producer, /export CARGO_LOG=cargo::compiler::fingerprint=info/);
  assert.match(producer, /DIAGNOSE_RUST_CACHE: \$\{\{ inputs\.diagnose-rust-cache \|\| steps\.jammy-rust-cache\.outputs\.cache-hit == 'true' \}\}/);
  assert.doesNotMatch(producer, /restore-keys:/);
  assert.ok(producer.indexOf('node tools/check-linux-abi.mjs "$package"') < producer.indexOf('Save verified Jammy build outputs'));
  assert.doesNotMatch(producer, /uses: \.\/\.github\/actions\/jammy-git/);
  assert.match(native, /apt-get install --yes --no-install-recommends[^\n]*\bgnupg\b[\s\S]*uses: \.\/\.github\/actions\/jammy-git/);
  assert.equal(expectJammyContainer(native), buildImage);
  assert.match(native, /GIT_KHRONOS_CI_NATIVE_USER: gk-native-ci/);
  assert.match(native, /uses: \.\/\.github\/actions\/jammy-python/);
  assert.match(producer, /uses: \.\/\.github\/actions\/jammy-python/);
  assert.match(native, /apt-get install --yes --no-install-recommends[^\n]*\bpython3\b/);
  assert.doesNotMatch(native, /actions\/setup-python/);
  assert.doesNotMatch(producer, /actions\/setup-python/);
  assert.match(native, /install -d -o "\$GIT_KHRONOS_CI_NATIVE_USER" -g "\$GIT_KHRONOS_CI_NATIVE_USER" test-results\/native/);
  assert.match(native, /persist-credentials: false/);
  assert.match(producer, /package-sha256: \$\{\{ steps\.seal-package\.outputs\.package-sha256 \}\}/);
  assert.match(producer, /node tools\/check-linux-abi\.mjs[\s\S]*?bash tools\/desktop-ci-package-identity\.sh seal ubuntu-package "\$GITHUB_SHA" "\$GITHUB_OUTPUT"[\s\S]*?name: ubuntu-package\n\s+path: ubuntu-package\/\*/);
  assert.doesNotMatch(tool, /^\s*needs:/m);
  assert.match(tool, /setup\.sh --fetch "\$RUNNER_TEMP\/jammy-ci-lfs"/);
  assert.match(tool, /name: jammy-ci-lfs\n\s+path: \$\{\{ runner\.temp \}\}\/jammy-ci-lfs\/\*\.tar\.gz/);
  assert.doesNotMatch(driver, /^\s*needs:/m);
  assert.equal(expectJammyContainer(driver), buildImage);
  assert.match(driver, /cargo install tauri-driver --locked --version 2\.0\.6/);
  assert.match(driver, /sha256sum -- tauri-driver > SHA256SUMS[\s\S]*?name: jammy-ci-webdriver/);
  assert.match(native, /needs: \[packaged-build, jammy-lfs, jammy-webdriver\]\n\s+if: \$\{\{ !cancelled\(\) \}\}/);
  assert.match(native, /if \[\[ "\$DRIVER_RESULT" != success \]\]; then[\s\S]*?exit 1/);
  assert.match(native, /name: jammy-ci-webdriver\n\s+path: \$\{\{ runner\.temp \}\}\/jammy-ci-webdriver/);
  assert.match(native, /bash tools\/install-ci-webdriver\.sh "\$RUNNER_TEMP\/jammy-ci-webdriver"/);
  assert.doesNotMatch(native, /cargo install|dtolnay\/rust-toolchain/);
  assert.match(native, /fail-fast: \$\{\{ !inputs\.full-diagnostics \}\}\n\s+matrix:\n\s+lane: .*'\["primary","toolkit-editing","toolkit-workspace","toolkit-operations","file-tools","signing-and-reviews","gitlab"\]' \|\| '\["primary","file-tools","signing-and-reviews","gitlab"\]'/);
  assert.match(native, /Run packaged WebKitGTK acceptance\n\s+if: matrix\.lane == 'primary'/);
  assert.match(native, /uses: \.\/\.github\/actions\/qualification-git-lfs\n\s+with:\n\s+archive-directory: \$\{\{ runner\.temp \}\}\/jammy-ci-lfs/);
  assert.match(native, /if \[\[ "\$LFS_RESULT" != success \]\]; then[\s\S]*?exit 1/);
  assert.ok(native.indexOf('uses: ./.github/actions/qualification-git-lfs') < native.indexOf('Run packaged WebKitGTK acceptance'));
  assert.ok(native.indexOf('Verify and install the shared Tauri WebDriver bridge') < native.indexOf('Run packaged WebKitGTK acceptance'));
  assert.match(native, /if \[\[ "\$NATIVE_SUITE" == full \]\]; then args\+=\(--delegate-file-tools --ci-full-lane=reviews\); fi/);
  assert.match(native, /if: startsWith\(matrix\.lane, 'toolkit-'\)\n\s+env:\n\s+TOOLKIT_LANE: \$\{\{ matrix\.lane \}\}\n\s+run: \|\n\s+test "\$NATIVE_SUITE" = full\n\s+bash tools\/run-packaged-ci-native\.sh "\$NATIVE_SUITE" "\$PACKAGE" "\$PACKAGE_SHA256" --delegate-file-tools "--ci-full-lane=\$TOOLKIT_LANE"/);
  assert.doesNotMatch(native, /pnpm|actions\/setup-node/);
  const dispatched = [...native.matchAll(/bash tools\/run-packaged-ci-native\.sh ([a-z-]+) "\$PACKAGE" "\$PACKAGE_SHA256"/g)]
    .map(([, suite]) => suite);
  assert.deepEqual(dispatched, [
    'git-documentation', 'application-update-release-link', 'file-manager-launch', 'file-tools',
    'signed-commit', 'empty-commit', 'merge-preview', 'signed-tag', 'lfs-lock-actions', 'tag-preview',
    'file-history', 'conflict-draft-copy', 'working-tree-recaps', 'discard-busy', 'integrity-ui', 'gitlab-fork-ui', 'gitlab',
  ]);
  const dispatch = await readFile(join(repositoryRoot, 'tools/run-packaged-ci-native.sh'), 'utf8');
  assert.match(dispatch, /EUID == 0/);
  assert.match(dispatch, /command=\("\$\{python_override:-python3\}" "\$root\/tools\/native_acceptance\.py" --suite "\$suite" --headless/);
  assert.match(dispatch, /exec runuser -u "\$worker"/);
  assert.match(dispatch, /--package "\$package" --expect-package-sha256 "\$checksum"/);
  for (const [title, lane] of [
    ['Verify packaged browser and file manager handoffs', 'file-tools'],
    ['Run focused packaged signing and tag-navigation acceptance', 'signing-and-reviews'],
    ['Run focused packaged GitLab fork navigation acceptance', 'gitlab'],
    ['Run packaged GitLab catalogue acceptance', 'gitlab'],
  ]) {
    assert.ok(native.includes(`- name: ${title}\n        if: matrix.lane == '${lane}'`), title);
  }
  assert.match(native, /name: packaged-native-[^\n]+-attempt-\$\{\{ github\.run_attempt \}\}-\$\{\{ matrix\.lane \}\}/);
  assert.match(aggregate, /name: Jammy package and native acceptance\n\s+needs: \[packaged-build, packaged-native-lanes, packaged-regressions\]\n\s+if: always\(\)/);
  assert.match(aggregate, /runs-on: ubuntu-24\.04/);
  const gate = aggregate.match(/run: \|\n([\s\S]*)/)?.[1].replace(/^          /gm, '');
  assert.ok(gate);
  for (const build of ['success', 'failure', 'cancelled', 'skipped']) {
    for (const matrix of ['success', 'failure', 'cancelled', 'skipped']) {
      for (const regressions of ['success', 'failure', 'cancelled', 'skipped']) {
        const result = spawnSync('bash', ['-c', gate], {
          env: { ...process.env, BUILD_RESULT: build, NATIVE_RESULT: matrix, REGRESSION_RESULT: regressions },
        });
        assert.equal(result.status, build === 'success' && matrix === 'success' && regressions === 'success' ? 0 : 1);
      }
    }
  }
  assert.match(native, /if \[\[ "\$BUILD_RESULT" != success \]\]; then[\s\S]*?exit 1/);
  assert.match(installed, /needs: \[packaged-build, jammy-webdriver\]\n[\s\S]*?artifact-name: ubuntu-package/);
  assert.match(installed, /package-sha256: \$\{\{ needs\.packaged-build\.outputs\.package-sha256 \}\}/);
  assert.match(installed, /shared-webdriver-artifact: \$\{\{ needs\.jammy-webdriver\.result == 'success' && 'jammy-ci-webdriver' \|\| '' \}\}/);
  assert.match(native, /uses: actions\/download-artifact@v7\n\s+with:\n\s+name: ubuntu-package\n\s+path: ubuntu-package/);
  const check = native.match(/id: verify-native-package\n\s+env:\n\s+PRODUCER_SHA256: \$\{\{ needs\.packaged-build\.outputs\.package-sha256 \}\}\n\s+run: \|\n([\s\S]*?)(?=      - name:)/)?.[1].replace(/^          /gm, '');
  assert.ok(check);
  assert.match(native, /id: stage-native-diagnostics\n\s+if: \$\{\{ !cancelled\(\) && steps\.verify-native-package\.outcome == 'success' \}\}\n\s+run: python3 tools\/stage-native-ci-diagnostics\.py test-results\/native test-results\/native-ci-upload/);
  assert.match(native, /if: \$\{\{ !cancelled\(\) && steps\.stage-native-diagnostics\.outcome == 'success' \}\}[\s\S]*?name: packaged-native-[^\n]+\n\s+path: test-results\/native-ci-upload\/\n/);
  const rendererRunner = await readFile(join(repositoryRoot, 'tools/run-ci-renderer-shard.sh'), 'utf8');
  const benchmark = await readFile(join(repositoryRoot, '.github/workflows/renderer-benchmark.yml'), 'utf8');
  assert.match(ci, /run: bash tools\/run-ci-renderer-shard\.sh/);
  assert.match(benchmark, /run: bash tools\/run-ci-renderer-shard\.sh/);
  assert.match(benchmark, /on:\n  workflow_dispatch:/);
  assert.match(ci, /fail-fast: \$\{\{ !inputs\.full-diagnostics \}\}\n\s+matrix:\n\s+shard:/);
  assert.match(benchmark, /fail-fast: \$\{\{ !inputs\.full-diagnostics \}\}\n\s+matrix:\n\s+shard:/);
  assert.doesNotMatch(benchmark, /Jammy package|packaged-build|Checks and renderer acceptance|pull_request:|\n  push:/);
  assert.match(rendererRunner, /TIMEFORMAT='Renderer process timing: wall=%3R s user=%3U s system=%3S s'\ntime pnpm nx run desktop:e2e --output-style=stream --skipNxCache/);
  assert.match(ci, /shard: \[1, 2, 3, 4, 5, 6, 7, 8\]/);
  assert.match(ci, /WORKERS: \$\{\{ inputs\.renderer-workers \|\| '2' \}\}/);
  assert.match(rendererRunner, /\[\[ "\$WORKERS" == 1 \|\| "\$WORKERS" == 2 \|\| "\$WORKERS" == 4 \]\]/);
  assert.match(rendererRunner, /diff -u "\$plan\/selected"/);
  assert.match(rendererRunner, /--test-list "\$plan\/selected" --workers="\$WORKERS" --retries=0/);
  assert.match(native, /- name: Run required packaged file tools acceptance\n\s+if: matrix\.lane == 'file-tools'\n\s+run: bash tools\/run-packaged-ci-native\.sh file-tools "\$PACKAGE" "\$PACKAGE_SHA256"\n/);
  for (const line of native.split('\n').filter(line => /pnpm nx run .*desktop:native-|--suite gitlab/.test(line))) {
    assert.ok(line.endsWith('--package "$PACKAGE" --expect-package-sha256 "$PACKAGE_SHA256"'), line);
  }

  const root = await mkdtemp(join(tmpdir(), 'gk-ci-archive-handoff-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const commit = await preparePackageIdentityFixture(root);
  const artifact = join(root, 'ubuntu-package');
  await mkdir(artifact);
  const archiveName = 'Git-Khronos_0.1.6_amd64.deb';
  const archive = join(artifact, archiveName);
  const githubEnv = join(root, 'github-env');
  const bytes = 'verified fixture bytes';
  await writeFile(archive, bytes);
  const checksum = createHash('sha256').update(bytes).digest('hex');
  const seal = execFileSync('bash', ['tools/desktop-ci-package-identity.sh', 'seal', 'ubuntu-package', commit, 'producer-output'],
    { cwd: root, encoding: 'utf8' });
  assert.match(seal, /Desktop CI package identity:/);
  assert.equal(await readFile(join(root, 'producer-output'), 'utf8'), `package-sha256=${checksum}\n`);
  const run = () => spawnSync('bash', ['-c', check], {
    cwd: root, env: { ...process.env, GITHUB_ENV: githubEnv, GITHUB_SHA: commit, PRODUCER_SHA256: checksum }, encoding: 'utf8',
  });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(await readFile(githubEnv, 'utf8'), `PACKAGE=${archive}\nPACKAGE_SHA256=${checksum}\n`);
  await unlink(githubEnv);
  await writeFile(archive, 'modified bytes');
  assert.equal(run().status, 1);
  await assert.rejects(readFile(githubEnv), { code: 'ENOENT' });
  await writeFile(archive, bytes);
  await writeFile(join(artifact, 'Git-Khronos_0.1.7_amd64.deb'), bytes);
  assert.equal(run().status, 1);
  await assert.rejects(readFile(githubEnv), { code: 'ENOENT' });
});

test('installed review diagnostics continue within a failed job without publishing qualification evidence', async () => {
  const workflow = (await readFile(join(repositoryRoot, '.github/workflows/linux-package-acceptance.yml'), 'utf8')).replaceAll('\r\n', '\n');
  const [ubuntu, debian] = workflow.split('\n  debian-runtime:\n');
  assert.ok(debian);
  assert.match(ubuntu, /id: package_install/);
  assert.match(ubuntu, /"\${worker\[@\]}" bash tools\/run-native-suites\.sh --expect-package-sha256 "\$PACKAGE_SHA256" "\$PACKAGE" smoke gitlab/);
  assert.match(ubuntu, /Verify installed GitLab refusal and occupied branch handling\n\s+if: \$\{\{ !cancelled\(\) && steps\.package_install\.outcome == 'success' && matrix\.ubuntu == '26\.04' \}\}\n\s+run: bash tools\/run-native-suites\.sh --expect-package-sha256 "\$PACKAGE_SHA256" "\$PACKAGE" gitlab-connect-refused worktrees/);
  assert.match(ubuntu, /Verify the installed app recovers from renderer crashes\n\s+if: \$\{\{ !cancelled\(\) && steps\.package_install\.outcome == 'success' && matrix\.ubuntu == '24\.04' && matrix\.lane == 'runtime' \}\}[\s\S]*?set -o pipefail[\s\S]*?check-installed-x11-launch\.sh --renderer-recovery "\$PACKAGE"[\s\S]*?tee ubuntu-package\/renderer-recovery\.log/);
  assert.match(ubuntu, /path: \|\n(?:\s+[^\n]+\n)*\s+ubuntu-package\/renderer-recovery\.log/);
  const reviews = [...ubuntu.matchAll(/Verify installed workspace and Git workflow reviews \(([^)]+)\)\n\s+if: \$\{\{ !cancelled\(\) && steps\.package_install\.outcome == 'success' && matrix\.ubuntu == '24\.04' && matrix\.lane == '([^']+)' \}\}/g)];
  assert.deepEqual(reviews.map(([, name, lane]) => [name, lane]), [
    ['workspace', 'workspace-review'], ['files', 'file-review'], ['history', 'history-review'],
  ]);
  assert.match(ubuntu, /if: \$\{\{ success\(\) && matrix\.lane == 'publisher' \}\}[\s\S]*?name: debian-candidate-evidence-/);
  assert.match(debian, /fail-fast: \$\{\{ !inputs\.full-diagnostics \}\}/);
  assert.match(debian, /Verify installed GitLab workflows independently of smoke\n\s+if: \$\{\{ !cancelled\(\) && steps\.package_install\.outcome == 'success' \}\}/);
  assert.doesNotMatch(workflow, /\bcontinue-on-error:/);
});

test('only disposable hosted runtime jobs remove the checked Debian build after launcher checks', async () => {
  const workflow = await readFile(join(repositoryRoot, '.github/workflows/linux-package-acceptance.yml'), 'utf8');
  const jobs = workflow.replaceAll('\r\n', '\n').split('\n  debian-runtime:\n');
  assert.equal(jobs.length, 2);
  for (const [i, job] of jobs.entries()) {
    const [before, after, extra] = job.split('      - name: Verify package removal and repository preservation\n');
    assert.ok(after && !extra);
    assert.match(before, /tee ubuntu-package\/installed-launch.log/);
    if (i === 0) assert.ok(after.startsWith("        if: matrix.lane == 'runtime'\n"));
    assert.match(after, /set -o pipefail\s+bash tools\/check-ci-debian-removal.sh --remove-on-disposable-runner "\$PACKAGE" "\$PACKAGE_SHA256" 2>&1 \| tee ubuntu-package\/removal.log/);
    assert.match(after, /name: debian-runtime-reports-[\s\S]*?\n            ubuntu-package\/removal.log\n/);
  }
  if (process.platform !== 'linux') return;
  const script = join(repositoryRoot, 'tools/check-ci-debian-removal.sh');
  for (const [actions, runner, flag] of [['false', 'github-hosted', '--remove-on-disposable-runner'],
    ['true', 'self-hosted', '--remove-on-disposable-runner'], ['true', 'github-hosted', '--help']]) {
    const result = spawnSync('bash', [script, flag, '/nonexistent.deb', '0'.repeat(64)], {
      encoding: 'utf8', env: { PATH: '/usr/bin:/bin', GITHUB_ACTIONS: actions, RUNNER_ENVIRONMENT: runner },
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /disposable GitHub-hosted runner/);
  }
});

test('CI matrices stop at the first required failure unless full diagnostics is selected', async () => {
  for (const [file, matrixCount, callsAcceptance] of [
    ['ci.yml', 2, true],
    ['release.yml', 0, true],
    ['renderer-benchmark.yml', 1, false],
    ['linux-package-acceptance.yml', 2, false],
  ]) {
    const workflow = await readFile(join(repositoryRoot, '.github/workflows', file), 'utf8');
    assert.match(workflow, /full-diagnostics:\n(?:        description: [^\n]+\n)?        type: boolean\n        default: false/, file);
    const policies = Array.from(workflow.matchAll(/^ +fail-fast: (.+)$/gm), ([, policy]) => policy);
    assert.deepEqual(policies, Array(matrixCount).fill('${{ !inputs.full-diagnostics }}'), file);
    if (callsAcceptance) {
      assert.match(workflow, /uses: \.\/\.github\/workflows\/linux-package-acceptance\.yml\n    with:\n      full-diagnostics: \$\{\{ inputs\.full-diagnostics == true \}\}/, file);
    }
  }
});

test('publisher-enabled Jammy acceptance uses independent runtime and publisher lanes', async () => {
  const workflow = await readFile(join(repositoryRoot, '.github/workflows/linux-package-acceptance.yml'), 'utf8');
  const ubuntu = workflow.split('\n  debian-runtime:\n')[0];
  const include = ubuntu.match(/lane: \[runtime\]\s+include: >-\s+\$\{\{ fromJSON\(inputs\.expect-update-trust\s+&& '([^']+)'\s+\|\| '([^']+)'\) \}\}/);
  assert.ok(include, 'Missing release-only lane configuration');
  const jammy = lanes => JSON.parse(lanes).filter(lane => lane.ubuntu === '22.04');
  assert.deepEqual(jammy(include[1]), [{ ubuntu: '22.04', lane: 'publisher' }]);
  assert.deepEqual(jammy(include[2]), []);
  assert.match(ubuntu, /Exercise the installed executable[^\n]*\n\s+if: matrix\.lane == 'runtime'\n\s+run: \|[\s\S]*? smoke gitlab/);
  assert.match(ubuntu, /Verify installed packed-ref refresh[^\n]*\n\s+if: [^\n]*matrix\.lane == 'runtime'/);
  assert.match(ubuntu, /Exercise Git LFS snapshots[^\n]*\n\s+if: [^\n]*matrix\.lane == 'runtime'/);
  assert.match(ubuntu, /id: qualification_lfs\n[\s\S]*?inputs\.expect-update-trust[^\n]*matrix\.ubuntu == '22\.04'[^\n]*\n\s+uses: \.\/\.github\/actions\/qualification-git-lfs/);
  assert.ok(ubuntu.indexOf('Exercise the installed executable') < ubuntu.indexOf('uses: ./.github/actions/qualification-git-lfs'));
  assert.match(ubuntu, /Qualify publisher trust[^\n]*\n\s+if: [^\n]*matrix\.lane == 'publisher'/);
  assert.match(ubuntu, /name: ubuntu-\$\{\{ matrix\.ubuntu \}\}-\$\{\{ matrix\.lane \}\}-/);
});

test('installed Jammy lanes run on Noble in the pinned Jammy container without running the app as root', async () => {
  const workflow = await readFile(join(repositoryRoot, '.github/workflows/linux-package-acceptance.yml'), 'utf8');
  const desktop = await readFile(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
  const image = desktop.match(/image: (buildpack-deps:jammy-curl@sha256:[a-f0-9]{64})/)?.[1];
  assert.ok(image);
  const ubuntu = workflow.split('\n  debian-runtime:\n')[0];
  assert.ok(ubuntu.includes("runs-on: ${{ matrix.ubuntu == '22.04' && 'ubuntu-24.04' || format('ubuntu-{0}', matrix.ubuntu) }}"));
  assert.ok(ubuntu.includes(`container: \${{ matrix.ubuntu == '22.04' && '${image}' || '' }}`));
  assert.match(ubuntu, /Bootstrap the installed Jammy container\n\s+if: matrix\.ubuntu == '22\.04'[\s\S]*?ubuntu:22\.04:amd64:0[\s\S]*?getconf GNU_LIBC_VERSION.*glibc 2\.35/);
  assert.match(ubuntu, /actions\/setup-python@[^\n]*\n\s+if: matrix\.ubuntu != '22\.04'[\s\S]*?actions\/jammy-python\n\s+if: matrix\.ubuntu == '22\.04'/);
  assert.match(ubuntu, /install -d -o "\$JAMMY_NATIVE_USER" -g "\$JAMMY_NATIVE_USER" test-results\/native/);
  const before = (name) => {
    const step = ubuntu.split(`      - name: ${name}\n`)[1]?.split('\n      - ')[0];
    assert.ok(step, name);
    return step;
  };
  for (const [name, executable] of [
    ['Exercise the installed executable with isolated repositories and profile', 'run-native-suites.sh'],
    ['Verify the installed desktop entry and command both render', 'check-installed-x11-launch.sh'],
    ['Verify installed packed-ref refresh under contention', '--suite watcher-refresh'],
    ['Exercise Git LFS snapshots on the exact installed Jammy candidate', 'lfs-counts lfs-snapshot-timeout'],
    ['Qualify publisher trust on the exact installed Jammy candidate', '--suite environment'],
  ]) {
    const step = before(name);
    assert.ok(step.indexOf('runuser -u "$JAMMY_NATIVE_USER" -- env PATH="$PATH"') >= 0, name);
    assert.ok(step.indexOf(executable) > step.indexOf('runuser'), name);
  }
});

test('Git LFS qualification pins the Linux archive and probes the feature before exporting it', async () => {
  const script = await readFile(join(repositoryRoot, '.github/actions/qualification-git-lfs/setup.sh'), 'utf8');
  assert.match(script, /\bversion=\d+\.\d+\.\d+\b/);
  assert.match(script, /\bsha256=[a-f0-9]{64}\b/);
  assert.match(script, /github\.com\/git-lfs\/git-lfs\/releases\/download\//);
  assert.match(script, /chmod 0755 "\$bin"/);
  assert.ok(script.indexOf('sha256sum --check --strict') < script.indexOf('tar -xOzf'));
  assert.ok(script.indexOf('lfs ls-files --json') < script.indexOf('>> "$GITHUB_PATH"'));
});

test('Jammy Python shares the release pin without reusing or modifying the host cache', async () => {
  const version = (await readFile(join(repositoryRoot, '.github/python-version'), 'utf8')).trim();
  const script = await readFile(join(repositoryRoot, '.github/actions/jammy-python/setup.sh'), 'utf8');
  assert.ok(script.includes(`asset=python-${version}-linux-22.04-x64.tar.gz\n`));
  assert.match(script, /\bubuntu:22\.04:amd64\b/);
  assert.match(script, /\bdigest=[a-f0-9]{64}\b/);
  assert.ok(script.indexOf('sha256sum --check') >= 0 && script.indexOf('sha256sum --check') < script.indexOf('tar --extract'));
  assert.match(script, /mktemp -d "\$RUNNER_TEMP\/jammy-python/);
  assert.match(script, /patchelf --set-rpath '\$ORIGIN\/\.\.\/lib'/);
  assert.doesNotMatch(script, /LD_LIBRARY_PATH|RUNNER_TOOL_CACHE/);
  assert.match(script, /GIT_KHRONOS_ACCEPTANCE_PYTHON=%s/);
});

test('release qualification trusts only its checkout and detaches the exact ancestral tag', { skip: process.platform === 'win32' }, async t => {
  const workflow = (await readFile(join(repositoryRoot, '.github/workflows/release.yml'), 'utf8')).replaceAll('\r\n', '\n');
  const step = workflow.match(/- name: Check out the tagged commit\n\s+id: tag\n\s+run: \|\n([\s\S]*?)(?=^      - )/m)?.[1].replace(/^          /gm, '');
  assert.ok(step);
  const root = await realpath(await mkdtemp(join(tmpdir(), 'git-khronos-release-checkout-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const checkout = join(root, 'workspace');
  await mkdir(checkout);
  const tagOutput = join(root, 'output');
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: join(root, 'config'),
    GIT_CONFIG_NOSYSTEM: '1',
    GITHUB_WORKSPACE: checkout,
    GITHUB_OUTPUT: tagOutput,
    RELEASE_TAG: 'v2.3.4',
  };
  const git = (...args) => execFileSync('git', args, { cwd: checkout, env, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.name', 'Release fixture');
  git('config', 'user.email', 'release@example.test');
  git('commit', '--allow-empty', '-qm', 'Tagged source');
  const tagged = git('rev-parse', 'HEAD');
  git('tag', '-a', 'v2.3.4', '-m', 'Reviewed source');
  git('commit', '--allow-empty', '-qm', 'Newer workflow on main');
  const main = git('rev-parse', 'HEAD');
  const unrelated = execFileSync('git', ['commit-tree', git('rev-parse', 'HEAD^{tree}'), '-m', 'Unrelated'], {
    cwd: checkout, env, encoding: 'utf8',
  }).trim();
  git('tag', 'v2.3.5', unrelated);
  const run = (overrides = {}) => spawnSync('bash', ['-c', step], {
    cwd: checkout, env: { ...env, ...overrides }, encoding: 'utf8',
  });
  assert.notEqual(run({ GITHUB_WORKSPACE: root }).status, 0, 'wrong workspace must fail');
  assert.notEqual(run({ RELEASE_TAG: 'v2.3.5' }).status, 0, 'unrelated tag must fail');
  assert.equal(git('rev-parse', 'HEAD'), main);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(git('rev-parse', 'HEAD'), tagged);
  assert.equal(git('rev-parse', '--abbrev-ref', 'HEAD'), 'HEAD');
  assert.equal(await readFile(tagOutput, 'utf8'), `commit=${tagged}\n`);
  assert.ok(git('config', '--global', '--get-all', 'safe.directory').split('\n').every(path => path === checkout));
});

test('release qualification refuses installer and native version drift before building', async t => {
  const workflow = (await readFile(join(repositoryRoot, '.github/workflows/release.yml'), 'utf8')).replaceAll('\r\n', '\n');
  const ci = (await readFile(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8')).replaceAll('\r\n', '\n');
  const producer = ci.split('\n  packaged-build:\n')[1].split('\n  packaged-native-lanes:\n')[0];
  assert.equal(expectJammyContainer(workflow), expectJammyContainer(producer));
  assert.match(workflow, /apt-get install --yes --no-install-recommends[^\n]*\bjq\b/);
  assert.match(workflow, /apt-get install --yes --no-install-recommends[^\n]*\bpython3\b/);
  assert.doesNotMatch(workflow, /actions\/setup-python/);
  assert.match(workflow, /uses: \.\/\.github\/actions\/jammy-python/);
  assert.match(workflow, /apt-get install --yes --no-install-recommends[^\n]*\bgnupg\b[\s\S]*uses: \.\/\.github\/actions\/jammy-git/);
  assert.match(workflow, /pnpm nx run desktop:package-ubuntu[\s\S]*node tools\/check-linux-abi\.mjs[\s\S]*name: debian-candidate-/);
  assert.match(workflow, /- name: Check release tag matches installer and runtime versions\n\s+run: bash tools\/check-debian-release-version\.sh "\$RELEASE_TAG"\n\s+- name: Install Linux build prerequisites/);
  const root = await mkdtemp(join(tmpdir(), 'git-khronos-release-version-gate-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const folder of ['bin', 'apps/desktop/src-tauri', 'packaging/debian']) {
    await mkdir(join(root, folder), { recursive: true });
  }
  await writeFile(join(root, 'bin/cargo'), `#!/bin/sh
test "$*" = 'metadata --no-deps --format-version 1 --offline --locked' || exit 2
cat metadata.json
`, { mode: 0o755 });
  const current = '2.3.4';
  const defaults = { project: current, app: current, changelog: current, desktop: current, core: current };
  const versionFixtures = async (overrides = {}) => {
    const { project, app, changelog, desktop, core } = { ...defaults, ...overrides };
    await writeFile(join(root, 'package.json'), JSON.stringify({ version: project }));
    await writeFile(join(root, 'apps/desktop/src-tauri/tauri.conf.json'), JSON.stringify({ version: app }));
    await writeFile(join(root, 'packaging/debian/changelog'), `git-khronos (${changelog}) unstable; urgency=medium

  * Isolated release gate fixture.

 -- Fixture <fixture@example.test>  Wed, 18 Nov 2026 10:38:17 +0100
`);
    await writeFile(join(root, 'metadata.json'), JSON.stringify({ packages: [
      { name: 'git-khronos-desktop', version: desktop },
      { name: 'git-khronos-git-core', version: core },
    ] }));
  };
  const run = (tag = `v${current}`) => spawnSync('bash', [join(repositoryRoot, 'tools/check-debian-release-version.sh'), tag], {
    cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}` },
  });
  await versionFixtures();
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr || valid.stdout);
  assert.equal(run('v2.3.4-rc.1').status, 2);
  for (const [field, source] of [
    ['project', 'package.json'], ['app', 'tauri.conf.json'], ['changelog', 'Debian-changelog'],
    ['desktop', 'git-khronos-desktop'], ['core', 'git-khronos-git-core'],
  ]) {
    await versionFixtures({ [field]: '2.3.5' });
    const bad = run();
    assert.equal(bad.status, 1);
    assert.ok(bad.stdout.includes(`::error::${source} version 2.3.5 does not match release tag v2.3.4.`), bad.stdout);
  }
});

test('Debian package recommends the updater authorization launcher without requiring it', async () => {
  const config = JSON.parse(await readFile(join(repositoryRoot, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
  const jammy = JSON.parse(await readFile(join(repositoryRoot, 'packaging/linux/ubuntu-jammy.conf.json'), 'utf8'));
  const effectiveDeb = { ...config.bundle.linux.deb, ...jammy.bundle.linux.deb };
  for (const deb of [config.bundle.linux.deb, effectiveDeb]) {
    assert.ok(deb.recommends.includes('pkexec'));
    assert.ok(deb.recommends.includes('x-terminal-emulator'));
    assert.ok(!deb.depends.some(dep => /^pkexec\b/.test(dep)));
  }
});

test('RPM uses a rich Git requirement and the URI-aware desktop launcher', async () => {
  const config = JSON.parse(await readFile(join(repositoryRoot, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
  const { rpm, deb } = config.bundle.linux;
  // The bundler emits each string as a requirement name, not a parsed version tuple.
  assert.ok(rpm.depends.includes('(git-core >= 2.39 and /usr/bin/git)'));
  assert.ok(!rpm.depends.some(value => /^git-core\s/.test(value)));
  assert.ok(rpm.depends.includes('libssl.so.3()(64bit)'));
  assert.ok(rpm.depends.includes('libcrypto.so.3()(64bit)'));
  assert.equal(rpm.desktopTemplate, deb.desktopTemplate);
});

test('the graphics compatibility action leaves the default launcher and URI routing unchanged', async () => {
  const desktop = await readFile(join(repositoryRoot, 'packaging/linux/git-khronos.desktop.hbs'), 'utf8');
  const [main, action] = desktop.trim().split('\n\n');
  assert.match(main, /^Exec=git-khronos %U$/m);
  assert.match(main, /^MimeType=x-scheme-handler\/git-khronos;$/m);
  assert.match(main, /^Actions=GraphicsCompatibility;$/m);
  assert.equal(action, '[Desktop Action GraphicsCompatibility]\n'
    + 'Name=Launch in Graphics Compatibility Mode\n'
    + 'Exec=env WEBKIT_DISABLE_COMPOSITING_MODE=1 git-khronos');
});

test('Desktop CI runs independent static and behavioral checks without weakening the aggregate gate', async () => {
  const ci = (await readFile(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8')).replaceAll('\r\n', '\n');
  const [statics, tail] = ci.split('\n  linux-static:\n')[1].split('\n  linux-checks:\n');
  const tests = tail.split('\n  renderer:\n')[0];
  for (const job of [statics, tests]) {
    assert.doesNotMatch(job, /^\s*needs:/m);
    assert.match(job, /uses: \.\/\.github\/actions\/linux-ci-checks/);
  }
  assert.match(statics, /rust-cache-prefix: static-line-tables-v1/);
  assert.match(tests, /rust-cache-prefix: checks-line-tables-v1/);
  assert.match(statics, /pnpm nx run desktop:build:production/);
  assert.match(statics, /pnpm nx run-many -t check -p contracts desktop/);
  assert.match(tests, /pnpm nx run desktop:test --output-style=static --skipNxCache/);
  assert.match(tests, /discard_large_nested_untracked_batch_and_recover_exact_bytes/);
  assert.doesNotMatch(tests, /pnpm nx run-many -t check/);
  const gateJob = ci.split('\n  checks:\n')[1].split('\n  packaged-regressions:\n')[0];
  assert.match(gateJob, /name: Checks and renderer acceptance\n\s+needs: \[linux-static, linux-checks, renderer\]\n\s+if: always\(\)/);
  const gate = gateJob.split('        run: |\n')[1]?.replace(/^          /gm, '');
  assert.ok(gate);
  const allPassed = { STATIC_RESULT: 'success', CHECKS_RESULT: 'success', RENDERER_RESULT: 'success' };
  assert.equal(spawnSync('bash', ['-c', gate], { env: { ...process.env, ...allPassed }}).status, 0);
  for (const key of Object.keys(allPassed)) {
    assert.equal(spawnSync('bash', ['-c', gate], { env: { ...process.env, ...allPassed, [key]: 'failure' }}).status, 1);
  }
});

test('Debian package recommends git-email for mail submission without requiring it', async () => {
  const config = JSON.parse(await readFile(join(repositoryRoot, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
  const jammy = JSON.parse(await readFile(join(repositoryRoot, 'packaging/linux/ubuntu-jammy.conf.json'), 'utf8'));
  const effectiveDeb = { ...config.bundle.linux.deb, ...jammy.bundle.linux.deb };
  for (const deb of [config.bundle.linux.deb, effectiveDeb]) {
    assert.equal(deb.recommends.filter(dep => dep === 'git-email').length, 1);
    assert.ok(!deb.depends.some(dep => /^git-email\b/.test(dep)));
  }
});

test('offline installer verification requires publisher proof and exact authenticated release identity', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-installer-verification-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const name = 'Git-Khronos_0.1.6_amd64.deb';
  const archive = join(root, name);
  const key = join(root, 'publisher.pub');
  const sidecar = join(root, name + '.sig');
  const scratch = join(root, 'scratch');
  await mkdir(scratch);
  const encoded = value => Buffer.from(value).toString('base64');
  await writeFile(archive, 'qualified package bytes');
  await writeFile(sidecar, encoded('fixture signature'));
  await writeFile(key, encoded('trusted publisher'));
  await writeFile(join(root, 'minisign'), `#!/bin/sh
set -eu
test "$1 $2 $4 $6" = '-VQ -m -x -p'
test "$(cat "$3")" = 'qualified package bytes'
test "$(cat "$5")" = 'fixture signature'
test "$(cat "$7")" = 'trusted publisher'
printf '%s\\n' "$FIXTURE_COMMENT"
`, { mode: 0o755 });
  const comment = `timestamp:1795821739\tfile:${name}\tversion:0.1.6`;
  const run = (tag = 'v0.1.6', trustedComment = comment) => spawnSync(
    'bash', [join(repositoryRoot, 'tools/verify-signed-debian-installer.sh'), tag, name, key],
    { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${root}:${process.env.PATH}`, FIXTURE_COMMENT: trustedComment, TMPDIR: scratch } },
  );
  const success = run();
  assert.equal(success.status, 0, success.stderr || success.stdout);
  assert.match(success.stdout, /Verified publisher signature/);
  for (const wrongIdentity of [
    comment.replace('version:0.1.6', 'version:0.1.7'),
    comment.replace(name, 'a-different-file.deb'),
  ]) {
    const bad = run('v0.1.6', wrongIdentity);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /authenticated filename or version/);
  }
  assert.equal(run('v0.1.7').status, 1);
  assert.equal(run('v0.1.6-beta').status, 2);
  await writeFile(archive, 'substituted bytes');
  const tampered = run();
  assert.equal(tampered.status, 1);
  assert.match(tampered.stderr, /Publisher signature verification failed/);
  await unlink(sidecar);
  assert.match(run().stderr, /adjacent .deb.sig/);
  assert.deepEqual(await readdir(scratch), [], 'temporary verification files must be removed');
});

test('signer only signs qualified bytes and never replaces a sidecar', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-qualified-signer-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const archive = join(root, 'Git-Khronos_0.1.6_amd64.deb');
  const fixture = 'qualified bytes';
  const digest = createHash('sha256').update(fixture).digest('hex');
  await writeFile(archive, fixture);
  const marker = join(root, 'signer-called');
  const keyFile = join(root, 'fixture.key');
  await writeFile(keyFile, 'fixture key file');
  await writeFile(join(root, 'pnpm'), `#!/bin/sh
set -eu
test "$#" = 7
test "$1 $2 $3 $4 $5 $6" = 'exec tauri signer sign --app-version 0.1.6'
test "$TAURI_SIGNING_PRIVATE_KEY" = fixture-private-key
test "$(cat "$7")" = 'qualified bytes'
touch "$FIXTURE_MARKER"
echo "$TAURI_SIGNING_PRIVATE_KEY" >&2
printf '%s' 'public signature' > "$7.sig"
if [ "$FIXTURE_MUTATE" = true ]; then printf '%s' 'changed' > "$7"; fi
`, { mode: 0o755 });
  const run = (sha, mutate = '') => spawnSync('bash', ['tools/sign-qualified-debian.sh', archive, sha, 'v0.1.6'], {
    encoding: 'utf8', env: { ...process.env, PATH: `${root}:${process.env.PATH}`,
      TAURI_SIGNING_PRIVATE_KEY: 'fixture-private-key', TAURI_SIGNING_PRIVATE_KEY_PATH: '',
      FIXTURE_MARKER: marker, FIXTURE_MUTATE: mutate },
  });
  const wrong = run('0'.repeat(64));
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /does not match the qualified SHA-256/);
  await assert.rejects(stat(marker), { code: 'ENOENT' });
  const prompt = sha => spawnSync('bash', ['tools/sign-qualified-debian.sh',
    '--prompt', keyFile, archive, sha, 'v0.1.6'], { encoding: 'utf8' });
  assert.match(prompt('0'.repeat(64)).stderr, /does not match the qualified SHA-256/);
  assert.match(prompt(digest).stderr, /Open a terminal/);
  await assert.rejects(stat(marker), { code: 'ENOENT' });
  const changed = run(digest, 'true');
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /Installer changed/);
  await assert.rejects(stat(archive + '.sig'), { code: 'ENOENT' });
  const good = run(digest);
  assert.equal(good.status, 0, good.stderr);
  assert.doesNotMatch(good.stdout + good.stderr, /fixture-private-key/);
  assert.equal(await readFile(archive + '.sig', 'utf8'), 'public signature');
  await writeFile(archive + '.sig', 'existing signature');
  assert.match(run(digest).stderr, /Refusing to replace/);
  assert.equal(await readFile(archive + '.sig', 'utf8'), 'existing signature');
  assert.equal(await readFile(archive, 'utf8'), fixture);
});

test('desktop project signatures bind exact package names, architectures and reviewed bytes', t => {
  if (process.platform !== 'linux' || spawnSync('minisign', ['-v']).status !== 0) {
    return t.skip('requires Linux and Minisign');
  }
  execFileSync('python3', ['-I', join(repositoryRoot, 'tools/project_signing_test.py')]);
});

test('task sign wrapper selects one qualified download and rejects ambiguity or mismatched evidence', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-sign-download-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tools = join(root, 'tools');
  await mkdir(tools);
  const wrapper = join(repositoryRoot, 'tools/sign-downloaded-release.sh');
  await writeFile(join(tools, 'check-debian-candidate-run.mjs'), `
    const [mode, dir, report, tag] = process.argv.slice(2);
    if (mode !== '--inventories' || !dir.endsWith('/candidate') ||
        report !== dir + '-notices/debian-notice-coverage.json' || !['v0.1.6', 'v0.1.7'].includes(tag)) process.exit(6);
    if (process.env.OWNED_INVENTORIES === 'stale') process.exit(7);
  `);
  await writeFile(join(tools, 'check-debian-update-evidence.mjs'), 'console.log(process.env.OWNED_QUALIFIED_DIGEST);');
  await writeFile(join(tools, 'report-installed-acceptance.mjs'),
    'if (process.argv.at(-2) !== "--reports-dir" || process.env.OWNED_MATRIX === "missing") process.exit(8);');
  await writeFile(join(tools, 'sign-qualified-debian.sh'), '#!/bin/bash\nprintf "signer: %s\\n" "$@"\n');
  const digest = 'a'.repeat(64);
  const candidate = 'Git-Khronos_0.1.6_amd64.deb';
  const create = async (id, filename = candidate) => {
    const directory = join(root, 'target/local-review/hosted-release-integration', id, 'qualified download');
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'qualified-package.sha256'), `${digest}  ${filename}\n`);
    return directory;
  };
  const run = (args = [], evidenceDigest = digest, matrix = 'complete', inventories = 'current') => spawnSync('bash', [wrapper, ...args], {
    cwd: root, encoding: 'utf8', env: { ...process.env, HOME: root, OWNED_QUALIFIED_DIGEST: evidenceDigest, OWNED_MATRIX: matrix, OWNED_INVENTORIES: inventories },
  });
  assert.match(run().stderr, /No unsigned qualified release found/);
  assert.match(run(['appimage']).stderr, /Usage: task sign -- appimage/);
  const selected = await create('run-1');
  const one = run();
  assert.equal(one.status, 0, one.stderr);
  assert.match(one.stdout, /signer: v0\.1\.6/);
  assert.ok(one.stdout.includes('qualified download/candidate/' + candidate));
  const second = await create('run-2');
  assert.match(run().stderr, /Expected exactly one/);
  const newestName = 'Git-Khronos_0.1.7_amd64.deb';
  const newest = await create('run-3', newestName);
  const byTag = run(['v0.1.7']);
  assert.equal(byTag.status, 0, byTag.stderr);
  assert.match(byTag.stdout, /signer: v0\.1\.7/);
  assert.ok(byTag.stdout.includes(join('run-3', 'qualified download', 'candidate', newestName)));
  assert.match(run(['v0.1.6']).stderr, /Expected exactly one/);
  assert.match(run(['v0.1.8']).stderr, /No unsigned qualified release found for v0\.1\.8/);
  await mkdir(join(newest, 'candidate'));
  await writeFile(join(newest, 'candidate', newestName + '.sig'), 'existing public signature');
  assert.match(run(['v0.1.7']).stderr, /No unsigned qualified release found for v0\.1\.7/);
  assert.equal(run([selected]).status, 0);
  await mkdir(join(selected, 'candidate'));
  await writeFile(join(selected, 'candidate', candidate + '.sig'), 'existing public signature');
  assert.ok(run().stdout.includes(join('run-2', 'qualified download', 'candidate', candidate)));
  assert.ok(!run().stdout.includes(join('run-1', 'qualified download', 'candidate', candidate)));
  await mkdir(join(second, 'candidate'));
  await writeFile(join(second, 'candidate', candidate + '.sig'), 'another public signature');
  assert.match(run().stderr, /No unsigned qualified release found/);
  const mismatch = run([selected], 'b'.repeat(64));
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /evidence and saved checksum disagree/);
  assert.equal(mismatch.stdout, '');
  const stale = run([selected], digest, 'complete', 'stale');
  assert.equal(stale.status, 7);
  assert.equal(stale.stdout, '');
  const missingMatrix = run([selected], digest, 'missing');
  assert.equal(missingMatrix.status, 8);
  assert.equal(missingMatrix.stdout, '');
  await writeFile(join(selected, 'qualified-package.sha256'), `${digest}  ../${candidate}\n`);
  assert.match(run([selected]).stderr, /Invalid qualified package checksum record/);
});

test('release notes link source, build recipe and notices at the verified commit', async t => {
  const workflow = (await readFile(join(repositoryRoot, '.github/workflows/publish-signed-debian.yml'), 'utf8')).replaceAll('\r\n', '\n');
  const script = workflow.match(/^          source_base=.*? >> "\$notes"/ms)?.[0];
  assert.ok(script);
  const root = await mkdtemp(join(tmpdir(), 'gk-release-notes-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const notes = join(root, 'notes.md');
  const commit = 'a'.repeat(40);
  await writeFile(notes, 'Changelog\n');
  execFileSync('bash', ['-euc', script], {
    env: { ...process.env, notes, TAG_COMMIT: commit, GITHUB_REPOSITORY: 'owner/project' },
  });
  const text = await readFile(notes, 'utf8');
  assert.ok(text.startsWith('Changelog\n'));
  for (const path of [`archive/${commit}.tar.gz`, `blob/${commit}/.github/workflows/release.yml`,
    `blob/${commit}/THIRD_PARTY_NOTICES.md`]) {
    assert.ok(text.includes(`(https://github.com/owner/project/${path})`));
  }
});

test('publication fails closed without reviewer protection and a main-only branch policy', async t => {
  const workflow = (await readFile(join(repositoryRoot, '.github/workflows/publish-signed-debian.yml'), 'utf8')).replaceAll('\r\n', '\n');
  const [verify, publish] = workflow.split('\n  publish:\n');
  assert.match(publish, /gh release create "\$RELEASE_TAG"[\s\S]*?--title "\$version"/);
  assert.match(publish, /assets=\("\$deb" "\$deb\.sig"/);
  assert.match(publish, /sha256sum -- "\$\{assets\[@\]\}" \| cmp -- SHA256SUMS/);
  assert.match(publish, /latest\.json \| cmp -- "\$deb\.sig"/);
  const preflight = verify.match(/- name: Require a reviewer-protected main-only release environment before publication\n([\s\S]*?)(?=      - name:)/)?.[1];
  assert.ok(preflight);
  assert.match(preflight, /if: vars\.GIT_KHRONOS_SIGNED_PUBLICATION_ENABLED == 'true' && !inputs\.verification_only/);
  assert.match(publish, /needs: verify[\s\S]*?environment: signed-release[\s\S]*?actions: read/);
  assert.match(publish, /if: >-\n\s*!cancelled\(\) && needs\.verify\.result == 'success' &&\n\s*vars\.GIT_KHRONOS_SIGNED_PUBLICATION_ENABLED == 'true' && !inputs\.verification_only\n/);
  const step = preflight.split('        run: |\n')[1]?.replace(/^          /gm, '');
  assert.ok(step);
  const lastGuard = publish.match(/          # A missing environment[\s\S]*?\n(          environment=[\s\S]*?)\n          gh release create/)?.[1];
  assert.ok(lastGuard, 'Check protection again before publishing');
  const guards = [step, 'set -euo pipefail\n' + lastGuard.replace(/^          /gm, '')];
  const root = await mkdtemp(join(tmpdir(), 'git-khronos-release-protection-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'gh'), `#!/bin/sh
test "$1" = api && test "$#" -eq 2 || exit 9
test "$STATUS" = ok || exit 1
case "$2" in
  repos/Git-Khronos/Git-Khronos/environments/signed-release) printf '%s\n' "$REPLY" ;;
  'repos/Git-Khronos/Git-Khronos/environments/signed-release/deployment-branch-policies?per_page=2') printf '%s\n' "$POLICIES" ;;
  *) exit 9 ;;
esac
`, { mode: 0o755 });
  for (const guard of guards) {
    const main = { type: 'branch', name: 'main' };
    const run = (info, STATUS = 'ok', rules = [main]) => spawnSync('bash', ['-c', guard], { encoding: 'utf8', env: {
      ...process.env, PATH: `${root}:${process.env.PATH}`, GITHUB_REPOSITORY: 'Git-Khronos/Git-Khronos', STATUS, REPLY: JSON.stringify(info),
      POLICIES: JSON.stringify({ total_count: rules.length, branch_policies: rules }),
    } });
    const good = { name: 'signed-release', protection_rules: [{ type: 'required_reviewers', reviewers: [{ type: 'Team' }] }],
      deployment_branch_policy: { custom_branch_policies: true, protected_branches: false } };
    const accepted = run(good);
    assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout);
    for (const bad of [
      run(good, 'unavailable'),
      run({ ...good, name: 'unrelated' }),
      run({ ...good, protection_rules: [] }),
      run({ ...good, protection_rules: [{ type: 'wait_timer' }] }),
      run({ ...good, protection_rules: [{ type: 'required_reviewers', reviewers: [] }] }),
    ]) {
      assert.equal(bad.status, 1);
      assert.match(bad.stdout, /::error::.*reviewer/i);
      assert.doesNotMatch(bad.stdout, /Team/);
    }
    for (const bad of [
      run({ ...good, deployment_branch_policy: null }),
      run(good, 'ok', [{ ...main, type: 'tag' }]),
      run(good, 'ok', [main, { ...main, name: 'dev' }]),
      run(good, 'ok', []),
    ]) {
      assert.equal(bad.status, 1);
      assert.match(bad.stdout, /::error::.*exactly one branch policy for main/);
    }
  }
});

test('signed publication requires installed reports and the exact archive from the selected candidate attempt', async t => {
  const runtime = await readFile(join(repositoryRoot, '.github/workflows/linux-package-acceptance.yml'), 'utf8');
  const publish = await readFile(join(repositoryRoot, '.github/workflows/publish-signed-debian.yml'), 'utf8');
  for (const platform of ['ubuntu', 'debian']) {
    assert.ok(runtime.includes(`debian-runtime-reports-\${{ github.run_attempt }}-${platform}-`));
  }
  assert.equal((runtime.match(/path: \|\s+test-results\/native\/\*\*\/report\.json\s+test-results\/native\/abi-runtime\.json\s+test-results\/native\/installed-launch\.log\s+test-results\/native\/removal\.log/g) ?? []).length, 2);
  assert.equal(runtime.split('cp ubuntu-package/{abi-runtime.json,installed-launch.log,removal.log} test-results/native/').length, 3);
  for (const script of ['download-qualified-debian.sh', 'sign-downloaded-release.sh']) {
    const body = await readFile(join(repositoryRoot, 'tools', script), 'utf8');
    assert.match(body, /--verify-release [^\n]*\\\n[^\n]*--hosted-candidate "[^"]+\/candidate\/candidate\.json" "\$package" --reports-dir/);
  }
  assert.ok(publish.includes('pattern: debian-runtime-reports-${{ steps.candidate.outputs.attempt }}-*'));
  const beforeStaging = publish.split('name: Prepare and reverify exactly the assets to upload')[0];
  assert.match(beforeStaging, /report-installed-acceptance\.mjs --verify-release[\s\S]*?--hosted-candidate candidate\/candidate\.json [^\n]*--reports-dir candidate-matrix/);
  assert.match(beforeStaging, /--reports-dir candidate-matrix[\s\S]*?id: qualified-bytes[\s\S]*?check-debian-update-evidence\.mjs --release-package[\s\S]*?candidate-evidence\/report\.json/);
  assert.ok(publish.includes('package-sha256: ${{ steps.qualified-bytes.outputs.sha256 }}'));
  assert.ok(publish.includes('GIT_KHRONOS_QUALIFIED_PACKAGE_SHA256: ${{ needs.qualify.outputs.package-sha256 }}'));
  assert.match(publish, /  verify:\n\s+name: [^\n]+\n\s+needs: \[qualify, sign\]/);
  const qualification = publish.split('  sign:\n')[0];
  assert.doesNotMatch(qualification, /secrets\.|contents: write|environment: signed-release/);
  assert.match(beforeStaging, /name: Recheck the transferred archive[\s\S]*?needs\.qualify\.outputs\.package-sha256[\s\S]*?sha256sum --check --strict/);
  const script = beforeStaging.match(/name: Recheck the transferred archive[^\n]*\n[\s\S]*?run: \|\n([\s\S]*?)(?=      - uses:)/)?.[1]
    .replace(/^          /gm, '');
  assert.ok(script);
  const root = await mkdtemp(join(tmpdir(), 'gk-release-archive-recheck-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'candidate'));
  const file = join(root, 'candidate/Git-Khronos_0.1.6_amd64.deb');
  const bytes = 'qualified workspace fixture';
  const hash = data => createHash('sha256').update(data).digest('hex');
  const checksum = hash(bytes);
  const names = ['Git-Khronos_0.1.6_amd64.deb', 'Git-Khronos_0.1.6_amd64.cdx.json', 'Git-Khronos_0.1.6_source.cdx.json'];
  const evidence = { archiveSha256: checksum, link: { unattributedRanges: 115 }, sourceInventorySha256: hash('source scan') };
  const artifact = JSON.stringify({
    bomFormat: 'CycloneDX',
    metadata: { component: { name: names[0], type: 'file', version: 'sha256:' + checksum, 'bom-ref': 'archive' } },
    components: [{ 'bom-ref': 'payload:/usr/bin/git-khronos', properties: [
      { name: 'gk:debian:notice-coverage-sha256', value: hash(JSON.stringify(evidence)) },
    ] }],
  });
  const contents = [bytes, artifact, 'source scan'];
  const manifest = values => values.map((value, i) => hash(value) + '  ' + names[i] + '\n').join('');
  const sums = join(root, 'candidate/SHA256SUMS');
  const notices = join(root, 'candidate-notices/debian-notice-coverage.json');
  await mkdir(join(root, 'tools'));
  for (const name of ['check-debian-candidate-run.mjs', 'scope-debian-artifact-inventory.mjs', 'cli-entry.mjs']) {
    await copyFile(join(repositoryRoot, 'tools', name), join(root, 'tools', name));
  }
  const output = join(root, 'output');
  const report = { ...evidence, artifactInventorySha256: hash(artifact) };
  await mkdir(join(root, 'candidate-notices'));
  await writeFile(notices, JSON.stringify(report));
  const env = { ...process.env, RELEASE_TAG: 'v0.1.6', GITHUB_OUTPUT: output };
  const gate = qualification.match(/id: inventories\n +run: \|\n([\s\S]*?)(?=      - name:)/)?.[1].replace(/^          /gm, '');
  assert.ok(gate);
  assert.ok(qualification.includes('name: debian-notice-coverage-${{ steps.candidate.outputs.attempt }}'));
  assert.ok(publish.includes('QUALIFIED_INVENTORIES: ${{ needs.qualify.outputs.inventories-sha256 }}'));
  const qualify = async values => {
    for (const [i, value] of values.entries()) await writeFile(join(root, 'candidate', names[i]), value);
    await writeFile(sums, manifest(values));
    return spawnSync('bash', ['-c', gate], { cwd: root, env }).status;
  };
  assert.equal(await qualify(contents), 0);
  const approved = hash(manifest(contents));
  assert.equal(await readFile(output, 'utf8'), 'sha256=' + approved + '\n');
  const check = () => spawnSync('bash', ['-c', script], { cwd: root,
    env: { ...env, QUALIFIED_SHA256: checksum, QUALIFIED_INVENTORIES: approved } }).status;
  assert.equal(check(), 0);
  // Even a fresh, internally consistent candidate manifest cannot replace
  // the separately retained archive or either reviewed inventory.
  for (const i of [0, 1, 2]) {
    assert.notEqual(await qualify(contents.with(i, 'substitute')), 0);
    assert.notEqual(check(), 0);
  }
  for (const link of [undefined, { unattributedRanges: 0 }]) {
    await writeFile(notices, JSON.stringify({ ...report, link }));
    assert.notEqual(await qualify(contents), 0);
  }
  await writeFile(notices, JSON.stringify({ ...report, artifactInventorySha256: undefined }));
  assert.notEqual(await qualify(contents), 0);
  assert.equal(await readFile(output, 'utf8'), 'sha256=' + approved + '\n');
  await writeFile(file, 'replaced workspace fixture');
  assert.equal(check(), 1);
});

test('hosted release signing is opt-in, isolated, and cannot fall back after failure', async () => {
  const workflow = (await readFile(join(repositoryRoot, '.github/workflows/publish-signed-debian.yml'), 'utf8')).replaceAll('\r\n', '\n');
  const [qualify, afterQualification] = workflow.split('\n  sign:\n');
  const [sign, verify] = afterQualification.split('\n  verify:\n');
  assert.doesNotMatch(qualify + verify, /secrets\.TAURI_SIGNING_PRIVATE_KEY/);
  assert.doesNotMatch(sign, /contents: write|gh release create/);
  assert.match(sign, /needs: qualify[\s\S]*?environment: signed-release-signer/);
  assert.match(sign, /Verify signer protection and that the release tag has not moved[\s\S]*?test "\$remote_commit" = "\$TAG_COMMIT"[\s\S]*?secrets\.TAURI_SIGNING_PRIVATE_KEY/);
  assert.match(sign, /path: \$\{\{ runner\.temp \}\}\/package\.sig/);
  assert.match(verify, /inputs\.hosted_signing && needs\.sign\.result == 'success'/);
  assert.match(verify, /!inputs\.hosted_signing && needs\.sign\.result == 'skipped'/);
  assert.match(verify, /artifact-ids: \$\{\{ needs\.sign\.outputs\.artifact-id \}\}/);
  const gate = qualify.match(/name: Require exactly one signing mode[^\n]*\n[\s\S]*?run: \|\n([\s\S]*?)(?=      - name:)/)?.[1]
    .replace(/^          /gm, '');
  assert.ok(gate);
  for (const [HOSTED, HOSTED_ENABLED, OFFLINE_SIGNATURE, expected] of [
    ['true', 'true', '', 0], ['true', 'false', '', 1], ['true', 'true', 'fixture', 1],
    ['false', 'false', 'fixture', 0], ['false', 'true', '', 1], ['false', 'true', ' ', 1],
  ]) {
    const result = spawnSync('bash', ['-c', gate], { env: { ...process.env, HOSTED, HOSTED_ENABLED, OFFLINE_SIGNATURE } });
    assert.equal(result.status, expected);
  }
});

test('installed CI pins producer archives and separately verifies publisher manifests', async t => {
  const workflow = (await readFile(new URL('../.github/workflows/linux-package-acceptance.yml', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const blocks = [...workflow.matchAll(/^      - name: Verify the build job's exact artifact checksums\n((?:^ {8}.*\n)+)/gm)];
  assert.equal(blocks.length, 2);
  // A slim image without Git would receive a source archive rather than a Git checkout.
  const debianJob = workflow.slice(workflow.indexOf('image: debian:'));
  const checkout = debianJob.indexOf('uses: actions/checkout@');
  assert.ok(checkout > 0);
  assert.match(debianJob.slice(0, checkout), /apt-get install [^\n]*\bgit\b/);
  assert.ok(checkout < debianJob.indexOf("Verify the build job's exact artifact checksums"));
  const [ubuntu, debian] = blocks.map(match => match[1].replace(/^[ \t]*#[^\n]*\n/gm, ''));
  assert.equal(ubuntu, debian);
  assert.match(blocks[0][1], /PRODUCER_SHA256: \$\{\{ inputs\.package-sha256 \}\}/);
  assert.match(blocks[0][1], /EXPECTED_COMMIT: \$\{\{ inputs\.ref \}\}/);
  assert.match(blocks[0][1], /PUBLISHER_ARCHIVE: \$\{\{ inputs\.expect-update-trust \}\}/);
  const script = blocks[0][1].split('        run: |\n')[1]?.replace(/^          /gm, '');
  assert.ok(script, 'Missing the installed-package verification script');
  for (const line of workflow.split('\n').filter(line => /tools\/run-native-suites\.sh|--installed --package/.test(line))) {
    assert.match(line, /--expect-package-sha256 "\$(PACKAGE_SHA256|4)"/);
  }
  const root = await mkdtemp(join(tmpdir(), 'gk-installed-archive-handoff-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const artifact = join(root, 'ubuntu-package');
  await mkdir(artifact);
  const commit = await preparePackageIdentityFixture(root);
  const name = 'Git-Khronos_0.1.6_amd64.deb';
  const digest = createHash('sha256').update('owned Debian package').digest('hex');
  const other = createHash('sha256').update('owned SBOM').digest('hex');
  await writeFile(join(artifact, name), 'owned Debian package');
  await writeFile(join(artifact, 'package.cdx.json'), 'owned SBOM');
  await writeFile(join(artifact, 'SOURCE_COMMIT'), `${commit}\n`);
  const envFile = join(root, 'github-env');
  const run = (publisher, producerSha256) => spawnSync('bash', ['-c', script], {
    cwd: root, encoding: 'utf8',
    env: { ...process.env, GITHUB_ENV: envFile, EXPECTED_COMMIT: commit,
      PUBLISHER_ARCHIVE: publisher, PRODUCER_SHA256: producerSha256 },
  });
  const expectedEnv = `PACKAGE=${join(artifact, name)}\nPACKAGE_SHA256=${digest}\n`;
  const manifest = join(artifact, 'SHA256SUMS');
  await writeFile(manifest, `${digest}  ${name}\n`);
  for (const publisher of ['false', 'true']) {
    const result = run(publisher, digest);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(await readFile(envFile, 'utf8'), expectedEnv);
    await unlink(envFile);
  }
  for (const [publisher, producer] of [['false', ''], ['false', other], ['true', other]]) {
    const result = run(publisher, producer);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /producer job/);
    await assert.rejects(readFile(envFile), { code: 'ENOENT' });
  }
  await writeFile(manifest, `${other}  package.cdx.json\n${digest}  ${name}\n`);
  const valid = run('true', '');
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(await readFile(envFile, 'utf8'), expectedEnv);
  await unlink(envFile);
  await writeFile(manifest, `${other}  package.cdx.json\n`);
  assert.notEqual(run('true', '').status, 0);
  await assert.rejects(readFile(envFile), { code: 'ENOENT' });
});

async function ubuntuSourcesFixture(root) {
  const helper = (await readFile(join(repositoryRoot, 'tools/ci-ubuntu-sources.sh'), 'utf8'))
    .replace('/etc/os-release', '"$RUNNER_TEMP/os-release"')
    .replace('/usr/share/keyrings/ubuntu-archive-keyring.gpg', '"$RUNNER_TEMP/keyring"')
    .replace('/etc/apt/sources.list.d/ubuntu.sources', '"$RUNNER_TEMP/ubuntu.sources"');
  await mkdir(join(root, 'tools'));
  await writeFile(join(root, 'tools/ci-ubuntu-sources.sh'), helper);
  await writeFile(join(root, 'keyring'), 'fixture');
  await writeFile(join(root, 'bin/dpkg'),
    '#!/bin/sh\n[ "$1" = --print-architecture ] && printf "%s\\n" "${FIXTURE_ARCH:-amd64}"\n', { mode: 0o755 });
  return (version = '24.04', codename = 'noble', id = 'ubuntu') =>
    writeFile(join(root, 'os-release'), `ID=${id}\nVERSION_ID="${version}"\nVERSION_CODENAME=${codename}\n`);
}

test('Ubuntu CI builds a scoped source file only on supported runners without ubuntu.sources', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk ubuntu sources '));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'bin'));
  const release = await ubuntuSourcesFixture(root);
  const env = { ...process.env, RUNNER_TEMP: root, PATH: `${root}/bin${delimiter}${process.env.PATH}` };
  const run = (version = '24.04', arch = 'amd64') => spawnSync('bash', ['tools/ci-ubuntu-sources.sh', version],
    { cwd: root, encoding: 'utf8', env: { ...env, FIXTURE_ARCH: arch } });
  for (const [version, codename] of [['24.04', 'noble'], ['26.04', 'resolute']]) {
    await release(version, codename);
    const result = run(version);
    assert.equal(result.status, 0, result.stderr);
    const path = result.stdout.trim();
    assert.equal(dirname(path), root);
    assert.match(path, /\.sources$/);
    assert.equal(await readFile(path, 'utf8'), [
      'Types: deb', 'URIs: https://archive.ubuntu.com/ubuntu/',
      `Suites: ${codename} ${codename}-updates ${codename}-security`,
      'Components: main universe', 'Architectures: amd64', `Signed-By: ${root}/keyring`, '',
    ].join('\n'));
    await unlink(path);
  }
  assert.notEqual(run().status, 0, 'wrong matrix release');
  await release('24.04', 'noble', 'debian');
  assert.notEqual(run().status, 0);
  await release('24.04', 'resolute');
  assert.notEqual(run().status, 0);
  await release();
  assert.notEqual(run('24.04', 'arm64').status, 0);
  const keyring = join(root, 'keyring');
  await writeFile(keyring, '');
  assert.notEqual(run().status, 0);
  await unlink(keyring);
  assert.notEqual(run().status, 0);
  assert.ok(!(await readdir(root)).some(name => name.endsWith('.sources')));
});

test('Linux runtime CI provisions authenticated X11, D-Bus and matching WebDriver packages', async (t) => {
  const workflow = (await readFile(join(repositoryRoot, '.github/workflows/linux-package-acceptance.yml'), 'utf8')).replaceAll('\r\n', '\n');
  assert.equal((workflow.match(/USE_SHARED_WEBDRIVER: \$\{\{ inputs\.shared-webdriver-artifact != '' && !inputs\.expect-update-trust \}\}/g) ?? []).length, 2);
  assert.equal((workflow.match(/bash tools\/install-ci-webdriver\.sh "\$RUNNER_TEMP\/shared-webdriver"/g) ?? []).length, 2);
  const step = workflow.match(/      - name: Install runtime acceptance prerequisites\n([\s\S]*?)(?=      - )/)?.[1];
  assert.ok(step, 'Missing runtime prerequisite step');
  assert.match(step, /UBUNTU_RELEASE: \$\{\{ matrix\.ubuntu \}\}/);
  const script = step.split('        run: |\n')[1]?.replace(/^          /gm, '');
  assert.ok(script, 'Missing runtime prerequisite commands');
  const root = await mkdtemp(join(tmpdir(), 'git-khronos-webdriver-ci-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  await mkdir(bin);
  const sources = join(root, 'ubuntu.sources');
  const originalSources = 'Types: deb\nURIs: mirror+file:/etc/apt/apt-mirrors.txt\nSuites: noble noble-security\nSigned-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n';
  await writeFile(sources, originalSources);
  const scopedSources = join(root, 'git-khronos-ubuntu.sources');
  const commands = {
    sudo: `#!/bin/sh
printf '%s\\n' "$*" >> "$COMMAND_LOG"
case "$*" in
  "apt-get "*' update') [ -z "$FAIL_APT_REFRESH" ] || exit 100 ;;
esac
`,
    'apt-get': '#!/bin/sh\nprintf "%s\\n" "$*" >> "$COMMAND_LOG"\n',
    install: '#!/bin/sh\nprintf "install %s\\n" "$*" >> "$COMMAND_LOG"\n',
    useradd: '#!/bin/sh\nprintf "useradd %s\\n" "$*" >> "$COMMAND_LOG"\n',
    cargo: '#!/bin/sh\nprintf "cargo %s\\n" "$*" >> "$COMMAND_LOG"\n',
    rustup: '#!/bin/sh\nprintf "rustup %s\\n" "$*" >> "$COMMAND_LOG"\n',
    WebKitWebDriver: '#!/bin/sh\nexit 99\n',
    'dbus-daemon': '#!/bin/sh\nexit 99\n',
    'dbus-send': '#!/bin/sh\nexit 99\n',
    'dbus-run-session': '#!/bin/sh\nexit 99\n',
    readelf: '#!/bin/sh\nexit 99\n',
    'dpkg-query': `#!/bin/sh
case "$*" in
  *libwebkit2gtk-4.1-0) printf '%s' "$RUNTIME_VERSION" ;;
  *) printf '%s' '2.52.0-1' ;;
esac
`,
  };
  for (const [name, content] of Object.entries(commands)) {
    await writeFile(join(bin, name), content, { mode: 0o755 });
  }
  const configureRelease = await ubuntuSourcesFixture(root);
  for (const [release, expected] of [
    ['22.04', 'webkit2gtk-driver'], ['24.04', 'webkit2gtk-driver'], ['26.04', 'webkitgtk-webdriver'],
  ]) {
    await configureRelease(release, release === '24.04' ? 'noble' : 'resolute');
    const log = join(root, release);
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, COMMAND_LOG: log,
      RUNNER_TEMP: root, FAIL_APT_REFRESH: '',
      UBUNTU_RELEASE: release, ACCEPTANCE_LANE: 'runtime', EXPECT_UPDATE_TRUST: 'false', RUNTIME_VERSION: '2.52.0-1' };
    const result = spawnSync('bash', ['-c', script], { cwd: root, encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    for (const tool of ['WebKitWebDriver', 'dbus-daemon', 'dbus-send', 'dbus-run-session']) {
      assert.ok(result.stdout.includes(join(bin, tool)), `Missing discovery check for ${tool}`);
    }
    const calls = await readFile(log, 'utf8');
    const scope = release === '22.04' ? '' : ` -o Dir::Etc::sourcelist=${scopedSources} -o Dir::Etc::sourceparts=- -o Acquire::https::CaInfo=/etc/ssl/certs/ca-certificates.crt`;
    const [update, install] = calls.split('\n');
    assert.equal(update, `apt-get${scope} -o Acquire::Retries=2 -o APT::Update::Error-Mode=any update`);
    assert.ok(install.startsWith(`apt-get${scope} -o Acquire::Retries=2 install --yes `), install);
    if (release !== '22.04') {
      assert.equal(await readFile(sources, 'utf8'), originalSources);
      assert.equal(await readFile(scopedSources, 'utf8'),
        originalSources.replace('mirror+file:/etc/apt/apt-mirrors.txt', 'https://azure.archive.ubuntu.com/ubuntu/'));
    }
    assert.match(calls, new RegExp(`install --yes ${expected} libwebkit2gtk-4\\.1-0 `));
    assert.match(calls, / xvfb xauth /);
    assert.match(calls, / dbus\s/);
    assert.doesNotMatch(calls, / dbus-(?:daemon|bin)(?:\s|$)/);
    assert.doesNotMatch(calls, / iproute2 util-linux/);
    assert.match(calls, /cargo install tauri-driver --locked --version 2\.0\.6/);
    await writeFile(log, '');
    const shared = spawnSync('bash', ['-c', script], { cwd: root,
      encoding: 'utf8', env: { ...env, USE_SHARED_WEBDRIVER: 'true' },
    });
    assert.equal(shared.status, 0, shared.stderr);
    const sharedCalls = await readFile(log, 'utf8');
    assert.match(sharedCalls, new RegExp(`install --yes ${expected} libwebkit2gtk-4\\.1-0 `));
    assert.doesNotMatch(sharedCalls, /cargo install/);
    await writeFile(log, '');
    const trusted = spawnSync('bash', ['-c', script], { cwd: root,
      encoding: 'utf8', env: { ...env, EXPECT_UPDATE_TRUST: 'true' },
    });
    assert.equal(trusted.status, 0, trusted.stderr);
    assert.equal((await readFile(log, 'utf8')).includes(' iproute2 util-linux'), release === '24.04');
    if (release === '24.04') {
      await writeFile(log, '');
      const review = spawnSync('bash', ['-c', script], { cwd: root,
        encoding: 'utf8', env: { ...env, ACCEPTANCE_LANE: 'workspace-review', EXPECT_UPDATE_TRUST: 'true' },
      });
      assert.equal(review.status, 0, review.stderr);
      assert.doesNotMatch(await readFile(log, 'utf8'), / iproute2 util-linux/);
      await writeFile(log, '');
      await writeFile(sources, '');
      const empty = spawnSync('bash', ['-c', script], { cwd: root, encoding: 'utf8', env });
      assert.equal(empty.status, 1);
      assert.match(empty.stderr, /Invalid Ubuntu archive configuration/);
      assert.equal(await readFile(log, 'utf8'), '');
      await unlink(sources);
      const fallback = spawnSync('bash', ['-c', script], { cwd: root, encoding: 'utf8', env });
      assert.equal(fallback.status, 0, fallback.stderr);
      assert.equal(await readFile(log, 'utf8'), calls);
      const generated = await readFile(scopedSources, 'utf8');
      assert.match(generated, /^URIs: https:\/\/azure\.archive\.ubuntu\.com\/ubuntu\/$/m);
      assert.match(generated, /^Suites: noble noble-updates noble-security$/m);
      assert.ok(generated.includes(`Signed-By: ${root}/keyring\n`));
      await writeFile(sources, originalSources);
      await writeFile(log, '');
      const failedRefresh = spawnSync('bash', ['-c', script], { cwd: root,
        encoding: 'utf8', env: { ...env, FAIL_APT_REFRESH: '1' },
      });
      assert.equal(failedRefresh.status, 100);
      assert.equal(await readFile(log, 'utf8'), update + '\n');
    }
    await writeFile(log, '');
    const mismatch = spawnSync('bash', ['-c', script], { cwd: root,
      encoding: 'utf8', env: { ...env, RUNTIME_VERSION: '2.50.0-1' },
    });
    assert.notEqual(mismatch.status, 0);
    assert.match(mismatch.stderr, /WebKitWebDriver and WebKitGTK runtime versions differ/);
    assert.doesNotMatch(await readFile(log, 'utf8'), /cargo/);
  }
  const unknownLog = join(root, 'unknown');
  const unknown = spawnSync('bash', ['-c', script], { encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, COMMAND_LOG: unknownLog,
      UBUNTU_RELEASE: 'unknown' } });
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /Unsupported Ubuntu release/);
  await assert.rejects(readFile(unknownLog), { code: 'ENOENT' });
  const ci = (await readFile(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8')).replaceAll('\r\n', '\n');
  const buildScript = ci.match(/      - name: Install WebDriver and native acceptance prerequisites\n        run: \|\n([\s\S]*?)(?=      - )/)?.[1]?.replace(/^          /gm, '');
  assert.ok(buildScript, 'Missing Jammy build prerequisite commands');
  const buildLog = join(root, 'build');
  const build = spawnSync('bash', ['-c', buildScript], { encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, COMMAND_LOG: buildLog,
      GIT_KHRONOS_CI_NATIVE_USER: 'gk-native-ci' } });
  assert.equal(build.status, 0, build.stderr);
  const buildCalls = await readFile(buildLog, 'utf8');
  assert.match(buildCalls, / webkit2gtk-driver /);
  assert.match(buildCalls, / dbus\s/);
  assert.match(buildCalls, / binutils\s/);
  assert.match(buildCalls, /^useradd --create-home --password  gk-native-ci$/m);
  assert.match(buildCalls, /^install -d -o gk-native-ci -g gk-native-ci test-results\/native$/m);
  assert.doesNotMatch(buildCalls, / dbus-(?:daemon|bin)(?:\s|$)/);
  for (const tool of ['WebKitWebDriver', 'dbus-daemon', 'dbus-send', 'dbus-run-session', 'readelf']) {
    assert.ok(build.stdout.includes(join(bin, tool)), `Missing Jammy discovery check for ${tool}`);
  }

  const debianStep = workflow.match(/      - name: Install Debian runtime acceptance prerequisites\n([\s\S]*?)(?=      - )/)?.[1];
  assert.ok(debianStep, 'Missing Debian runtime prerequisite step');
  assert.match(debianStep, /DEBIAN_RELEASE: \$\{\{ matrix\.debian \}\}/);
  const debianScript = debianStep.split('        run: |\n')[1]?.replace(/^          /gm, '');
  assert.ok(debianScript, 'Missing Debian runtime prerequisite commands');
  for (const [release, expected] of [['12', 'webkit2gtk-driver'], ['13', 'webkitgtk-webdriver']]) {
    const log = join(root, `debian-${release}`);
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, COMMAND_LOG: log,
      DEBIAN_RELEASE: release, RUNTIME_VERSION: '2.52.0-1' };
    const result = spawnSync('bash', ['-c', debianScript], { encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    for (const tool of ['WebKitWebDriver', 'dbus-daemon', 'dbus-send', 'dbus-run-session']) {
      assert.ok(result.stdout.includes(join(bin, tool)), `Missing Debian discovery check for ${tool}`);
    }
    for (const tool of ['cargo', 'rustup']) {
      assert.ok(result.stdout.includes(join(bin, tool)), `Missing Debian tool path for ${tool}`);
    }
    const calls = await readFile(log, 'utf8');
    assert.match(calls, / xvfb xauth /);
    assert.match(calls, new RegExp(`install --yes ${expected} libwebkit2gtk-4\\.1-0`));
    assert.match(calls, /install -d -m 0755 \/run\/sshd/);
    assert.match(calls, /dbus-daemon dbus-bin/);
    assert.match(calls, /cargo install tauri-driver --locked --version 2\.0\.6/);
    const shared = spawnSync('bash', ['-c', debianScript], {
      encoding: 'utf8', env: { ...env, USE_SHARED_WEBDRIVER: 'true', COMMAND_LOG: `${log}-shared` },
    });
    assert.equal(shared.status, 0, shared.stderr);
    assert.doesNotMatch(shared.stdout, /cargo|rustup/);
    const sharedCalls = await readFile(`${log}-shared`, 'utf8');
    assert.match(sharedCalls, new RegExp(`install --yes ${expected} libwebkit2gtk-4\\.1-0`));
    assert.doesNotMatch(sharedCalls, /cargo install/);
    const mismatch = spawnSync('bash', ['-c', debianScript], {
      encoding: 'utf8', env: { ...env, COMMAND_LOG: `${log}-mismatch`, RUNTIME_VERSION: '2.50.0-1' },
    });
    assert.notEqual(mismatch.status, 0);
    assert.match(mismatch.stderr, /WebKitWebDriver and WebKitGTK runtime versions differ/);
    assert.doesNotMatch(await readFile(`${log}-mismatch`, 'utf8'), /cargo/);
  }
  assert.match(workflow, /debian: \["12", "13"\]/);
  assert.match(workflow, /sha256sum --check SHA256SUMS/);
  const [ubuntuWorkflow, debianWorkflow] = workflow.split('  debian-runtime:\n');
  assert.match(ubuntuWorkflow, /id: package_install[\s\S]*?check-linux-abi\.mjs "\$package"[\s\S]*?apt-get "\$\{apt_sources\[@\]\}" -o Acquire::Retries=2 install --yes --no-remove --no-install-recommends "\$package"/);
  assert.ok(debianWorkflow, 'Missing Debian runtime job');
  assert.match(debianWorkflow, /apt-get install --yes --no-remove "\$package"/);
  assert.match(debianWorkflow, /strategy:\n      fail-fast: \$\{\{ !inputs\.full-diagnostics \}\}\n      matrix:\n        debian:/);
  const bootstrap = debianWorkflow.match(/      - name: Bootstrap tools for Debian container actions\n([\s\S]*?)(?=      - (?:name:|uses:))/)?.[1];
  assert.ok(bootstrap, 'Missing Debian container action prerequisites');
  assert.match(bootstrap, /compiler_tools=\(gcc libc6-dev\)/);
  assert.match(bootstrap, /apt-get install --yes ca-certificates curl git tar xz-utils "\$\{compiler_tools\[@\]\}"/);
  const bootstrapIndex = debianWorkflow.indexOf('Bootstrap tools for Debian container actions');
  for (const action of ['actions/setup-node@v6', 'dtolnay/rust-toolchain@master', 'Swatinem/rust-cache@v2']) {
    assert.ok(bootstrapIndex < debianWorkflow.indexOf(action), `Debian bootstrap must precede ${action}`);
  }
  assert.match(workflow, /name: debian-\$\{\{ matrix\.debian \}\}-runtime-\$\{\{ github\.run_id \}\}\n\s+path: \|\n\s+test-results\/native\/\*\*\n\s+ubuntu-package\/abi-runtime\.json/);
});

test('shared CI WebDriver verifies exact bytes before installing or launching the bridge', async t => {
  const root = await mkdtemp(join(tmpdir(), 'git-khronos-shared-webdriver-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  await mkdir(bin);
  const script = (await readFile(join(repositoryRoot, 'tools/install-ci-webdriver.sh'), 'utf8'))
    .replaceAll('/usr/local/bin/tauri-driver', '"$TEST_DESTINATION"');
  const driver = join(root, 'tauri-driver');
  const destination = join(bin, 'tauri-driver');
  const payload = '#!/bin/sh\ntest "$1" = --help\n';
  await writeFile(driver, payload);
  const digest = createHash('sha256').update(payload).digest('hex');
  await writeFile(join(root, 'SHA256SUMS'), `${digest}  tauri-driver\n`);
  await writeFile(join(bin, 'sudo'), '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
  const run = () => spawnSync('bash', ['-c', script, 'install-ci-webdriver', root], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TEST_DESTINATION: destination },
  });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(await readFile(destination, 'utf8'), payload);
  await writeFile(driver, '#!/bin/sh\nexit 0\n');
  assert.notEqual(run().status, 0);
  assert.equal(await readFile(destination, 'utf8'), payload);
});

test('Jammy CI restores known dpkg hooks after successful and failed fixture runs', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'git-khronos-ci-hooks-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const hooks = join(root, 'hooks');
  const bin = join(root, 'bin');
  const temporary = join(root, 'temporary');
  for (const directory of [hooks, bin, temporary]) await mkdir(directory);
  const originals = { needrestart: 'post-invoke=fixture-needrestart\n',
    'pkg-config-hook-config': 'post-invoke=fixture-pkg-config\n',
    unrelated: 'preserve\n' };
  for (const [name, content] of Object.entries(originals)) {
    await writeFile(join(hooks, name), content, { mode: 0o640 });
  }
  await symlink('missing-hook-target', join(hooks, 'pkgconf-hook-config'));
  await writeFile(join(bin, 'sudo'), `#!/bin/sh
[ "$1" = mv ] || exit 99
if [ "$3" = "$HOOK_DIRECTORY/pkg-config-hook-config" ] && [ "\${FAIL_HOOK_MOVE:-}" = 1 ]; then
  exit 23
fi
exec "$@"
`, { mode: 0o755 });
  await writeFile(join(bin, 'pnpm'), `#!/bin/sh
[ ! -e "$HOOK_DIRECTORY/needrestart" ] || exit 98
[ ! -e "$HOOK_DIRECTORY/pkg-config-hook-config" ] || exit 98
[ ! -L "$HOOK_DIRECTORY/pkgconf-hook-config" ] || exit 98
[ -f "$HOOK_DIRECTORY/unrelated" ] || exit 98
printf 'isolated fixtures\\n'
exit "$FIXTURE_EXIT"
`, { mode: 0o755 });
  for (const file of ['ci.yml', 'release.yml']) {
    const workflow = (await readFile(join(repositoryRoot, '.github/workflows', file), 'utf8')).replaceAll('\r\n', '\n');
    assert.match(workflow, /^      - uses: \.\/\.github\/actions\/debian-package-regressions$/m,
      `Missing shared packaging regression action in ${file}`);
  }
  const action = join(repositoryRoot, '.github/actions/debian-package-regressions');
  assert.match(await readFile(join(action, 'action.yml'), 'utf8'), /run: bash "\$GITHUB_ACTION_PATH\/run\.sh"/);
  const source = await readFile(join(action, 'run.sh'), 'utf8');
  assert.ok(source.includes('config=/etc/dpkg/dpkg.cfg.d\n'));
  const script = source.replace('config=/etc/dpkg/dpkg.cfg.d\n', 'config="$HOOK_DIRECTORY"\n');
  for (const { exit, failMove } of [{ exit: 0 }, { exit: 7 }, { exit: 23, failMove: true }]) {
    const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', script], { encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: temporary,
        HOOK_DIRECTORY: hooks, FIXTURE_EXIT: String(exit), FAIL_HOOK_MOVE: failMove ? '1' : '' } });
    assert.equal(result.status, exit, result.stderr);
    if (failMove) {
      assert.doesNotMatch(result.stdout, /isolated fixtures/);
      assert.match(result.stderr, /Could not temporarily disable dpkg hook: pkg-config-hook-config/);
    } else {
      assert.match(result.stdout, /isolated fixtures/);
    }
    for (const [name, content] of Object.entries(originals)) {
      assert.equal(await readFile(join(hooks, name), 'utf8'), content);
      assert.equal((await stat(join(hooks, name))).mode & 0o777, 0o640);
    }
    assert.equal(await readlink(join(hooks, 'pkgconf-hook-config')), 'missing-hook-target');
    assert.deepEqual(await readdir(temporary), []);
  }
});

async function requireHookFreeDpkg() {
  const files = ['/etc/dpkg/dpkg.cfg', join(homedir(), '.dpkg.cfg')];
  const directory = '/etc/dpkg/dpkg.cfg.d';
  try {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isFile() || entry.isSymbolicLink()) files.push(join(directory, entry.name));
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (const file of files) {
    try {
      const contents = await readFile(file, 'utf8');
      // Refuse configured external commands rather than run host hooks.
      assert.equal(/^\s*(?:--)?(?:pre-invoke|post-invoke|status-logger)\b/m.test(contents), false,
        `Private dpkg tests require a hook-free environment: ${file}`);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

async function fixture(t, { isolated = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'git-khronos-incremental-deb-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = isolated ? join(directory, 'target/local-review/fixture/work/source') : directory;
  await mkdir(join(root, 'tools'), { recursive: true });
  const put = async (path, content = 'fixture') => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  };
  await copyFile(join(repositoryRoot, 'Taskfile.yml'), join(root, 'Taskfile.yml'));
  await put('tools/check-node.mjs', '');
  await put('tools/require-ubuntu-jammy.sh', '#!/bin/sh\ntest -z "$FAIL_HOST_CHECK"\n');
  await put('tools/check-linux-abi.mjs', `import { appendFileSync, readFileSync } from 'node:fs';
if (readFileSync(process.argv[2], 'utf8') !== 'built') throw new Error('Wrong ABI check input');
appendFileSync('calls', 'abi\\n');
if (process.env.FAIL_ABI) process.exit(1);
`);
  await copyFile(join(repositoryRoot, 'tools/package-build-receipt.mjs'), join(root, 'tools/package-build-receipt.mjs'));
  await copyFile(join(repositoryRoot, 'tools/build-linux-package.sh'), join(root, 'tools/build-linux-package.sh'));
  await copyFile(join(repositoryRoot, 'tools/cargo-local-deb.sh'), join(root, 'tools/cargo-local-deb.sh'));
  await copyFile(join(repositoryRoot, 'tools/finish-linux-package-cache.mjs'), join(root, 'tools/finish-linux-package-cache.mjs'));
  await copyFile(join(repositoryRoot, 'tools/check-linux-appimage.mjs'), join(root, 'tools/check-linux-appimage.mjs'));
  await copyFile(join(repositoryRoot, 'tools/check-linux-package-watcher.mjs'), join(root, 'tools/check-linux-package-watcher.mjs'));
  await copyFile(join(repositoryRoot, 'tools/cli-entry.mjs'), join(root, 'tools/cli-entry.mjs'));
  await put('apps/desktop/src/main.ts');
  await put('apps/desktop/src-tauri/tauri.conf.json');
  await put('apps/desktop/src-tauri/Cargo.toml');
  await put('crates/git-core/src/lib.rs');
  await copyFile(join(repositoryRoot, 'crates/git-core/build.rs'), join(root, 'crates/git-core/build.rs'));
  await put('packaging/debian/changelog');
  await copyFile(join(repositoryRoot, 'packaging/debian/updater-publisher.key.pub'),
    join(root, 'packaging/debian/updater-publisher.key.pub'));
  await put('bin/pnpm', `#!/usr/bin/env node
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
if (process.argv[2] === '--version') {
  console.log('12.14.0');
} else {
  const appimage = !!process.env.EXPECT_APPIMAGE;
  if (appimage ? process.env.GIT_KHRONOS_BUILD_INPUT_ID !== undefined
    : !/^[a-f0-9]{12}$/.test(process.env.GIT_KHRONOS_BUILD_INPUT_ID ?? '')) {
    throw new Error('Unexpected package build ID for this bundle');
  }
  const expected = [
    'exec', 'tauri', 'build', '--bundles', appimage ? 'appimage' : 'deb', '--config',
    'apps/desktop/src-tauri/tauri.conf.json'
  ];
  if (process.env.EXPECT_JAMMY) expected.push('--config', 'packaging/linux/ubuntu-jammy.conf.json');
  if (appimage) expected.push('--config', 'packaging/linux/appimage-notices.conf.json',
    '--config', JSON.stringify({ bundle: { linux: { appimage: { files: {
      '/usr/share/doc/fixture/copyright': '/usr/share/doc/fixture/copyright'
    } } } } }));
  if (process.env.EXPECT_LOCAL_RUNNER) expected.push('--runner', process.cwd() + '/tools/cargo-local-deb.sh');
  if (JSON.stringify(process.argv.slice(2)) !== JSON.stringify(expected)) {
    throw new Error('Unexpected build command: ' + process.argv.slice(2));
  }
  if (!process.env.TMPDIR || !existsSync(process.env.TMPDIR)) throw new Error('Missing build temp directory');
  const lock = spawnSync('flock', ['-n', '-E', '73', 'target/.git-khronos-linux-package.lock', 'true']);
  if (lock.status !== 73) throw new Error('Package writes started without the workspace lock');
  writeFileSync('build-tmpdir', process.env.TMPDIR);
  writeFileSync('build-updater-key', process.env.GIT_KHRONOS_UPDATER_PUBLIC_KEY ?? '');
  appendFileSync('calls', 'build\\n');
  if (process.env.PACKAGE_REAL_CARGO) {
    const build = spawnSync('cargo', ['build', '--release', '--locked', '--offline', '--message-format=json'], { encoding: 'utf8' });
    if (build.status !== 0) throw new Error(build.error ?? build.stderr);
    const artifacts = build.stdout.trim().split('\\n').map(line => JSON.parse(line)).filter(item => item.reason === 'compiler-artifact');
    const libraries = artifacts.filter(item => ['probe_core', 'git_khronos_desktop'].includes(item.target.name))
      .flatMap(item => item.filenames.filter(file => file.endsWith('.rlib')));
    writeFileSync('native-libraries.json', JSON.stringify(libraries));
    const probe = spawnSync(artifacts.find(item => item.target.kind.includes('bin')).executable, [], { encoding: 'utf8' });
    if (probe.status !== 0) throw new Error(probe.error ?? probe.stderr);
    writeFileSync('native-probe', probe.stdout);
  }
  if (process.env.HARD_STOP_BUILD) {
    // Kill only this fixture's direct writer; never a caller or host job.
    const parent = '/proc/' + process.ppid;
    const args = readFileSync(parent + '/cmdline', 'utf8').split('\0');
    if (!readlinkSync(parent + '/exe').endsWith('/bash') ||
        args[1] !== 'tools/build-linux-package.sh' || readlinkSync(parent + '/cwd') !== process.cwd()) {
      throw new Error('Refused to interrupt an unverified fixture parent');
    }
    process.kill(process.ppid, 'SIGKILL');
    process.exit(99);
  }
  if (process.env.FAIL_BUILD) process.exit(1);
  const generated = appimage
    ? ['target/release/bundle/appimage/Git-Khronos_0.1.0_amd64.AppImage']
    : ${JSON.stringify(outputs)};
  for (const path of generated) {
    const output = process.env.CARGO_TARGET_DIR && path.startsWith('target/release/')
      ? process.env.CARGO_TARGET_DIR + path.slice('target'.length) : path;
    mkdirSync(dirname(output), { recursive: true });
    const header = Buffer.alloc(232);
    header.set([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0, 0x41, 0x49, 0x02]);
    header.writeUInt16LE(2, 16);
    header.writeUInt16LE(62, 18);
    header.writeBigUInt64LE(64n, 40);
    header.writeUInt16LE(64, 58);
    header.writeUInt16LE(1, 60);
    header.write('hsqs', 128);
    header.writeUInt16LE(4, 156);
    header.writeBigUInt64LE(100n, 168);
    writeFileSync(output, appimage ? header : 'built');
    if (appimage) chmodSync(output, 0o755);
  }
  mkdirSync('apps/desktop/src-tauri/gen/schemas', { recursive: true });
  writeFileSync('apps/desktop/src-tauri/gen/schemas/capabilities.json', Date.now().toString());
  if (process.env.EDIT_BUILD_WRAPPER) {
    const script = 'tools/build-linux-package.sh';
    const source = readFileSync(script, 'utf8');
    // Shift Bash's saved read offset while this child still owns the bundle step.
    writeFileSync(script, '#!/bin/bash\\n# ' + 'padding '.repeat(source.length) + '\\nexit 11\\n');
  }
}
`);
  await put('bin/rustc', '#!/bin/sh\nprintf "rustc fixture\\n"\nif [ -n "$PINNED_HOST_FIXTURE" ]; then printf "host: x86_64-unknown-linux-gnu\\nLLVM version: fixture\\n"; fi\n');
  await put('bin/cargo', `#!/bin/sh
if [ -n "$PACKAGE_REAL_CARGO" ]; then
  unset RUSTC
  if [ -z "$CARGO_TARGET_DIR" ]; then unset CARGO_TARGET_DIR; fi
  PATH="$PACKAGE_REAL_PATH" exec "$PACKAGE_REAL_CARGO" "$@"
fi
test -z "$FAIL_CARGO_CLEAN"
`);
  await put('tools/manage-linux-package.sh', `#!/bin/sh
[ "$1" = name ] && exit 0
[ "$1" = print-package ] && [ -n "$FAIL_RECEIPT_UNPACK" ] && exit 1
[ "$1" = receipt-candidate ] && { printf '%s\\n' "\${CARGO_TARGET_DIR:-target}/release/bundle/deb/Git-Khronos_0.1.0_amd64.deb"; exit 0; }
[ "$1" = print-package ] && { package="\${CARGO_TARGET_DIR:-target}/release/bundle/deb/Git-Khronos_0.1.0_amd64.deb"; grep -qx built "$package" || exit $?; case "$package" in /*) printf '%s\\n' "$package" ;; *) printf '%s\\n' "$PWD/$package" ;; esac; exit 0; }
if [ "$1" = installed-status ]; then
  [ "$#" -le 2 ] || exit 2
  archive=latest
  [ "$#" -eq 1 ] || archive=$2
  printf 'installed-status %s\\n' "$archive" >> calls
  exit 0
fi
if [ "$1" = simulate-install ] && [ "$#" -gt 1 ]; then
  [ "$#" -eq 2 ] || exit 2
  printf 'simulate-install %s\\n' "$2" >> calls
  exit 0
fi
printf '%s\\n' "$1" >> calls
test -z "$FAIL_VERIFY"
`);
  for (const executable of ['bin/pnpm', 'bin/rustc', 'bin/cargo', 'tools/manage-linux-package.sh']) {
    await chmod(join(root, executable), 0o755);
  }
  const run = (args = ['package:deb'], extraEnv = {}) => spawnSync('task', args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, CI: 'true', CARGO_TARGET_DIR: '', ...extraEnv, PATH: `${join(root, 'bin')}:${process.env.PATH}` },
  });
  const ok = (args, env) => {
    const result = run(args, env);
    assert.equal(result.status, 0, `${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
  };
  const calls = async () => (await readFile(join(root, 'calls'), 'utf8')).trim().split('\n');
  const builds = async () => (await calls()).filter((call) => call === 'build').length;
  return { root, put, run, ok, calls, builds };
}

test('installed status forwards a single selected archive without a build or install', async (t) => {
  const f = await fixture(t);
  const archive = 'archived installers/Git-Khronos_0.1.6_amd64.deb';
  f.ok(['install:linux:status']);
  f.ok(['install:linux:status', '--', archive]);
  assert.notEqual(f.run(['install:linux:status', '--', archive, 'another.deb']).status, 0);
  assert.deepEqual(await f.calls(), ['installed-status latest', 'installed-status ' + archive]);
});

test('only the default local amd64 toolchain selects cached linker ThinLTO', async t => {
  const f = await fixture(t);
  const host = { PINNED_HOST_FIXTURE: '1' };
  f.ok(undefined, { ...host, EXPECT_LOCAL_RUNNER: '1' });
  f.ok(undefined, { ...host, RUSTFLAGS: '--cfg owned' });
  f.ok(['package:ubuntu'], { ...host, EXPECT_JAMMY: '1' });
  assert.equal(await f.builds(), 3);
});

test('package wrapper prunes isolated build caches on success and ordinary failure', async t => {
  const f = await fixture(t, { isolated: true });
  const cache = 'target/release/deps/generated.o';
  const nodeCache = 'target/package-tmp/node-compile-cache/generated';
  const compileEnv = { NODE_COMPILE_CACHE: dirname(join(f.root, nodeCache)) };
  const keep = 'target/release/bundle/deb/Git-Khronos_0.1.0_amd64.deb';
  await f.put(cache);
  await f.put(nodeCache);
  f.ok(undefined, compileEnv);
  await assert.rejects(stat(join(f.root, cache)), { code: 'ENOENT' });
  await assert.rejects(stat(dirname(join(f.root, nodeCache))), { code: 'ENOENT' });
  assert.equal(await readFile(join(f.root, keep), 'utf8'), 'built');
  await f.put(cache);
  await f.put(nodeCache);
  const failed = f.run(['--force', 'package:deb'], { ...compileEnv, FAIL_BUILD: '1' });
  assert.notEqual(failed.status, 0);
  await assert.rejects(stat(join(f.root, cache)), { code: 'ENOENT' });
  await assert.rejects(stat(dirname(join(f.root, nodeCache))), { code: 'ENOENT' });
  assert.equal(await readFile(join(f.root, keep), 'utf8'), 'built');
});

test('unchanged packaging skips Tauri but still verifies, including the deb alias', async (t) => {
  const f = await fixture(t);
  for (const path of outputs) await f.put(path, 'existing build without a checksum baseline');
  f.ok();
  f.ok();
  f.ok(['deb']);
  assert.deepEqual(await f.calls(), ['build', 'verify', 'verify', 'verify']);
  await utimes(join(f.root, 'apps/desktop/src/main.ts'), new Date(), new Date());
  await f.put('apps/desktop/src-tauri/gen/schemas/capabilities.json', 'regenerated');
  await f.put('apps/desktop/src-tauri/target/debug/generated', 'regenerated');
  await f.put('crates/git-core/tests/fixtures/media/tiles.png', 'test-only bytes');
  await f.put('apps/desktop/src-tauri/examples/export-ipc.rs', 'development-only exporter');
  f.ok();
  assert.equal(await f.builds(), 1);
});

test('Jammy records an exact package only after host and ABI gates and cannot reuse generic output', async (t) => {
  const f = await fixture(t);
  const jammy = ['package:ubuntu'];
  const env = { EXPECT_JAMMY: '1', GIT_KHRONOS_UPDATER_PUBLIC_KEY: 'fixture publisher key' };
  const receipt = join(f.root, 'target/release/.git-khronos-package-build.v1.json');
  assert.notEqual(f.run(jammy, { ...env, FAIL_HOST_CHECK: '1' }).status, 0);
  await assert.rejects(readFile(join(f.root, 'calls')), { code: 'ENOENT' });
  assert.notEqual(f.run(jammy, { ...env, FAIL_ABI: '1' }).status, 0);
  await assert.rejects(readFile(receipt), { code: 'ENOENT' });
  f.ok(jammy, env);
  f.ok(jammy, env);
  assert.deepEqual(await f.calls(), ['build', 'abi', 'build', 'abi']);
  assert.match(JSON.parse(await readFile(receipt, 'utf8')).checksum, /^ubuntu-jammy:.+/);
  f.ok(undefined, { GIT_KHRONOS_UPDATER_PUBLIC_KEY: env.GIT_KHRONOS_UPDATER_PUBLIC_KEY });
  assert.deepEqual((await f.calls()).slice(-2), ['build', 'verify']);
  f.ok(['--force', ...jammy], env);
  assert.deepEqual((await f.calls()).slice(-2), ['build', 'abi']);
});

test('Jammy package cache recipe changes for the builder and not for unrelated job edits', async () => {
  const workflow = await readFile(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
  const recipe = jammyCiBuildRecipe(workflow);
  assert.match(recipe, /desktop:package-ubuntu --output-style=static/);
  assert.doesNotMatch(recipe, /Renderer acceptance|Jammy native acceptance/);
  assert.equal(jammyCiBuildRecipe(workflow.replace('Renderer acceptance', 'Changed renderer')), recipe);
  assert.equal(jammyCiBuildRecipe(workflow.replace('Run packaged WebKitGTK acceptance', 'Changed native step')), recipe);
  assert.notEqual(jammyCiBuildRecipe(workflow.replace('desktop:package-ubuntu --output-style=static', 'desktop:package-ubuntu --output-style=stream')), recipe);
  assert.notEqual(jammyCiBuildRecipe(workflow.replace('NX_DAEMON: "false"', 'NX_DAEMON: "true"')), recipe);
  assert.throws(() => jammyCiBuildRecipe(workflow.replace('  packaged-build:', '  absent:')), /one top-level/);
});

test('Jammy Git provisioning fetches signed indexes once on success and refuses persistent failure', async () => {
  const action = await readFile(join(repositoryRoot, '.github/actions/jammy-git/action.yml'), 'utf8');
  const recipe = action.split('run: |\n')[1].replace(/^        /gm, '')
    .replace('. /etc/os-release', 'ID=ubuntu; VERSION_ID=22.04');
  for (const [failures, expectedUpdates, status] of [[0, 1, 0], [1, 2, 0], [3, 3, 1]]) {
    const result = spawnSync('bash', ['-c', `
      attempts=0
      sudo() {
        printf 'sudo %s\\n' "$*"
        if [[ "${'$'}{!#}" == update ]]; then
          attempts=$((attempts + 1))
          ((attempts > FAIL_UPDATES))
        fi
      }
      sleep() { :; }
      dpkg-query() { printf '%s\\n' '1:2.39.0'; }
      dpkg() { :; }
      git() { :; }
      ${recipe}
    `], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted', FAIL_UPDATES: String(failures) } });
    assert.equal(result.status, status, result.stderr);
    assert.equal((result.stdout.match(/APT::Update::Error-Mode=any/g) ?? []).length, expectedUpdates);
    assert.match(result.stdout, /add-apt-repository --yes --no-update ppa:git-core\/ppa/);
    assert.equal(result.stdout.includes('install --yes git'), status === 0);
  }
});

test('Jammy CI keys use the build source checksum and restored outputs must pass the receipt check', async t => {
  const f = await fixture(t);
  const env = { EXPECT_JAMMY: '1' };
  const source = () => {
    const result = f.run(['--silent', 'package:ubuntu:source-checksum'], env);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const verify = () => f.run(['package:ubuntu:verify-cache'], env);
  const checksum = source();
  assert.match(checksum, /^ubuntu-jammy:[0-9a-f]+$/);
  assert.notEqual(verify().status, 0);
  f.ok(['package:ubuntu'], env);
  const receipt = JSON.parse(await readFile(join(f.root, 'target/release/.git-khronos-package-build.v1.json'), 'utf8'));
  assert.equal(receipt.checksum, checksum);
  await f.put('docs/owned.md', 'documentation only');
  assert.equal(source(), checksum);
  assert.equal(verify().status, 0);
  assert.equal(await f.builds(), 1);
  const renderer = 'dist/apps/desktop/browser/index.html';
  const original = await readFile(join(f.root, renderer), 'utf8');
  await f.put(renderer, 'tampered output');
  assert.match(verify().stderr, /Package outputs differ from the completed build receipt/);
  await f.put(renderer, original);
  assert.equal(verify().status, 0);
  await f.put('apps/desktop/src/main.ts', 'changed renderer source');
  assert.notEqual(source(), checksum);
  assert.match(verify().stderr, /does not match these source inputs/);
});

test('first-time Android icon generation does not invalidate a verified Debian build', async t => {
  const f = await fixture(t);
  const icons = 'apps/desktop/src-tauri/icons';
  await f.put(`${icons}/icon.svg`, '<svg/>');
  f.ok(['package:deb']);
  const receipt = join(f.root, 'target/release/.git-khronos-package-build.v1.json');
  const first = await readFile(receipt);
  await f.put(`${icons}/android/mipmap-anydpi-v26/ic_launcher.xml`, '<adaptive-icon/>');
  await f.put(`${icons}/android/values/ic_launcher_background.xml`, '<resources/>');
  f.ok(['package:deb']);
  assert.equal(await f.builds(), 1);
  assert.deepEqual(await readFile(receipt), first);
  assert.equal((await f.calls()).filter(call => call === 'verify').length, 2);
  await f.put(`${icons}/icon.svg`, '<svg><circle/></svg>');
  f.ok(['package:deb']);
  assert.equal(await f.builds(), 2);
});

test('Linux packaging rejects an external dependency tree before starting Tauri', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-external-dependencies-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const checkout = join(root, 'checkout');
  await mkdir(join(checkout, 'tools'), { recursive: true });
  await mkdir(join(root, 'dependencies'));
  await symlink('../dependencies', join(checkout, 'node_modules'));
  const wrapper = 'tools/build-linux-package.sh';
  await copyFile(join(repositoryRoot, wrapper), join(checkout, wrapper));
  const result = spawnSync('bash', [wrapper, 'local', 'owned', 'unused.json'], {
    cwd: checkout, encoding: 'utf8', timeout: 3000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /node_modules points outside this checkout/);
  assert.deepEqual((await readdir(checkout)).sort(), ['node_modules', 'tools']);
});

test('Tauri validates generated notices before Cargo without publishing package assets', async t => {
  const config = JSON.parse(await readFile(join(repositoryRoot, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
  const hook = 'node tools/prepare-linux-package.mjs --check-frontend';
  assert.ok(config.build.beforeBuildCommand.endsWith('desktop:build --output-style=stream && ' + hook));
  const root = await mkdtemp(join(tmpdir(), 'gk-notice-preflight-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'tools'));
  for (const name of ['prepare-linux-package', 'prepare-rust-notices', 'prepare-frontend-notices', 'collect-rust-notices', 'cli-entry']) {
    await copyFile(join(repositoryRoot, 'tools', name + '.mjs'), join(root, 'tools', name + '.mjs'));
  }
  const renderer = join(root, 'dist/apps/desktop');
  await mkdir(renderer, { recursive: true });
  await writeFile(join(renderer, '3rdpartylicenses.txt'), 'invalid');
  const result = spawnSync('bash', ['-c', hook + ' && touch cargo-started'], { cwd: root, encoding: 'utf8', timeout: 3000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Cannot prepare generated frontend notices/);
  assert.deepEqual((await readdir(root)).sort(), ['dist', 'tools']);
});

test('AppImage fails before compiling if the file command is missing', () => {
  const result = spawnSync('/bin/bash', ['tools/build-linux-package.sh', 'ubuntu-jammy-appimage', 'owned', 'unused.json'], {
    cwd: repositoryRoot,
    env: { ...process.env, PATH: '' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /file command is required by the AppImage packager/);
});

test('AppImage builds only on the Jammy baseline, are checked as executable ELF artifacts, and rebuild each time', async (t) => {
  const f = await fixture(t);
  for (const name of ['appimage-asset-notices.mjs', 'appimage-file-inventory.mjs', 'qualify-appimage-notices.mjs']) {
    await copyFile(join(repositoryRoot, 'tools', name), join(f.root, 'tools', name));
  }
  const digest = value => createHash('sha256').update(value).digest('hex');
  await f.put('packaging/linux/appimage-launcher.json', JSON.stringify({
    projectNotices: {
      LICENSE: digest('project'), 'THIRD_PARTY_NOTICES.md': digest('attribution'),
      'frontend-dependency-notices.txt.gz': digest('frontend'), 'rust-dependency-notices.json.gz': digest('rust'),
    },
    runtime: { inputs: { example: { version: '1', source: 'https://example.invalid/release',
      sourceSha256: digest('release'), notices: { 'AppImage-example.txt': digest('static') } } },
      bytes: 128, digestOffset: 112, noticeSha256: digest('runtime terms'),
      sha256: 'f09dff76412a73900f3c640743af170a751c7ad3a97d117202630af449171b19' },
    sha256: digest('launcher'), noticeSha256: digest('credits'),
    wrapperSha256: digest('wrapper'), gtkHookSha256: digest('hook'),
  }));
  await f.put('credits', 'credits');
  await f.put('static-terms', 'static');
  await f.put('runtime-terms', 'runtime terms');
  await f.put('attribution', 'attribution');
  await f.put('frontend', 'frontend');
  await f.put('rust', 'rust');
  await f.put('packaging/linux/appimage-notices.conf.json', JSON.stringify({
    bundle: { linux: { appimage: { files: {
      '/usr/share/doc/git-khronos/LICENSE': '../../../LICENSE',
      '/usr/share/doc/git-khronos/THIRD_PARTY_NOTICES.md': '../../../attribution',
      '/usr/share/doc/git-khronos/frontend-dependency-notices.txt.gz': '../../../frontend',
      '/usr/share/doc/git-khronos/rust-dependency-notices.json.gz': '../../../rust',
      '/usr/share/doc/git-khronos/AppImage-example.txt': '../../../static-terms',
      '/usr/share/doc/git-khronos/AppImage-Type2-Runtime-LICENSE.txt': '../../../runtime-terms',
      '/usr/share/doc/git-khronos/AppImageKit-AppRun-LICENSE.txt': '../../../credits',
    } } } },
  }));
  await f.put('LICENSE', 'project');
  await f.put('tools/plan-appimage-notices.mjs', `import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
export function planAppImageNotices() {
  if (process.env.NO_OWNER) throw new Error('Unowned fixture');
  const hash = value => createHash('sha256').update(value).digest('hex');
  const path = '/usr/share/doc/fixture/copyright';
  const config = { bundle: { linux: { appimage: { files: { [path]: path } } } } };
  const version = process.env.CHANGE_OWNER && existsSync('calls') ? '2' : '1';
  const assets = ['usr/lib/girepository-1.0/Test.typelib', 'usr/share/glib-2.0/schemas/test.xml'].map(dest =>
    ({ dest, owner: 'fixture', version, sha256: hash('data'), copyrightSha256: hash('terms') }));
  return { config, assets };
}`);
  await f.put('bin/unsquashfs', `#!/bin/bash
set -eu
while [[ "$1" != -o ]]; do shift; done
[[ "$2" == 128 && "$3" == -d && -f "$5" ]]
root=$4/usr
mkdir -p "$root/lib/girepository-1.0" "$root/share/glib-2.0/schemas" "$root/share/doc/fixture" "$root/share/doc/git-khronos"
printf project > "$root/share/doc/git-khronos/LICENSE"
printf attribution > "$root/share/doc/git-khronos/THIRD_PARTY_NOTICES.md"
printf frontend > "$root/share/doc/git-khronos/frontend-dependency-notices.txt.gz"
printf rust > "$root/share/doc/git-khronos/rust-dependency-notices.json.gz"
printf static > "$root/share/doc/git-khronos/AppImage-example.txt"
printf 'runtime terms' > "$root/share/doc/git-khronos/AppImage-Type2-Runtime-LICENSE.txt"
printf credits > "$root/share/doc/git-khronos/AppImageKit-AppRun-LICENSE.txt"
printf launcher > "$4/AppRun.wrapped"
mkdir -p "$4/apprun-hooks" "$root/bin"
printf wrapper > "$4/AppRun"
printf hook > "$4/apprun-hooks/linuxdeploy-plugin-gtk.sh"
printf application > "$root/bin/git-khronos"
chmod 755 "$4/AppRun" "$4/AppRun.wrapped" "$root/bin/git-khronos"
chmod 644 "$4/apprun-hooks/linuxdeploy-plugin-gtk.sh"
printf data > "$root/lib/girepository-1.0/Test.typelib"
printf data > "$root/share/glib-2.0/schemas/test.xml"
printf '%s' "\${FIXTURE_NOTICE:-terms}" > "$root/share/doc/fixture/copyright"
`);
  await chmod(join(f.root, 'bin/unsquashfs'), 0o755);
  const appimage = ['package:appimage'];
  const env = { EXPECT_APPIMAGE: '1', EXPECT_JAMMY: '1' };
  assert.notEqual(f.run(appimage, { ...env, FAIL_HOST_CHECK: '1' }).status, 0);
  assert.notEqual(f.run(appimage, { ...env, NO_OWNER: '1' }).status, 0);
  await assert.rejects(readFile(join(f.root, 'calls')), { code: 'ENOENT' });

  const changed = f.run(appimage, { ...env, CHANGE_OWNER: '1' });
  assert.notEqual(changed.status, 0);
  assert.match(changed.stderr, /notice inputs changed/);
  const missing = f.run(appimage, { ...env, FIXTURE_NOTICE: 'different' });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /changed AppImage notice/);
  f.ok(appimage, env);
  f.ok(appimage, env);
  assert.deepEqual(await f.calls(), ['build', 'build', 'build', 'build']);
  const artifact = join(f.root, 'target/release/bundle/appimage/Git-Khronos_0.1.0_amd64.AppImage');
  assert.deepEqual((await readFile(artifact)).subarray(0, 4), Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
  assert.equal((await stat(artifact)).mode & 0o111, 0o111);
  const receipt = JSON.parse(await readFile(artifact + '.asset-notices.json', 'utf8'));
  assert.equal(receipt.archiveSha256, createHash('sha256').update(await readFile(artifact)).digest('hex'));
  assert.equal(receipt.inventorySha256, createHash('sha256').update(await readFile(artifact + '.cdx.json')).digest('hex'));
  assert.equal(receipt.configured['/usr/share/doc/git-khronos/LICENSE'], createHash('sha256').update('project').digest('hex'));
  const pathTask = f.run(['package:appimage:path'], env);
  assert.equal(pathTask.status, 0, `${pathTask.stdout}\n${pathTask.stderr}`);
  assert.match(pathTask.stdout, /Git-Khronos_0\.1\.0_amd64\.AppImage/);
  assert.equal(await f.builds(), 5);
  await assert.rejects(readFile(join(f.root, 'target/release/.git-khronos-package-build.v1.json')),
    { code: 'ENOENT' }, 'an AppImage must not be mistaken for the Debian package receipt');
});

test('Rust environment overrides invalidate the Debian build even when source files match', async (t) => {
  const f = await fixture(t);
  const first = { RUSTFLAGS: '--cfg owned_a' };
  const second = { RUSTFLAGS: '--cfg owned_b' };
  f.ok(undefined, first);
  f.ok(undefined, first);
  assert.equal(await f.builds(), 1);
  const path = join(f.root, 'target/release/.git-khronos-package-build.v1.json');
  const { checksum } = JSON.parse(await readFile(path, 'utf8'));
  const mismatch = spawnSync(process.execPath, ['tools/package-build-receipt.mjs', 'check', checksum],
    { cwd: f.root, encoding: 'utf8', env: { ...process.env, ...second } });
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /package build settings changed/);
  assert.doesNotMatch(mismatch.stderr, /owned_[ab]/);
  f.ok(undefined, second);
  assert.equal(await f.builds(), 2);
  f.ok(undefined, { ...second, CARGO_PROFILE_RELEASE_LTO: 'thin' });
  assert.equal(await f.builds(), 3);
  const receipt = await readFile(path, 'utf8');
  assert.match(JSON.parse(receipt).buildConfiguration.rustOverridesSha256, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(receipt, /owned_[ab]|thin/);
});

test('cache checks reject nonregular receipts and renderer outputs without hanging', { skip: process.platform !== 'linux' }, async (t) => {
  const f = await fixture(t);
  // Direct receipt invocations do not inherit Task's local packaging defaults.
  const env = { ...process.env, GIT_KHRONOS_UPDATER_PUBLIC_KEY: '' };
  f.ok(undefined, env);
  const receipt = join(f.root, 'target/release/.git-khronos-package-build.v1.json');
  const renderer = join(f.root, 'dist/apps/desktop/browser/index.html');
  const { checksum } = JSON.parse(await readFile(receipt, 'utf8'));
  const check = () => spawnSync(process.execPath,
    ['tools/package-build-receipt.mjs', 'check', checksum], { cwd: f.root, env, encoding: 'utf8', timeout: 2000 });
  for (const [file, message] of [
    [receipt, /Invalid package build receipt metadata/],
    [renderer, /Expected a bounded regular package build output/],
  ]) {
    const saved = file + '.owned-original';
    await rename(file, saved);
    const pipe = spawnSync('mkfifo', [file], { encoding: 'utf8' });
    assert.equal(pipe.status, 0, pipe.stderr);
    const rejected = check();
    assert.ifError(rejected.error);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, message);
    await unlink(file);
    await rename(saved, file);
  }
  const cached = check();
  assert.equal(cached.status, 0, cached.stderr);
});

test('package build ID distinguishes source inputs, format, and public trust without exposing inputs', () => {
  const identify = (checksum, flavor, key) => spawnSync(process.execPath,
    ['tools/package-build-receipt.mjs', 'build-id', checksum, flavor], {
      encoding: 'utf8', env: { ...process.env, GIT_KHRONOS_UPDATER_PUBLIC_KEY: key },
    });
  const base = identify('owned-input', 'local', 'owned-public-key');
  assert.equal(base.status, 0, base.stderr);
  assert.match(base.stdout, /^[a-f0-9]{12}\n$/);
  assert.equal(identify('owned-input', 'local', 'owned-public-key').stdout, base.stdout);
  assert.notEqual(identify('new-input', 'local', 'owned-public-key').stdout, base.stdout);
  assert.notEqual(identify('owned-input', 'ubuntu-jammy', 'owned-public-key').stdout, base.stdout);
  assert.notEqual(identify('owned-input', 'local', 'different-key').stdout, base.stdout);
  assert.equal(identify('owned-input', 'unknown', 'owned-public-key').status, 1);
  assert.equal(identify('appimage-jammy:uncached', 'ubuntu-jammy-appimage', 'owned-public-key').status, 1);
});

test('standalone renderer and native integration test edits do not rebuild the Debian package', async t => {
  const f = await fixture(t);
  const path = 'apps/desktop/src-tauri/tests/transport_probe.rs';
  const sidecar = 'apps/desktop/src-tauri/tests/fixtures/probe.txt';
  const renderer = 'apps/desktop/src/app/transport-probe.spec.ts';
  f.ok();
  const builds = await f.builds();
  await f.put(path, 'original test');
  await f.put(sidecar, 'original fixture');
  await f.put(renderer, 'renderer test');
  f.ok();
  assert.equal(await f.builds(), builds, 'test additions should not invalidate the package');
  await f.put(path, 'changed test');
  await f.put(renderer, 'changed renderer test');
  await rm(join(f.root, sidecar));
  f.ok();
  assert.equal(await f.builds(), builds, 'test edits and fixture removals should not invalidate the package');
  await f.put('apps/desktop/src-tauri/src/transport_probe.rs', 'production source');
  f.ok();
  assert.equal(await f.builds(), builds + 1, 'production source must still invalidate the package');
});

test('input edits, additions, renames and deletions invalidate the build', async (t) => {
  const f = await fixture(t);
  f.ok();
  for (const path of [
    'apps/desktop/src/main.ts',
    'apps/desktop/src-tauri/tauri.conf.json',
    'crates/git-core/src/lib.rs',
    'crates/git-hex/lib.rs',
    'libs/contracts/src/index.ts',
    'packaging/debian/changelog',
    'tools/prepare-linux-package.mjs',
    'tools/prepare-rust-notices.mjs',
    'tools/prepare-frontend-notices.mjs',
    'tools/frontend-notice-pins.json',
    'tools/collect-rust-notices.mjs',
    'packaging/licenses/reviewed-rust-notices.json',
    'packaging/licenses/supplemental-rust-notices.json',
    'packaging/licenses/fixture-LICENSE',
    'tools/check-production-renderer.mjs',
    'Cargo.lock',
    'pnpm-lock.yaml',
    'angular.json',
    'nx.json',
    'tsconfig.base.json',
    '.cargo/config.toml',
    'THIRD_PARTY_NOTICES.md',
  ]) {
    const previous = await f.builds();
    await f.put(path, 'changed');
    await utimes(join(f.root, path), new Date(0), new Date(0));
    f.ok();
    assert.equal(await f.builds(), previous + 1, path);
  }
  await f.put('apps/desktop/src/new.ts');
  f.ok();
  const previous = await f.builds();
  await rm(join(f.root, 'apps/desktop/src/new.ts'));
  await f.put('apps/desktop/src/renamed.ts');
  f.ok();
  assert.equal(await f.builds(), previous + 1);
  await rm(join(f.root, 'apps/desktop/src/renamed.ts'));
  f.ok();
  assert.equal(await f.builds(), previous + 2);
});

test('a changed Rust workspace member is compiled even when its file is older than the Cargo cache', async (t) => {
  const cargo = spawnSync('which', ['cargo'], { encoding: 'utf8' });
  assert.equal(cargo.status, 0, 'this Linux package regression requires Cargo');
  const f = await fixture(t);
  await f.put('Cargo.toml', '[workspace]\nmembers = ["crates/git-hex", "crates/git-core", "apps/desktop/src-tauri"]\nresolver = "2"\n');
  const adapter = 'crates/git-hex/lib.rs';
  const hex = await readFile(join(repositoryRoot, adapter), 'utf8');
  await f.put(adapter, hex + '\npub fn probe_value() -> u8 { 1 }\n');
  await f.put('crates/git-hex/Cargo.toml', '[package]\nname = "probe-hex"\nversion = "0.1.0"\nedition = "2024"\n[lib]\npath = "lib.rs"\n');
  await f.put('crates/git-core/Cargo.toml', '[package]\nname = "probe-core"\nversion = "0.1.0"\nedition = "2021"\n[dependencies]\nprobe-hex = { path = "../git-hex" }\n');
  await f.put('apps/desktop/src-tauri/Cargo.toml', '[package]\nname = "git-khronos-desktop"\nversion = "0.1.0"\nedition = "2021"\n[dependencies]\nprobe-core = { path = "../../../crates/git-core" }\n');
  const backend = 'apps/desktop/src-tauri/src/lib.rs';
  await f.put(backend, 'pub fn value() -> u8 { probe_core::value() }\n');
  await f.put('apps/desktop/src-tauri/src/main.rs', 'fn main() { println!("{}:{}", git_khronos_desktop::value(), env!("GIT_KHRONOS_BUILD_INPUT_ID")); }\n');
  const core = 'crates/git-core/src/lib.rs';
  await f.put(core, 'pub fn value() -> u8 { probe_hex::probe_value() }\n');
  const lock = spawnSync(cargo.stdout.trim(), ['generate-lockfile', '--offline'], { cwd: f.root, encoding: 'utf8' });
  assert.equal(lock.status, 0, lock.stderr);
  const env = { PACKAGE_REAL_CARGO: cargo.stdout.trim(), PACKAGE_REAL_PATH: process.env.PATH };
  const value = () => readFile(join(f.root, 'native-probe'), 'utf8');
  f.ok(undefined, env);
  const first = await value();
  assert.match(first, /^1:[a-f0-9]{12}\n$/);
  const compileTimes = async () => {
    const libraries = JSON.parse(await readFile(join(f.root, 'native-libraries.json'), 'utf8')).sort();
    assert.equal(libraries.length, 2);
    return Promise.all(libraries.map(async path => [path, (await stat(path, { bigint: true })).mtimeNs]));
  };
  const compiled = await compileTimes();
  await f.put('apps/desktop/src/main.ts', 'renderer-only change');
  f.ok(undefined, env);
  assert.deepEqual(await compileTimes(), compiled, 'renderer edits reuse both native libraries');
  assert.notEqual(await value(), first, 'the launcher embeds the new build identity');
  await f.put(adapter, hex + '\npub fn probe_value() -> u8 { 9 }\n');
  await utimes(join(f.root, adapter), new Date(0), new Date(0));
  f.ok(undefined, env);
  assert.match(await value(), /^9:/, 'backdated adapter source must invalidate its dependents');
  await f.put(core, 'pub fn value() -> u8 { 2 }\n');
  await utimes(join(f.root, core), new Date(0), new Date(0));
  f.ok(undefined, env);
  assert.equal(await f.builds(), 4, 'Task noticed the changed bytes and invoked the package build');
  assert.match(await value(), /^2:/, 'the new package build must not reuse old native code');
  await f.put(backend, 'pub fn value() -> u8 { probe_core::value() + 1 }\n');
  await utimes(join(f.root, backend), new Date(0), new Date(0));
  f.ok(undefined, env);
  assert.match(await value(), /^3:/, 'backdated desktop changes also invalidate the backend');
  f.ok(undefined, env);
  assert.equal(await f.builds(), 5, 'an unchanged receipt still skips the build entirely');
});

test('failure to invalidate Cargo workspace outputs cannot qualify a package under a new source checksum', async (t) => {
  const f = await fixture(t);
  f.ok();
  const receipt = join(f.root, 'target/release/.git-khronos-package-build.v1.json');
  const oldReceipt = await readFile(receipt, 'utf8');
  await f.put('crates/git-core/src/lib.rs', 'new input');
  assert.notEqual(f.run(undefined, { FAIL_CARGO_CLEAN: '1' }).status, 0);
  assert.equal(await f.builds(), 1, 'Tauri did not start after the invalidation failure');
  assert.equal(await readFile(receipt, 'utf8'), oldReceipt);
  await stat(`${receipt}.pending`);
  f.ok();
  assert.equal(await f.builds(), 2);
  assert.notEqual(JSON.parse(await readFile(receipt, 'utf8')).checksum, JSON.parse(oldReceipt).checksum);
});

test('missing required outputs rebuild and --force rebuilds unchanged inputs', async (t) => {
  const f = await fixture(t);
  f.ok();
  for (const path of outputs) {
    const previous = await f.builds();
    await rm(join(f.root, path));
    f.ok();
    assert.equal(await f.builds(), previous + 1, path);
  }
  const previous = await f.builds();
  f.ok(['--force', 'package:deb']);
  assert.equal(await f.builds(), previous + 1);
});

test('failed builds are retried, and failed verification is not skipped', async (t) => {
  const f = await fixture(t);
  f.ok();
  await f.put('apps/desktop/src/main.ts', 'changed');
  assert.notEqual(f.run(undefined, { FAIL_BUILD: '1' }).status, 0);
  const previous = await f.builds();
  f.ok();
  assert.equal(await f.builds(), previous + 1);
  assert.notEqual(f.run(undefined, { FAIL_VERIFY: '1' }).status, 0);
  const builds = await f.builds();
  f.ok();
  assert.equal(await f.builds(), builds);
  assert.equal((await f.calls()).at(-1), 'verify');
});

test('an unreadable package rebuilds even when all output paths exist', async (t) => {
  const f = await fixture(t);
  f.ok();
  await f.put(outputs[1], 'incomplete package');
  f.ok();
  assert.equal(await f.builds(), 2);
});

test('packaging uses workspace temporary storage by default and honors explicit TMPDIR', async (t) => {
  const f = await fixture(t);
  f.ok(undefined, { TMPDIR: '' });
  assert.equal(await readFile(join(f.root, 'build-tmpdir'), 'utf8'), join(f.root, 'target/package-tmp'));
  const explicit = join(f.root, 'explicit-tmp');
  f.ok(['--force', 'package:deb'], { TMPDIR: explicit });
  assert.equal(await readFile(join(f.root, 'build-tmpdir'), 'utf8'), explicit);
});

test('packaging honors absolute and relative Cargo outputs without reusing another target cache', async (t) => {
  const f = await fixture(t);
  f.ok();
  for (const target of [join(f.root, 'absolute Cargo output'), 'relative Cargo output']) {
    const env = { CARGO_TARGET_DIR: target };
    f.ok(undefined, env);
    f.ok(undefined, env);
    const directory = target.startsWith('/') ? target : join(f.root, target);
    assert.equal(await readFile(join(directory, 'release/git-khronos'), 'utf8'), 'built');
  }
  assert.equal(await f.builds(), 3);
});

test('system installation uses the same incremental packaging path', async (t) => {
  const f = await fixture(t);
  f.ok(['install:system']);
  f.ok(['install:system'], { FAIL_RECEIPT_UNPACK: '1' });
  assert.deepEqual(await f.calls(), ['build', 'install', 'install']);
});

test('system installation rejects archive arguments instead of building or installing another package', async (t) => {
  const f = await fixture(t);
  const result = f.run(['install:linux', '--', 'archived builds/Git-Khronos_0.1.6_amd64.deb']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /takes no archive argument/);
  await assert.rejects(f.calls(), { code: 'ENOENT' });
});

test('the local install preview builds and verifies the package without invoking install', async (t) => {
  const f = await fixture(t);
  f.ok(['install:linux:dry-run']);
  f.ok(['install:system:dry-run']);
  assert.deepEqual(await f.calls(), ['build', 'simulate-install', 'simulate-install']);
  assert.notEqual(f.run(['install:linux:dry-run'], { FAIL_VERIFY: '1' }).status, 0);
  assert.equal((await f.calls()).at(-1), 'simulate-install');
});

test('previewing a selected archive does not start a build', async (t) => {
  const f = await fixture(t);
  const archive = 'archived builds/Git-Khronos_0.1.6_amd64.deb';
  f.ok(['install:linux:dry-run', '--', archive]);
  assert.notEqual(f.run(['install:linux:dry-run', '--', archive, 'another.deb']).status, 0);
  assert.deepEqual(await f.calls(), ['simulate-install ' + archive]);
});

test('names the real Debian artifact without spaces and keeps naming idempotent', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'git-khronos-deb-name-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'tools'), { recursive: true });
  const script = join(root, 'tools/manage-linux-package.sh');
  await copyFile(join(repositoryRoot, 'tools/manage-linux-package.sh'), script);
  const payload = join(root, 'payload');
  await mkdir(join(payload, 'DEBIAN'), { recursive: true });
  await writeFile(join(payload, 'DEBIAN/control'), [
    'Package: git-khronos',
    'Version: 0.1.0',
    'Architecture: amd64',
    'Maintainer: Fixture <fixture@example.test>',
    'Description: Filename regression fixture',
    '',
  ].join('\n'));
  const directory = join(root, 'target/release/bundle/deb');
  await mkdir(directory, { recursive: true });
  const original = join(directory, 'Git Khronos_0.1.0_amd64.deb');
  const expected = join(directory, 'Git-Khronos_0.1.0_amd64.deb');
  const built = spawnSync('dpkg-deb', ['--build', payload, original], { encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const env = { ...process.env };
    delete env.TMPDIR;
    delete env.CARGO_TARGET_DIR;
    const result = spawnSync('bash', [script, 'name'], { encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected);
    assert.ok((await stat(expected)).isFile());
    await assert.rejects(stat(original), { code: 'ENOENT' });
    assert.ok((await stat(join(root, 'target/package-tmp'))).isDirectory());
  }
});

test('real artifact naming honors absolute and relative CARGO_TARGET_DIR with spaces', async (t) => {
  for (const relative of [false, true]) {
    const root = await mkdtemp(join(tmpdir(), 'git-khronos-cargo-target-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, 'tools'));
    const script = join(root, 'tools/manage-linux-package.sh');
    await copyFile(join(repositoryRoot, 'tools/manage-linux-package.sh'), script);
    const payload = join(root, 'payload');
    await mkdir(join(payload, 'DEBIAN'), { recursive: true });
    await writeFile(join(payload, 'DEBIAN/control'), [
      'Package: git-khronos', 'Version: 0.1.0', 'Architecture: amd64',
      'Maintainer: Fixture <fixture@example.test>', 'Description: Cargo target fixture', '',
    ].join('\n'));
    const target = relative ? 'relative output' : join(root, 'absolute output');
    const directory = join(relative ? root : '', target, 'release/bundle/deb');
    await mkdir(directory, { recursive: true });
    const original = join(directory, 'Git Khronos_0.1.0_amd64.deb');
    const built = spawnSync('dpkg-deb', ['--build', payload, original], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
    const result = spawnSync('bash', [script, 'name'], {
      cwd: root, encoding: 'utf8', env: { ...process.env, CARGO_TARGET_DIR: target },
    });

    test('local Ubuntu repacking preserves the launcher checksum and honors explicit compression', async (t) => {
      const root = await mkdtemp(join(tmpdir(), 'git-khronos-deb-compression-'));
      t.after(() => rm(root, { recursive: true, force: true }));
      const directory = join(root, 'release/bundle/deb');
      const apps = join(root, 'payload/usr/share/applications');
      await mkdir(directory, { recursive: true });
      await mkdir(apps, { recursive: true });
      await mkdir(join(root, 'payload/DEBIAN'));
      await writeFile(join(root, 'payload/DEBIAN/control'), 'Package: git-khronos\nVersion: 1\nArchitecture: all\nMaintainer: Test <test@example.org>\nDescription: fixture\n');
      await writeFile(join(apps, 'Git Khronos.desktop'), 'launcher\n');
      await writeFile(join(root, 'payload/DEBIAN/md5sums'), `${createHash('md5').update('launcher\n').digest('hex')}  usr/share/applications/Git Khronos.desktop\n`);
      await writeFile(join(root, 'dpkg-vendor'), '#!/bin/sh\n[ "$1 $2" = "--derives-from Ubuntu" ]\n', { mode: 0o755 });
      const env = { ...process.env, TMPDIR: root, CARGO_TARGET_DIR: root, PATH: `${root}:${process.env.PATH}` };
      delete env.DPKG_DEB_COMPRESSOR_TYPE;
      delete env.DPKG_DEB_COMPRESSOR_LEVEL;
      for (const compression of ['xz', 'gzip']) {
        if (compression === 'gzip') env.DPKG_DEB_COMPRESSOR_TYPE = 'gzip';
        const raw = join(directory, 'raw.deb');
        const built = spawnSync('dpkg-deb', ['-b', join(root, 'payload'), raw], { encoding: 'utf8' });
        assert.equal(built.status, 0, built.stderr);
        const named = spawnSync('bash', [join(repositoryRoot, 'tools/manage-linux-package.sh'), 'name', 'local'], { env, encoding: 'utf8' });
        assert.equal(named.status, 0, named.stderr);
        const archive = named.stdout.trim();
        assert.ok(spawnSync('ar', ['t', archive], { encoding: 'utf8' }).stdout.split('\n').includes(`data.tar.${compression === 'xz' ? 'xz' : 'gz'}`));
        const unpacked = join(root, compression);
        assert.equal(spawnSync('dpkg-deb', ['-R', archive, unpacked]).status, 0);
        assert.equal(spawnSync('md5sum', ['-c', 'DEBIAN/md5sums'], { cwd: unpacked }).status, 0);
        assert.equal(await readFile(join(unpacked, 'usr/share/applications/git-khronos.desktop'), 'utf8'), 'launcher\n');
        await unlink(archive);
      }
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), join(directory, 'Git-Khronos_0.1.0_amd64.deb'));
    await assert.rejects(stat(original), { code: 'ENOENT' });
    await assert.rejects(stat(join(root, 'target/release/bundle/deb')), { code: 'ENOENT' });
  }
});

async function packagePayloadFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'git-khronos-package-payload-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'tools'));
  const script = join(root, 'tools/manage-linux-package.sh');
  await copyFile(join(repositoryRoot, 'tools/manage-linux-package.sh'), script);
  const payload = join(root, 'payload');
  const put = async (path, content) => {
    const target = join(payload, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  };
  await put('DEBIAN/control', [
    'Package: git-khronos', 'Version: 0.1.0', 'Architecture: amd64',
    'Conflicts: git-khronos-desktop', 'Replaces: git-khronos-desktop',
    'Section: vcs', 'Maintainer: Fixture <fixture@example.test>',
    'Depends: git (>= 1:2.39), libc6 (>= 2.35), libwebkit2gtk-4.1-0, libgtk-3-0',
    'Description: Package payload regression fixture', '',
  ].join('\n'));
  await put('usr/bin/git-khronos', '#!/bin/sh\nexit 0\n');
  await chmod(join(payload, 'usr/bin/git-khronos'), 0o755);
  await put('usr/share/applications/git-khronos.desktop', [
    '[Desktop Entry]', 'Type=Application', 'Name=Git Khronos',
    'Exec=git-khronos %U', 'MimeType=x-scheme-handler/git-khronos;', 'Icon=git-khronos', 'StartupWMClass=git-khronos', '',
  ].join('\n'));
  for (const size of ['32x32', '128x128', '256x256@2']) {
    await put(`usr/share/icons/hicolor/${size}/apps/git-khronos.png`, 'fixture');
  }
  await mkdir(join(root, 'packaging/debian'), { recursive: true });
  await writeFile(join(root, 'packaging/debian/copyright'), 'fixture');
  await writeFile(join(root, 'THIRD_PARTY_NOTICES.md'), 'fixture');
  for (const name of ['copyright', 'THIRD_PARTY_NOTICES.md']) {
    await put(`usr/share/doc/git-khronos/${name}`, 'fixture');
  }
  await put('usr/share/doc/git-khronos/changelog.gz', gzipSync('fixture'));
  await put('usr/share/man/man1/git-khronos.1.gz', gzipSync('fixture'));
  const notices = gzipSync('{"scope":"Owned package fixture, not release metadata"}\n');
  await put('usr/share/doc/git-khronos/rust-dependency-notices.json.gz', notices);
  await mkdir(join(root, 'target/package-assets'), { recursive: true });
  await writeFile(join(root, 'target/package-assets/rust-dependency-notices.json.gz'), notices);
  const frontendNotices = gzipSync('Owned frontend notices fixture\n');
  await put('usr/share/doc/git-khronos/frontend-dependency-notices.txt.gz', frontendNotices);
  await writeFile(join(root, 'target/package-assets/frontend-dependency-notices.txt.gz'), frontendNotices);
  const directory = join(root, 'target/release/bundle/deb');
  await mkdir(directory, { recursive: true });
  await copyFile(join(payload, 'usr/bin/git-khronos'), join(root, 'target/release/git-khronos'));
  await chmod(join(root, 'target/release/git-khronos'), 0o755);
  const artifact = join(directory, 'fixture.deb');
  const build = () => {
    const result = spawnSync('dpkg-deb', ['--build', payload, artifact], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  const verify = (extraEnv = {}) => spawnSync('bash', [script, 'verify'], {
    encoding: 'utf8', env: { ...process.env, CARGO_TARGET_DIR: '', TMPDIR: root, ...extraEnv },
  });
  const print = () => spawnSync('bash', [script, 'print-package'], {
    encoding: 'utf8', env: { ...process.env, CARGO_TARGET_DIR: '', TMPDIR: root },
  });
  return { root, script, payload, artifact, put, build, verify, print };
}

test('local install preview uses unprivileged APT simulation for normal and legacy installs', async (t) => {
  const f = await packagePayloadFixture(t);
  f.build();
  const bin = join(f.root, 'bin');
  const aptLog = join(f.root, 'apt-preview');
  const deniedLog = join(f.root, 'privileged-command');
  await mkdir(bin);
  const refuse = '#!/bin/sh\n: > "$DENIED_LOG"\nexit 99\n';
  await writeFile(join(bin, 'sudo'), refuse, { mode: 0o755 });
  await writeFile(join(f.root, 'tools/guard-linux-package-transition.sh'), refuse, { mode: 0o755 });
  await writeFile(join(bin, 'dpkg-query'), '#!/bin/sh\nprintf "%s" "$LEGACY_STATUS"\n', { mode: 0o755 });
  await writeFile(join(bin, 'apt-get'), '#!/bin/sh\n[ "$1" = install ] && [ "$2" = --simulate ] || exit 99\nprintf "%s\\n" "$@" > "$APT_LOG"\n', { mode: 0o755 });
  const run = (legacy, ...archives) => spawnSync('bash', [f.script, 'simulate-install', ...archives], { encoding: 'utf8',
    env: { ...process.env, CARGO_TARGET_DIR: '', TMPDIR: f.root, PATH: `${bin}:${process.env.PATH}`,
      APT_LOG: aptLog, DENIED_LOG: deniedLog, LEGACY_STATUS: legacy },
  });
  for (const [status, flags] of [['not-installed', ['--no-remove']], ['installed', ['-o', 'APT::Get::Assume-Yes=false']]]) {
    const preview = run(status);
    assert.equal(preview.status, 0, preview.stderr);
    assert.match(preview.stdout, /APT dry run only/);
    assert.doesNotMatch(preview.stdout, /Git Khronos is installed/);
    assert.deepEqual((await readFile(aptLog, 'utf8')).trim().split('\n'), [
      'install', '--simulate', '--reinstall', ...flags, f.artifact,
    ]);
    await assert.rejects(stat(deniedLog), { code: 'ENOENT' });
  }
  await rm(aptLog);
  await writeFile(join(f.root, 'target/release/git-khronos'), 'not the verified binary');
  const refused = run('not-installed');
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /packaged executable differs/);
  await assert.rejects(stat(aptLog), { code: 'ENOENT' });

  // An explicit archive is independent of the most recent build directory,
  // but still only reaches unprivileged APT simulation with the exact path.
  const archive = join(f.root, 'archive with spaces.deb');
  await copyFile(f.artifact, archive);
  const explicit = run('not-installed', archive);
  assert.equal(explicit.status, 0, explicit.stderr);
  assert.match(explicit.stdout, /not verifying release provenance/);
  assert.deepEqual((await readFile(aptLog, 'utf8')).trim().split('\n'), [
    'install', '--simulate', '--reinstall', '--no-remove', archive,
  ]);
  await assert.rejects(stat(deniedLog), { code: 'ENOENT' });
  await rm(aptLog);
  const invalid = join(f.root, 'not-a-package.deb');
  await writeFile(invalid, 'not a package');
  assert.notEqual(run('not-installed', invalid).status, 0);
  await assert.rejects(stat(aptLog), { code: 'ENOENT' });

  const install = spawnSync('bash', [f.script, 'install', archive], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, APT_LOG: aptLog, DENIED_LOG: deniedLog },
  });
  assert.notEqual(install.status, 0);
  assert.match(install.stderr, /install \(no archive argument\)/);
  await assert.rejects(stat(aptLog), { code: 'ENOENT' });
  await assert.rejects(stat(deniedLog), { code: 'ENOENT' });
});

test('failed package extraction cleans its owned temporary directory without masking the error', async (t) => {
  const { root, build, verify } = await packagePayloadFixture(t);
  build();
  const temporaryRoot = join(root, "temp storage ' quoted");
  await mkdir(temporaryRoot);
  await writeFile(join(temporaryRoot, 'unrelated'), 'preserve');
  const bin = join(root, 'bin');
  await mkdir(bin);
  const extractor = join(bin, 'dpkg-deb');
  await writeFile(extractor, `#!/bin/bash
if [[ "$1" == --extract ]]; then
  mkdir -p -- "$3/partial-payload"
  printf 'fixture extraction failed\\n' >&2
  exit 7
fi
exec /usr/bin/dpkg-deb "$@"
`);
  await chmod(extractor, 0o755);
  const result = verify({ TMPDIR: temporaryRoot, PATH: `${bin}:${process.env.PATH}` });
  assert.equal(result.status, 7, result.stderr);
  assert.match(result.stderr, /fixture extraction failed/);
  assert.doesNotMatch(result.stderr, /unbound variable/);
  assert.deepEqual(await readdir(temporaryRoot), ['unrelated'],
    'a rejected or damaged package must not leave its extracted files behind');
  assert.equal(await readFile(join(temporaryRoot, 'unrelated'), 'utf8'), 'preserve');
});

test('successful package verification cleans only its owned temporary directory', async (t) => {
  const { root, build, verify } = await packagePayloadFixture(t);
  build();
  const temporaryRoot = join(root, "temp storage ' quoted");
  await mkdir(temporaryRoot);
  await writeFile(join(temporaryRoot, 'unrelated'), 'preserve');

  const result = verify({ TMPDIR: temporaryRoot });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(await readdir(temporaryRoot), ['unrelated']);
  assert.equal(await readFile(join(temporaryRoot, 'unrelated'), 'utf8'), 'preserve');
});

test('local package verification keeps generated stronger glibc requirements and rejects a missing baseline', async (t) => {
  const { payload, put, build, verify } = await packagePayloadFixture(t);
  build();
  assert.equal(verify().status, 0);

  const control = await readFile(join(payload, 'DEBIAN/control'), 'utf8');
  await put('DEBIAN/control', control.replace('libc6 (>= 2.35)', 'libc6 (>= 2.39)'));
  build();
  assert.equal(verify().status, 0, 'local builds on newer systems must retain their truthful dependencies');
  await put('DEBIAN/control', control.replace('libc6 (>= 2.35)', 'libc6'));
  build();
  const refused = verify();
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /glibc 2\.35 or newer/);
});

test('Ubuntu release ABI gate checks numeric symbol versions and declared requirements independently', () => {
  const versions = 'Name: GLIBC_2.9 Flags: none\nName: GLIBC_2.34 Flags: none\nName: GLIBC_2.35 Flags: none';
  assert.deepEqual(verifyGlibcBaseline('git (>= 1:2.39), libc6 (>= 2.35)', versions).required,
    ['2.9', '2.34', '2.35']);
  for (const [depends, info] of [
    ['libc6', versions],
    ['libc6 (>= 2.34)', versions],
    ['libc6 (>= 2.35), libc6 (>= 2.39)', versions],
    ['libc6 (>= 2.35) | other-libc', versions],
    ['libc6 (>= 2.35)', 'No version information found'],
    ['libc6 (>= 2.35)', 'Name: GLIBC_2.36 Flags: none'],
    ['libc6 (>= 2.35)', 'Name: GLIBC_ABI_DT_RELR Flags: none'],
    ['libc6 (>= 2.35)', 'Name: GLIBC_PRIVATE Flags: none'],
  ]) {
    assert.throws(() => verifyGlibcBaseline(depends, info), undefined, `${depends}\n${info}`);
  }
});

test('Jammy release overlay retains every other explicit runtime dependency', async () => {
  const normal = JSON.parse(await readFile(join(repositoryRoot, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
  const jammy = JSON.parse(await readFile(join(repositoryRoot, 'packaging/linux/ubuntu-jammy.conf.json'), 'utf8'));
  const withoutLibc = depends => depends.filter(dependency => !dependency.startsWith('libc6 '));
  assert.deepEqual(withoutLibc(jammy.bundle.linux.deb.depends), withoutLibc(normal.bundle.linux.deb.depends));
  assert.deepEqual(Object.keys(jammy.bundle.linux.deb), ['depends']);
});

test('Ubuntu ABI gate inspects the actual packaged ELF without running it', async (t) => {
  const f = await packagePayloadFixture(t);
  const executable = join(f.payload, 'usr/bin/git-khronos');
  const compiled = spawnSync('cc', ['-x', 'c', '-o', executable, '-'], {
    input: 'int main(void) { return 73; }\n', encoding: 'utf8',
  });
  assert.equal(compiled.status, 0, `${compiled.error ?? ''}\n${compiled.stderr}`);
  f.build();
  const result = checkPackage(f.artifact);
  assert.equal(result.glibc.declared, '2.35');
  assert.match(result.packageSha256, /^[0-9a-f]{64}$/);
  const key = 'owned-fixture-key';
  const receipt = {
    version: 1, checksum: 'ubuntu-jammy:fixture',
    buildConfiguration: { updaterPublicKeySha256: createHash('sha256').update(key).digest('hex') },
    outputs: { package: { sha256: result.packageSha256 } },
  };
  const report = {
    suite: 'environment', passed: true, packageSha256: result.packageSha256,
    installedExecutable: true, executable: '/usr/bin/git-khronos',
    executableSha256: createHash('sha256').update(await readFile(executable)).digest('hex'),
    installedDesktopEntry: {
      path: '/usr/share/applications/git-khronos.desktop',
      sha256: createHash('sha256').update(await readFile(join(f.payload, 'usr/share/applications/git-khronos.desktop'))).digest('hex'),
    },
    inheritedGitEnvironment: true,
    initialRepositoryIntegrity: { passed: true, exitCode: 0 },
    repositoryIntegrity: { passed: true, exitCode: 0 },
    scenarios: [
      'native-updates-menu-recognizes-publisher-trust-with-default-off-and-no-installable-offer',
      'native-updates-automatic-setting-describes-download-and-install-consent',
    ],
    applicationUpdates: { nativeStatus: { runningVersion: '0.1.0', packageFormat: 'deb',
      configured: true, automatic: false, offerId: null, canInstall: false } },
  };
  const evidence = ['receipt.json', 'report.json', 'public.key'].map(name => join(f.root, name));
  const saveEvidence = async (nativeReport = report) => {
    await Promise.all([JSON.stringify(receipt), JSON.stringify(nativeReport), key]
      .map((value, index) => writeFile(evidence[index], value)));
  };
  await saveEvidence();
  assert.equal(await checkEvidence(...evidence, f.artifact), result.packageSha256);
  for (const change of [{ installedExecutable: false }, { executable: '/tmp/extracted/usr/bin/git-khronos' },
    { installedDesktopEntry: null }, { inheritedGitEnvironment: false }, { initialRepositoryIntegrity: null },
    { repositoryIntegrity: { passed: false, exitCode: 1 } }]) {
    await saveEvidence({ ...report, ...change });
    await assert.rejects(checkEvidence(...evidence, f.artifact), /Expected an installed environment report/);
  }
  for (const change of [{ executableSha256: '8'.repeat(64) },
    { installedDesktopEntry: { ...report.installedDesktopEntry, sha256: '9'.repeat(64) } },
    { applicationUpdates: { nativeStatus: { ...report.applicationUpdates.nativeStatus, runningVersion: '0.0.1' } } }]) {
    await saveEvidence({ ...report, ...change });
    await assert.rejects(checkEvidence(...evidence, f.artifact), /Installed runtime evidence differs from the qualified artifact/);
  }
  const control = await readFile(join(f.payload, 'DEBIAN/control'), 'utf8');
  await f.put('DEBIAN/control', control.replace('libc6 (>= 2.35)', 'libc6 (>= 2.39)'));
  f.build();
  assert.throws(() => checkPackage(f.artifact), /Release libc6 floor is 2.39/);
  const focusedRequest = { version: 1, checks: [{
    suite: 'smoke', distribution: { id: 'ubuntu', versionId: '24.04' },
    inheritedGitEnvironment: false, requiredScenarios: ['production-csp'],
  }] };
  const focused = await reportInstalledAcceptance(f.artifact, [], { focusedRequest });
  assert.equal(focused.focusedAcceptance.complete, false);
  assert.equal(focused.releaseMatrix, undefined);
  await assert.rejects(reportInstalledAcceptance(f.artifact, [], { releaseMatrix: true }), /Release libc6 floor is 2.39/);
  await assert.rejects(reportInstalledAcceptance(f.artifact, [], { releaseMatrix: true, focusedRequest }),
    /Focused acceptance cannot qualify a release matrix/);
  receipt.outputs.package.sha256 = report.packageSha256 = createHash('sha256')
    .update(await readFile(f.artifact)).digest('hex');
  await saveEvidence();
  await assert.rejects(checkEvidence(...evidence, f.artifact), /Release libc6 floor is 2.39/);
  await f.put('usr/bin/git-khronos', '#!/bin/sh\nexit 0\n');
  f.build();
  assert.throws(() => checkPackage(f.artifact), /Command failed/);
});

test('package verification rejects stale Debian copyright text', async t => {
  const f = await packagePayloadFixture(t);
  f.build();
  assert.equal(f.verify().status, 0);
  await writeFile(join(f.root, 'packaging/debian/copyright'), 'updated terms');
  assert.match(f.verify().stderr, /copyright differs/);
  await f.put('usr/share/doc/git-khronos/copyright', 'updated terms');
  f.build();
  assert.equal(f.verify().status, 0);
});

test('package verification requires the exact project notices including embedded components', async t => {
  const f = await packagePayloadFixture(t);
  f.build();
  assert.equal(f.verify().status, 0);
  const notices = join(f.root, 'THIRD_PARTY_NOTICES.md');
  await writeFile(notices, 'fixture with a newly identified embedded component');
  assert.match(f.verify().stderr, /third-party notices differ/);
  const path = 'usr/share/doc/git-khronos/THIRD_PARTY_NOTICES.md';
  await f.put(path, await readFile(notices));
  f.build();
  assert.equal(f.verify().status, 0);
  await rm(notices);
  assert.notEqual(f.verify().status, 0);
});

for (const [kind, filename] of [['Rust', 'rust-dependency-notices.json.gz'], ['frontend', 'frontend-dependency-notices.txt.gz']]) {
test(`package verification rejects missing, corrupt or stale ${kind} notice payloads`, async (t) => {
  const f = await packagePayloadFixture(t);
  f.build();
  assert.equal(f.verify().status, 0);
  const path = `usr/share/doc/git-khronos/${filename}`;
  await rm(join(f.payload, path));
  f.build();
  assert.match(f.verify().stderr, /payload is missing/);
  await f.put(path, 'not gzip');
  f.build();
  assert.notEqual(f.verify().status, 0);
  await f.put(path, gzipSync('different but valid gzip'));
  f.build();
  assert.match(f.verify().stderr, /notices differ/);
  const expected = join(f.root, `target/package-assets/${filename}`);
  await f.put(path, await readFile(expected));
  await rm(expected);
  f.build();
  assert.ok(f.verify().stderr.includes(`generated ${kind} notices are missing`));
});
}

test('both Linux bundle formats include the generated catalog from the preparation hook', async () => {
  const config = JSON.parse(await readFile(join(repositoryRoot, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
  assert.equal(config.build.beforeBundleCommand, 'node tools/prepare-linux-package.mjs');
  for (const format of ['deb', 'rpm']) {
    assert.equal(config.bundle.linux[format].files['/usr/share/doc/git-khronos/rust-dependency-notices.json.gz'],
      '../../../target/package-assets/rust-dependency-notices.json.gz');
    assert.equal(config.bundle.linux[format].files['/usr/share/doc/git-khronos/frontend-dependency-notices.txt.gz'],
      '../../../target/package-assets/frontend-dependency-notices.txt.gz');
  }
});

test('native builds generate platform icons from the tracked master SVG', async () => {
  const packageJson = JSON.parse(await readFile(join(repositoryRoot, 'package.json'), 'utf8'));
  const config = JSON.parse(await readFile(join(repositoryRoot, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
  const gitignore = await readFile(join(repositoryRoot, '.gitignore'), 'utf8');
  const nx = JSON.parse(await readFile(join(repositoryRoot, 'nx.json'), 'utf8'));
  const taskfile = await readFile(join(repositoryRoot, 'Taskfile.yml'), 'utf8');

  assert.equal(packageJson.scripts['icons:generate'],
    'tauri icon apps/desktop/src-tauri/icons/icon.svg --output apps/desktop/src-tauri/icons');
  assert.match(config.build.beforeDevCommand, /^pnpm icons:generate && /);
  assert.match(config.build.beforeBuildCommand, /^pnpm icons:generate && /);
  const desktop = JSON.parse(await readFile(join(repositoryRoot, 'apps/desktop/project.json'), 'utf8')).targets;
  const contracts = JSON.parse(await readFile(join(repositoryRoot, 'libs/contracts/project.json'), 'utf8')).targets;
  assert.equal(desktop['generate-native-icons'].cache, false);
  assert.equal(desktop['generate-native-icons'].options.command, 'pnpm icons:generate');
  for (const target of ['check', 'test', 'release-staging-test']) {
    assert.ok(desktop[target].dependsOn.includes('generate-native-icons'), target);
  }
  for (const target of ['check', 'generate']) {
    assert.ok(contracts[target].dependsOn.some(dependency =>
      dependency.target === 'generate-native-icons' && dependency.projects.includes('desktop')), target);
  }
  for (const output of ['*.png', '*.ico', '*.icns', 'android/', 'ios/']) {
    assert.ok(gitignore.includes(`apps/desktop/src-tauri/icons/${output}`), `expected ${output} to be ignored`);
  }
  for (const extension of ['png', 'ico', 'icns']) {
    assert.ok(nx.namedInputs.production.includes(`!{projectRoot}/src-tauri/icons/**/*.${extension}`));
    assert.ok(taskfile.includes(`exclude: apps/desktop/src-tauri/icons/**/*.${extension}`));
  }
  assert.ok(taskfile.includes('apps/desktop/src-tauri/icons/icon.svg'));
});

test('package verification rejects the development-only IPC exporter', async (t) => {
  const { put, build, verify } = await packagePayloadFixture(t);
  build();
  const valid = verify();
  assert.equal(valid.status, 0, valid.stderr);
  await put('usr/bin/export-ipc', 'development-only tool');
  build();
  const invalid = verify();
  assert.notEqual(invalid.status, 0, 'development-only generator must not ship');
  assert.match(invalid.stderr, /development-only.*export-ipc/);
});

test('package cache validity rejects readable control metadata with a missing executable', async (t) => {
  const { payload, artifact, build, print } = await packagePayloadFixture(t);
  build();
  const valid = print();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stdout.trim(), artifact);
  await rm(join(payload, 'usr/bin/git-khronos'));
  build();
  const control = spawnSync('dpkg-deb', ['--field', artifact, 'Package'], { encoding: 'utf8' });
  assert.equal(control.status, 0, control.stderr);
  assert.equal(control.stdout.trim(), 'git-khronos');
  const broken = print();
  assert.notEqual(broken.status, 0, 'the Task build status must reject an invalid payload, not just read its header');
  assert.match(broken.stderr, /executable is missing/);
  assert.equal(broken.stdout, '');
});

async function legacyPackageFixture(t) {
  await requireHookFreeDpkg();
  const { payload, artifact, put, build } = await packagePayloadFixture(t);
  const root = dirname(payload);
  // Consume the same relationship fields that Tauri writes to the real deb.
  // The real candidate must still be checked separately after rebuilding.
  const config = JSON.parse(await readFile(join(repositoryRoot, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
  const relationships = [['Conflicts', 'conflicts'], ['Replaces', 'replaces'], ['Provides', 'provides']]
    .filter(([, key]) => config.bundle.linux.deb[key]?.length)
    .map(([field, key]) => `${field}: ${config.bundle.linux.deb[key].join(', ')}`);
  const control = (await readFile(join(payload, 'DEBIAN/control'), 'utf8'))
    .split('\n').filter(line => !/^(Conflicts|Replaces|Provides):/.test(line)).join('\n');
  await put('DEBIAN/control', `${control}${relationships.join('\n')}\n`);
  build();

  const legacy = join(root, 'legacy');
  const legacyFile = async (path, contents) => {
    const file = join(legacy, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, contents);
  };
  await legacyFile('DEBIAN/control', [
    'Package: git-khronos-desktop', 'Version: 0.1.0', 'Architecture: amd64',
    'Maintainer: Fixture <fixture@example.test>',
    'Description: Independently constructed legacy ownership fixture', '',
  ].join('\n'));
  await legacyFile('usr/bin/git-khronos-desktop', '#!/bin/sh\nexit 0\n');
  await chmod(join(legacy, 'usr/bin/git-khronos-desktop'), 0o755);
  await legacyFile('usr/share/applications/Git Khronos.desktop', '[Desktop Entry]\nExec=git-khronos-desktop\n');
  const legacyDeb = join(root, 'legacy.deb');
  const packed = spawnSync('dpkg-deb', ['--build', legacy, legacyDeb], { encoding: 'utf8' });
  assert.equal(packed.status, 0, packed.stderr);

  // Both packages have only a control file and data: no maintainer scripts.
  // Fakeroot simulates ownership; explicit root AND admin paths prohibit use
  // of the host dpkg database. No sudo, dependency forcing, or overwrite forcing.
  const privateRoot = join(root, 'private-dpkg-root');
  const admin = join(privateRoot, 'var/lib/dpkg');
  await mkdir(join(admin, 'updates'), { recursive: true });
  await writeFile(join(admin, 'status'), '');
  const sentinel = join(privateRoot, 'unrelated-user-data');
  await writeFile(sentinel, 'must remain unchanged\n');
  const dpkg = args => spawnSync('fakeroot', [
    'dpkg', `--root=${privateRoot}`, `--admindir=${admin}`, `--log=${join(admin, 'fixture.log')}`,
    ...args,
  ], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, timeout: 30_000 });
  const unpack = file => dpkg(['--unpack', file]);
  const old = unpack(legacyDeb);
  assert.equal(old.status, 0, `${old.error ?? ''}\n${old.stdout}\n${old.stderr}`);
  return { root, payload, artifact, put, build, privateRoot, admin, sentinel, dpkg, unpack };
}

test('renamed package replaces the legacy payload in a private dpkg database', async (t) => {
  const { artifact, privateRoot, sentinel, unpack } = await legacyPackageFixture(t);
  const upgraded = unpack(artifact);
  assert.equal(await readFile(sentinel, 'utf8'), 'must remain unchanged\n');
  if (upgraded.status !== 0) {
    assert.match(await readFile(join(privateRoot, 'usr/share/applications/Git Khronos.desktop'), 'utf8'), /^Exec=git-khronos-desktop$/m);
  }
  assert.equal(upgraded.status, 0, `${upgraded.error ?? ''}\n${upgraded.stdout}\n${upgraded.stderr}`);
  assert.equal(await readFile(join(privateRoot, 'usr/bin/git-khronos'), 'utf8'), '#!/bin/sh\nexit 0\n');
  assert.match(await readFile(join(privateRoot, 'usr/share/applications/git-khronos.desktop'), 'utf8'), /^Exec=git-khronos %U$/m);
  await assert.rejects(stat(join(privateRoot, 'usr/bin/git-khronos-desktop')), { code: 'ENOENT' });
});

test('Debian install-time downgrade refusal preserves a newly installed version and payload', async (t) => {
  await requireHookFreeDpkg();
  const root = await mkdtemp(join(tmpdir(), 'khronos-update-version-guard-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const privateRoot = join(root, 'private-dpkg-root');
  const admin = join(privateRoot, 'var/lib/dpkg');
  const payload = 'usr/share/khronos-updater-fixture/version';
  const packageName = 'khronos-updater-fixture';
  const options = { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, timeout: 30_000 };
  await mkdir(join(admin, 'updates'), { recursive: true });
  await writeFile(join(admin, 'status'), '');
  for (const version of ['1.0.0', '2.0.0', '3.0.0']) {
    const source = join(root, version);
    await mkdir(join(source, 'DEBIAN'), { recursive: true });
    await mkdir(dirname(join(source, payload)), { recursive: true });
    await writeFile(join(source, 'DEBIAN/control'), [
      `Package: ${packageName}`, `Version: ${version}`, 'Architecture: all',
      'Maintainer: Fixture <fixture@example.test>', 'Description: Local updater guard fixture', '',
    ].join('\n'));
    await writeFile(join(source, payload), version);
    const packed = spawnSync('dpkg-deb', ['--root-owner-group', '--build', source, join(root, `${version}.deb`)], options);
    assert.equal(packed.status, 0, packed.stderr);
  }

  // The harmless fixtures have no maintainer scripts. The root and admin
  // database are private even when the suite runs under an administrator.
  for (const [offered, expected] of [['2.0.0', '2.0.0'], ['1.0.0', '2.0.0'], ['3.0.0', '3.0.0']]) {
    const install = spawnSync('fakeroot', ['dpkg', `--root=${privateRoot}`, `--admindir=${admin}`,
      `--log=${join(admin, 'fixture.log')}`, '--refuse-downgrade', '-i', join(root, `${offered}.deb`)], options);
    assert.equal(install.status, 0, install.stderr);
    const query = spawnSync('dpkg-query', [`--admindir=${admin}`, '-W', '-f=${Version}', packageName], options);
    assert.equal(query.status, 0, query.stderr);
    assert.equal(query.stdout, expected);
    assert.equal(await readFile(join(privateRoot, payload), 'utf8'), expected);
  }
});

for (const unexpectedRemoval of [false, true]) {
  test(`real isolated APT ${unexpectedRemoval ? 'refuses an unrelated transitive removal before dpkg' : 'replaces only the legacy package'}`, async (t) => {
    const f = await legacyPackageFixture(t);
    const pack = async (name, extra, data = []) => {
      const directory = join(f.root, name);
      await mkdir(join(directory, 'DEBIAN'), { recursive: true });
      await writeFile(join(directory, 'DEBIAN/control'), [
        `Package: ${name}`, 'Version: 1', 'Architecture: all',
        'Maintainer: Fixture <fixture@example.test>',
        ...extra, 'Description: Private APT transaction fixture', '',
      ].join('\n'));
      for (const [path, content] of data) {
        await mkdir(dirname(join(directory, path)), { recursive: true });
        await writeFile(join(directory, path), content);
      }
      const artifact = join(f.root, `${name}.deb`);
      const result = spawnSync('dpkg-deb', ['--build', directory, artifact], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      return artifact;
    };
    const unrelatedPath = 'usr/share/fixture-unrelated/keep';
    const unrelated = await pack('fixture-unrelated', [], [[unrelatedPath, 'preserved\n']]);
    const installed = f.unpack(unrelated);
    assert.equal(installed.status, 0, installed.stderr);
    const configured = f.dpkg(['--configure', 'git-khronos-desktop', 'fixture-unrelated']);
    assert.equal(configured.status, 0, configured.stderr);

    // The independent fixture runs /bin/sh, not GTK. Packaged native acceptance
    // separately checks the real application's runtime dependencies.
    let control = (await readFile(join(f.payload, 'DEBIAN/control'), 'utf8'))
      .split('\n').filter(line => !line.startsWith('Depends:')).join('\n');
    const artifacts = [f.artifact];
    if (unexpectedRemoval) {
      control += 'Depends: fixture-transition-helper\n';
      artifacts.push(await pack('fixture-transition-helper', ['Conflicts: fixture-unrelated']));
    }
    await f.put('DEBIAN/control', control);
    f.build();

    const apt = join(f.root, 'apt');
    for (const path of ['etc/parts', 'etc/sources', 'etc/preferences.d', 'state/lists/partial', 'cache/archives/partial', 'log']) {
      await mkdir(join(apt, path), { recursive: true });
    }
    const empty = join(apt, 'etc/empty.conf');
    await writeFile(empty, '');
    const shellQuote = value => `'${value.replaceAll("'", "'\\''")}'`;
    const dpkgWrapper = join(apt, 'private-dpkg');
    const mutations = join(apt, 'dpkg-mutations');
    await writeFile(dpkgWrapper, `#!/bin/bash
set -euo pipefail
original=("$@")
while (($#)); do
  argument="$1"
  case "$argument" in
    --unpack|--install|--configure|--remove|--purge|--triggers-only|--set-selections|--clear-selections|--update-avail|--merge-avail|-i|-r|-P|-A)
      printf '%s\\n' "$argument" >> ${shellQuote(mutations)} ;;
  esac
  case "$argument" in
    --root|--instdir|--admindir|--log)
      option="$argument"; shift; value="\${1-}" ;;
    --root=*|--instdir=*|--admindir=*|--log=*)
      option="\${argument%%=*}"; value="\${argument#*=}" ;;
    *) shift; continue ;;
  esac
  case "$option" in
    --root|--instdir) expected=${shellQuote(f.privateRoot)} ;;
    --admindir) expected=${shellQuote(f.admin)} ;;
    --log) expected=${shellQuote(join(f.admin, 'fixture.log'))} ;;
  esac
  if [[ "\${value%/}" != "$expected" ]]; then
    printf 'Fixture refused a dpkg directory override\\n' >&2; exit 86
  fi
  shift
done
exec /usr/bin/dpkg --root=${shellQuote(f.privateRoot)} --admindir=${shellQuote(f.admin)} --log=${shellQuote(join(f.admin, 'fixture.log'))} "\${original[@]}"
`);
    await chmod(dpkgWrapper, 0o755);
    const hookDirectory = await mkdtemp('/tmp/git-khronos-apt-fixture-');
    t.after(() => rm(hookDirectory, { recursive: true, force: true }));
    const hook = join(hookDirectory, 'check');
    await symlink(join(repositoryRoot, 'tools/guard-linux-package-transition.sh'), hook);
    const existingHook = join(hookDirectory, 'existing');
    const existingInput = join(apt, 'existing-hook-input');
    await writeFile(existingHook, `#!/bin/sh
IFS= read -r first || exit 1
printf '%s\\n' "$first" > ${shellQuote(existingInput)}
cat >/dev/null
`);
    await chmod(existingHook, 0o755);
    const settings = [
      ['Dir::Etc', join(apt, 'etc')], ['Dir::Etc::parts', join(apt, 'etc/parts')],
      ['Dir::Etc::main', empty], ['Dir::Etc::sourcelist', empty],
      ['Dir::Etc::sourceparts', join(apt, 'etc/sources')],
      ['Dir::State', join(apt, 'state')], ['Dir::State::status', join(f.admin, 'status')],
      ['Dir::State::extended_states', join(apt, 'state/extended_states')],
      ['Dir::State::lists', join(apt, 'state/lists')], ['Dir::Cache', join(apt, 'cache')],
      ['Dir::Cache::archives', join(apt, 'cache/archives')], ['Dir::Cache::pkgcache', ''],
      ['Dir::Cache::srcpkgcache', ''], ['Dir::Log', join(apt, 'log')],
      ['Dir::Bin::dpkg', dpkgWrapper], ['APT::Architecture', 'amd64'],
      ['APT::Sandbox::User', userInfo().username],
      ['DPkg::Inhibit-Shutdown', 'false'], ['DPkg::Inhibit-Sleep', 'false'],
    ];
    const configuration = settings.map(([key, value]) => {
      assert.equal(/["\\\r\n]/.test(value), false, 'Fixture path cannot be represented in APT configuration');
      return `${key} "${value}";`;
    }).join('\n') + `\nDPkg::Pre-Install-Pkgs {"${existingHook}";};\n`;
    const config = join(apt, 'private.conf');
    await writeFile(config, configuration);
    const before = await readFile(join(f.admin, 'status'));
    // Every dpkg invocation passes the private-root wrapper; APT also has no
    // repositories, host configuration/hooks, host state, logs, or inhibitors.
    // Match the production command-line hook options and confirmation policy.
    // Only the private fixture receives the synthetic user's confirmation.
    const runApt = input => spawnSync('fakeroot', ['/usr/bin/apt-get', 'install', '--reinstall',
      '-o', `DPkg::Pre-Install-Pkgs::=${hook}`,
      '-o', `DPkg::Tools::Options::${hook}::Version=2`,
      '-o', `DPkg::Tools::Options::${hook}::InfoFD=0`,
      '-o', 'APT::Get::Assume-Yes=false', ...artifacts], { input, encoding: 'utf8', timeout: 30000,
      env: { ...process.env, APT_CONFIG: config, LC_ALL: 'C', DEBIAN_FRONTEND: 'noninteractive', BASH_ENV: '', ENV: '' } });
    if (!unexpectedRemoval) {
      const declined = runApt('n\n');
      assert.notEqual(declined.status, 0);
      assert.deepEqual(await readFile(join(f.admin, 'status')), before);
      await assert.rejects(stat(mutations), { code: 'ENOENT' });
      await assert.rejects(stat(existingInput), { code: 'ENOENT' });
    }
    const result = runApt('Y\n');
    const detail = `${result.error ?? ''}\n${result.stdout}\n${result.stderr}`;
    assert.equal(await readFile(join(f.privateRoot, unrelatedPath), 'utf8'), 'preserved\n', detail);
    // Appending our hook preserves other hooks and their default v1 protocol.
    assert.match((await readFile(existingInput, 'utf8')).trimEnd(), /^\/.+\.deb$/, detail);
    if (unexpectedRemoval) {
      assert.notEqual(result.status, 0, detail);
      assert.match(result.stderr, /APT also proposes removing fixture-unrelated/, detail);
      assert.deepEqual(await readFile(join(f.admin, 'status')), before, detail);
      await assert.rejects(stat(mutations), { code: 'ENOENT' });
      await assert.rejects(stat(join(f.privateRoot, 'usr/bin/git-khronos')), { code: 'ENOENT' });
      assert.ok((await stat(join(f.privateRoot, 'usr/bin/git-khronos-desktop'))).isFile());
    } else {
      assert.equal(result.status, 0, detail);
      assert.match(await readFile(mutations, 'utf8'), /--unpack/);
      assert.equal(await readFile(join(f.privateRoot, 'usr/bin/git-khronos'), 'utf8'), '#!/bin/sh\nexit 0\n');
      await assert.rejects(stat(join(f.privateRoot, 'usr/bin/git-khronos-desktop')), { code: 'ENOENT' });
    }
  });
}

test('package verification requires the exact legacy replacement relationships', async (t) => {
  const { payload, put, build, verify } = await packagePayloadFixture(t);
  const original = await readFile(join(payload, 'DEBIAN/control'), 'utf8');
  for (const field of ['Conflicts', 'Replaces']) {
    for (const replacement of ['', `${field}: unrelated-package`]) {
      const changed = original.split('\n').flatMap(line => line.startsWith(`${field}:`)
        ? replacement ? [replacement] : [] : [line]).join('\n');
      await put('DEBIAN/control', changed);
      build();
      const refused = verify();
      assert.notEqual(refused.status, 0);
      assert.match(refused.stderr, new RegExp(`package field ${field}`));
    }
  }
});

test('APT transition guard accepts only the legacy removal and valid action frames', () => {
  const guard = join(repositoryRoot, 'tools/guard-linux-package-transition.sh');
  const application = 'git-khronos - < 0.1.0 /tmp/a package.deb\n';
  const header = 'VERSION 2\nAcquire::https::Proxy=fixture-secret\n\n';
  const run = input => spawnSync('bash', [guard], { input, encoding: 'utf8', timeout: 5000 });
  for (const actions of [
    application,
    `git-khronos-desktop 0.1.0 > - **REMOVE**\n${application}`,
    `dependency 1 < 2 /var/cache/apt/archives/dependency_2.deb\n${application}git-khronos 0.1.0 = 0.1.0 **CONFIGURE**\n`,
  ]) {
    const accepted = run(header + actions);
    assert.equal(accepted.status, 0, `${accepted.error ?? ''}\n${accepted.stderr}`);
  }
  for (const input of [
    '', 'VERSION 1\n\n' + application, 'VERSION 3\n\n' + application,
    'VERSION 2\nfixture-secret\n\n' + application,
    'VERSION 2\nAcquire::https::Proxy=fixture-secret\n',
    header, header + application.trimEnd(), header + '\n' + application,
    header + 'git-khronos-desktop 0.1.0 > - **REMOVE**\n',
    header + application + 'unrelated-package 1 > - **REMOVE**\n',
    header + application + 'git-khronos 1 > - **REMOVE**\n',
    header + application + 'git-khronos-desktop-extra 1 > - **REMOVE**\n',
    header + application + 'bad:name 1 = 1 **CONFIGURE**\n',
    header + 'git-khronos missing\n',
    header + 'git-khronos 1 ? 2 /tmp/file.deb\n',
    header + 'git-khronos 1 = 1 **UNKNOWN**\n',
    header + 'git-khronos 1 = 1 **REMOVE** extra\n',
  ]) {
    const refused = run(input);
    assert.notEqual(refused.status, 0, input);
    assert.doesNotMatch(refused.stderr, /fixture-secret/);
  }
});

test('installer keeps fresh-install removal refusal and guards the actual legacy transaction', async (t) => {
  const f = await packagePayloadFixture(t);
  f.build();
  const guard = join(f.root, 'tools/guard-linux-package-transition.sh');
  await copyFile(join(repositoryRoot, 'tools/guard-linux-package-transition.sh'), guard);
  await chmod(guard, 0o755);
  const bin = join(f.root, 'bin');
  await mkdir(bin);
  const mock = async (name, contents) => {
    const file = join(bin, name);
    await writeFile(file, contents);
    await chmod(file, 0o755);
  };
  await mock('sudo', '#!/bin/sh\n[ "$1" = -- ] || exit 99\nshift\nexec "$@"\n');
  await mock('dpkg-query', '#!/bin/sh\nprintf "%s" "$GIT_KHRONOS_TEST_LEGACY_STATUS"\n');
  await writeFile(join(f.root, 'tools/check-installed-deb.mjs'), `import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.env.GIT_KHRONOS_PACKAGE_FIXTURE;
assert.equal(readFileSync(join(root, 'apt-acted'), 'utf8'), 'fixture action only');
const aptArgs = JSON.parse(readFileSync(join(root, 'apt-args.json'), 'utf8'));
assert.equal(process.argv[2], aptArgs.at(-1));
assert.deepEqual(readFileSync(process.argv[2]), readFileSync(${JSON.stringify(f.artifact)}));
if (process.env.GIT_KHRONOS_TEST_INSTALLED_MISMATCH) {
  console.error('Installed fixture payload differs');
  process.exit(1);
}
writeFileSync(join(root, 'installed-checked'), process.argv[2]);
`);
  await mock('apt-get', `#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = process.env.GIT_KHRONOS_PACKAGE_FIXTURE;
const args = process.argv.slice(2);
writeFileSync(root + '/apt-args.json', JSON.stringify(args));
const archive = args.at(-1);
assert.ok(archive.startsWith('/tmp/git-khronos-apt.'));
assert.equal(statSync(dirname(archive)).mode & 0o777, 0o711);
assert.equal(statSync(archive).mode & 0o777, 0o644);
assert.deepEqual(readFileSync(archive), readFileSync(${JSON.stringify(f.artifact)}));
const option = args.find(arg => arg.startsWith('DPkg::Pre-Install-Pkgs::='));
if (process.env.GIT_KHRONOS_TEST_LEGACY_STATUS && args.includes('--no-remove')) process.exit(100);
if (option) {
  const command = option.slice('DPkg::Pre-Install-Pkgs::='.length);
  if (!args.includes('DPkg::Tools::Options::' + command + '::Version=2')) process.exit(101);
  if (!args.includes('DPkg::Tools::Options::' + command + '::InfoFD=0')) process.exit(102);
  const result = spawnSync(command, [], { input: process.env.GIT_KHRONOS_APT_ACTIONS, encoding: 'utf8' });
  if (result.status !== 0) { process.stderr.write(result.stderr ?? 'Guard did not run'); process.exit(103); }
}
writeFileSync(root + '/apt-acted', 'fixture action only');
`);
  const run = (status, actions, mismatch = false) => spawnSync('bash', [f.script, 'install'], {
    encoding: 'utf8', timeout: 10000,
    // This installer scenario owns its package under f.root. An inherited
    // Cargo target must never redirect verification to a real build artifact.
    env: { ...process.env, CARGO_TARGET_DIR: '', TMPDIR: f.root, PATH: `${bin}:${process.env.PATH}`,
      GIT_KHRONOS_PACKAGE_FIXTURE: f.root, GIT_KHRONOS_TEST_LEGACY_STATUS: status,
      GIT_KHRONOS_APT_ACTIONS: actions, GIT_KHRONOS_TEST_INSTALLED_MISMATCH: mismatch ? '1' : '' },
  });
  const application = 'git-khronos - < 0.1.0 /tmp/fixture.deb\n';
  for (const [status, actions, accepted] of [
    ['', '', true],
    ['installed', `VERSION 2\n\ngit-khronos-desktop 0.1.0 > - **REMOVE**\n${application}`, true],
    ['unpacked', `VERSION 2\n\n${application}`, true],
    ['installed', `VERSION 2\n\n${application}unrelated-package 1 > - **REMOVE**\n`, false],
  ]) {
    await rm(join(f.root, 'apt-acted'), { force: true });
    await rm(join(f.root, 'installed-checked'), { force: true });
    const result = run(status, actions);
    assert.equal(result.status === 0, accepted, `${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
    const args = JSON.parse(await readFile(join(f.root, 'apt-args.json'), 'utf8'));
    assert.equal(args.includes('--no-remove'), status === '');
    await assert.rejects(stat(dirname(args.at(-1))), { code: 'ENOENT' },
      'remove the staged package directory after success or refusal');
    const option = args.find(arg => arg.startsWith('DPkg::Pre-Install-Pkgs::='));
    if (status) {
      assert.ok(option);
      assert.ok(args.includes('APT::Get::Assume-Yes=false'));
      const path = option.slice('DPkg::Pre-Install-Pkgs::='.length);
      await assert.rejects(stat(dirname(path)), { code: 'ENOENT' },
        `guard cleanup failed for ${status}/${accepted}: ${result.stderr}`);
    }
    if (accepted) {
      assert.equal(await readFile(join(f.root, 'apt-acted'), 'utf8'), 'fixture action only');
      assert.equal(await readFile(join(f.root, 'installed-checked'), 'utf8'), args.at(-1));
      assert.match(result.stdout, /Restart any running instance/);
    }
    else {
      await assert.rejects(stat(join(f.root, 'apt-acted')), { code: 'ENOENT' });
      await assert.rejects(stat(join(f.root, 'installed-checked')), { code: 'ENOENT' });
      assert.doesNotMatch(result.stdout, /Restart any running instance/);
    }
  }
  const mismatch = run('', '', true);
  assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /Installed fixture payload differs/);
  const mismatchArgs = JSON.parse(await readFile(join(f.root, 'apt-args.json'), 'utf8'));
  await assert.rejects(stat(dirname(mismatchArgs.at(-1))), { code: 'ENOENT' });
  assert.equal(await readFile(join(f.root, 'apt-acted'), 'utf8'), 'fixture action only');
  await assert.rejects(stat(join(f.root, 'installed-checked')), { code: 'ENOENT' });
  assert.doesNotMatch(mismatch.stdout, /Restart any running instance/);
});

test('uninstaller recognizes unpacked and partially configured packages without purging data', async (t) => {
  const f = await packagePayloadFixture(t);
  const bin = join(f.root, 'bin');
  await mkdir(bin);
  const mock = async (name, contents) => {
    const file = join(bin, name);
    await writeFile(file, contents);
    await chmod(file, 0o755);
  };
  await mock('sudo', '#!/bin/sh\n[ "$1" = -- ] || exit 99\nshift\nexec "$@"\n');
  await mock('dpkg-query', `#!/bin/sh
[ "$3" = git-khronos ] || exit 99
case "$GIT_KHRONOS_TEST_PACKAGE_STATUS" in
  absent) exit 1 ;;
esac
case "$2" in
  *Status-Abbrev*) printf '%s' "$GIT_KHRONOS_TEST_PACKAGE_ABBREV" ;;
  *) printf '%s' "$GIT_KHRONOS_TEST_PACKAGE_STATUS" ;;
esac
`);
  await mock('apt-get', `#!/bin/sh
printf '%s\\n' "$@" > "$GIT_KHRONOS_PACKAGE_FIXTURE/removal-args"
`);
  const record = join(f.root, 'removal-args');
  for (const [status, abbreviation, present] of [
    ['installed', 'ii ', true], ['installed', 'ri ', true], ['unpacked', 'iU ', true],
    ['half-installed', 'iH ', true], ['half-configured', 'iF ', true],
    ['triggers-awaited', 'iW ', true], ['triggers-pending', 'it ', true],
    ['config-files', 'rc ', false], ['not-installed', 'un ', false], ['absent', '', false],
  ]) {
    await rm(record, { force: true });
    const result = spawnSync('bash', [f.script, 'uninstall'], { encoding: 'utf8', timeout: 10000,
      env: { ...process.env, TMPDIR: f.root, PATH: `${bin}:${process.env.PATH}`,
        GIT_KHRONOS_PACKAGE_FIXTURE: f.root, GIT_KHRONOS_TEST_PACKAGE_STATUS: status,
        GIT_KHRONOS_TEST_PACKAGE_ABBREV: abbreviation } });
    assert.equal(result.status, 0, `${status}: ${result.stderr}`);
    if (present) {
      assert.equal(await readFile(record, 'utf8').catch(() => ''), 'remove\ngit-khronos\n', status);
      assert.doesNotMatch(result.stdout, /is not installed/);
    } else {
      await assert.rejects(stat(record), { code: 'ENOENT' });
      assert.match(result.stdout, /is not installed/);
    }
  }
});


for (const [name, transform, key] of [
  ['drops URI arguments', text => text.replace('Exec=git-khronos %U', 'Exec=git-khronos'), 'Exec'],
  ['omits scheme association', text => text.replace('MimeType=x-scheme-handler/git-khronos;\n', ''), 'MimeType'],
]) {
  test(`package verification rejects a desktop entry that ${name}`, async t => {
    const f = await packagePayloadFixture(t);
    const path = 'usr/share/applications/git-khronos.desktop';
    await f.put(path, transform(await readFile(join(f.payload, path), 'utf8')));
    f.build();
    const result = f.verify();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, new RegExp(`desktop entry.*${key}`));
  });
}


test('hard-stopped builds cannot accept older outputs as a completed current build', async (t) => {
  const f = await fixture(t); f.ok();
  await f.put('apps/desktop/src/main.ts', 'new source after completed old build');
  const interrupted = f.run(undefined, { HARD_STOP_BUILD: '1' });
  assert.notEqual(interrupted.status, 0, interrupted.stderr);
  assert.doesNotMatch(interrupted.stderr, /Refused to interrupt/);
  assert.ok(JSON.parse(await readFile(join(f.root, 'target/release/.git-khronos-package-build.v1.json.pending'), 'utf8')).owner);
  const previous = await f.builds();
  f.ok();
  assert.equal(await f.builds(), previous + 1, 'a hard stop must not bless old package outputs under the new source checksum');
});

test('the packaging watcher probe releases its handle and distinguishes limit failures', () => {
  const manifest = 'apps/desktop/src-tauri/Cargo.toml';
  let closed = 0;
  checkLinuxPackageWatcher(manifest, (path, options) => {
    assert.equal(path, manifest);
    assert.deepEqual(options, { persistent: false });
    return { close: () => closed++ };
  });
  assert.equal(closed, 1);
  for (const [code, explanation] of [
    ['EMFILE', /process descriptor limit or the account’s inotify instance limit/],
    ['ENFILE', /system-wide open-file limit/],
    ['ENOSPC', /inotify watch limit/],
    ['EACCES', /manifest exists and can be watched/],
  ]) {
    const error = Object.assign(new Error('fixture'), { code });
    assert.throws(() => checkLinuxPackageWatcher(manifest, () => { throw error; }),
      thrown => thrown.cause === error && thrown.message.includes(code) && explanation.test(thrown.message));
  }
});

test('a package build with a missing watcher target fails before starting Tauri or its receipt', async (t) => {
  const f = await fixture(t);
  await rm(join(f.root, 'apps/desktop/src-tauri/Cargo.toml'), { force: true });
  const result = f.run(['--force', 'package:deb']);
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /cannot watch .*Cargo\.toml/i);
  await assert.rejects(stat(join(f.root, 'calls')), { code: 'ENOENT' });
  await assert.rejects(stat(join(f.root, 'target/release/.git-khronos-package-build.v1.json.pending')), { code: 'ENOENT' });
});

test('local and Jammy builds with different Cargo targets cannot overlap workspace writes', async (t) => {
  const f = await fixture(t);
  const lockPath = join(f.root, 'target/.git-khronos-linux-package.lock');
  const alternate = join(f.root, 'other Cargo target');
  await mkdir(dirname(lockPath), { recursive: true });
  const held = await open(lockPath, 'a', 0o600);
  try {
    // The test retains the descriptor after flock exits, just like the writer.
    const lock = spawnSync('flock', ['--exclusive', '--nonblock', '3'], {
      stdio: ['ignore', 'ignore', 'pipe', held.fd],
    });
    assert.equal(lock.status, 0, lock.stderr?.toString());
    for (const [task, env] of [
      ['package:deb', {}],
      ['package:ubuntu', { CARGO_TARGET_DIR: alternate, EXPECT_JAMMY: '1' }],
    ]) {
      const blocked = f.run(['--force', task], env);
      assert.notEqual(blocked.status, 0, blocked.stderr);
      assert.match(blocked.stderr, /another Linux package build holds this workspace lock/);
      assert.match(blocked.stderr, /Wait for the running build or install to finish/);
      await assert.rejects(stat(join(f.root, 'calls')), { code: 'ENOENT' });
    }
  } finally {
    await held.close();
  }
  f.ok(['package:deb']);
  f.ok(['package:ubuntu'], { CARGO_TARGET_DIR: alternate, EXPECT_JAMMY: '1' });
  assert.equal(await f.builds(), 2);
});

test('package lock setup failures do not claim an install or build is running', async t => {
  const f = await fixture(t);
  const lockPath = join(f.root, 'target/.git-khronos-linux-package.lock');
  await mkdir(lockPath, { recursive: true });
  const obstructed = f.run(['--force', 'package:deb']);
  assert.notEqual(obstructed.status, 0);
  assert.match(obstructed.stderr, /cannot open the Linux package lock.*Check that target is writable/);
  assert.doesNotMatch(obstructed.stderr, /another Linux package build/);
  await rm(lockPath, { recursive: true });

  await f.put('bin/flock', '#!/bin/sh\nexit 71\n');
  await chmod(join(f.root, 'bin/flock'), 0o755);
  const failed = f.run(['--force', 'package:deb']);
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /could not acquire the Linux package lock.*flock exit 71.*filesystem locking support/);
  assert.doesNotMatch(failed.stderr, /another Linux package build/);
  await assert.rejects(stat(join(f.root, 'calls')), { code: 'ENOENT' });
});

test('rewriting the live packaging wrapper leaves its candidate unqualified', async t => {
  const f = await fixture(t);
  const wrapper = join(f.root, 'tools/build-linux-package.sh');
  const original = await readFile(wrapper);
  const result = f.run(['--force', 'package:deb'], { EDIT_BUILD_WRAPPER: '1' });
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /Linux packaging script changed during the build.*No completed package receipt/);
  assert.deepEqual(await f.calls(), ['build']);
  const receipt = join(f.root, 'target/release/.git-khronos-package-build.v1.json');
  await assert.rejects(stat(receipt), { code: 'ENOENT' });
  await stat(receipt + '.pending');
  await writeFile(wrapper, original);
  f.ok(['package:deb']);
  await stat(receipt);
  assert.equal(await f.builds(), 2);
});

test('returning to a prior Cargo target rebuilds outputs associated with an older source', async (t) => {
  const f = await fixture(t); f.ok();
  await f.put('apps/desktop/src/main.ts', 'new source for another target');
  f.ok(undefined, { CARGO_TARGET_DIR: join(f.root, 'another Cargo target') });
  const previous = await f.builds();
  f.ok();
  assert.equal(await f.builds(), previous + 1, 'a shared Task checksum must not qualify another target directory\'s older output');
});


test('completed package receipts reject modified outputs and missing receipts with unchanged source', async (t) => {
  const f = await fixture(t); f.ok();
  for (const path of [outputs[0], outputs[7], 'target/release/.git-khronos-package-build.v1.json']) {
    const previous = await f.builds();
    if (path.endsWith('.json')) await rm(join(f.root, path)); else await f.put(path, 'changed generated output');
    f.ok();
    assert.equal(await f.builds(), previous + 1, path);
  }
});

test('another live build owner is preserved before Tauri can overwrite outputs', async (t) => {
  const f = await fixture(t); f.ok();
  const started = (await readFile(`/proc/${process.pid}/stat`, 'utf8')).split(')').at(-1).trim().split(/\s+/)[19];
  const pending = 'target/release/.git-khronos-package-build.v1.json.pending';
  const value = JSON.stringify({ version: 1, owner: { pid: process.pid, started } });
  await f.put(pending, value); const previous = await f.builds();
  const refused = f.run(['--force', 'package:deb']);
  assert.notEqual(refused.status, 0); assert.match(refused.stderr, /Another package build still owns/);
  assert.equal(await f.builds(), previous); assert.equal(await readFile(join(f.root, pending), 'utf8'), value);
});

test('package verification rejects a stale bundled executable even when payload and notices are otherwise valid', async (t) => {
  const f = await packagePayloadFixture(t); f.build(); assert.equal(f.verify().status, 0);
  const executable = join(f.root, 'target/release/git-khronos');
  await writeFile(executable, '#!/bin/sh\nexit 23\n');
  const mismatch = f.verify(); assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /packaged executable differs from the current release/);
  await rm(executable);
  const missing = f.verify(); assert.notEqual(missing.status, 0); assert.match(missing.stderr, /release executable is missing/);
});


test('package verification allows only the single Tauri Deb bundle marker transformation', async (t) => {
  const f = await packagePayloadFixture(t);
  const executable = join(f.root, 'target/release/git-khronos');
  const original = 'owned-prefix\0__TAURI_BUNDLE_TYPE_VAR_UNK\0owned-suffix';
  const bundled = original.replace('_VAR_UNK', '_VAR_DEB');
  await writeFile(executable, original);
  await f.put('usr/bin/git-khronos', bundled); f.build();
  assert.equal(f.verify().status, 0);
  await f.put('usr/bin/git-khronos', bundled + 'unexpected'); f.build();
  assert.notEqual(f.verify().status, 0);
  await writeFile(executable, original + original);
  await f.put('usr/bin/git-khronos', bundled + bundled); f.build();
  assert.notEqual(f.verify().status, 0);
  await writeFile(executable, original);
  await f.put('usr/bin/git-khronos', original.replace('_VAR_UNK', '_VAR_RPM')); f.build();
  assert.notEqual(f.verify().status, 0);
});


test('package cache binds the compiled updater public key including removing trust', async (t) => {
  const f = await fixture(t); f.ok(undefined, { GIT_KHRONOS_UPDATER_PUBLIC_KEY: '' });
  let previous = await f.builds();
  f.ok(undefined, { GIT_KHRONOS_UPDATER_PUBLIC_KEY: 'owned-public-key-A' });
  assert.equal(await f.builds(), ++previous);
  f.ok(undefined, { GIT_KHRONOS_UPDATER_PUBLIC_KEY: 'owned-public-key-A' });
  assert.equal(await f.builds(), previous, 'unchanged trust may reuse a verified completed build');
  f.ok(undefined, { GIT_KHRONOS_UPDATER_PUBLIC_KEY: 'owned-public-key-B' });
  assert.equal(await f.builds(), ++previous);
  f.ok(undefined, { GIT_KHRONOS_UPDATER_PUBLIC_KEY: '' });
  assert.equal(await f.builds(), ++previous, 'removing trust must not reuse a previously trusted binary');
});

test('ordinary local Debian installs pin the release publisher by default and bind it to the build receipt', async (t) => {
  const f = await fixture(t);
  const env = { GIT_KHRONOS_UPDATER_PUBLIC_KEY: undefined };
  const publisher = (await readFile(join(f.root, 'packaging/debian/updater-publisher.key.pub'), 'utf8')).trimEnd();
  assert.ok(publisher);
  f.ok(['install:linux'], env);
  assert.ok((await f.calls()).includes('install'));
  assert.equal(await readFile(join(f.root, 'build-updater-key'), 'utf8'), publisher);
  const receipt = JSON.parse(await readFile(join(f.root, 'target/release/.git-khronos-package-build.v1.json'), 'utf8'));
  assert.equal(receipt.buildConfiguration.updaterPublicKeySha256, createHash('sha256').update(publisher).digest('hex'));
  const previous = await f.builds();
  f.ok(undefined, env);
  assert.equal(await f.builds(), previous, 'cache check must use the same key as the build');
  f.ok(undefined, { GIT_KHRONOS_UPDATER_PUBLIC_KEY: '' });
  assert.equal(await readFile(join(f.root, 'build-updater-key'), 'utf8'), '');
  assert.equal(await f.builds(), previous + 1, 'an explicit empty key still creates a separate unconfigured build');
});

test('renderer CI scopes Chromium dependency installation to the signed Ubuntu archive', async t => {
  const ci = await readFile(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
  const fast = await readFile(join(repositoryRoot, '.github/workflows/fast-feedback.yml'), 'utf8');
  assert.match(ci, /run: bash tools\/install-ci-chromium\.sh/);
  assert.match(fast, /run: bash tools\/install-ci-chromium\.sh/);
  assert.equal((fast.match(/timeout-minutes: 10/g) ?? []).length, 2);
  assert.match(fast, /run: pnpm nx run contracts:fast-check --output-style=static/);
  const contracts = JSON.parse(await readFile(join(repositoryRoot, 'libs/contracts/project.json'), 'utf8'));
  assert.doesNotMatch(contracts.targets['fast-check'].options.commands.join('\n'), /generate-ipc\.mjs --check|\bcargo\b/);
  assert.deepEqual(contracts.targets['fast-check'].dependsOn ?? [], []);
  assert.ok(contracts.targets.check.dependsOn.includes('fast-check'));
  assert.equal(contracts.targets.check.options.command, 'node tools/generate-ipc.mjs --check');
  assert.match(fast, /desktop:e2e:smoke [^\n]*--workers=2 --retries=0/);
  const recipe = await readFile(join(repositoryRoot, 'tools/install-ci-chromium.sh'), 'utf8');
  const root = await mkdtemp(join(tmpdir(), 'gk-chromium-apt-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  await mkdir(bin);
  const sources = join(root, 'ubuntu.sources');
  await writeFile(sources, 'Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n');
  const commands = {
    node: '#!/bin/sh\nprintf "/fixture/playwright/cli.js\\n"\n',
    sudo: `#!/bin/sh
set -eu
[ "$1" = env ]
case "$2" in APT_CONFIG=*) config="$(printf '%s' "$2" | cut -d= -f2-)";; *) exit 9;; esac
cat "$config" > "$RUNNER_TEMP/apt-scope"
[ "$3" = "$RUNNER_TEMP/bin/node" ]
shift 3
printf '%s\\n' "$*" >> "$RUNNER_TEMP/calls"
exit "$INSTALL_STATUS"
`,
    pnpm: '#!/bin/sh\nprintf "%s\\n" "$*" >> "$RUNNER_TEMP/calls"\n',
  };
  for (const [name, script] of Object.entries(commands)) await writeFile(join(bin, name), script, { mode: 0o755 });
  const configureRelease = await ubuntuSourcesFixture(root);
  await configureRelease();
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, RUNNER_TEMP: root };
  const run = (extra = {}) => spawnSync('bash', ['-c', recipe], { cwd: root, env: { ...env, ...extra }, encoding: 'utf8' });
  assert.equal(run({ INSTALL_STATUS: '0' }).status, 0);
  assert.equal(await readFile(join(root, 'apt-scope'), 'utf8'),
    `Dir::Etc::sourcelist "${sources}";\nDir::Etc::sourceparts "-";\nAPT::Update::Error-Mode "any";\n`);
  const calls = join(root, 'calls');
  const dependencyCall = '/fixture/playwright/cli.js install-deps chromium\n';
  assert.equal(await readFile(calls, 'utf8'), dependencyCall + 'exec playwright install --only-shell chromium\n');
  await writeFile(calls, '');
  assert.equal(run({ INSTALL_STATUS: '100' }).status, 100);
  assert.equal(await readFile(calls, 'utf8'), dependencyCall, 'Do not download Chromium after dependency failure.');
  assert.ok(!(await readdir(root)).some(name => name.startsWith('chromium-apt.')));
  await writeFile(calls, '');
  await unlink(sources);
  assert.equal(run({ INSTALL_STATUS: '0' }).status, 0);
  assert.match(await readFile(join(root, 'apt-scope'), 'utf8'), /ci-ubuntu-.*\.sources";/);
  await writeFile(calls, '');
  await writeFile(sources, '');
  assert.equal(run().status, 1);
  assert.equal(await readFile(calls, 'utf8'), '');
});
