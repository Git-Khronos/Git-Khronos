// Keep prefixes local to a block so measuring one wrapped line doesn't
// rewrite every subsequent row. Only block origins propagate downstream.
const BLOCK_SIZE = 128;

export class DiffRowOffsets {
  private readonly heights: number[];
  private readonly offsets: number[];
  private readonly origins: number[];

  constructor(estimates: readonly number[]) {
    this.heights = [...estimates];
    this.offsets = new Array(estimates.length);
    this.origins = new Array(Math.ceil(estimates.length / BLOCK_SIZE));
    for (let block = 0; block < this.origins.length; block++) this.rebuildBlock(block);
    this.rebase(0);
  }

  top(index: number): number {
    if (index === 0) return 0;
    const previous = index - 1;
    return this.origins[Math.floor(previous / BLOCK_SIZE)] + this.offsets[previous];
  }

  indexAt(offset: number): number {
    let lo = 0;
    let hi = this.origins.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.origins[mid] <= offset) lo = mid;
      else hi = mid;
    }
    const origin = this.origins[lo];
    lo *= BLOCK_SIZE;
    hi = Math.min(lo + BLOCK_SIZE, this.heights.length);
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (origin + this.offsets[mid - 1] <= offset) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  measure(rows: readonly { index: number; height: number }[]): boolean {
    const changed = new Set<number>();
    let first = this.origins.length;
    for (const { index, height } of rows) {
      if (height > 0 && height !== this.heights[index]) {
        this.heights[index] = height;
        const block = Math.floor(index / BLOCK_SIZE);
        changed.add(block);
        first = Math.min(first, block);
      }
    }
    if (!changed.size) return false;
    for (const block of changed) this.rebuildBlock(block);
    this.rebase(first + 1);
    return true;
  }

  private rebuildBlock(block: number): void {
    const start = block * BLOCK_SIZE;
    const end = Math.min(start + BLOCK_SIZE, this.heights.length);
    let sum = 0;
    for (let i = start; i < end; i++) {
      sum += this.heights[i];
      this.offsets[i] = sum;
    }
  }

  private rebase(first: number): void {
    for (let block = first; block < this.origins.length; block++) {
      this.origins[block] = this.top(block * BLOCK_SIZE);
    }
  }

  window(top: number, height: number, buffer = 240) {
    const start = this.indexAt(top - buffer);
    const end = Math.min(this.heights.length, this.indexAt(top + height + buffer) + 1);
    return { start, end, before: this.top(start), after: this.top(this.heights.length) - this.top(end) };
  }
}
