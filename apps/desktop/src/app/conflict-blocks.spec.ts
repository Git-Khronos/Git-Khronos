import { describe, expect, it } from 'vitest';
import { keepConflictBlock, scanConflictBlocks } from './conflict-blocks';

describe('editing complete conflict blocks in a draft', () => {
  const block = '<<<<<<< HEAD\na\n=======\nb\n>>>>>>> topic\n';

  it('updates just the second block and retains intervening manual edits', () => {
    const draft = block + 'my manual edit\n' + block + 'tail';
    const { blocks } = scanConflictBlocks(draft);
    expect(blocks.map(b => [b.firstLine, b.lastLine])).toEqual([[1, 5], [7, 11]]);
    expect(keepConflictBlock(draft, blocks[1], 'current')).toBe(block + 'my manual edit\na\ntail');
    expect(keepConflictBlock(draft, blocks[1], 'incoming')).toBe(block + 'my manual edit\nb\ntail');
  });

  it('omits the diff3 base, preserving wider markers, CRLF content and Unicode offsets', () => {
    const draft = '📌\r\n<<<<<<<<< HEAD\r\nα\r\n||||||||| base\r\nold\r\n=========\r\nβ\r\n>>>>>>>>> topic';
    const { blocks, incomplete } = scanConflictBlocks(draft);
    expect(incomplete).toBe(false);
    expect(keepConflictBlock(draft, blocks[0], 'both')).toBe('📌\r\nα\r\nβ\r\n');
  });

  it('supports empty sides and ignores ordinary separators outside blocks', () => {
    const draft = 'Heading\n=======\n<<<<<<<\n=======\n>>>>>>>\nend';
    const { blocks } = scanConflictBlocks(draft);
    expect(keepConflictBlock(draft, blocks[0], 'both')).toBe('Heading\n=======\nend');
    expect(scanConflictBlocks('  <<<<<<<\nconst mark = "=======";')).toEqual({ blocks: [], incomplete: false });
  });

  it.each(['<<<<<<< HEAD\n', '<<<<<<< HEAD\n>>>>>>> branch', '<<<<<<< outer\n' + block,
    block.replace('=======', '========'), block.replace('=======', '=======\n======='),
  ])('does not offer partial edits for ambiguous/incomplete markers', malformed => {
    expect(scanConflictBlocks(block + malformed)).toEqual({ blocks: [], incomplete: true });
  });
});
