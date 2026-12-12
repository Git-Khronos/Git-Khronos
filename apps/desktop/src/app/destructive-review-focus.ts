/** A DOM opener is short-lived; the same path/ref/commit can get a new node. */
export interface DestructiveReviewFocus {
  readonly opener: HTMLElement;
  readonly key: string | null;
  readonly commitOid: string | null;
}

export function captureDestructiveReviewFocus(opener: HTMLElement | null): DestructiveReviewFocus | null {
  if (!opener || opener === document.body || opener === document.documentElement) return null;
  return {
    opener,
    key: opener.getAttribute('data-review-focus-key'),
    commitOid: opener.closest('.commit-row[data-commit-oid]')?.getAttribute('data-commit-oid') ?? null,
  };
}

/** Resolve only mounted controls. Do not scroll or change the current selection. */
export function restoreDestructiveReviewFocus(target: DestructiveReviewFocus | null): void {
  if (!target) return;
  const { opener, key, commitOid } = target;
  const commitSelector = commitOid ? `.commit-row[data-commit-oid="${CSS.escape(commitOid)}"]` : null;
  const original = (!key || opener.getAttribute('data-review-focus-key') === key)
    && (!commitSelector || opener.closest(commitSelector)) ? opener : null;
  const surface = key?.split(':', 1)[0] ?? (commitOid ? 'graph' : null);
  const candidates = [
    original,
    key ? document.querySelector<HTMLElement>(`[data-review-focus-key="${CSS.escape(key)}"]`) : null,
    commitSelector ? document.querySelector<HTMLElement>(commitSelector) : null,
    surface ? document.querySelector<HTMLElement>(`[data-review-focus-fallback="${CSS.escape(surface)}"]`) : null,
  ];
  for (const element of new Set(candidates)) {
    if (!element?.isConnected || !element.getClientRects().length
      || element.matches(':disabled, [aria-disabled="true"]') || element.closest('[inert]')) continue;
    // Virtual overscan can keep a DOM node mounted outside its viewport.
    // Focusing that row without scrolling would still hide keyboard focus.
    const scrollport = element.closest('.commit-list, .working-tree-file-list, .reference-content');
    if (scrollport && scrollport !== element) {
      const bounds = element.getBoundingClientRect();
      const viewport = scrollport.getBoundingClientRect();
      if (bounds.bottom <= viewport.top || bounds.top >= viewport.bottom
        || bounds.right <= viewport.left || bounds.left >= viewport.right) continue;
    }
    element.focus({ preventScroll: true });
    if (document.activeElement === element) return;
  }
}
