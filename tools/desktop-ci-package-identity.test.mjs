import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./desktop-ci-package-identity.sh', import.meta.url));

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'gk-package-identity-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: root, env, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  git('init', '-q', '--object-format=sha1');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--allow-empty', '-qm', 'Build identity');
  const commit = git('rev-parse', 'HEAD');
  const output = 'outputs';
  const base = 'Git-Khronos_0.2.0_amd64.deb';
  const artifact = 'owned artifact';
  const pkg = path.join(root, artifact, base);
  mkdirSync(path.dirname(pkg));
  writeFileSync(pkg, 'original fixture bytes');
  const invoke = (...args) => spawnSync('bash', [cli, ...args], { cwd: root, env, encoding: 'utf8' });
  assert.equal(invoke('seal', artifact, commit, output).status, 0);
  const digest = readFileSync(path.join(root, output), 'utf8').trim().split('=')[1];
  return { root, git, commit, pkg, base, artifact, digest, invoke };
}

test('seal and verify agree on commit, package name and independent digest', t => {
  const { root, commit, artifact, pkg, digest, invoke } = fixture(t);
  const result = invoke('verify', artifact, commit, 'job-env', digest);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(path.join(root, artifact, 'SOURCE_COMMIT'), 'utf8'), commit + '\n');
  assert.equal(readFileSync(path.join(root, 'job-env'), 'utf8'), `PACKAGE=${pkg}\nPACKAGE_SHA256=${digest}\n`);
});

test('same-version substitution is refused even when the adjacent manifest matches', t => {
  const { root, commit, artifact, pkg, base, digest, invoke } = fixture(t);
  const substitute = 'different inert fixture bytes';
  writeFileSync(pkg, substitute);
  writeFileSync(path.join(root, artifact, 'SHA256SUMS'), `${createHash('sha256').update(substitute).digest('hex')}  ${base}\n`);
  assert.match(invoke('verify', artifact, commit, 'job-env', digest).stderr, /do not match the producer/);
  assert.throws(() => readFileSync(path.join(root, 'job-env')), { code: 'ENOENT' });
});

test('wrong artifact and checkout commits are independently refused', t => {
  const { root, commit, artifact, digest, invoke, git } = fixture(t);
  const marker = path.join(root, artifact, 'SOURCE_COMMIT');
  writeFileSync(marker, '0'.repeat(40) + '\n');
  assert.match(invoke('verify', artifact, commit, 'job-env', digest).stderr, /artifact source commit/);
  writeFileSync(marker, commit + '\n');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--allow-empty', '-qm', 'Wrong checkout');
  assert.match(invoke('verify', artifact, commit, 'job-env', digest).stderr, /checked-out commit/);
  assert.throws(() => readFileSync(path.join(root, 'job-env')), { code: 'ENOENT' });
});

test('missing pin, symlink package, extra archive and malformed receipt are refused', t => {
  const { root, commit, artifact, pkg, digest, invoke } = fixture(t);
  assert.match(invoke('verify', artifact, commit, 'job-env', '').stderr, /Missing or invalid package SHA-256/);
  const second = path.join(root, artifact, 'other.deb');
  writeFileSync(second, 'extra artifact');
  assert.match(invoke('verify', artifact, commit, 'job-env', digest).stderr, /exactly one/);
  rmSync(second);
  writeFileSync(path.join(root, artifact, 'SHA256SUMS'), 'wrong manifest\n');
  assert.match(invoke('verify', artifact, commit, 'job-env', digest).stderr, /checksum manifest/);
  rmSync(pkg);
  const outside = path.join(root, 'other');
  writeFileSync(outside, 'original fixture bytes');
  symlinkSync(outside, pkg);
  assert.match(invoke('verify', artifact, commit, 'job-env', digest).stderr, /filename or file type/);
  assert.throws(() => readFileSync(path.join(root, 'job-env')), { code: 'ENOENT' });
});
