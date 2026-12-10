import { describe, expect, it } from 'vitest';
import {
  MAX_DETAILED_DIFF_CHARACTERS,
  MAX_DETAILED_DIFF_LINES,
  MAX_SYNTAX_LINE_CHARACTERS,
  MAX_SYNTAX_TOKENS_PER_LINE,
  diffLineSegments,
  hunkIndexForChangedLine,
  summarizeRenderedDiff,
  renderDiffLines,
  shouldDecorateDiff,
  splitRenderedDiff,
  tokenizeDiffLine,
} from './diff-rendering';

describe('diff presentation', () => {
  it('keeps exact minimap positions in a small patch and skips unchanged rows', () => {
    expect(summarizeRenderedDiff([]).marks).toEqual([]);
    expect(summarizeRenderedDiff([{ kind: 'addition' }]).marks).toEqual([{ kind: 'addition', position: 0 }]);
    expect(summarizeRenderedDiff(['context', 'deletion', 'addition', 'hunk', 'addition'].map(kind => ({ kind }))).marks).toEqual([
      { kind: 'deletion', position: 25 },
      { kind: 'addition', position: 50 },
      { kind: 'addition', position: 100 },
    ]);
  });

  it('keeps exact line counts and hunk positions alongside coarse marks', () => {
    expect(summarizeRenderedDiff([
      { kind: 'hunk', hunkIndex: 0 }, { kind: 'deletion' },
      { kind: 'context' }, { kind: 'hunk', hunkIndex: 1 }, { kind: 'addition' },
    ])).toEqual({
      additions: 1, deletions: 1,
      hunks: [{ index: 0, position: 0 }, { index: 1, position: 75 }],
      marks: [{ kind: 'deletion', position: 25 }, { kind: 'addition', position: 100 }],
    });
  });

  it('bounds decorative marks on large patches without hiding overlapping change kinds', () => {
    const lines = Array.from({ length: 100_000 }, (_, index) => ({
      kind: index % 2 === 0 ? 'addition' : 'deletion',
    }));
    const { additions, deletions, marks, hunks } = summarizeRenderedDiff(lines);
    expect([additions, deletions, hunks.length]).toEqual([50_000, 50_000, 0]);
    expect(marks).toHaveLength(512);
    expect(marks[0]).toEqual({ kind: 'mixed', position: 0 });
    expect(marks.at(-1)).toEqual({ kind: 'mixed', position: 100 });
    expect(marks.every(({ kind }) => kind === 'mixed')).toBe(true);
  });

  it('assigns source coordinates and edit indices to patch-like lines and compact blank context', () => {
    const patch = [
      'diff --git a/fixture b/fixture', '--- a/fixture', '+++ b/fixture',
      '@@ -1,3 +1,3 @@', '--- old content', '+++ new content', '',
      '-old tail', '+new tail', '',
    ].join('\n');
    const lines = renderDiffLines(patch);
    expect(lines.slice(4).map(({ kind, oldLine, newLine, changeIndices }) =>
      [kind, oldLine, newLine, changeIndices],
    )).toEqual([
      ['deletion', 1, null, [0, 1]],
      ['addition', null, 1, [0, 1]],
      ['context', 2, 2, []],
      ['deletion', 3, null, [2, 3]],
      ['addition', null, 3, [2, 3]],
    ]);
  });

  it('keeps exact word change boundaries after a shared prefix and across repeated words', () => {
    const segments = (before: string, after: string) =>
      renderDiffLines(`@@ -1 +1 @@\n-${before}\n+${after}\n`).slice(1).map(diffLineSegments);
    expect(segments('prefix a b a', 'prefix b a b')).toEqual([
      [{ text: '-prefix ', changed: false }, { text: 'a ', changed: true }, { text: 'b a', changed: false }],
      [{ text: '+prefix b a', changed: false }, { text: ' b', changed: true }],
    ]);
    expect(segments('prefix shared', 'prefix shared suffix')).toEqual([
      [{ text: '-prefix shared', changed: false }],
      [{ text: '+prefix shared', changed: false }, { text: ' suffix', changed: true }],
    ]);
  });

  it('keeps both sides of an unterminated replacement in one split row', () => {
    const patch = [
      '@@ -1 +1 @@', '-old tail', '\\ No newline at end of file',
      '+new tail', '\\ No newline at end of file', '',
    ].join('\n');
    const rows = splitRenderedDiff(renderDiffLines(patch));
    expect(rows.map(({ kind, left, right, label }) => [kind, left?.text, right?.text, label])).toEqual([
      ['hunk', undefined, undefined, '@@ -1 +1 @@'],
      ['pair', '-old tail', '+new tail', null],
      ['header', undefined, undefined, 'Before: No newline at end of file'],
      ['header', undefined, undefined, 'After: No newline at end of file'],
    ]);
  });
});

describe('diff rendering budget', () => {
  it('keeps detailed decoration for ordinary patches', () => {
    expect(shouldDecorateDiff(12_000, 240)).toBe(true);
  });

  it('uses lightweight rendering for large patches', () => {
    expect(shouldDecorateDiff(MAX_DETAILED_DIFF_CHARACTERS + 1, 20)).toBe(false);
    expect(shouldDecorateDiff(2_000, MAX_DETAILED_DIFF_LINES + 1)).toBe(false);
  });

  it('keeps raw large-patch text and line selections without preparing token arrays', () => {
    const long = '<source & text> '.repeat(Math.ceil(MAX_DETAILED_DIFF_CHARACTERS / 15));
    const lines = renderDiffLines(`@@ -4 +8 @@\n-${long}\n+${long}after\n`);
    expect(lines[1]).toMatchObject({
      text: '-' + long, oldLine: 4, newLine: null, changeIndices: [0, 1],
    });
    expect(lines[2]).toMatchObject({
      text: '+' + long + 'after', oldLine: null, newLine: 8, changeIndices: [0, 1],
    });
    expect(splitRenderedDiff(lines)[1]).toMatchObject({ kind: 'pair', left: lines[1], right: lines[2] });
    expect(lines.map(diffLineSegments)).toEqual([null, null, null]);
  });

  describe('syntax token budget', () => {
    it('preserves syntax kinds and word-change flags for ordinary lines', () => {
      const segments = [
        { text: '-const answer = ', changed: false },
        { text: '42', changed: true },
        { text: ';', changed: false },
      ];
      const tokens = tokenizeDiffLine(segments, 'answer.ts');
      expect(tokens.map((token) => token.text).join('')).toBe('-const answer = 42;');
      expect(tokens).toContainEqual({ text: 'const', kind: 'keyword', changed: false });
      expect(tokens).toContainEqual({ text: '42', kind: 'number', changed: true });
      expect(tokens).toContainEqual({ text: ';', kind: 'punctuation', changed: false });
    });

    it('keeps syntax highlighting at the exact limit', () => {
      const text = 'a+'.repeat(MAX_SYNTAX_TOKENS_PER_LINE / 2);
      const tokens = tokenizeDiffLine([{ text, changed: false }], 'dense.ts');
      expect(tokens).toHaveLength(MAX_SYNTAX_TOKENS_PER_LINE);
      expect(tokens.map((token) => token.text).join('')).toBe(text);
      expect(tokens.at(-1)).toEqual({ text: '+', kind: 'punctuation', changed: false });
    });

    it('coalesces unstyled text without crossing syntax or change-highlight boundaries', () => {
      const tail = ' long readable source content'.repeat(8);
      expect(tokenizeDiffLine([
        { text: ' context line 120' + tail, changed: false },
        { text: ' old text', changed: true },
        { text: ' const answer', changed: false },
      ], 'example.txt')).toEqual([
        { text: ' context line ', kind: 'plain', changed: false },
        { text: '120', kind: 'number', changed: false },
        { text: tail, kind: 'plain', changed: false },
        { text: ' ', kind: 'plain', changed: true },
        { text: 'old', kind: 'plain', changed: true },
        { text: ' ', kind: 'plain', changed: true },
        { text: 'text', kind: 'plain', changed: true },
        { text: ' ', kind: 'plain', changed: false },
        { text: 'const', kind: 'keyword', changed: false },
        { text: ' answer', kind: 'plain', changed: false },
      ]);
    });

    it('still bounds scanned fragments when most of them would coalesce', () => {
      const text = 'a '.repeat(MAX_SYNTAX_TOKENS_PER_LINE) + ' const';
      expect(tokenizeDiffLine([{ text, changed: false }], 'dense.ts')).toEqual([
        { text, kind: 'plain', changed: false },
      ]);
    });

    it('limits scanning across long line segments while preserving text and changes', () => {
      const prefix = 'const ';
      const withinLimit = prefix + 'a'.repeat(MAX_SYNTAX_LINE_CHARACTERS - prefix.length);
      expect(tokenizeDiffLine([{ text: withinLimit, changed: false }], 'long.ts'))
        .toContainEqual({ text: 'const', kind: 'keyword', changed: false });

      const longValue = 'a'.repeat(MAX_SYNTAX_LINE_CHARACTERS - prefix.length + 1);
      expect(tokenizeDiffLine([
        { text: prefix, changed: false },
        { text: longValue, changed: true },
      ], 'long.ts')).toEqual([
        { text: prefix, kind: 'plain', changed: false },
        { text: longValue, kind: 'plain', changed: true },
      ]);
    });

    it('does not scan an excessively long unterminated string', () => {
      const text = '"' + '\\"'.repeat(MAX_SYNTAX_LINE_CHARACTERS / 2 + 1) + ' const';
      expect(tokenizeDiffLine([{ text, changed: false }], 'long.ts')).toEqual([
        { text, kind: 'plain', changed: false },
      ]);
    });

    it('falls back across segments while preserving text and word changes', () => {
      const dense = 'a+'.repeat(MAX_SYNTAX_TOKENS_PER_LINE / 2);
      expect(tokenizeDiffLine([
        { text: '-', changed: false },
        { text: dense, changed: true },
      ], 'dense.ts')).toEqual([
        { text: '-', kind: 'plain', changed: false },
        { text: dense, kind: 'plain', changed: true },
      ]);
    });

    it('bounds even heavily fragmented input without dropping text', () => {
      const segments = Array.from({ length: MAX_SYNTAX_TOKENS_PER_LINE + 1 }, (_, index) => ({
        text: 'a',
        changed: index % 2 === 0,
      }));
      expect(tokenizeDiffLine(segments, 'dense.ts')).toEqual([
        { text: 'a'.repeat(segments.length), kind: 'plain', changed: false },
      ]);
      expect(tokenizeDiffLine([{ text: '', changed: false }], 'empty.ts')).toEqual([]);
    });

    it('keeps CSS hashes distinct from comments', () => {
      expect(tokenizeDiffLine([{ text: '#fff', changed: false }], 'style.css')).toEqual([
        { text: '#fff', kind: 'plain', changed: false },
      ]);
      expect(tokenizeDiffLine([{ text: '# note', changed: false }], 'script.py')).toEqual([
        { text: '# note', kind: 'comment', changed: false },
      ]);
    });
  });
});

describe('changed-line hunk lookup', () => {
  const patch = '@@ -1,2 +1,2 @@\n a\n-b\n+c\n@@ -50 +50,0 @@\n-gone\n@@ -90,2 +90,3 @@\n x\n+y\n z\n';
  it('requires the requested coordinate, change side, and literal text', () => {
    expect(hunkIndexForChangedLine(patch, 'new', 2, 'c')).toBe(0);
    expect(hunkIndexForChangedLine(patch, 'old', 50, 'gone')).toBe(1);
    expect(hunkIndexForChangedLine(patch, 'new', 91, 'y')).toBe(2);
    expect(hunkIndexForChangedLine(patch, 'new', 91, 'Y')).toBeNull();
    expect(hunkIndexForChangedLine(patch, 'old', 2, 'c')).toBeNull();
    expect(hunkIndexForChangedLine(patch, 'new', 1, 'a')).toBeNull();
  });
  it('accepts a complete matching row but not a cut-off or missing row in a truncated hunk', () => {
    expect(hunkIndexForChangedLine(patch.split(' z')[0], 'new', 91, 'y', true)).toBe(2);
    expect(hunkIndexForChangedLine(patch.split('+y')[0], 'new', 91, 'y', true)).toBeNull();
    expect(hunkIndexForChangedLine(patch.split('+y')[0] + '+y', 'new', 91, 'y', true)).toBeNull();
  });
});
