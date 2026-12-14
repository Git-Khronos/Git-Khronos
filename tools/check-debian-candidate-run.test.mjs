import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { matchCandidateIdentity, selectCandidateRun } from './check-debian-candidate-run.mjs';

const repo = 'Git-Khronos/Git-Khronos';
const head = 'b'.repeat(40);
const commit = 'a'.repeat(40);
const run = {
  id: 123456, run_attempt: 2, head_sha: head, head_branch: 'main',
  head_repository: { full_name: repo }, repository: { full_name: repo },
  status: 'completed', conclusion: 'success', event: 'workflow_dispatch',
  path: '.github/workflows/release.yml',
};
const candidate = { schema: 1, repository: repo, runId: '123456', attempt: '2', tag: 'v0.1.6', commit };

async function writeInventories(retained, pkgName, bytes) {
  const hash = data => createHash('sha256').update(data).digest('hex');
  const sha = hash(bytes);
  const report = { archiveSha256: sha, sourceInventorySha256: hash('source') };
  const artifact = JSON.stringify({
    bomFormat: 'CycloneDX',
    metadata: { component: { name: pkgName, type: 'file', version: 'sha256:' + sha, 'bom-ref': 'archive' } },
    components: [{ 'bom-ref': 'payload:/usr/bin/git-khronos', properties: [
      { name: 'gk:debian:notice-coverage-sha256', value: hash(JSON.stringify(report)) },
    ] }],
  });
  const inventories = { [pkgName]: bytes, 'Git-Khronos_0.1.6_amd64.cdx.json': artifact,
    'Git-Khronos_0.1.6_source.cdx.json': 'source' };
  for (const [name, content] of Object.entries(inventories)) await writeFile(join(retained, 'candidate', name), content);
  await writeFile(join(retained, 'candidate/SHA256SUMS'),
    Object.entries(inventories).map(([name, content]) => hash(content) + '  ' + name + '\n').join(''));
  await mkdir(join(retained, 'candidate-notices'));
  await writeFile(join(retained, 'candidate-notices/debian-notice-coverage.json'), JSON.stringify({
    ...report, artifactInventorySha256: hash(artifact),
  }));
  return sha;
}

test('selects the exact successful official main workflow attempt and identifies its tagged candidate', () => {
  assert.deepEqual(selectCandidateRun(run, '123456'), { head, attempt: '2' });
  assert.doesNotThrow(() => matchCandidateIdentity(run, candidate, '123456', 'v0.1.6', commit));
});

test('an official run reports whether to wait or investigate before retrying', () => {
  for (const status of ['queued', 'in_progress']) {
    assert.throws(() => selectCandidateRun({ ...run, status, conclusion: null }, '123456'),
      /Candidate qualification is not finished.*Wait for success: .*\/123456/);
  }
  assert.throws(() => selectCandidateRun({ ...run, conclusion: 'cancelled' }, '123456'),
    /Candidate qualification did not pass \(cancelled\).*\/123456/);
  assert.throws(() => selectCandidateRun({ ...run, status: 'unexpected status' }, '123456'),
    /Cannot establish the status of candidate qualification/);
});

test('rejects evidence from the wrong workflow, branch or repository before reporting status', () => {
  for (const fields of [
    { run_attempt: null },
    { path: '.github/workflows/ci.yml' }, { head_branch: 'dev' }, { event: 'push' },
    { head_sha: 'refs/heads/main' }, { id: 123457 }, { repository: {} },
    { head_repository: { full_name: 'fork/Git-Khronos' }, status: 'in_progress' },
  ]) {
    assert.throws(() => selectCandidateRun({ ...run, ...fields }, '123456'), /release candidate workflow dispatched on official main/);
  }
  assert.throws(() => selectCandidateRun(run, '../123456'), /release candidate workflow dispatched on official main/);
});

test('rejects stale attempt, moved tag, wrong version, or substituted candidate records', () => {
  for (const fields of [
    { schema: 2 }, { attempt: '1' }, { tag: 'v0.1.7' },
    { commit: head }, { runId: '234567' }, { repository: 'fork/Git-Khronos' },
  ]) {
    assert.throws(() => matchCandidateIdentity(run, { ...candidate, ...fields }, '123456', 'v0.1.6', commit), /does not match/);
  }
  const tag = 'v0.01.6';
  assert.throws(() => matchCandidateIdentity(run, { ...candidate, tag }, '123456', tag, commit), /does not match/);
});

test('download handoff refuses pending runs and mismatched candidate attempts before fetching evidence',
  { skip: process.platform !== 'linux' }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'gk-release-download-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const bin = join(root, 'bin');
    const output = join(root, 'release evidence');
    const publicKey = join(root, 'public.key');
    const runJson = join(root, 'run.json');
    const candidateJson = join(root, 'candidate.json');
    await mkdir(bin);
    await mkdir(output);
    await writeFile(publicKey, 'not read before candidate verification');
    await writeFile(join(bin, 'gh'), `#!/bin/bash
set -eu
if [[ "$*" == 'api --hostname github.com repos/Git-Khronos/Git-Khronos/actions/runs/123456' ]]; then
  cat "$RUN_JSON"
elif [[ "$#" = 9 && "$1 $2 $3 $4 $5 $6 $7 $8" == 'run download 123456 --repo github.com/Git-Khronos/Git-Khronos --name debian-candidate-2 --dir' ]]; then
  mkdir -- "$9"
  cp -- "$CANDIDATE_JSON" "$9/candidate.json"
else
  echo "unexpected request: $*" >&2
  exit 99
fi
`, { mode: 0o700 });
    await writeFile(join(bin, 'git'), `#!/bin/sh
test "$*" = 'ls-remote --exit-code https://github.com/Git-Khronos/Git-Khronos.git refs/tags/v0.1.6 refs/tags/v0.1.6^{}' || exit 99
printf '%s\\trefs/tags/v0.1.6\\n%s\\trefs/tags/v0.1.6^{}\\n' '${head}' '${commit}'
`, { mode: 0o700 });
    const script = fileURLToPath(new URL('./download-qualified-debian.sh', import.meta.url));
    const fixtureTools = join(root, 'tools');
    const fixtureHome = join(root, 'publisher');
    const keyDir = join(fixtureHome, '.config/git-khronos-signing');
    const defaultOutput = join(root, 'target/local-review/hosted-release-integration/candidate-123456');
    await mkdir(fixtureTools);
    await mkdir(keyDir, { recursive: true });
    for (const name of ['download-qualified-debian.sh', 'check-debian-candidate-run.mjs', 'scope-debian-artifact-inventory.mjs', 'cli-entry.mjs']) {
      await copyFile(fileURLToPath(new URL('./' + name, import.meta.url)), join(fixtureTools, name));
    }
    const invoke = (useDefaults = false, ...flags) => spawnSync('bash', [
      useDefaults ? join(fixtureTools, 'download-qualified-debian.sh') : script, ...flags, 'v0.1.6', '123456',
      ...(useDefaults ? [] : [publicKey, output]),
    ], {
      cwd: output, env: { ...process.env, HOME: fixtureHome, PATH: bin + delimiter + process.env.PATH,
        RUN_JSON: runJson, CANDIDATE_JSON: candidateJson },
      encoding: 'utf8',
    });
    await writeFile(runJson, JSON.stringify({ ...run, status: 'in_progress', conclusion: null }));
    const pending = invoke();
    assert.equal(pending.status, 1, pending.stderr);
    assert.match(pending.stderr, /Candidate qualification is not finished/);
    assert.deepEqual(await readdir(output), []);
    assert.match(invoke(true).stderr, /Publisher public key is missing/);
    await writeFile(join(keyDir, 'git-khronos.key.pub'), 'trusted public key fixture');
    assert.match(invoke(true).stderr, /Candidate qualification is not finished/);
    await assert.rejects(readdir(defaultOutput), { code: 'ENOENT' });
    await writeFile(runJson, JSON.stringify(run));
    await writeFile(candidateJson, JSON.stringify({ ...candidate, attempt: '1' }));
    const stale = invoke();
    assert.equal(stale.status, 1, stale.stderr);
    assert.match(stale.stderr, /does not match this workflow attempt and release tag commit/);
    assert.match(stale.stderr, /Do not sign it\./);
    assert.doesNotMatch(stale.stderr, /unexpected request/);
    assert.equal(stale.stdout, '');
    const [work] = await readdir(output);
    assert.match(work, /^v0\.1\.6-run-123456-attempt-2\./);
    assert.deepEqual((await readdir(join(output, work))).sort(), ['candidate', 'candidate-run.json']);
    const defaultStale = invoke(true);
    assert.equal(defaultStale.status, 1, defaultStale.stderr);
    assert.match(defaultStale.stderr, /does not match this workflow attempt and release tag commit/);
    const [defaultWork] = (await readdir(defaultOutput)).filter(name => !name.startsWith('.'));
    assert.match(defaultWork, /^v0\.1\.6-run-123456-attempt-2\./);
    assert.deepEqual((await readdir(join(defaultOutput, defaultWork))).sort(), ['candidate', 'candidate-run.json']);

    const retained = join(defaultOutput, defaultWork);
    const pkgName = 'Git-Khronos_0.1.6_amd64.deb';
    const sha = await writeInventories(retained, pkgName, 'candidate package');
    await writeFile(join(retained, 'candidate/candidate.json'), JSON.stringify(candidate));
    await writeFile(join(retained, 'qualified-package.sha256'), `${sha}  ${pkgName}\n`);
    await writeFile(join(fixtureTools, 'check-debian-update-evidence.mjs'),
      `if (process.argv[2] !== '--release-package' || !process.argv[3].endsWith('${pkgName}')) process.exit(5); console.log('${sha}');`);
    await writeFile(join(fixtureTools, 'report-installed-acceptance.mjs'),
      `if (process.argv[2] !== '--verify-release' || !process.argv.at(-1).endsWith('candidate-matrix')) process.exit(6);`);
    const reused = invoke(true);
    assert.equal(reused.status, 0, reused.stderr);
    assert.ok(reused.stdout.includes(`Reused verified package: ${join(retained, 'candidate', pkgName)}`));
    const directoryOnly = invoke(true, '--directory-only');
    assert.equal(directoryOnly.status, 0, directoryOnly.stderr);
    assert.equal(directoryOnly.stdout, retained + '\n');
    assert.match(directoryOnly.stderr, /Qualified SHA-256:/);
    const source = join(retained, 'candidate/Git-Khronos_0.1.6_source.cdx.json');
    await writeFile(source, 'other source');
    const staleInventory = invoke(true, '--directory-only');
    assert.equal(staleInventory.stdout, '');
    assert.equal(staleInventory.status, 1);
    assert.match(staleInventory.stderr, /Builder notice report does not match/);
    await writeFile(source, 'source');
    await writeFile(join(retained, 'qualified-package.sha256'), `${'b'.repeat(64)}  ${pkgName}\n`);
    const tampered = invoke(true);
    assert.equal(tampered.status, 1, tampered.stderr);
    assert.match(tampered.stderr, /did not reverify\. Do not sign/);
    assert.equal(invoke(true, '--directory-only').stdout, '');
    assert.deepEqual((await readdir(defaultOutput)).filter(name => !name.startsWith('.')), [defaultWork]);
  });

test('one-command handoff uses exactly the verified directory and stops on a failed gate', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-release-handoff-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'qualified release');
  const candidateDir = join(directory, 'candidate');
  const steps = join(root, 'steps');
  await mkdir(candidateDir, { recursive: true });
  await writeFile(join(directory, 'qualified-package.sha256'), 'receipt fixture');
  const wrapper = join(root, 'sign-and-submit-qualified-debian.sh');
  await copyFile(fileURLToPath(new URL('./sign-and-submit-qualified-debian.sh', import.meta.url)), wrapper);
  const fixtures = {
    'download-qualified-debian.sh': `test "$*" = '--directory-only v0.1.10 123456'
printf 'download\n' >> "$STEPS"
test "$FAIL" != download
printf '%s\n' "$DIRECTORY"`,
    'sign-downloaded-release.sh': `test "$#" = 1 && test "$1" = "$DIRECTORY"
printf 'sign\n' >> "$STEPS"
test "$FAIL" != sign`,
    'submit-signed-debian-release.sh': `test "$#" = 1 && test "$1" = "$DIRECTORY"
printf 'submit\n' >> "$STEPS"`,
  };
  for (const [file, contents] of Object.entries(fixtures)) {
    await writeFile(join(root, file), 'set -eu\n' + contents + '\n');
  }
  const runHandoff = async (failure, expected, status) => {
    await writeFile(steps, '');
    const result = spawnSync('bash', [wrapper, 'v0.1.10', '123456'], {
      encoding: 'utf8', env: { ...process.env, STEPS: steps, DIRECTORY: directory, FAIL: failure },
    });
    assert.equal(result.status, status, result.stderr);
    assert.equal(await readFile(steps, 'utf8'), expected);
  };
  await runHandoff('download', 'download\n', 1);
  await runHandoff('sign', 'download\nsign\n', 1);
  await runHandoff('', 'download\nsign\nsubmit\n', 0);
  await writeFile(join(candidateDir, 'Git-Khronos_0.1.10_amd64.deb.sig'), 'signature fixture');
  await runHandoff('', 'download\nsubmit\n', 0);
});

test('signed submission pins the candidate and dispatches only the verified public sidecar', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gk-submit-release-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const candidateDir = join(root, 'candidate');
  const bin = join(root, 'bin');
  const keyDir = join(root, '.config/git-khronos-signing');
  const captured = join(root, 'workflow.json');
  await mkdir(candidateDir);
  await mkdir(bin);
  await mkdir(keyDir, { recursive: true });
  const name = 'Git-Khronos_0.1.6_amd64.deb';
  const packagePath = join(candidateDir, name);
  const bytes = 'qualified bytes';
  const sha = await writeInventories(root, name, bytes);
  await writeFile(join(root, 'qualified-package.sha256'), `${sha}  ${name}\n`);
  await writeFile(join(root, 'candidate-run.json'), JSON.stringify(run));
  await writeFile(join(candidateDir, 'candidate.json'), JSON.stringify(candidate));
  await writeFile(join(keyDir, 'git-khronos.key.pub'), Buffer.from('public key fixture').toString('base64'));
  const comment = `timestamp:1795821739\tfile:${name}\tversion:0.1.6`;
  const minisig = ['untrusted comment: signature from tauri secret key',
    'A'.repeat(99) + '=', 'trusted comment: ' + comment, 'B'.repeat(86) + '==', ''].join('\n');
  const sign = async (decoded = minisig) => {
    const encoded = Buffer.from(decoded).toString('base64');
    await writeFile(packagePath + '.sig', encoded);
    return encoded;
  };
  await writeFile(join(bin, 'git'), `#!/bin/sh
set -eu
test "$*" = 'ls-remote --exit-code https://github.com/Git-Khronos/Git-Khronos.git refs/tags/v0.1.6 refs/tags/v0.1.6^{}'
if [ "$TAG_KIND" = annotated ]; then
  printf '%s\\trefs/tags/v0.1.6\\n%s\\trefs/tags/v0.1.6^{}\\n' '${head}' "$REMOTE_COMMIT"
else
  printf '%s\\trefs/tags/v0.1.6\\n' "$REMOTE_COMMIT"
fi
`, { mode: 0o700 });
  await writeFile(join(bin, 'minisign'), `#!/bin/sh
set -eu
test "$1 $2 $4 $6" = '-VQ -m -x -p'
test "$(cat "$3")" = 'qualified bytes'
test "$(cat "$7")" = 'public key fixture'
printf '%s\\n' "$VERIFIED_COMMENT"
`, { mode: 0o700 });
  await writeFile(join(bin, 'gh'), `#!/bin/sh
set -eu
test "$*" = 'workflow run publish-signed-debian.yml --repo github.com/Git-Khronos/Git-Khronos --ref main --json'
cat > "$CAPTURED"
`, { mode: 0o700 });
  const script = fileURLToPath(new URL('./submit-signed-debian-release.sh', import.meta.url));
  const invoke = (remoteCommit = commit, verifiedComment = comment, tagKind = 'annotated') => spawnSync('bash', [script, root], {
    encoding: 'utf8', env: { ...process.env, HOME: root, PATH: bin + delimiter + process.env.PATH,
      REMOTE_COMMIT: remoteCommit, TAG_KIND: tagKind, VERIFIED_COMMENT: verifiedComment, CAPTURED: captured },
  });
  assert.match(invoke().stderr, /Run task sign/);
  const encoded = await sign();
  assert.match(invoke(head).stderr, /tag no longer identifies/);
  assert.match(invoke(head, comment, 'lightweight').stderr, /tag no longer identifies/);
  assert.match(invoke(commit, comment.replace('version:0.1.6', 'version:0.1.7')).stderr, /authenticated filename or version/);
  await sign(minisig + 'appended fixture data\n');
  assert.match(invoke().stderr, /extra data/);
  await sign(minisig.replace('untrusted comment: signature from tauri secret key', 'untrusted comment: altered'));
  assert.match(invoke().stderr, /unexpected comments/);
  await sign();
  await writeFile(packagePath, 'substituted bytes');
  assert.match(invoke().stderr, /does not match the qualified SHA-256/);
  await assert.rejects(readFile(captured), { code: 'ENOENT' });
  await writeFile(packagePath, bytes);
  const coverage = join(root, 'candidate-notices/debian-notice-coverage.json');
  const original = await readFile(coverage);
  await writeFile(coverage, JSON.stringify({ ...JSON.parse(original), rustNotices: 0 }));
  const changed = invoke();
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /builder notice evidence/);
  await assert.rejects(readFile(captured), { code: 'ENOENT' });
  await writeFile(coverage, original);
  const result = invoke();
  assert.equal(result.status, 0, result.stderr);
  const lightweight = invoke(commit, comment, 'lightweight');
  assert.equal(lightweight.status, 0, lightweight.stderr);
  assert.match(result.stdout, /Submitted v0\.1\.6 for protected publication/);
  assert.ok(!result.stdout.includes(encoded));
  assert.deepEqual(JSON.parse(await readFile(captured, 'utf8')), {
    release_tag: 'v0.1.6', candidate_run_id: '123456', signature: encoded, hosted_signing: 'false', verification_only: 'false',
  });
});
