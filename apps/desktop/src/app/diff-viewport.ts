// Prefix offsets are rebuilt only when a batch of measurements changes.
export class DiffRowOffsets {
  private readonly heights: number[];
  private readonly offsets: number[];

  constructor(estimates: readonly number[]) {
    this.heights = [...estimates];
    this.offsets = new Array(estimates.length + 1);
    this.rebuild(0);
  }

  top(index: number): number {
    return this.offsets[index];
  }

  indexAt(offset: number): number {
    let lo = 0;
    let hi = this.heights.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.offsets[mid] <= offset) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  measure(rows: readonly { index: number; height: number }[]): boolean {
    let first = this.heights.length;
    for (const { index, height } of rows) {
      if (height > 0 && height !== this.heights[index]) {
        this.heights[index] = height;
        first = Math.min(first, index);
      }
    }
    if (first === this.heights.length) return false;
    this.rebuild(first);
    return true;
  }

  private rebuild(start: number): void {
    this.offsets[0] = 0;
    for (let i = start; i < this.heights.length; i++) {
      this.offsets[i + 1] = this.offsets[i] + this.heights[i];
    }
  }

  window(top: number, height: number, buffer = 240) {
    const start = this.indexAt(top - buffer);
    const end = Math.min(this.heights.length, this.indexAt(top + height + buffer) + 1);
    return { start, end, before: this.top(start), after: this.top(this.heights.length) - this.top(end) };
  }
}
