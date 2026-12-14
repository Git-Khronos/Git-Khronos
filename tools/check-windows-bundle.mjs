import { readFileSync } from 'node:fs';
import { isCliEntry } from './cli-entry.mjs';

const pins = JSON.parse(readFileSync(new URL('../packaging/windows/nsis-inputs.json', import.meta.url)));
const digest = /^[a-f0-9]{64}$/i;

// The uninstaller is generated per build: retain its hash, but don't treat
// it as an independently matched input or a publisher signature.
export function checkWindowsBundle(files, inputs) {
  const expected = new Map(Object.entries(pins.helpers));
  for (const [file, hash] of Object.entries(pins.notices)) expected.set('notices/' + file, hash);
  for (const name of ['git-khronos.exe', 'notices/LICENSE', 'notices/THIRD_PARTY_NOTICES.md',
    'notices/rust-dependency-notices.json.gz', 'notices/frontend-dependency-notices.txt.gz']) {
    expected.set(name, inputs[name]);
  }
  for (const [name, hash] of expected) {
    if (!digest.test(hash) || files[name]?.toLowerCase() !== hash.toLowerCase()) {
      throw new Error('Missing or changed NSIS payload: ' + name);
    }
  }
  if (!digest.test(files['uninstall.exe'])) throw new Error('Missing generated NSIS uninstaller');
  if (Object.keys(files).length !== expected.size + 1) throw new Error('Unreviewed NSIS payload');
}

if (isCliEntry(import.meta)) {
  const { files, inputs } = JSON.parse(readFileSync(0, 'utf8'));
  checkWindowsBundle(files, inputs);
  console.log('Matched release executable, eight notices and six installer inputs.');
}
