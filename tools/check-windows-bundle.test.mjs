import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkWindowsBundle } from './check-windows-bundle.mjs';

const windows = new URL('../packaging/windows/', import.meta.url);
const pins = JSON.parse(readFileSync(new URL('nsis-inputs.json', windows)));
const hash = data => createHash('sha256').update(data).digest('hex').toUpperCase();

test('the NSIS overlay maps all four reviewed installer notices without changing their bytes', () => {
  const overlay = JSON.parse(readFileSync(new URL('nsis.conf.json', windows)));
  assert.equal(Object.keys(pins.notices).length, 4);
  assert.equal(Object.keys(pins.helpers).length, 6);
  assert.equal(pins.helpers['$PLUGINSDIR/nsis_tauri_utils.dll'], pins.sources.utils.sha256);
  for (const [name, digest] of Object.entries(pins.notices)) {
    const source = '../../../packaging/licenses/' + name;
    assert.equal(overlay.bundle.resources[source], 'notices/' + name);
    const file = new URL(source, new URL('../apps/desktop/src-tauri/', import.meta.url));
    assert.equal(hash(readFileSync(file)), digest.toUpperCase());
  }
});

test('the unsigned Windows rehearsal rejects missing, substituted and additional installer files', () => {
  const inputs = Object.fromEntries(['git-khronos.exe', 'notices/LICENSE', 'notices/THIRD_PARTY_NOTICES.md',
    'notices/rust-dependency-notices.json.gz', 'notices/frontend-dependency-notices.txt.gz'].map(name => [name, hash(name)]));
  const files = { ...inputs, 'uninstall.exe': hash('generated') };
  for (const [name, digest] of Object.entries(pins.helpers)) files[name] = digest.toUpperCase();
  for (const [name, digest] of Object.entries(pins.notices)) files['notices/' + name] = digest.toUpperCase();
  checkWindowsBundle(files, inputs);
  for (const name of Object.keys(files)) {
    const missing = { ...files };
    delete missing[name];
    assert.throws(() => checkWindowsBundle(missing, inputs), /Missing/);
    if (name !== 'uninstall.exe') {
      assert.throws(() => checkWindowsBundle({ ...files, [name]: hash('substitute') }, inputs), /changed/);
    }
  }
  assert.throws(() => checkWindowsBundle({ ...files, extra: hash('extra') }, inputs), /Unreviewed/);
  assert.throws(() => checkWindowsBundle(files, {}), /Missing/);
});

test('private Windows handoff checks the source, encrypted artifact and cached installer', { skip: process.platform !== 'linux' }, () => {
  execFileSync('python3', ['-I', 'tools/windows_candidate_test.py']);
});
