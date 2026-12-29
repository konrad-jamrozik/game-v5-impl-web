/** Tests of what the benchmark scripts work out of their measurements; see PERF, Benchmark records. */
import { describe, expect, it } from 'vite-plus/test';
import { functionTimesOf } from '../../scripts/cpu-profile.ts';
import { spreadOf } from '../../scripts/perf-records.ts';
import { sumOfSpans } from '../../scripts/perf-tactical-pass.ts';
import { threadTimesOf } from '../../scripts/thread-times.ts';
import {
  selfTimeOf,
  setTacticalProbes,
  takeTacticalOccurrences,
  takeTacticalSpans,
} from '../../src/engine/index.ts';
import {
  probeCount,
  probeEnd,
  probeStart,
  probeTotalsOf,
} from '../../src/engine/mechanics/tactical-combat/probes.ts';

describe('PERF: the probes', () => {
  it('keep each span within the one it lies in, with the time that lies in none of its own', () => {
    let now = 0;
    setTacticalProbes(() => now, true);
    const spend = (name: string, time: number, within?: () => void): void => {
      const start = probeStart(name);
      now += time;
      within?.();
      probeEnd(name, start);
    };
    spend('tick', 1, () => {
      spend('decide', 2, () => {
        probeCount('tiles', 40);
        spend('sight', 5);
      });
      spend('sight', 3);
    });
    const occurrences = takeTacticalOccurrences();
    const spans = takeTacticalSpans();
    setTacticalProbes(null);

    const [tick] = spans.within;
    expect(tick).toMatchObject({ name: 'tick', count: 1, time: 11 });
    expect(tick === undefined ? null : selfTimeOf(tick)).toBe(1);
    expect(tick?.within.map(({ name, time }) => [name, time])).toEqual([
      ['decide', 7],
      ['sight', 3],
    ]);
    expect(probeTotalsOf(spans)).toEqual({
      tick: { count: 1, time: 11, self: 1 },
      decide: { count: 1, time: 7, self: 2 },
      sight: { count: 2, time: 8, self: 8 },
      tiles: { count: 40, time: 0, self: 0 },
    });
    expect(occurrences.map(({ name, start, time }) => [name, start, time])).toEqual([
      ['sight', 3, 5],
      ['decide', 1, 7],
      ['sight', 8, 3],
      ['tick', 0, 11],
    ]);
    expect(sumOfSpans([spans, spans]).within[0]).toMatchObject({ count: 2, time: 22 });
  });
});

describe('PERF: what a Benchmark record says', () => {
  it('gives the spread of some times', () => {
    expect(spreadOf([4, 1, 3, 2])).toEqual({ count: 4, mean: 2.5, median: 3, p90: 4, p99: 4, slowest: 4 });
  });

  it('counts a function that calls itself once, and leaves waiting out', () => {
    const node = (id: number, functionName: string, children: number[]) => ({
      id,
      callFrame: { functionName, url: 'a.ts', lineNumber: id },
      children,
    });
    const search = { functionName: 'search', url: 'a.ts', lineNumber: 7 };
    const times = functionTimesOf({
      nodes: [
        node(1, '(root)', [2, 5]),
        { id: 2, callFrame: search, children: [3] },
        { id: 3, callFrame: search, children: [4] },
        node(4, 'step', []),
        node(5, '(idle)', []),
      ],
      startTime: 0,
      samples: [3, 4, 5],
      timeDeltas: [2000, 1000, 9000],
    });
    expect(times.map(({ name, line, self, total }) => [name, line, self, total])).toEqual([
      ['search', 8, 2, 3],
      ['step', 5, 1, 1],
    ]);
  });

  it('tells how busy each thread of a trace was, and with what', () => {
    const of = (tid: number, name: string, ts: number, dur: number) => ({
      ph: 'X',
      pid: 1,
      tid,
      name,
      ts,
      dur,
    });
    const threads = threadTimesOf([
      { ph: 'M', pid: 1, tid: 2, ts: 0, name: 'thread_name', args: { name: 'Worker' } },
      of(1, 'Task', 0, 10_000),
      of(2, 'Task', 1000, 6000),
      of(2, 'Rules', 2000, 4000),
      of(2, 'Task', 8000, 1000),
    ]);
    expect(threads[1]).toMatchObject({
      thread: 'Worker',
      busy: 7,
      share: 0.7,
      work: [
        { name: 'Rules', count: 1, self: 4 },
        { name: 'Task', count: 2, self: 3 },
      ],
    });
  });
});
