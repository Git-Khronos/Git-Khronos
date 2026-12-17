export class ResizePointer {
  private pointerId: number | null = null;
  private target: HTMLElement | null = null;
  private previousCursor = '';
  private previousUserSelect = '';
  private listeners: AbortController | null = null;

  constructor(
    private readonly onMove: (event: PointerEvent) => void,
    private readonly onFinish: () => void,
  ) {}

  begin(event: PointerEvent, cursor: 'col-resize' | 'row-resize'): boolean {
    if (event.button !== 0 || !event.isPrimary || this.pointerId !== null) return false;
    event.preventDefault();
    event.stopPropagation();
    this.pointerId = event.pointerId;
    this.target = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.previousCursor = document.documentElement.style.cursor;
    this.previousUserSelect = document.documentElement.style.userSelect;
    document.documentElement.style.cursor = cursor;
    document.documentElement.style.userSelect = 'none';

    // A permanent Angular document listener dirties its view even on an idle move.
    this.listeners = new AbortController();
    const options = { signal: this.listeners.signal };
    document.addEventListener('pointermove', move => {
      if (move.pointerId === this.pointerId) this.onMove(move);
    }, options);
    const end = (endEvent: PointerEvent) => this.finish(endEvent);
    document.addEventListener('pointerup', end, options);
    document.addEventListener('pointercancel', end, options);
    document.addEventListener('lostpointercapture', end, options);
    window.addEventListener('blur', () => this.finish(), options);

    // Focus can synchronously close the panel and finish this gesture.
    this.target?.focus({ preventScroll: true });
    if (options.signal.aborted) return false;
    if (event.isTrusted) this.target?.setPointerCapture(event.pointerId);
    return true;
  }

  finish(event?: PointerEvent): void {
    if (this.pointerId === null || (event && event.pointerId !== this.pointerId)) return;
    const pointerId = this.pointerId;
    const target = this.target;
    this.pointerId = null;
    this.target = null;
    this.listeners?.abort();
    this.listeners = null;
    if (target?.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    document.documentElement.style.cursor = this.previousCursor;
    document.documentElement.style.userSelect = this.previousUserSelect;
    this.onFinish();
  }
}
