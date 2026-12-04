import { describe, expect, it } from 'vitest';
import type { FileMediaSide } from '@git-khronos/contracts';
import { changedJsonFields } from './json-preview-changes';
import { fieldAt, fieldPath, jsonPreviewDocument } from './json-preview-document';

describe('formatted commit JSON', () => {
  it('only changes whitespace between tokens, including empty containers', () => {
    const source = String.raw`[{"x": [], "x" : {}, "\u0061": "\"\\{}"},-0.00e+30,null]`;
    expect(jsonPreviewDocument(source).formatted).toBe([
      '[', '  {', '    "x": [],', '    "x": {},', String.raw`    "\u0061": "\"\\{}"`,
      '  },', '  -0.00e+30,', '  null', ']',
    ].join('\n'));
  });
  it('keeps pathological indentation or line counts in the original view', () => {
    for (const source of ['['.repeat(5000) + ']'.repeat(5000), '[' + '0,'.repeat(50_000) + '0]']) {
      expect(jsonPreviewDocument(source)).toMatchObject({ formatted: null, notice: expect.stringContaining('limit') });
    }
  });

  it('refuses ambiguous pointers even when duplicate names use different source escapes', () => {
    const doc = jsonPreviewDocument(String.raw`{"a":[1],"\u0061":[2],"":[0]}`);
    for (const mode of ['original', 'formatted'] as const) {
      const source = doc[mode]!;
      expect(fieldPath(fieldAt(doc.root!, source.indexOf('2'), mode)).pointer).toBeNull();
      expect(fieldPath(fieldAt(doc.root!, source.lastIndexOf('0'), mode)).pointer).toBe('//0');
    }
  });

  it('does not misidentify fields after array insertions or inside duplicate-key objects', () => {
    const side = (jsonText: string): FileMediaSide => ({
      jsonText, state: 'text', label: '', path: 'example.json', oid: null, size: null, raster: null,
      dataUrl: null, lfs: null, markdownText: null, message: null,
    });
    const { changes } = changedJsonFields({
      before: side('{"items":[2,3],"obj":{"v":1,"v":2}}'),
      after: side('{"items":[1,2,3],"obj":{"v":1,"v":3}}'),
    });
    expect(changes.map(change => [change.kind, fieldPath(change.field).pointer])).toEqual([['Changed', '/items'], ['Changed', '/obj']]);
  });
});
