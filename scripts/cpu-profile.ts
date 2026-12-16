/**
 * PERF, Function profile: what a sampled profile of JavaScript says of each function, read from the form that V8 gives
 * in Node and in Chromium alike, which the DevTools of Chrome open as a `.cpuprofile`.
 */
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

export interface ProfileNode {
  readonly id: number;
  readonly callFrame: {
    readonly functionName: string;
    readonly url: string;
    readonly lineNumber: number;
  };
  readonly children?: readonly number[];
}

export interface CpuProfile {
  readonly nodes: readonly ProfileNode[];
  readonly startTime: number;
  readonly samples: readonly number[];
  readonly timeDeltas: readonly number[];
}

/** What a function took, in milliseconds: by itself, and with everything it called. */
export interface FunctionTime {
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly self: number;
  readonly total: number;
}

/** The node that called each node, by id. */
export function callersOf(profile: CpuProfile): ReadonlyMap<number, number> {
  const callers = new Map<number, number>();
  for (const node of profile.nodes) {
    for (const child of node.children ?? []) {
      callers.set(child, node.id);
    }
  }
  return callers;
}

const checkout = pathToFileURL(`${resolve(import.meta.dirname, '..')}/`).href;

/** The profile with each file of this checkout named from its root, e.g. `src/engine/index.ts`. */
export const withinCheckout = <P extends CpuProfile>(profile: P): P => ({
  ...profile,
  nodes: profile.nodes.map((node) => ({
    ...node,
    callFrame: { ...node.callFrame, url: node.callFrame.url.replace(checkout, '') },
  })),
});

/** What each function took, the one with the most self time first, without waiting, `(idle)`, and the profiler itself. */
export function functionTimesOf(profile: CpuProfile): FunctionTime[] {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const callers = callersOf(profile);
  const self = new Map<number, number>();
  profile.samples.forEach((id, at) => {
    self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[at] ?? 0) / 1000);
  });
  const times = new Map<string, { name: string; file: string; line: number; self: number; total: number }>();
  const timesOf = (node: ProfileNode) => {
    const { functionName, url, lineNumber } = node.callFrame;
    const key = `${functionName} ${url}:${lineNumber}`;
    let found = times.get(key);
    if (found === undefined) {
      found = { name: functionName || '(anonymous)', file: url, line: lineNumber + 1, self: 0, total: 0 };
      times.set(key, found);
    }
    return found;
  };
  for (const [id, time] of self) {
    const node = nodes.get(id);
    if (
      node === undefined ||
      node.callFrame.functionName === '(idle)' ||
      node.callFrame.url.startsWith('node:inspector')
    ) {
      continue;
    }
    timesOf(node).self += time;
    // A function that calls itself counts once for each sample.
    const seen = new Set<unknown>();
    for (let at: number | undefined = id; at !== undefined; at = callers.get(at)) {
      const around = nodes.get(at);
      if (around !== undefined && around.callFrame.functionName !== '(root)') {
        const found = timesOf(around);
        if (!seen.has(found)) {
          seen.add(found);
          found.total += time;
        }
      }
    }
  }
  return [...times.values()].filter((each) => each.total > 0).sort((a, b) => b.self - a.self);
}
