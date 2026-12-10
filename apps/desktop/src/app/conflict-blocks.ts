// Offsets refer to the unmodified draft, including its original line endings.
export interface ConflictBlock {
  start: number;
  end: number;
  firstLine: number;
  lastLine: number;
  current: string;
  incoming: string;
}
export type BlockSide = 'current' | 'incoming' | 'both';

export function scanConflictBlocks(draft: string): { blocks: ConflictBlock[]; incomplete: boolean } {
  const blocks: ConflictBlock[] = [];
  let open: { width: number; start: number; firstLine: number; currentStart: number;
    currentEnd?: number; incomingStart?: number } | undefined;
  for (let start = 0, line = 1; start < draft.length; line++) {
    const newline = draft.indexOf('\n', start);
    const end = newline < 0 ? draft.length : newline + 1;
    const body = draft.slice(start, newline < 0 ? end : newline).replace(/\r$/, '');
    const mark = /^(<{7,}|\|{7,}|={7,}|>{7,})(?:[ \t].*)?$/.exec(body)?.[1];
    if (mark && (mark[0] !== '=' || body.trimEnd() === mark)) {
      if (!open) {
        if (mark[0] === '<') open = { width: mark.length, start, firstLine: line, currentStart: end };
      } else if (mark.length !== open.width || mark[0] === '<') {
        return { blocks: [], incomplete: true };
      } else if (mark[0] === '|' && open.currentEnd === undefined) {
        open.currentEnd = start;
      } else if (mark[0] === '=' && open.incomingStart === undefined) {
        open.currentEnd ??= start;
        open.incomingStart = end;
      } else if (mark[0] === '>' && open.incomingStart !== undefined) {
        blocks.push({ start: open.start, end, firstLine: open.firstLine, lastLine: line,
          current: draft.slice(open.currentStart, open.currentEnd), incoming: draft.slice(open.incomingStart, start) });
        open = undefined;
      } else {
        return { blocks: [], incomplete: true };
      }
    }
    start = end;
  }
  return open ? { blocks: [], incomplete: true } : { blocks, incomplete: false };
}

export function keepConflictBlock(draft: string, block: ConflictBlock, side: BlockSide): string {
  return draft.slice(0, block.start) + (side === 'both' ? block.current + block.incoming : block[side]) + draft.slice(block.end);
}
