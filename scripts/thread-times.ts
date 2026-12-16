/**
 * PERF, Benchmark records: how busy each thread of the browser was in a Chrome trace, and with what, so that a trace of
 * the Combat simulator V2 tells the thread that draws the page, the Worker of the rules, and the graphics card apart.
 */

/** An event of a Chrome trace; its times are in microseconds. */
export interface TraceEvent {
  readonly name: string;
  readonly ph: string;
  readonly pid: number;
  readonly tid: number;
  readonly ts: number;
  readonly dur?: number;
  readonly args?: { readonly name?: string };
}

/** What a thread did in a trace, in milliseconds. */
export interface ThreadTime {
  readonly process: string;
  readonly thread: string;
  readonly busy: number;
  /** The part of the time of the trace that the thread was busy. */
  readonly share: number;
  /** The kinds of its work by self time, i.e. without the work within each, the most first. */
  readonly work: readonly { readonly name: string; readonly count: number; readonly self: number }[];
}

/** How many kinds of work of a thread are kept. */
const WORK_KEPT = 12;

/** The threads of a trace that did anything, the busiest first. */
export function threadTimesOf(events: readonly TraceEvent[]): ThreadTime[] {
  const processes = new Map<number, string>();
  const names = new Map<string, string>();
  const byThread = new Map<string, TraceEvent[]>();
  let from = Infinity;
  let to = -Infinity;
  for (const event of events) {
    const key = `${event.pid} ${event.tid}`;
    if (event.ph === 'M' && event.name === 'process_name') {
      processes.set(event.pid, event.args?.name ?? '');
    } else if (event.ph === 'M' && event.name === 'thread_name') {
      names.set(key, event.args?.name ?? '');
    } else if (event.ph === 'X' && event.dur !== undefined) {
      let own = byThread.get(key);
      if (own === undefined) {
        own = [];
        byThread.set(key, own);
      }
      own.push(event);
      from = Math.min(from, event.ts);
      to = Math.max(to, event.ts + event.dur);
    }
  }
  const threads = [...byThread].map(([key, own]): ThreadTime => {
    // An event comes after the ones it lies in, so that those under way are always the ones around it.
    own.sort((a, b) => a.ts - b.ts || (b.dur ?? 0) - (a.dur ?? 0));
    const work = new Map<string, { name: string; count: number; self: number }>();
    const underWay: { readonly end: number; readonly kind: { self: number } }[] = [];
    let busy = 0;
    for (const { name, ts, dur = 0 } of own) {
      while (underWay.length > 0 && (underWay.at(-1)?.end ?? 0) <= ts) {
        underWay.pop();
      }
      let kind = work.get(name);
      if (kind === undefined) {
        kind = { name, count: 0, self: 0 };
        work.set(name, kind);
      }
      const around = underWay.at(-1);
      // What reaches past the end of the event around it counts only up to that end.
      const time = (around === undefined ? dur : Math.min(dur, around.end - ts)) / 1000;
      kind.count += 1;
      kind.self += time;
      if (around === undefined) {
        busy += time;
      } else {
        around.kind.self -= time;
      }
      underWay.push({ end: ts + time * 1000, kind });
    }
    return {
      process: processes.get(own[0]?.pid ?? 0) ?? '',
      thread: names.get(key) ?? key,
      busy,
      share: (busy * 1000) / Math.max(1, to - from),
      work: [...work.values()].sort((a, b) => b.self - a.self).slice(0, WORK_KEPT),
    };
  });
  return threads.sort((a, b) => b.busy - a.busy);
}
