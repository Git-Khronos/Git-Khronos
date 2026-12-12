import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { groups, reader, withDirectory } from './appimage-asset-notices.mjs';

const format = '${binary:Package}\t${Package}\t${Version}\t${Architecture}\t${Status}\n';
const binaryName = /^[a-z0-9][a-z0-9+.-]{1,127}(?::(?:amd64|all))?$/;

function dpkgQuery(args) {
  return execFileSync('/usr/bin/dpkg-query', args, {
    encoding: 'utf8', env: { PATH: '/usr/bin:/bin', LC_ALL: 'C.UTF-8' },
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000, maxBuffer: 2 * 1024 * 1024,
  });
}

function rows(query, args) {
  const output = query(args);
  if (!output.endsWith('\n')) throw new Error('Incomplete AppImage package query');
  return output.slice(0, -1).split('\n');
}

// Paths come only from the fixed input directories and literal filenames.
// dpkg-query -S treats wildcards specially and can report multiple owners.
function owners(query, paths) {
  const pending = new Set(paths);
  const result = new Map();
  for (const row of rows(query, ['-S', ...paths])) {
    const [binary, path, ...extra] = row.split(': ');
    if (!binaryName.test(binary) || extra.length || !pending.delete(path)) {
      throw new Error('Unexpected or ambiguous AppImage package ownership');
    }
    result.set(path, binary);
  }
  if (pending.size) throw new Error('Missing AppImage package owner');
  return result;
}

function installedPackages(query, binaries) {
  const requested = [...new Set(binaries)].sort();
  if (!requested.length || requested.length > 256) throw new Error('Invalid AppImage asset owner count');
  const pending = new Set(requested);
  const packages = new Map();
  const names = new Set();
  for (const row of rows(query, ['-W', '-f=' + format, ...requested])) {
    const [binary, owner, version, arch, status, ...extra] = row.split('\t');
    if (extra.length || status !== 'install ok installed' || !pending.delete(binary)
        || !['amd64', 'all'].includes(arch) || owner !== binary.split(':')[0]
        || (binary !== owner && binary !== owner + ':' + arch) || names.has(owner)
        || !/^[0-9][A-Za-z0-9.+:~-]{0,255}$/.test(version)) {
      throw new Error('Invalid installed AppImage package identity or status');
    }
    names.add(owner);
    packages.set(binary, { owner, version, arch });
  }
  if (pending.size) throw new Error('Missing AppImage package metadata');
  return new Map(requested.map(binary => [binary, packages.get(binary)]));
}

// Jammy amd64 builder only. Installed ownership records do not authenticate
// upstream packages. Check the resulting plan against the final archive too.
export function planAppImageNotices({ root = '/', query = dpkgQuery } = {}) {
  if (process.platform !== 'linux') throw new Error('Requires Linux with /proc mounted.');
  const { names, digest } = reader();
  const inputs = new Map();
  for (const group of groups) {
    withDirectory('', resolve(root, group.source), false, dir => {
      const before = inputs.size;
      for (const name of names(dir, 1024)) {
        if (group.source === 'usr/share/glib-2.0/schemas' && name === 'gschemas.compiled') {
          digest(dir + '/' + name); // Check the cache file type, not its regenerated contents.
          continue;
        }
        if (!group.suffix.test(name)) throw new Error('Unexpected AppImage asset: ' + name);
        inputs.set('/' + group.source + '/' + name, {
          dest: group.payload + '/' + name,
          sha256: digest(dir + '/' + name),
        });
      }
      if (inputs.size === before) throw new Error('Empty AppImage asset directory: ' + group.source);
    });
  }

  const byPath = owners(query, [...inputs.keys()]);
  const packages = installedPackages(query, byPath.values());
  const files = {};
  for (const { owner } of packages.values()) {
    const path = '/usr/share/doc/' + owner + '/copyright';
    files[path] = path;
  }
  const noticeOwners = owners(query, Object.keys(files));
  for (const [binary, record] of packages) {
    const docs = 'usr/share/doc/' + record.owner;
    if (noticeOwners.get('/' + docs + '/copyright') !== binary) {
      throw new Error('AppImage copyright file has a different owner');
    }
    record.copyrightSha256 = withDirectory('', resolve(root, docs), false, dir => digest(dir + '/copyright'));
  }

  const assets = {};
  for (const [path, entry] of inputs) {
    assets[path.slice(1)] = { ...entry, ...packages.get(byPath.get(path)) };
  }
  return { config: { bundle: { linux: { appimage: { files } } } }, assets };
}
