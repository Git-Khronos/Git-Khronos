import assert from 'node:assert/strict';
import test from 'node:test';
import { scopeDebianArtifactInventory } from './scope-debian-artifact-inventory.mjs';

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
