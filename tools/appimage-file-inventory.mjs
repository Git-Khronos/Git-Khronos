import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdtemp, readdir, readFile, readlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checkAppImageFile } from './check-linux-appimage.mjs';
import { isCliEntry } from './cli-entry.mjs';

async function sha256(stream) {
  const hash = createHash('sha256');
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

function component(ref, name, hash) {
  return { type: 'file', 'bom-ref': ref, name, hashes: [{ alg: 'SHA-256', content: hash }] };
}

// Account for aliases without opening their targets. Permit only relative
// paths through known directories ending in an inventoried regular file.
function verifyLinks(links, files, directories) {
  for (const name of links.keys()) {
    let path = name;
    const visited = new Set();
    while (links.has(path)) {
      if (visited.has(path)) throw new Error('Cyclic AppImage link: ' + name);
      visited.add(path);
      const target = links.get(path);
      const parts = dirname(path) === '.' ? [] : dirname(path).split('/');
      for (const part of target.split('/')) {
        if (!part || !directories.has(parts.join('/'))) throw new Error('Invalid AppImage link: ' + name);
        if (part === '..') {
          if (!parts.length) throw new Error('External AppImage link: ' + name);
          parts.pop();
        } else if (part !== '.') parts.push(part);
      }
      path = parts.join('/');
    }
    if (!files.has(path)) throw new Error('Missing AppImage link target: ' + name);
  }
}

// For a trusted local build. Never invoke AppRun or the outer runtime.
export async function appImageInventory(archive, expected, inspectRuntime, inspectRegularFile) {
  if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error('Expected an AppImage SHA-256');
  const components = [];
  const files = new Set();
  const directories = new Set(['']);
  const links = new Map();
  // Distinct byte names must not collapse to the same replacement character.
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  async function visit(root, relative) {
    const entries = await readdir(join(root, relative), { encoding: 'buffer' });
    for (const entry of entries.map(bytes => decoder.decode(bytes)).sort()) {
      const name = join(relative, entry);
      const path = join(root, name);
      const stat = await lstat(path);
      if (stat.isDirectory()) {
        directories.add(name);
        await visit(root, name);
      } else if (stat.isFile()) {
        inspectRegularFile?.(name, stat.mode);
        files.add(name);
        components.push(component('payload:' + name, name, await sha256(createReadStream(path))));
      } else if (stat.isSymbolicLink()) {
        links.set(name, decoder.decode(await readlink(path, { encoding: 'buffer' })));
      } else throw new Error('Unexpected AppImage entry: ' + name);
    }
  }

  await checkAppImageFile(archive, async (file, offset) => {
    const hash = await sha256(file.createReadStream({ start: 0, autoClose: false }));
    if (hash !== expected) throw new Error('AppImage SHA-256 mismatch');
    if (inspectRuntime) await inspectRuntime(file, offset);
    const runtime = file.createReadStream({ start: 0, end: offset - 1, autoClose: false });
    components.push(component('runtime', 'outer-runtime.elf', await sha256(runtime)));
    const scratch = await mkdtemp(join(tmpdir(), 'gk-appimage-inventory-'));
    try {
      const root = join(scratch, 'payload');
      execFileSync('unsquashfs', [
        '-no-progress', '-no-xattrs', '-processors', '2', '-o', String(offset), '-d', root, '/proc/self/fd/3',
      ], { stdio: ['ignore', 'pipe', 'pipe', file.fd], timeout: 60000 });
      await visit(root, '');
      verifyLinks(links, files, directories);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  });
  return {
    bomFormat: 'CycloneDX', specVersion: '1.7', version: 1,
    metadata: {
      component: component('archive', basename(archive), expected),
      properties: [
        { name: 'gk:scope', value: 'AppImage runtime and payload files only; not a dependency or license review.' },
        ...Array.from(links, ([name, target]) => ({ name: 'gk:symlink', value: JSON.stringify([name, target]) })),
      ],
    },
    components,
    compositions: [{ aggregate: 'incomplete', assemblies: ['archive'] }],
  };
}

export function checkInventory(actual, recorded) {
  if (!isDeepStrictEqual(actual, recorded)) throw new Error('AppImage file inventory differs from the archive');
}

if (isCliEntry(import.meta)) {
  try {
    if (![4, 5].includes(process.argv.length)) {
      throw new Error('Usage: node tools/appimage-file-inventory.mjs <archive> <sha256> [inventory.cdx.json]');
    }
    const [, , archive, digest, recorded] = process.argv;
    const actual = await appImageInventory(archive, digest);
    if (recorded) checkInventory(actual, JSON.parse(await readFile(recorded, 'utf8')));
    else console.log(JSON.stringify(actual, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
