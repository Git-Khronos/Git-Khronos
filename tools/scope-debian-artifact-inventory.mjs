import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Syft's archive scan can see Debian records, not all code compiled into the
 * executable or frontend. Keep that inventory distinct from the source scan.
 */
export function scopeDebianArtifactInventory(inventory, archiveName, archiveSha256) {
  const root = inventory?.metadata?.component;
  if (inventory?.bomFormat !== 'CycloneDX' || !Array.isArray(inventory.components)
    || !/^[a-f0-9]{64}$/.test(archiveSha256) || root?.name !== archiveName
    || root?.version !== `sha256:${archiveSha256}` || root.type !== 'file'
    || typeof root['bom-ref'] !== 'string' || !root['bom-ref'].trim()) {
    throw new Error('Artifact inventory does not identify the exact Debian archive');
  }
  const compositions = inventory.compositions ?? [];
  if (!Array.isArray(compositions)) throw new Error('Invalid artifact inventory compositions');
  const existing = compositions.filter((entry) => entry?.assemblies?.includes(root['bom-ref']));
  if (existing.length) {
    if (existing.length !== 1 || existing[0].aggregate !== 'incomplete') {
      throw new Error('Unexpected artifact inventory completeness claim');
    }
    return inventory;
  }
  return {
    ...inventory,
    compositions: [...compositions, { aggregate: 'incomplete', assemblies: [root['bom-ref']] }],
  };
}

// The report records the final inventory hash after enrichment. Exclude only
// that back-reference so the inventory can bind the preceding builder evidence.
export function noticeCoverageDigest({ artifactInventorySha256, ...evidence }) {
  const serialized = JSON.stringify(evidence, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
  return createHash('sha256').update(serialized).digest('hex');
}

// Called only with the trusted builder's verified results, never a downloaded
// coverage report. Do not copy scanner locations, private paths or raw inputs.
export function withDebianBuildEvidence(inventory, archiveName, coverage, outputs, frontend, startupPins, projectDocs) {
  const scoped = scopeDebianArtifactInventory(inventory, archiveName, coverage.archiveSha256);
  const file = (name, digest) => ({
    type: 'file', name, 'bom-ref': 'payload:' + name, hashes: [{ alg: 'SHA-256', content: digest }],
  });
  const executable = file('/usr/bin/git-khronos', coverage.link.installedSha256);
  const projectFile = name => file('/usr/share/doc/git-khronos/' + name,
    createHash('sha256').update(projectDocs[name]).digest('hex'));
  const notices = projectFile('THIRD_PARTY_NOTICES.md');
  const rust = file('/usr/share/doc/git-khronos/rust-dependency-notices.json.gz', outputs.rustNotices.sha256);
  const npm = file('/usr/share/doc/git-khronos/frontend-dependency-notices.txt.gz', outputs.frontendNotices.sha256);
  const additions = [executable, rust, npm, notices, projectFile('copyright')];
  const files = { executable, rust, npm, notices };
  additions.push(...linkedLibraries(files, coverage, frontend, startupPins, projectDocs['THIRD_PARTY_NOTICES.md'], 'debian'));
  return appendLibraries(scoped, additions);
}

// File references differ between package formats. Keep those references and
// their verified hashes intact while sharing notice and origin checks.
export function linkedLibraries({ executable, rust, npm, notices }, coverage, frontend, startupPins, noticeBytes, scope) {
  const additions = [];
  const { link, embeddedRenderer } = coverage;
  const properties = fields => Object.entries(fields).map(([name, value]) => ({
    name: 'gk:' + scope + ':' + name, value: String(value),
  }));
  executable.properties ??= [];
  executable.properties.push(...properties({
    'notice-coverage-sha256': noticeCoverageDigest(coverage),
    'source-inventory-sha256': coverage.sourceInventorySha256,
    'link-map-sha256': link.mapSha256,
    'unattributed-text-ranges': link.unattributedRanges,
    'renderer-chunks': embeddedRenderer.chunks,
    'renderer-inventory-sha256': embeddedRenderer.sha256,
  }));
  const sections = noticeBytes.toString('utf8').split(/^(?=#{2,3} )/m);
  // Only object code was linked. Don't inventory the development packages
  // as installed files or imply their copyright texts ship in the archive.
  for (const origin of link.startupOrigins) {
    const pin = startupPins?.[origin.name];
    if (!pin || ['binary', 'version', 'source', 'sourceVersion', 'sha256'].some(key => origin[key] !== pin[key])
        || ![pin.archiveSha256, pin.descriptorSha256, pin.copyrightSha256].every(hash => /^[a-f0-9]{64}$/.test(hash))) {
      throw new Error('Unreviewed Jammy startup object: ' + origin.name);
    }
    const descriptor = origin.source + '_' + origin.sourceVersion + '.dsc';
    const sourceUrl = 'https://archive.ubuntu.com/ubuntu/pool/main/g/' + origin.source + '/' + descriptor;
    const matches = sections.filter(text => text.startsWith('### ' + origin.name + ' ('));
    if (matches.length !== 1 || !matches[0].startsWith(`### ${origin.name} (${origin.binary} ${origin.version})\n`)
        || !matches[0].includes('<' + sourceUrl + '>') || !matches[0].includes(pin.descriptorSha256)
        || createHash('sha256').update(matches[0].trimEnd() + '\n').digest('hex') !== pin.noticeSha256) {
      throw new Error('Missing or changed Jammy startup notice: ' + origin.name);
    }
    const prefix = 'startup:' + origin.name + ':';
    executable.properties.push(...properties({
      [prefix + 'object-sha256']: origin.sha256,
      [prefix + 'text-ranges']: origin.textRanges,
      [prefix + 'package']: origin.binary + '@' + origin.version,
      [prefix + 'deb-sha256']: pin.archiveSha256,
      [prefix + 'source-descriptor']: descriptor,
      [prefix + 'source-url']: sourceUrl,
      [prefix + 'notice']: notices['bom-ref'],
      [prefix + 'dsc-sha256']: pin.descriptorSha256,
      [prefix + 'copyright-sha256']: pin.copyrightSha256,
    }));
  }
  for (const [kind, ids, notice, evidence] of [
    ['cargo', link.positiveRegistryOrigins, rust, 'positive-linker-text-range'],
    ['npm', [...frontend].sort(), npm, 'production-renderer-input'],
  ]) {
    for (const id of ids) {
      const split = id.lastIndexOf('@');
      const name = id.slice(0, split), version = id.slice(split + 1);
      const purl = 'pkg:' + kind + '/' + name.split('/').map(encodeURIComponent).join('/') + '@' + encodeURIComponent(version);
      const attribution = { evidence, executable: executable['bom-ref'], notice: notice['bom-ref'] };
      // A credited port inside this crate, not a separately linked Cargo package.
      if (kind === 'cargo' && id === 'gix-utils@0.5.1') {
        const sections = noticeBytes.toString('utf8').split(/^## /m)
          .filter(section => section.startsWith('btoi 0.4.3 (port in gix-utils 0.5.1)\n'));
        if (sections.length !== 1 || createHash('sha256').update('## ' + sections[0].trimEnd() + '\n').digest('hex')
            !== 'f3db7beb760cf8e7eb7187b5b9aae00a65f8b903d0538c63856b9e01b2f2ef9a') {
          throw new Error('Missing or changed btoi port attribution in packaged notices');
        }
        attribution['port:src/btoi.rs:origin'] = 'btoi@0.4.3';
        attribution['port:src/btoi.rs:upstream-crate-sha256'] =
          '9dd6407f73a9b8b6162d8a2ef999fe6afd7cc15902ebf42c5cd296addf17e0ad';
        attribution['port:src/btoi.rs:notice'] = notices['bom-ref'];
      }
      additions.push({
        type: 'library', name, version, purl, 'bom-ref': purl,
        properties: properties(attribution),
      });
    }
  }
  return additions;
}

export function appendLibraries(scoped, additions) {
  const seen = new Set([scoped.metadata.component['bom-ref']]);
  for (const component of scoped.components) {
    seen.add(component['bom-ref']);
    if (component.purl) seen.add(component.purl);
  }
  for (const component of additions) {
    const ref = component['bom-ref'];
    if (seen.has(ref)) throw new Error('Overlapping Debian artifact evidence: ' + ref);
    seen.add(ref);
  }
  return { ...scoped, components: [...scoped.components, ...additions] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [inventoryPath, archivePath, ...extra] = process.argv.slice(2);
  if (!inventoryPath || !archivePath || extra.length || inventoryPath === archivePath) {
    throw new Error('Usage: scope-debian-artifact-inventory.mjs INVENTORY.cdx.json ARCHIVE.deb');
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(archivePath)) hash.update(chunk);
  const inventory = JSON.parse(await readFile(inventoryPath, 'utf8'));
  const result = scopeDebianArtifactInventory(inventory, basename(archivePath), hash.digest('hex'));
  await writeFile(inventoryPath, `${JSON.stringify(result, null, 2)}\n`);
}
