/**
 * PERF, Profiling a Tactical combat: the probes, named spans and counters around each part of a Tick, so that a slow
 * Tick reads at once as many decisions, many Candidate Tiles, or many lines walked. A span adds the time it took and
 * counts one; a counter only counts. Spans nest, e.g. `tai.scoreTiles` lies within `tai.decide`, and each knows the
 * span it lies in, so that what a span took by itself, its self time, is its time less that of the spans within it.
 * The self times of all spans add up to the time of the outermost ones, while their whole times do not.
 *
 * They are off unless turned on: `setTacticalProbes(() => performance.now())` turns them on with a clock, and
 * `setTacticalProbes(null)` turns them off. The benchmark script turns them on with `npm run perf:tactical --
 * --profile`, and the Combat simulator V2 with the parameter `profile` of its address, e.g.
 * `?combat-simulator-v2&profile`. While off, each probe is one test of `probing.on`, so it costs no measurable time,
 * and no probe ever changes a result: it only reads the clock and adds to its own totals.
 *
 * At each place probed, a span reads `const start = probing.on ? probeStart('name') : 0;` and later
 * `if (probing.on) probeEnd('name', start);`, and a counter `if (probing.on) probeCount('name', n);`. Nothing returns
 * between the two: a span that never ends counts for nothing once the span around it ends.
 */

/**
 * What one probe added up since the probes were last taken: how many, their time in milliseconds, and the part of that
 * time that lies in no span within them. A counter has neither time.
 */
export interface ProbeTotal {
  readonly count: number;
  readonly time: number;
  readonly self: number;
}

/** A span with the spans and the counters that lay directly within it, each added up over all its occurrences. */
export interface ProbeSpan {
  readonly name: string;
  readonly count: number;
  readonly time: number;
  readonly counters: Readonly<Record<string, number>>;
  readonly within: readonly ProbeSpan[];
}

/** One occurrence of a span: when it started, by the clock of the probes, and how long it took, in milliseconds. */
export interface ProbeOccurrence {
  readonly name: string;
  readonly start: number;
  readonly time: number;
}

/** Whether the probes are on; each probe tests it before it does anything. */
export const probing: { on: boolean } = { on: false };

interface Span {
  readonly name: string;
  readonly around: Span | null;
  count: number;
  time: number;
  readonly counters: Map<string, number>;
  readonly within: Map<string, Span>;
}

const spanIn = (around: Span | null, name: string): Span => ({
  name,
  around,
  count: 0,
  time: 0,
  counters: new Map(),
  within: new Map(),
});

let clock: () => number = () => 0;

/** What holds the outermost spans, and the span under way, which is the former where none is. */
let outermost = spanIn(null, '');
let underWay = outermost;

/** Each occurrence of a span since they were last taken; null where they are not kept. */
let occurrences: ProbeOccurrence[] | null = null;

function startAnew(): void {
  outermost = spanIn(null, '');
  underWay = outermost;
}

/**
 * Turns the probes on with a clock in milliseconds, or off with null. Either way they start from nothing. With
 * `keepsOccurrences` they also keep each occurrence of a span until `takeTacticalOccurrences`, for a timeline.
 */
export function setTacticalProbes(given: (() => number) | null, keepsOccurrences = false): void {
  probing.on = given !== null;
  clock = given ?? (() => 0);
  occurrences = given !== null && keepsOccurrences ? [] : null;
  startAnew();
}

/** Starts the span `name` within the one under way, and returns its time; called only while the probes are on. */
export function probeStart(name: string): number {
  let span = underWay.within.get(name);
  if (span === undefined) {
    span = spanIn(underWay, name);
    underWay.within.set(name, span);
  }
  underWay = span;
  return clock();
}

/** Ends the span `name` that started at `start`, adding its time and `count`. */
export function probeEnd(name: string, start: number, count = 1): void {
  const time = clock() - start;
  let span: Span | null = underWay;
  while (span !== null && span.name !== name) {
    span = span.around;
  }
  if (span === null) {
    // The probes were taken or turned on while it was under way.
    return;
  }
  span.count += count;
  span.time += time;
  underWay = span.around ?? outermost;
  occurrences?.push({ name, start, time });
}

/** Adds `count` to the counter `name` of the span under way. */
export function probeCount(name: string, count = 1): void {
  const { counters } = underWay;
  counters.set(name, (counters.get(name) ?? 0) + count);
}

const taken = (span: Span): ProbeSpan => ({
  name: span.name,
  count: span.count,
  time: span.time,
  counters: Object.fromEntries(span.counters),
  within: [...span.within.values()].map(taken),
});

/**
 * The outermost spans with everything within them since the probes were last taken or turned on, in a span with no name
 * and no time that holds them; the probes then start anew.
 */
export function takeTacticalSpans(): ProbeSpan {
  const spans = taken(outermost);
  startAnew();
  return spans;
}

/** Each occurrence of a span since they were last taken, in the order they ended; none where they are not kept. */
export function takeTacticalOccurrences(): readonly ProbeOccurrence[] {
  const kept = occurrences ?? [];
  if (occurrences !== null) {
    occurrences = [];
  }
  return kept;
}

/** The part of the time of a span that lies in no span within it. */
export const selfTimeOf = (span: ProbeSpan): number =>
  span.time - span.within.reduce((sum, within) => sum + within.time, 0);

/** What each probe within `spans` added up, by name, wherever it lay. */
export function probeTotalsOf(spans: ProbeSpan): Readonly<Record<string, ProbeTotal>> {
  const totals: Record<string, { count: number; time: number; self: number }> = {};
  const add = (name: string, count: number, time: number, self: number): void => {
    const total = (totals[name] ??= { count: 0, time: 0, self: 0 });
    total.count += count;
    total.time += time;
    total.self += self;
  };
  const visit = (span: ProbeSpan): void => {
    for (const [name, count] of Object.entries(span.counters)) {
      add(name, count, 0, 0);
    }
    for (const within of span.within) {
      add(within.name, within.count, within.time, selfTimeOf(within));
      visit(within);
    }
  };
  visit(spans);
  return totals;
}

/** What each probe added up since the probes were last taken or turned on, by name; the probes then start anew. */
export const takeTacticalProbes = (): Readonly<Record<string, ProbeTotal>> =>
  probeTotalsOf(takeTacticalSpans());
