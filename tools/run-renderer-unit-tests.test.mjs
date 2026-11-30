import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { rendererUnitKey, rendererUnitResult } from './run-renderer-unit-tests.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'gk-renderer-unit-cache-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, value) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, value);
  };
  return { root, put };
}

test('documentation does not change the key; test, source, fixture, config, dependency and runtime changes do', t => {
  const { root, put } = fixture(t);
  execFileSync('git', ['init', '-q'], { cwd: root });
  const inputs = [
    'apps/desktop/src/app/workspace.spec.ts', 'apps/desktop/src/app/workspace.ts',
    'libs/contracts/src/fixture.ts', 'tools/check-production-renderer.mjs',
    'tsconfig.base.json', 'vitest.config.mts', 'pnpm-lock.yaml',
  ];
  put('README.md', 'original docs');
  for (const file of inputs) put(file, 'original');
  execFileSync('git', ['add', '.'], { cwd: root });
  const runtime = ['linux', 'x64', 'node-a', 'pnpm-a', 'image-a'];
  const original = rendererUnitKey(root, runtime);
  put('README.md', 'new docs');
  put('docs/new.md', 'more docs');
  assert.equal(rendererUnitKey(root, runtime), original);
  for (const file of inputs) {
    put(file, 'changed');
    assert.notEqual(rendererUnitKey(root, runtime), original, file);
    put(file, 'original');
  }
  put('apps/desktop/src/app/new.spec.ts', 'new case');
  assert.notEqual(rendererUnitKey(root, runtime), original);
  rmSync(join(root, 'apps/desktop/src/app/new.spec.ts'));
  assert.notEqual(rendererUnitKey(root, [...runtime, 'new image']), original);
});

test('only an exact success marker reuses a result; failures and unset or different keys run tests', t => {
  const { root, put } = fixture(t);
  const key = `renderer-unit-v1-${'a'.repeat(64)}`;
  const changed = `renderer-unit-v1-${'b'.repeat(64)}`;
  let attempts = 0;
  const execute = (id, status, directory = root) => rendererUnitResult(directory, id, () => {
    attempts++;
    return status;
  }, () => {});
  assert.equal(execute(key, 1), 1);
  assert.equal(execute(key, 0), 0);
  assert.equal(execute(key, 1), 0);
  assert.equal(attempts, 2);
  assert.equal(execute(changed, 1), 1);
  assert.equal(execute(undefined, 1), 1);
  put(`${key}.passed`, `${changed}\n`);
  assert.equal(execute(key, 1), 1);
  assert.equal(attempts, 5);
});
