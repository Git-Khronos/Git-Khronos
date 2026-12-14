import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { noticeCoverageDigest, scopeDebianArtifactInventory, withDebianBuildEvidence } from './scope-debian-artifact-inventory.mjs';

const name = 'Git-Khronos_0.2.0_amd64.deb';
const digest = '3'.repeat(64);
const makeInventory = () => ({
  bomFormat: 'CycloneDX',
  metadata: { component: { name, version: `sha256:${digest}`, type: 'file', 'bom-ref': 'archive' } },
  components: [{ type: 'library', 'bom-ref': 'package' }],
  compositions: [{ aggregate: 'unknown', assemblies: ['package'] }],
});

test('marks only the exact archive assembly incomplete and preserves scanner observations', () => {
  const original = makeInventory();
  const result = scopeDebianArtifactInventory(original, name, digest);
  assert.deepEqual(result.compositions, [
    { aggregate: 'unknown', assemblies: ['package'] },
    { aggregate: 'incomplete', assemblies: ['archive'] },
  ]);
  assert.deepEqual(result.components, original.components);
  assert.deepEqual(result.metadata, original.metadata);
  assert.equal(original.compositions.length, 1);
  assert.equal(scopeDebianArtifactInventory(result, name, digest), result);
});

test('refuses another archive, changed bytes, or a source inventory without an archive digest', () => {
  assert.throws(() => scopeDebianArtifactInventory(makeInventory(), 'different.deb', digest), /exact Debian archive/);
  assert.throws(() => scopeDebianArtifactInventory(makeInventory(), name, '4'.repeat(64)), /exact Debian archive/);
  const source = makeInventory();
  source.metadata.component.version = '0.2.0';
  assert.throws(() => scopeDebianArtifactInventory(source, name, digest), /exact Debian archive/);
});

test('does not silently replace a contradictory scanner completeness claim', () => {
  const inventory = makeInventory();
  inventory.compositions.push({ aggregate: 'complete', assemblies: ['archive'] });
  assert.throws(() => scopeDebianArtifactInventory(inventory, name, digest), /completeness claim/);
});

test('binds the reviewed btoi port to gix-utils without inventing a linked btoi package', () => {
  const notices = readFileSync(new URL('../THIRD_PARTY_NOTICES.md', import.meta.url), 'utf8');
  const coverage = {
    archiveSha256: digest, embeddedRenderer: { chunks: 1, sha256: digest }, sourceInventorySha256: digest,
    link: { installedSha256: digest, mapSha256: digest, unattributedRanges: 1, startupOrigins: [],
      positiveRegistryOrigins: ['gix-utils@0.5.1'] },
  };
  const build = text => withDebianBuildEvidence(makeInventory(), name, coverage,
    { rustNotices: { sha256: digest }, frontendNotices: { sha256: digest } }, [], {},
    { 'THIRD_PARTY_NOTICES.md': Buffer.from(text), copyright: Buffer.from('fixture') });
  const result = build(notices);
  const executable = result.components.find(c => c.name === '/usr/bin/git-khronos');
  const binding = executable.properties.find(p => p.name === 'gk:debian:notice-coverage-sha256').value;
  const link = Object.fromEntries(Object.entries(coverage.link).reverse());
  assert.equal(binding, noticeCoverageDigest({ ...coverage, link, artifactInventorySha256: digest }));
  link.unattributedRanges = 0;
  assert.notEqual(binding, noticeCoverageDigest({ ...coverage, link }));
  const parent = result.components.find(c => c.name === 'gix-utils');
  const props = Object.fromEntries(parent.properties.map(p => [p.name, p.value]));
  assert.equal(props['gk:debian:port:src/btoi.rs:origin'], 'btoi@0.4.3');
  assert.equal(props['gk:debian:port:src/btoi.rs:notice'],
    result.components.find(c => c.name?.endsWith('THIRD_PARTY_NOTICES.md'))['bom-ref']);
  assert.ok(!result.components.some(c => c.name === 'btoi'));
  for (const changed of ['', notices + '\n' + notices, notices.replace('Niklas Fiekas', 'unknown')]) {
    assert.throws(() => build(changed), /btoi port attribution/);
  }
});
