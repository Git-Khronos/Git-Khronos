import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { planAppImageNotices } from './plan-appimage-notices.mjs';

const linux = { skip: process.platform !== 'linux' };
const typelib = '/usr/lib/x86_64-linux-gnu/girepository-1.0/Test-1.0.typelib';
const schemas = '/usr/share/glib-2.0/schemas';
const giDoc = '/usr/share/doc/gir1.2-test/copyright';
const schemaDoc = '/usr/share/doc/desktop-data/copyright';
const hash = text => createHash('sha256').update(text).digest('hex');

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'gk builder '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, data) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), data);
  };
  put(typelib, 'typelib');
  for (const name of ['test.gschema.xml', 'gschema.dtd', 'test.override', 'gschemas.compiled']) {
    put(schemas + '/' + name, name);
  }
  put(giDoc, 'shared terms');
  put(schemaDoc, 'shared terms');
  const query = args => {
    if (args[0] === '-S') {
      return args.slice(1).reverse().map(path =>
        (path === typelib || path === giDoc ? 'gir1.2-test:amd64' : 'desktop-data') + ': ' + path + '\n').join('');
    }
    assert.equal(args[0], '-W');
    assert.deepEqual(args.slice(2), ['desktop-data', 'gir1.2-test:amd64']);
    return 'gir1.2-test:amd64\tgir1.2-test\t1:1.0~rc+3-1\tamd64\tinstall ok installed\n'
      + 'desktop-data\tdesktop-data\t42.0-1\tall\tinstall ok installed\n';
  };
  const plan = (change = (_, output) => output) => planAppImageNotices({
    root, query: args => change(args, query(args)),
  });
  return { root, plan, put };
}

test('selects every owner from both source trees, including multiarch and architecture-independent packages', linux, t => {
  const { plan } = fixture(t);
  const { config, assets } = plan();
  assert.deepEqual(config.bundle.linux.appimage.files, { [giDoc]: giDoc, [schemaDoc]: schemaDoc });
  const reordered = plan((_, output) => output.trimEnd().split('\n').reverse().join('\n') + '\n');
  assert.equal(JSON.stringify(reordered), JSON.stringify({ config, assets }));
  assert.equal(Object.keys(assets).length, 4);
  assert.deepEqual(assets[typelib.slice(1)], {
    dest: 'usr/lib/girepository-1.0/Test-1.0.typelib', sha256: hash('typelib'),
    owner: 'gir1.2-test', arch: 'amd64', version: '1:1.0~rc+3-1', copyrightSha256: hash('shared terms'),
  });
  for (const name of ['test.gschema.xml', 'gschema.dtd', 'test.override']) {
    const path = schemas.slice(1) + '/' + name;
    assert.deepEqual(assets[path], {
      dest: path, sha256: hash(name), owner: 'desktop-data', arch: 'all',
      version: '42.0-1', copyrightSha256: hash('shared terms'),
    });
  }
});

test('requires a single exact owner even for byte-identical notices', linux, t => {
  const { plan } = fixture(t);
  for (const mutate of [
    text => text.replace('gir1.2-test:amd64: ', 'other, gir1.2-test:amd64: '),
    text => text.replace('gir1.2-test:amd64: ', '../unexpected: '),
    text => text.replace(typelib, typelib + '.wrong'),
    text => text.replace('gir1.2-test:amd64: ' + typelib + '\n', ''),
    text => text.replace('gir1.2-test:amd64: ' + giDoc, 'desktop-data: ' + giDoc),
    text => text + text,
    text => text.trimEnd(),
  ]) {
    assert.throws(() => plan(([command], output) => command === '-S' ? mutate(output) : output),
      /ownership|owner|Incomplete/);
  }
});

test('rejects missing, inconsistent, incomplete and foreign-architecture metadata', linux, t => {
  const { plan } = fixture(t);
  for (const mutate of [
    text => text.replace('install ok installed', 'install ok unpacked'),
    text => text.replace('\tamd64\t', '\tarm64\t'),
    text => text.replace('\tamd64\t', '\tall\t'),
    text => text.replace('\tgir1.2-test\t', '\twrong-package\t'),
    text => text.replace('42.0-1', ''),
    text => text.split('\n')[0] + '\n',
    text => text + text,
  ]) {
    assert.throws(() => plan(([command], output) => command === '-W' ? mutate(output) : output),
      /identity|metadata/);
  }
});

test('refuses wildcard names, unexpected inputs, empty trees and oversized notices', linux, t => {
  const { plan, root, put } = fixture(t);
  for (const name of ['bad*.xml', 'unknown.dat']) {
    put(schemas + '/' + name, 'unexpected');
    assert.throws(() => plan(), /Unexpected/);
    rmSync(join(root, schemas, name));
  }
  truncateSync(join(root, giDoc), 16 * 1024 * 1024 + 1);
  assert.throws(() => plan(), /oversized/);
  rmSync(join(root, typelib));
  assert.throws(() => plan(), /Empty AppImage/);
});

test('does not follow a linked source, generated cache or copyright directory', linux, t => {
  const { plan, root } = fixture(t);
  for (const path of [typelib, schemas + '/gschemas.compiled', giDoc, dirname(schemaDoc)]) {
    const file = join(root, path);
    renameSync(file, join(root, 'moved'));
    symlinkSync(join(root, 'moved'), file);
    assert.throws(() => plan(), /regular|ENOTDIR|ELOOP/);
    rmSync(file);
    renameSync(join(root, 'moved'), file);
  }
});
