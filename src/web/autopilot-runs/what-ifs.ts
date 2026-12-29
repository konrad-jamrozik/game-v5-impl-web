/**
 * ASIM, What-if: the What-ifs of the Autopilot simulator while it is open: it has the Combat pool fight their Combats, and
 * holds what they came to, also over a reload of the page, until the simulator is closed. One that the Game designer
 * keeps goes to the runs that are kept; see `kept-runs.ts`.
 */
import { useSyncExternalStore } from 'react';
import { GAME_BUILD } from '../../engine/index.ts';
import { CombatStopped, type CombatAsked } from './combat-pool.ts';
import type { CombatStanding } from './combat-worker.ts';
import { heldSeen, holdSeen, letGoOfSeen } from './combats-seen.ts';
import { keepWhatIf } from './kept-runs.ts';
import { combatPool } from './launching.ts';
import { COMBAT_KINDS, endOfResult, type CombatKind } from '../../simulators/runs/run.ts';
import {
  combatCalled,
  outcomesOf,
  setupSeedOf,
  whatIfId,
  type AskedCombat,
  type WhatIf,
  type WhatIfCombat,
  type WhatIfSetup,
} from '../../simulators/runs/what-if.ts';

/** How often the screen hears what is new, in milliseconds. */
const SHOWN_EVERY = 200;

/** A What-if on the screen. */
export interface ShownWhatIf extends WhatIf {
  /** Whether its Combats are still fought. */
  readonly goesOn: boolean;
  /** How each Combat under way stands, by what it is called; null while no Web Worker has begun it. */
  readonly underWay: ReadonlyMap<string, CombatStanding | null>;
  /** Why some of its Combats could not be fought. */
  readonly failures: readonly string[];
  /** How long it took to fight them all, in milliseconds; null while they are fought, and for a kept one. */
  readonly elapsed: number | null;
  /** Whether it is kept on the computer. */
  readonly kept: boolean;
}

const SESSION_KEY = 'game-v5-impl-web.whatIfs';

/** Those that were held before the page was loaded again. */
function heldBefore(): readonly ShownWhatIf[] {
  try {
    const held = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? '[]') as readonly WhatIf[];
    return held.map(({ head, body }) => ({
      head,
      body,
      goesOn: false,
      underWay: new Map(),
      failures: [],
      elapsed: null,
      kept: false,
    }));
  } catch {
    return [];
  }
}

/** Holds those that are over and not kept; a browser that has no room for them loses them only by a reload. */
function hold(): void {
  const own = list.filter(({ goesOn, kept }) => !goesOn && !kept).map(({ head, body }) => ({ head, body }));
  try {
    if (own.length === 0) {
      sessionStorage.removeItem(SESSION_KEY);
    } else {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(own));
    }
  } catch {
    // Nothing else depends on it.
  }
}

/** The newest first. */
let list: readonly ShownWhatIf[] = heldBefore();
let shown = list;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function show(atOnce: boolean): void {
  const tell = () => {
    clearTimeout(timer);
    timer = undefined;
    shown = list;
    for (const listener of listeners) {
      listener();
    }
  };
  if (atOnce) {
    tell();
  } else {
    timer ??= setTimeout(tell, SHOWN_EVERY);
  }
}

/** What stops the Combats of each What-if that goes on. */
const asked = new Map<string, CombatAsked[]>();

function change(id: string, to: (whatIf: ShownWhatIf) => ShownWhatIf, atOnce = false): void {
  list = list.map((each) => (each.head.id === id ? to(each) : each));
  show(atOnce);
}

const inOrder = (combats: readonly WhatIfCombat[]): readonly WhatIfCombat[] =>
  [...combats].sort((a, b) => COMBAT_KINDS.indexOf(a.kind) - COMBAT_KINDS.indexOf(b.kind) || a.n - b.n);

const withCombats = (whatIf: ShownWhatIf, combats: readonly WhatIfCombat[]): ShownWhatIf => ({
  ...whatIf,
  head: { ...whatIf.head, outcomes: outcomesOf(combats) },
  body: { combats: inOrder(combats) },
});

/** Has one Combat of a What-if fought. */
async function fightOne(id: string, setup: WhatIfSetup, kind: CombatKind, n: number): Promise<void> {
  const called = combatCalled({ kind, n });
  const over = (to: (whatIf: ShownWhatIf) => ShownWhatIf) => {
    change(id, (whatIf) => {
      const underWay = new Map(whatIf.underWay);
      underWay.delete(called);
      return to({ ...whatIf, underWay });
    });
  };
  const setupSeed = setupSeedOf(setup, { n });
  if (setupSeed === null) {
    over((whatIf) => ({ ...whatIf, failures: ['Its Tactical setup seed is damaged.'] }));
    return;
  }
  const fight = combatPool().fight({ setupSeed, kind }, (standing) => {
    change(id, (whatIf) => ({ ...whatIf, underWay: new Map([...whatIf.underWay, [called, standing]]) }));
  });
  asked.get(id)?.push(fight);
  try {
    const { result, ms, seen } = await fight.fought;
    if (list.some(({ head }) => head.id === id)) {
      holdSeen(id, called, seen);
    }
    over((whatIf) =>
      withCombats(whatIf, [...whatIf.body.combats, { kind, n, end: endOfResult(result), ms }]),
    );
  } catch (error) {
    over((whatIf) =>
      error instanceof CombatStopped
        ? whatIf
        : { ...whatIf, failures: [...new Set([...whatIf.failures, String(error)])] },
    );
  }
}

/** Fights a Combat again as often as `setup` says, and returns the identifier of the What-if. */
export function beginWhatIf(of: AskedCombat, setup: WhatIfSetup): string {
  const now = new Date();
  const id = whatIfId(now, Math.random());
  // Those of a kind whose fights take milliseconds go first.
  const fights = (['quick', 'tactical'] as const).flatMap((kind) =>
    Array.from({ length: setup.counts[kind] }, (_, place) => ({ kind, n: place + 1 })),
  );
  list = [
    {
      head: {
        id,
        begun: now.toISOString(),
        gameBuild: GAME_BUILD,
        setup,
        asked: of,
        outcomes: outcomesOf([]),
      },
      body: { combats: [] },
      goesOn: true,
      underWay: new Map(fights.map((fight) => [combatCalled(fight), null])),
      failures: [],
      elapsed: null,
      kept: false,
    },
    ...list,
  ];
  asked.set(id, []);
  show(true);
  const begunAt = performance.now();
  void Promise.all(fights.map(({ kind, n }) => fightOne(id, setup, kind, n))).then(() => {
    asked.delete(id);
    change(id, (whatIf) => ({ ...whatIf, goesOn: false, elapsed: performance.now() - begunAt }), true);
    hold();
  });
  return id;
}

/** Stops the Combats that are still fought; those that were fought stay. */
export function stopWhatIf(id: string): void {
  for (const fight of asked.get(id) ?? []) {
    fight.stop();
  }
}

/** ASIM, Persist to disk: keeps a What-if on the computer; tells whether that went well. */
export async function persistWhatIf(id: string): Promise<boolean> {
  const whatIf = list.find(({ head }) => head.id === id);
  if (whatIf === undefined || whatIf.goesOn) {
    return false;
  }
  const kept = await keepWhatIf({ head: whatIf.head, body: whatIf.body }, heldSeen(id));
  if (kept) {
    change(id, (each) => ({ ...each, kept: true }), true);
    hold();
  }
  return kept;
}

/** Lets go of a What-if of this Session. */
export function forgetWhatIf(id: string): void {
  stopWhatIf(id);
  letGoOfSeen(id);
  list = list.filter(({ head }) => head.id !== id);
  show(true);
  hold();
}

/** Whether something would be lost if the Autopilot simulator was closed now. */
export const whatIfsUnkept = (): number => list.filter(({ kept }) => !kept).length;

/** Lets go of all of them as the Autopilot simulator closes. */
export function closeWhatIfs(): void {
  for (const id of asked.keys()) {
    stopWhatIf(id);
  }
  for (const { head } of list) {
    letGoOfSeen(head.id);
  }
  list = [];
  show(true);
  hold();
}

const listeningTo = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The What-ifs of this Session, the newest first. */
export const useWhatIfs = (): readonly ShownWhatIf[] => useSyncExternalStore(listeningTo, () => shown);
