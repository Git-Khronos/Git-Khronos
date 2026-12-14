import { constants, closeSync, fstatSync, lstatSync, openSync, readSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { assertReviewedLicense } from './collect-rust-notices.mjs';

const MAX_BYTES = 2 * 1024 * 1024;
const VENDORED_TSLIB = '@tauri-apps/api/external/tslib/tslib.es6.js';

function noticeBytes(file) {
  let descriptor;
  try {
    if (!lstatSync(file).isFile()) throw new Error('Expected an ordinary generated notice file');
    descriptor = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const metadata = fstatSync(descriptor);
    if (!metadata.isFile() || metadata.size > MAX_BYTES) throw new Error('Generated notices exceed the size limit');
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let count = 0;
    while (count < buffer.length) {
      const size = readSync(descriptor, buffer, count, buffer.length - count, null);
      if (!size) break;
      count += size;
    }
    if (!count || count > MAX_BYTES) throw new Error('Empty or oversized generated notices');
    const bytes = buffer.subarray(0, count);
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (bytes.includes(0)) throw new Error('Generated notices contain binary data');
    return Buffer.from(bytes);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function verifyIdentity(bytes, sha256, gitBlob) {
  if (!/^[a-f0-9]{64}$/.test(sha256) || !/^[a-f0-9]{40}$/.test(gitBlob)
      || createHash('sha256').update(bytes).digest('hex') !== sha256
      || createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') !== gitBlob) {
    throw new Error('Reviewed frontend notice identity changed');
  }
}

function dialogSupplement(repositoryRoot, packages, licenses) {
  const retainedRoot = join(repositoryRoot, 'packaging/licenses');
  const policy = JSON.parse(noticeBytes(join(retainedRoot, 'reviewed-frontend-notices.json')));
  if (policy.name !== '@tauri-apps/plugin-dialog' || policy.repository !== 'https://github.com/tauri-apps/plugins-workspace'
      || !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(policy.version) || !/^[a-f0-9]{40}$/.test(policy.revision)
      || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(policy.integrity)
      || policy.sourceArchive !== `https://registry.npmjs.org/@tauri-apps/plugin-dialog/-/plugin-dialog-${policy.version}.tgz`) {
    throw new Error('Unreviewed frontend notice provenance');
  }
  const indices = packages.flatMap(([_, name], index) => name === policy.name ? [index] : []);
  if (indices.length !== 1 || JSON.parse(licenses[indices[0]][1]) !== policy.license) throw new Error('Reviewed package no longer matches generated notices');
  const packageRoot = join(repositoryRoot, 'node_modules/@tauri-apps/plugin-dialog');
  const manifestBytes = noticeBytes(join(packageRoot, 'package.json'));
  const manifest = JSON.parse(manifestBytes);
  if (['name', 'version', 'license', 'repository'].some(key => manifest[key] !== policy[key])) throw new Error('Reviewed package manifest changed');
  verifyIdentity(manifestBytes, policy.manifestSha256, policy.manifestGitBlob);
  const upstreamRoot = `${policy.repository}/blob/${policy.revision}/`;
  if (policy.manifestUpstream !== `${upstreamRoot}plugins/dialog/package.json`) throw new Error('Unpinned frontend manifest source');
  const published = readdirSync(packageRoot).filter(name => /^(license|copying|copyright|notice)(?:$|[._-])/i.test(name)).sort();
  if (published.length !== 1 || published[0] !== 'LICENSE.spdx') throw new Error('Reviewed missing-terms exception is stale');
  verifyIdentity(noticeBytes(join(packageRoot, 'LICENSE.spdx')), policy.publishedNoticeSha256, policy.publishedNoticeGitBlob);
  // This intentionally pins the reviewed pnpm lock entry, not a permissive
  // general YAML parser. A lock-format change requires renewed review too.
  const lines = noticeBytes(join(repositoryRoot, 'pnpm-lock.yaml')).toString('utf8').split(/\r?\n/);
  const key = `  '${policy.name}@${policy.version}':`;
  const resolution = `    resolution: {integrity: ${policy.integrity}}`;
  if (lines.filter((line, index) => line === key && lines[index + 1] === resolution).length !== 1) throw new Error('Reviewed registry integrity differs from lock');
  if (!Array.isArray(policy.notices) || policy.notices.length !== 2
      || new Set(policy.notices.map(file => file.file)).size !== 2) throw new Error('Both reviewed upstream license files are required');
  const parts = [Buffer.from(`\n\nReviewed upstream license supplement for ${policy.name} ${policy.version}\nSource: ${policy.sourceArchive}\nIntegrity: ${policy.integrity}\nRevision: ${policy.revision}\n`)];
  for (const file of policy.notices) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]+$/.test(file.file) || ![`${upstreamRoot}LICENSE_MIT`, `${upstreamRoot}LICENSE_APACHE-2.0`].includes(file.upstream)) throw new Error('Unpinned frontend notice source');
    const bytes = noticeBytes(join(retainedRoot, file.file));
    verifyIdentity(bytes, file.sha256, file.gitBlob);
    parts.push(Buffer.from(`\nUpstream: ${file.upstream}\nSHA-256: ${file.sha256}\n\n`), bytes, Buffer.from('\n'));
  }
  if (new Set(policy.notices.map(file => file.upstream)).size !== 2) throw new Error('Repeated upstream notice');
  return parts;
}

function dependencyPath(path) {
  const parts = path.split('/');
  if (parts.some(part => !part || part === '.' || part === '..') || path.includes('\\')) {
    throw new Error('Invalid frontend input path');
  }
  const offset = parts.lastIndexOf('node_modules') + 1;
  if (!offset) return null;
  const length = parts[offset]?.startsWith('@') ? 2 : 1;
  const name = parts.slice(offset, offset + length).join('/');
  if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/i.test(name)
      || parts.length <= offset + length) throw new Error('Invalid dependency input path');
  return { name, root: parts.slice(0, offset + length).join('/'), path: parts.slice(offset).join('/') };
}

/** Reconcile the package names in the license file with emitted dependencies. */
export function frontendPackageIdentities(rendererDirectory, repositoryRoot, noticedNames) {
  return collectInputs(rendererDirectory, repositoryRoot, noticedNames, noticeBytes(join(rendererDirectory, 'browser-stats.json')));
}

function collectInputs(rendererDirectory, repositoryRoot, noticedNames, metadataBytes, visitInput) {
  const stats = JSON.parse(metadataBytes);
  if (!stats?.outputs || !Object.keys(stats.outputs).length) throw new Error('Missing frontend output metadata');
  const manifests = new Map();
  const identities = new Map();
  const vendored = new Map();
  for (const [output, entry] of Object.entries(stats.outputs)) {
    if (!/^[\w.-]+\.(?:js|css)$/.test(output) || !entry?.inputs || typeof entry.inputs !== 'object'
        || Array.isArray(entry.inputs) || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0) {
      throw new Error('Invalid frontend output metadata');
    }
    if (output.endsWith('.js')) {
      const actual = lstatSync(join(rendererDirectory, 'browser', output));
      if (!actual.isFile() || actual.size !== entry.bytes) throw new Error('Frontend chunk does not match build metadata');
    }
    for (const [path, metadata] of Object.entries(entry.inputs)) {
      if (!Number.isSafeInteger(metadata?.bytesInOutput) || metadata.bytesInOutput < 0) {
        throw new Error('Invalid frontend contribution');
      }
      if (metadata.bytesInOutput === 0 || !/(^|\/)node_modules\//.test(path)) continue;
      const dep = dependencyPath(path);
      if (!dep || !noticedNames.has(dep.name)) throw new Error('Emitted package lacks a generated notice');
      let identity = manifests.get(dep.root);
      if (!identity) {
        const manifest = JSON.parse(noticeBytes(join(repositoryRoot, dep.root, 'package.json')));
        if (manifest.name !== dep.name || typeof manifest.version !== 'string'
            || !/^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(manifest.version)) {
          throw new Error('Emitted dependency identity does not match its manifest');
        }
        identity = `${manifest.name}@${manifest.version}`;
        manifests.set(dep.root, identity);
        identities.set(identity, manifest.name);
      }
      visitInput?.(identity, dep.path.slice(dep.name.length + 1), path);
      if (dep.path === VENDORED_TSLIB && !vendored.has(identity)) {
        const digest = createHash('sha256').update(noticeBytes(join(repositoryRoot, path))).digest('hex');
        vendored.set(identity, `${identity}/external/tslib/tslib.es6.js SHA-256 ${digest}`);
      }
    }
  }
  const emittedNames = new Set(identities.values());
  if (emittedNames.size !== noticedNames.size) throw new Error('Generated frontend notices do not match emitted packages');
  const lines = [
    '', '', 'Frontend package identities from the production build output metadata:',
    ...[...identities.keys()].sort().map(identity => `- ${identity}`),
    ...(vendored.size ? ['', 'Known vendored inputs (parent package identity; not a standalone npm version):',
      ...[...vendored.values()].sort().map(identity => `- ${identity}`)] : []),
    '',
  ];
  return Buffer.from(lines.join('\n'));
}

/** Builder only. Compare the inputs still on disk to reviewed upstream archive members. */
export function verifyFrontendSources(rendererDirectory, repositoryRoot, pins) {
  const identities = Object.keys(pins.packages);
  const names = new Set(identities.map(id => id.slice(0, id.lastIndexOf('@'))));
  const sources = new Map();
  const visited = new Set();
  const metadata = noticeBytes(join(rendererDirectory, 'browser-stats.json'));
  collectInputs(rendererDirectory, repositoryRoot, names, metadata, (id, member, path) => {
    if (visited.has(path)) return;
    visited.add(path);
    if (!Object.hasOwn(pins.packages, id) || /[\r\n]/.test(member)) throw new Error('Unreviewed frontend source');
    const key = id + '/' + member;
    const digest = createHash('sha256').update(noticeBytes(join(repositoryRoot, path))).digest('hex');
    // Different pnpm peer layouts can contain the same version. Check every copy.
    if (sources.has(key) && sources.get(key) !== digest) throw new Error('Conflicting frontend source copies');
    sources.set(key, digest);
  });
  const hash = createHash('sha256');
  for (const key of [...sources.keys()].sort()) hash.update(key + ' ' + sources.get(key) + '\n');
  const sha256 = hash.digest('hex');
  if (!sources.size || sha256 !== pins.sourcesSha256) throw new Error('Frontend sources differ from reviewed archives');
  return { files: sources.size, sha256, statsBytes: metadata.length,
    statsSha256: createHash('sha256').update(metadata).digest('hex') };
}

export function frontendIdentities(text, pins) {
  const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
  const sections = text.split('\nFrontend package identities from the production build output metadata:\n');
  if (sections.length !== 2) throw new Error('Expected one versioned frontend inventory');
  // The bundler can reorder whole blocks. Check each release identity
  // against the root license in its lockfile-verified upstream tarball.
  const blocks = sections[0].split('\n' + '-'.repeat(80) + '\n');
  const supplement = blocks.pop();
  if (blocks.shift() !== '' || !supplement.endsWith('\n')
      || sha256(supplement.slice(0, -1)) !== pins.supplementSha256) {
    throw new Error('Missing or changed reviewed frontend supplement');
  }
  const notices = new Map();
  for (const block of blocks) {
    const match = /^Package: (\S+)\r?\nLicense: ([^\r\n]+)\r?\n/.exec(block);
    if (!match || notices.has(match[1])) throw new Error('Invalid or duplicate frontend notice');
    notices.set(match[1], { license: JSON.parse(match[2]), digest: sha256(block.slice(match[0].length).trim()) });
  }
  const [packages, vendored, ...extra] = sections[1].trimEnd().split(
    '\n\nKnown vendored inputs (parent package identity; not a standalone npm version):\n');
  const identities = new Set();
  const emitted = new Set();
  for (const line of packages.split('\n')) {
    const match = /^- ((?:@[\w.-]+\/)?[\w.-]+)@(\d+\.\d+\.\d+[\w.+-]*)$/.exec(line);
    if (!match || identities.has(line.slice(2)) || !notices.has(match[1])) {
      throw new Error('Invalid or unrecognized frontend package identity');
    }
    const pin = pins.packages[line.slice(2)];
    const notice = notices.get(match[1]);
    if (!pin || pin.license !== notice.license || pin.sha256 !== notice.digest) {
      throw new Error('Frontend notice differs from pinned upstream package: ' + line.slice(2));
    }
    identities.add(line.slice(2));
    emitted.add(match[1]);
  }
  if (emitted.size !== notices.size) throw new Error('Generated frontend notice lacks a versioned identity');
  if (identities.size !== Object.keys(pins.packages).length) throw new Error('Incomplete frontend package set');
  if (extra.length) throw new Error('Duplicate vendored input section');
  // A vendored helper has a parent package, not an inferred standalone npm version.
  const remaining = new Set(Object.keys(pins.vendored));
  for (const line of vendored?.split('\n') ?? []) {
    const match = /^- (\S+)\/external\/tslib\/tslib\.es6\.js SHA-256 [a-f0-9]{64}$/.exec(line);
    if (!match || !identities.has(match[1])) throw new Error('Invalid vendored frontend parent');
    const [path, digest] = line.slice(2).split(' SHA-256 ');
    if (!remaining.delete(path) || pins.vendored[path] !== digest) throw new Error('Unexpected vendored frontend input');
  }
  if (remaining.size) throw new Error('Missing vendored frontend input');
  return identities;
}

/** Preserve generated bytes plus explicitly reviewed supplements, not legal approval. */
export function prepareFrontendNotices(file, { repositoryRoot, rendererDirectory } = {}) {
  try {
    const bytes = noticeBytes(file);
    const text = bytes.toString('utf8');
    const packages = [...text.matchAll(/^Package: ([^\r\n]+)\r?$/gm)];
    const licenses = [...text.matchAll(/^License: ([^\r\n]+)\r?$/gm)];
    if (!packages.length || packages.length !== licenses.length) throw new Error('Missing generated package/license records');
    for (const [, license] of licenses) assertReviewedLicense(JSON.parse(license));
    const parts = [bytes, ...(repositoryRoot ? dialogSupplement(repositoryRoot, packages, licenses) : [])];
    if (rendererDirectory) {
      if (!repositoryRoot || relative(rendererDirectory, resolve(file)) !== '3rdpartylicenses.txt') {
        throw new Error('Frontend notices and build metadata must share their output directory');
      }
      parts.push(frontendPackageIdentities(rendererDirectory, repositoryRoot, new Set(packages.map(([, name]) => name))));
    }
    if (parts.reduce((size, part) => size + part.length, 0) > MAX_BYTES) throw new Error('Frontend notice payload exceeds limit');
    const payload = Buffer.concat(parts);
    if (rendererDirectory) {
      // Comparing a bundle only with its generated input would also accept
      // an upstream attribution lost during renderer generation.
      const pins = JSON.parse(noticeBytes(join(repositoryRoot, 'tools/frontend-notice-pins.json')));
      frontendIdentities(payload.toString('utf8'), pins);
    }
    return gzipSync(payload, { level: 9 });
  } catch (error) {
    // Do not expose an unknown filename, malformed text or license declaration.
    throw new Error(`Cannot prepare generated frontend notices: ${error.code ?? 'missing, invalid or unreviewed notice data'}`);
  }
}
