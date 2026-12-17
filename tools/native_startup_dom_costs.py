"""Owned diagnostic for synchronous layout and text-read costs during startup."""

INSTALL = """const entries = {};
const slow = [];
const events = [];
const restore = [];
const now = performance.now.bind(performance);
const installedMs = now();
// Diagnostic only: a long gap between callbacks shows a missed timer
// opportunity, not how much CPU JavaScript used or what the compositor did.
const ticks = {periodMs: 25, thresholdMs: 50, callbackCount: 0, dropped: 0,
  maxGapMs: 0, gaps: []};
let lastTick = installedMs;
const timer = setInterval(() => {
  const end = now();
  const elapsed = end - lastTick;
  ticks.callbackCount++;
  ticks.maxGapMs = Math.max(ticks.maxGapMs, elapsed);
  if (elapsed >= ticks.thresholdMs) {
    if (ticks.gaps.length < 64) ticks.gaps.push({start: lastTick, end});
    else ticks.dropped++;
  }
  lastTick = end;
}, ticks.periodMs);
function measured(api, original, receiver, args) {
  const started = now();
  try { return Reflect.apply(original, receiver, args); }
  finally {
    const elapsed = now() - started;
    const group = (entries[api] ??= {count: 0, totalMs: 0, maxMs: 0});
    group.count++;
    group.totalMs += elapsed;
    group.maxMs = Math.max(group.maxMs, elapsed);
    if (elapsed >= 4 && slow.length < 64) {
      const node = (receiver instanceof Element ? receiver : args[0] instanceof Element ? args[0] : null);
      slow.push({api, started, elapsed, tag: node?.localName ?? null,
        classes: node?.getAttribute('class')?.slice(0, 120) ?? null,
        // A geometry read can pay for earlier DOM work. Keep its caller
        // separate from the elapsed time and don't claim it owns the layout.
        callers: (new Error().stack ?? '').split('\\n').slice(0, 6).map(frame => frame.slice(0, 240)),
      });
    }
  }
}
function watch(object, member, channel, api) {
  if (!object) return;
  const descriptor = Object.getOwnPropertyDescriptor(object, member);
  if (!descriptor?.configurable || typeof descriptor[channel] !== 'function') return;
  const original = descriptor[channel];
  Object.defineProperty(object, member, {
    ...descriptor, [channel]: function (...args) { return measured(api, original, this, args); }
  });
  restore.push(() => Object.defineProperty(object, member, descriptor));
}
watch(window, 'getComputedStyle', 'value', 'getComputedStyle');
watch(window.CanvasRenderingContext2D?.prototype, 'measureText', 'value', 'canvas.measureText');
watch(window.HTMLCanvasElement?.prototype, 'getContext', 'value', 'canvas.getContext');
for (const member of ['getBoundingClientRect', 'getClientRects']) {
  watch(Element.prototype, member, 'value', member);
}
for (const member of ['scrollTop', 'scrollLeft', 'clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight']) {
  watch(Element.prototype, member, 'get', member);
}
for (const member of ['offsetWidth', 'offsetHeight']) {
  watch(HTMLElement.prototype, member, 'get', member);
}
function recordEvent(type) {
  if (events.length < 24) {
    events.push({type, at: now(), width: innerWidth, height: innerHeight, dpr: devicePixelRatio});
  }
}
const onResize = () => recordEvent('resize');
const onFonts = () => recordEvent('fonts-ready');
window.addEventListener('resize', onResize, {passive: true});
document.fonts?.ready.then(onFonts);
recordEvent('install');
window.__ownedStartupDomCosts = () => {
  const recordedMs = now();
  clearInterval(timer);
  // Do not turn a partial interval after the last callback into a sample.
  ticks.lastTickMs = lastTick;
  for (const undo of restore) undo();
  window.removeEventListener('resize', onResize);
  delete window.__ownedStartupDomCosts;
  return {installedMs, recordedMs, entries, slow, events: events.slice(), timerDispatch: ticks};
};"""

FINISH = "return window.__ownedStartupDomCosts?.() ?? null;"
