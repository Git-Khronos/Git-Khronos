import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const path = fileURLToPath(new URL('./rtk.mjs', import.meta.url));
const root = fileURLToPath(new URL('../..', import.meta.url));
const fakePath = mkdtempSync(join(tmpdir(), 'gk-rtk-hook-'));
writeFileSync(join(fakePath, process.platform === 'win32' ? 'rtk.exe' : 'rtk'), '', { mode: 0o700 });
after(() => rmSync(fakePath, { recursive: true, force: true }));

function hook(command, { fields = {}, inputs = {}, env = {}, raw } = {}) {
  const request = {
    hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: root,
    tool_input: { command, workdir: '.codex', yield_time_ms: 1000, ...inputs }, ...fields,
  };
  const childEnv = { ...process.env };
  for (const key of ['CI', 'GIT_KHRONOS_RTK', 'GIT_DIR', 'GIT_WORK_TREE']) delete childEnv[key];
  const result = spawnSync(process.execPath, [path], {
    input: raw ?? JSON.stringify(request), encoding: 'utf8',
    env: { ...childEnv, PATH: fakePath, ...env },
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('rewrites routine summaries and preserves execution arguments', () => {
  for (const command of ['git status', 'git status -sb', 'git status --short --branch', 'git diff --stat', 'git log --oneline']) {
    assert.deepEqual(hook(command), {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse', permissionDecision: 'allow',
        updatedInput: { command: 'rtk ' + command, workdir: '.codex', yield_time_ms: 1000 },
      },
    });
  }
});

test('leaves mutations, raw evidence, machine output, and compound commands intact', () => {
  for (const command of [
    'git push', 'git fetch', 'git diff --check', 'git status --porcelain=v2', 'git status -sb | grep dev',
    'git status; git push', 'git status > report.txt', 'git log --oneline --format=%H', 'git diff --stat > out',
    'cargo test --locked', 'gh run view --log-failed', 'rtk git status', 'command git status',
  ]) assert.deepEqual(hook(command), {}, command);
});

test('does nothing outside the repo, on CI, with no executable, or on opt-out', () => {
  for (const options of [
    { inputs: { workdir: fakePath } }, { inputs: { workdir: 'invalid-dir' } },
    { inputs: { sandbox_permissions: 'require_escalated' } }, { env: { PATH: '' } },
    { env: { CI: 'true' } }, { env: { GIT_KHRONOS_RTK: '0' } },
    { env: { GIT_DIR: '/other/repo' } }, { fields: { tool_name: 'apply_patch' } },
    { raw: 'not JSON' },
  ]) assert.deepEqual(hook('git status', options), {}, JSON.stringify(options));
});
