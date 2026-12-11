// The owned startup harness opts in after installing its renderer probe.
// In normal app operation this flag is unset and no timing entries are made.
const startupTraceGlobal = globalThis as typeof globalThis & { __ownedStartupGraphModelTrace?: boolean };

type GraphPhase = 'model' | 'slots';

let modelRecorded = false;
let slotsRecorded = false;
let firstRowRecorded = false;

export function beginStartupGraphPhase(phase: GraphPhase): number | undefined {
  const recorded = phase === 'model' ? modelRecorded : slotsRecorded;
  return !recorded && startupTraceGlobal.__ownedStartupGraphModelTrace === true
    ? performance.now()
    : undefined;
}

export function finishStartupGraphPhase(phase: GraphPhase, start: number | undefined): void {
  if (start === undefined) return;
  if (phase === 'model') {
    if (modelRecorded) return;
    modelRecorded = true;
  } else {
    if (slotsRecorded) return;
    slotsRecorded = true;
  }
  // Only publish after a nonempty result, but retain the timestamp before its
  // dependencies were read. The slot interval can overlap the model interval.
  performance.mark(`gk:startup:graph-${phase}-start`, { startTime: start });
  performance.mark(`gk:startup:graph-${phase}-ready`);
}

export function beginStartupGraphRow(): boolean {
  if (firstRowRecorded || startupTraceGlobal.__ownedStartupGraphModelTrace !== true) return false;
  firstRowRecorded = true;
  performance.mark('gk:startup:graph-first-row-init');
  return true;
}

export function finishStartupGraphRow(): void {
  performance.mark('gk:startup:graph-first-row-view-ready');
}
