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
