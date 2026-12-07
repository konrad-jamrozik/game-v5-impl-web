/**
 * PERF, Profiling a Tactical combat: the probes, named spans and counters around each part of a Tick, so that a slow
 * Tick reads at once as many decisions, many Candidate Tiles, or many lines walked. A span adds the time it took and
 * counts one; a counter only counts. Spans nest, e.g. `tai.scoreTiles` lies within `tai.decide`, so their times are
 * not to be added up.
 *
 * They are off unless turned on: `setTacticalProbes(() => performance.now())` turns them on with a clock, and
 * `setTacticalProbes(null)` turns them off. The benchmark script turns them on with `npm run perf:tactical --
 * --profile`, and the Combat simulator V2 with the parameter `profile` of its address, e.g.
 * `?combat-simulator-v2&profile`. While off, each probe is one test of `probing.on`, so it costs no measurable time,
 * and no probe ever changes a result: it only reads the clock and adds to its own totals.
 *
 * At each place probed, a span reads `const start = probing.on ? probeStart() : 0;` and later
 * `if (probing.on) probeEnd('name', start);`, and a counter `if (probing.on) probeCount('name', n);`.
 */

/** What one probe added up since the probes were last taken: how many, and their time in milliseconds. */
export interface ProbeTotal {
  readonly count: number;
  readonly time: number;
}

/** Whether the probes are on; each probe tests it before it does anything. */
export const probing: { on: boolean } = { on: false };

let clock: () => number = () => 0;

const totals = new Map<string, { count: number; time: number }>();

function totalOf(name: string): { count: number; time: number } {
  let total = totals.get(name);
  if (total === undefined) {
    total = { count: 0, time: 0 };
    totals.set(name, total);
  }
  return total;
}

/** Turns the probes on with a clock in milliseconds, or off with null. Either way they start from nothing. */
export function setTacticalProbes(given: (() => number) | null): void {
  probing.on = given !== null;
  clock = given ?? (() => 0);
  totals.clear();
}

/** The time a span starts at; called only while the probes are on. */
export const probeStart = (): number => clock();

/** Ends a span that started at `start`, adding its time and `count` to the probe `name`. */
export function probeEnd(name: string, start: number, count = 1): void {
  const total = totalOf(name);
  total.count += count;
  total.time += clock() - start;
}

/** Adds `count` to the counter `name`. */
export function probeCount(name: string, count = 1): void {
  totalOf(name).count += count;
}

/** What each probe added up since the probes were last taken or turned on, by name; the probes then start anew. */
export function takeTacticalProbes(): Readonly<Record<string, ProbeTotal>> {
  const taken: Record<string, ProbeTotal> = {};
  for (const [name, total] of totals) {
    taken[name] = { count: total.count, time: total.time };
  }
  totals.clear();
  return taken;
}
