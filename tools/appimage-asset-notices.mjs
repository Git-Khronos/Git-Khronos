#!/usr/bin/env node
// Offline, Jammy amd64 only. Call on stable, private extraction trees. The caller
// independently verifies the archive and each Ubuntu package; nothing is executed.
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const schemas = 'usr/share/glib-2.0/schemas';
export const groups = [
  { payload: 'usr/lib/girepository-1.0', source: 'usr/lib/x86_64-linux-gnu/girepository-1.0', suffix: /\.typelib$/ },
  { payload: schemas, source: schemas, suffix: /\.(?:xml|dtd|override)$/ },
];
const packageName = /^[a-z0-9][a-z0-9+.-]+$/;
const fileFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

// Anchor each lookup at an open directory, not a string prefix. O_NOFOLLOW on
// just the last filename would still traverse symlinked parent directories.
export function withDirectory(base, path, optional, visit) {
  let fd;
  try {
    for (const step of path.split('/').filter(Boolean)) {
      let next;
      try {
        next = openSync(`${base}/${step}`, fileFlags | constants.O_DIRECTORY);
      } catch (error) {
        if (optional && error.code === 'ENOENT') return;
        throw error;
      }
      if (fd !== undefined) closeSync(fd);
      fd = next;
      base = `/proc/self/fd/${fd}`;
    }
    if (fd === undefined) throw new Error('An extraction root must not be the filesystem root.');
    return visit(base);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function reader() {
  let remainingBytes = 256 * 1024 * 1024;
  let remainingEntries = 8192;
  const buffer = Buffer.alloc(65536);

  function names(path, limit) {
    const dir = opendirSync(path);
    const entries = [];
    try {
      for (let entry; (entry = dir.readSync());) {
        if (--remainingEntries < 0 || entries.length >= limit) throw new Error('Too many inventory entries.');
        if (!/^[a-zA-Z0-9_.+-]+$/.test(entry.name)) throw new Error('Unexpected inventory filename.');
        entries.push(entry.name);
      }
    } finally {
      dir.closeSync();
    }
    return entries.sort();
  }

  function digest(path, optional = false) {
    const stat = lstatSync(path, { throwIfNoEntry: !optional });
    if (!stat) return null;
    if (!stat.isFile()) throw new Error('Expected a regular asset or copyright file.');
    const fd = openSync(path, fileFlags);
    try {
      const start = fstatSync(fd, { bigint: true });
      const size = Number(start.size);
      if (!start.isFile() || !size || size > 16 * 1024 * 1024 || (remainingBytes -= size) < 0) {
        throw new Error('Empty, oversized or non-regular input, or exhausted inventory budget.');
      }
      const hash = createHash('sha256');
      let offset = 0;
      while (offset < size) {
        const bytes = readSync(fd, buffer, 0, Math.min(buffer.length, size - offset), offset);
        if (!bytes) throw new Error('Truncated inventory input.');
        hash.update(buffer.subarray(0, bytes));
        offset += bytes;
      }
      const end = fstatSync(fd, { bigint: true });
      if (end.ctimeNs !== start.ctimeNs || end.size !== start.size) throw new Error('Inventory input changed.');
      return hash.digest('hex');
    } finally {
      closeSync(fd);
    }
  }
  return { names, digest };
}

export function verifyAppImageAssetNotices(payloadRoot, packagesRoot) {
  if (process.platform !== 'linux') throw new Error('Requires Linux with /proc mounted.');
  if (!payloadRoot || !packagesRoot) throw new Error('Both extraction roots are required.');
  const { names, digest } = reader();
  const assets = new Map();
  const notices = new Map();
  withDirectory('', resolve(payloadRoot), false, root => {
    for (const group of groups) {
      withDirectory(root, group.payload, false, dir => {
        for (const name of names(dir, 1024)) {
          if (group.payload === schemas && name === 'gschemas.compiled') continue;
          if (!group.suffix.test(name)) throw new Error(`Unexpected asset: ${group.payload}/${name}`);
          const path = `${group.payload}/${name}`;
          assets.set(path, { path, sha256: digest(`${dir}/${name}`), owners: [] });
        }
      });
    }
    if (!assets.size) throw new Error('No AppImage assets to verify.');
    withDirectory(root, 'usr/share/doc', true, docs => {
      for (const pkg of names(docs, 512)) {
        withDirectory(docs, pkg, false, dir => {
          const hash = digest(`${dir}/copyright`, true);
          if (hash && !notices.has(hash)) notices.set(hash, pkg);
        });
      }
    });
  });
  withDirectory('', resolve(packagesRoot), false, packages => {
    for (const pkg of names(packages, 256)) {
      if (!packageName.test(pkg)) throw new Error('Expected unpacked Debian package names.');
      withDirectory(packages, pkg, false, root => {
        let notice;
        for (const group of groups) {
          withDirectory(root, group.source, true, dir => {
            for (const name of names(dir, 1024)) {
              const asset = assets.get(`${group.payload}/${name}`);
              if (!asset || digest(`${dir}/${name}`) !== asset.sha256) continue;
              if (notice === undefined) {
                notice = withDirectory(root, `usr/share/doc/${pkg}`, true, docs =>
                  digest(`${docs}/copyright`, true)) ?? null;
              }
              asset.owners.push({ package: pkg, copyrightSha256: notice });
            }
          });
        }
      });
    }
  });
  const missing = new Set();
  let missingNoticeCount = 0;
  for (const asset of assets.values()) {
    if (!asset.owners.length) asset.status = 'unmatched-asset';
    else if (asset.owners.length > 1) asset.status = 'ambiguous-asset';
    else {
      const [owner] = asset.owners;
      const copy = notices.get(owner.copyrightSha256);
      if (copy) {
        asset.status = 'covered';
        asset.notice = `usr/share/doc/${copy}/copyright`;
      } else {
        asset.status = owner.copyrightSha256 ? 'missing-notice' : 'missing-source-notice';
        missing.add(owner.package);
        missingNoticeCount++;
      }
    }
  }
  const rows = [...assets.values()];
  return { ok: rows.every(row => row.status === 'covered'), assetCount: rows.length,
    missingNoticeCount, missingPackages: [...missing].sort(), assets: rows };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv.length !== 4) throw new Error('Usage: appimage-asset-notices.mjs <payload-root> <unpacked-jammy-packages>');
    const result = verifyAppImageAssetNotices(process.argv[2], process.argv[3]);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    console.error(`Git Khronos: ${error.message}`);
    process.exitCode = 2;
  }
}
