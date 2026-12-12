import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { desktopCiSummary } from './desktop-ci-summary.mjs';

const step = (name, conclusion) => ({ name, conclusion });
const run = conclusion => step('Run the renderer acceptance shard', conclusion);
const reuse = conclusion => step('Record verified renderer receipt reuse', conclusion);
const build = conclusion => step('Build and verify Debian package', conclusion);
const restore = conclusion => step('Verify the restored Jammy build receipt', conclusion);
const abi = step('Gate the release ABI and capture one immutable runtime-test artifact', 'success');
const pkg = (...steps) => ({ name: 'Build and verify Jammy package', steps });
const shard = (number, conclusion, ...steps) => ({
  name: `Renderer acceptance (${number}/8)`, conclusion, steps,
});

test('separates exact reuse from executed and failed shards; measures longest completed job', () => {
  const start = '2026-12-01T10:00:00Z';
  const page = { jobs: [
    shard(7, 'success', run('success'), reuse('success')),
    shard(4, 'failure', run('failure'), reuse('skipped')),
    shard(2, 'success', run('success'), reuse('skipped')),
    shard(1, 'skipped'),
    pkg(build('skipped'), restore('success'), abi),
    { name: 'In progress', status: 'in_progress', started_at: start },
  ] };
  const last = { status: 'completed', started_at: start, completed_at: '2026-12-01T10:04:06Z' };
  const summary = desktopCiSummary([page, { jobs: [
    { ...last, name: 'Long [check] & review', conclusion: 'failure' },
    { ...last, name: 'Skipped', conclusion: 'skipped', completed_at: '2026-12-01T10:35:00Z' },
  ] }]);
  assert.match(summary, /1\/8 \| Not confirmed \| skipped[\s\S]*2\/8 \| Ran browser tests[\s\S]*4\/8 \| Shard step failed[\s\S]*7\/8 \| Verified receipt reused/);
  assert.match(summary, /restored from a verified build receipt and ABI-verified/);
  assert.match(summary, /Long &#91;check&#93; &#38; review \(4m 06s/);
});

test('requires a completed ABI gate and does not infer cache use from missing steps', () => {
  assert.match(desktopCiSummary([{ jobs: [pkg(build('success'), abi)] }]), /rebuilt and ABI-verified/);
  assert.match(desktopCiSummary([{ jobs: [pkg(build('success'))] }]), /Jammy package:\*\* not confirmed/);
  assert.match(desktopCiSummary([{ jobs: [shard(1, 'success', run('success'))] }]), /1\/8 \| Not confirmed/);
  assert.throws(() => desktopCiSummary([]), /GitHub workflow job pages/);
});

test('exposes native identity and diagnostics separately from the acceptance gate', () => {
  const result = desktopCiSummary([{ jobs: [
    { name: 'Jammy package and native acceptance', conclusion: 'failure' },
    { name: 'Jammy native acceptance (primary)', conclusion: 'failure', steps: [
      step('Verify the exact package before native acceptance', 'success'),
      step('Upload packaged acceptance diagnostics', 'success'),
    ] },
    { name: 'Jammy native acceptance (file-tools)', conclusion: 'failure', steps: [
      step('Verify the exact package before native acceptance', 'failure'),
    ] },
    { name: 'Ubuntu and Debian exact-artifact acceptance / Installed package on Ubuntu 24.04 (runtime)',
      conclusion: 'success', steps: [step("Verify the build job's exact artifact checksums", 'success')] },
  ] }]);
  assert.match(result, /Jammy native gate:\*\* failure/);
  assert.match(result, /primary\) \| Verified \| Uploaded \| failure/);
  assert.match(result, /file-tools\) \| Rejected \| Not confirmed \| failure/);
  assert.match(result, /Ubuntu 24\.04 \(runtime\) \| Verified \| Not confirmed \| success/);
});

test('CLI can consume a paginated GitHub JSON payload on stdin', () => {
  const file = fileURLToPath(new URL('./desktop-ci-summary.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [file], {
    encoding: 'utf8',
    input: JSON.stringify([{ jobs: [pkg(build('success'), abi)], unused: 'x'.repeat(150_000) }]),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Jammy package:\*\* rebuilt and ABI-verified/);
});
