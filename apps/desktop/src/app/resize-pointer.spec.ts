import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResizePointer } from './resize-pointer';

describe('resize gesture ownership', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('does not resume a gesture cancelled synchronously during focus', () => {
    const style = { cursor: 'help', userSelect: 'text' };
    vi.stubGlobal('document', Object.assign(new EventTarget(), { documentElement: { style } }));
    vi.stubGlobal('window', new EventTarget());
    class Handle {
      focus = vi.fn();
      hasPointerCapture = () => false;
      setPointerCapture = vi.fn();
    }
    vi.stubGlobal('HTMLElement', Handle);
    const handle = new Handle();
    const down = {
      isPrimary: true, isTrusted: true, button: 0, pointerId: 7, currentTarget: handle,
      preventDefault: vi.fn(), stopPropagation: vi.fn(),
    } as unknown as PointerEvent;
    const move = vi.fn();
    const finish = vi.fn();
    const pointer = new ResizePointer(move, finish);
    handle.focus.mockImplementationOnce(() => pointer.finish());
    expect(pointer.begin(down, 'col-resize')).toBe(false);
    expect(handle.setPointerCapture).not.toHaveBeenCalled();
    expect(style).toEqual({ cursor: 'help', userSelect: 'text' });

    // A reused pointer ID must not wake a listener from the cancelled gesture.
    expect(pointer.begin(down, 'row-resize')).toBe(true);
    document.dispatchEvent(Object.assign(new Event('pointermove'), { pointerId: 7 }));
    expect(move).toHaveBeenCalledTimes(1);
    document.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 7 }));
    pointer.finish();
    expect(finish).toHaveBeenCalledTimes(2);
    expect(style).toEqual({ cursor: 'help', userSelect: 'text' });
  });
});
