import { signal } from '@angular/core';

/** A descriptor caches code only. A failed import may be requested again explicitly. */
export function featureModule<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () => pending ??= Promise.resolve().then(load).catch(error => {
    pending = undefined;
    throw error;
  });
}

type Activation<T> =
  | { phase: 'idle' | 'loading' | 'failed' | 'disposed' }
  | { phase: 'ready'; component: T };

/** One slot per workspace feature. The outlet owns the component and its
 * element injector; never cache either in the shared module descriptor. */
export class FeatureActivation<T> {
  private readonly state = signal<Activation<T>>({ phase: 'idle' });
  readonly status = this.state.asReadonly();

  constructor(private readonly load: () => Promise<T>) {}

  async open(current: () => boolean): Promise<void> {
    if (this.state().phase === 'disposed') return;
    const visit = { phase: 'loading' } as const;
    this.state.set(visit);
    let component: T;
    try {
      component = await this.load();
    } catch {
      if (this.state() === visit) this.state.set({ phase: 'failed' });
      return;
    }
    if (this.state() === visit) {
      this.state.set(current() ? { phase: 'ready', component } : { phase: 'failed' });
    }
  }

  close(): void {
    if (this.state().phase !== 'disposed') this.state.set({ phase: 'idle' });
  }

  dispose(): void {
    this.state.set({ phase: 'disposed' });
  }
}
