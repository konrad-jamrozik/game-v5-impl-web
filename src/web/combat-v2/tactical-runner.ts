/**
 * CSIM2, Fight: the Ticks of a running Tactical combat are worked out in a Web Worker, apart from the drawing, so that
 * the Combat simulator V2 draws, turns its camera, and answers its buttons in the next frame whatever the size of the
 * fight. The Worker runs the same operations of the engine as the Session, over the same GDRs, so it takes a state on
 * to the same state. The screen asks it for one thing at a time and shows each answer once it comes; where the Worker
 * cannot keep pace with the Speed, the fight runs slower.
 *
 * A state crosses to the Worker and back as a copy. The Worker keeps the states it handed out last, so a state the
 * screen got from it goes back by its number alone. A state comes back as its changes from the state it was worked out
 * from, which the screen holds, so that what a fight keeps, e.g. its Combat map and its Tactical log so far, does not
 * cross at every frame. A state that comes back from the Worker is handed to the Session once, by advancing it by no
 * Tick, so that every other operation of the screen then takes it with no copy and no check.
 */
import {
  TICK,
  deepFreeze,
  type CombatantExposure,
  type ProbeTotal,
  type Result,
  type SightTile,
  type SightTilesOf,
  type TacticalCombatState,
  type TacticalInputRecord,
  type TacticalTools,
} from '../../engine/index.ts';
import { fireVolleys, type FireOrder, type FiredVolley } from '../shooting/fire.ts';
import { inEngine } from './frame-profile.ts';

/** How many of the states it handed out last the Worker keeps. */
export const STATES_KEPT = 16;

/** A state as a request names it: by the number the Worker gave it, or in full. */
export type StateRef =
  | { readonly kind: 'kept'; readonly number: number }
  | { readonly kind: 'given'; readonly state: TacticalCombatState };

/** What the screen asks of the Worker. */
export type TacticalRequest =
  | { readonly id: number; readonly kind: 'advance'; readonly from: StateRef; readonly ticks: number }
  | {
      readonly id: number;
      readonly kind: 'playOn';
      readonly from: StateRef;
      readonly inputs: readonly TacticalInputRecord[];
      readonly target: number;
    }
  | { readonly id: number; readonly kind: 'exposures'; readonly from: StateRef }
  | { readonly id: number; readonly kind: 'sightTiles'; readonly from: StateRef; readonly who: SightTilesOf }
  | { readonly id: number; readonly kind: 'profile'; readonly on: boolean }
  /** SSIM, Fire mode: the Volleys of one press, fired apart from the drawing; see `shooting/fire.ts`. */
  | { readonly id: number; readonly kind: 'fire'; readonly order: FireOrder };

/**
 * A state as it crosses back from the Worker: the order of its fields, those of its fields that are not those of the
 * state it was worked out from, and the entries it added to each of that state's lists that only grow, its Tactical log
 * and its Decision trace, where its list goes on from that state's.
 */
export interface StateChanges {
  readonly keys: readonly string[];
  readonly changed: Readonly<Record<string, unknown>>;
  readonly added: Readonly<Record<string, readonly unknown[]>>;
}

/** The fields of a state that are lists which only grow as the fight goes on. */
const GROWING: ReadonlySet<string> = new Set(['log', 'trace']);

/** The changes of the state `to` from the state `from` it was worked out from; `withChanges` makes `to` of them again. */
export function changesOf(from: TacticalCombatState, to: TacticalCombatState): StateChanges {
  const was = from as unknown as Readonly<Record<string, unknown>>;
  const now = to as unknown as Readonly<Record<string, unknown>>;
  const changed: Record<string, unknown> = {};
  const added: Record<string, readonly unknown[]> = {};
  for (const key of Object.keys(now)) {
    const value = now[key];
    const before = was[key];
    if (value === before) {
      continue;
    }
    if (GROWING.has(key) && Array.isArray(value) && Array.isArray(before) && goesOn(before, value)) {
      added[key] = value.slice(before.length);
      continue;
    }
    changed[key] = value;
  }
  return { keys: Object.keys(now), changed, added };
}

/** Whether the list `now` starts with the items of the list `was`, each the same. */
function goesOn(was: readonly unknown[], now: readonly unknown[]): boolean {
  return now.length >= was.length && was.every((item, place) => now[place] === item);
}

/** The state that `changes` make of the state `from`. */
export function withChanges(from: TacticalCombatState, changes: StateChanges): TacticalCombatState {
  const was = from as unknown as Readonly<Record<string, unknown>>;
  const state: Record<string, unknown> = {};
  for (const key of changes.keys) {
    const before = was[key];
    const added = changes.added[key];
    state[key] = Object.hasOwn(changes.changed, key)
      ? changes.changed[key]
      : added !== undefined && Array.isArray(before)
        ? [...(before as readonly unknown[]), ...added]
        : before;
  }
  return state as unknown as TacticalCombatState;
}

/**
 * What the Worker answers: a state with the number it gave it, as its changes from the state the request named, or
 * the Exposures or the Line of sight of a state, with how long it took and the probes of that time.
 */
export type TacticalAnswer =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'state';
      readonly number: number;
      readonly changes: StateChanges;
      readonly milliseconds: number;
      readonly probes: Readonly<Record<string, ProbeTotal>> | null;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'exposures';
      readonly exposures: readonly CombatantExposure[];
      readonly milliseconds: number;
      readonly probes: Readonly<Record<string, ProbeTotal>> | null;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'sightTiles';
      readonly tiles: readonly SightTile[];
      readonly milliseconds: number;
      readonly probes: Readonly<Record<string, ProbeTotal>> | null;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'fired';
      readonly volleys: readonly FiredVolley[];
    }
  | { readonly id: number; readonly ok: false; readonly message: string };

/** The Exposures of a state as the Worker worked them out, with the time it took and its probes. */
export interface ExposuresRead {
  readonly exposures: readonly CombatantExposure[];
  readonly milliseconds: number;
  readonly probes: Readonly<Record<string, ProbeTotal>> | null;
}

/** What `getSightTiles` gives for a state as the Worker worked it out, with the time it took and its probes. */
export interface SightTilesRead {
  readonly tiles: readonly SightTile[];
  readonly milliseconds: number;
  readonly probes: Readonly<Record<string, ProbeTotal>> | null;
}

/** A state the Worker took a fight to, as the screen holds it, with the time the Worker took and its probes. */
export interface Worked {
  readonly state: TacticalCombatState;
  readonly milliseconds: number;
  readonly probes: Readonly<Record<string, ProbeTotal>> | null;
}

/** The operations of `session.combatSimulator` by which a state is played on. */
export interface PlayTools {
  advanceTacticalCombat(
    state: TacticalCombatState,
    ticks: number,
  ): { readonly ok: true; readonly value: TacticalCombatState } | { readonly ok: false };
  applyTacticalInput(
    state: TacticalCombatState,
    input: TacticalInputRecord['input'],
  ): { readonly ok: true; readonly value: TacticalCombatState } | { readonly ok: false };
}

/**
 * CSIM2, End and replay: a state taken on to a time `target`, by the Ticks between and the Tactical inputs `inputs`
 * made in them, each at its time: those after the ones it holds, of the Tactical combat whose inputs they are. Null
 * when the rules refuse it, which no state of that Tactical combat makes them do.
 */
export function playedOn(
  tools: PlayTools,
  inputs: readonly TacticalInputRecord[],
  from: TacticalCombatState,
  target: number,
): TacticalCombatState | null {
  let state = from;
  for (;;) {
    // The Tactical inputs the state has not had yet are those after the ones it holds.
    const record = inputs[state.inputs.length];
    const due = record !== undefined && record.time <= target;
    const until = due ? record.time : target;
    if (until > state.time && state.stage === 'fight') {
      const advanced = tools.advanceTacticalCombat(state, (until - state.time) / TICK);
      if (!advanced.ok) {
        return null;
      }
      state = advanced.value;
    }
    if (!due || state.stage !== 'fight') {
      return state;
    }
    const applied = tools.applyTacticalInput(state, record.input);
    if (!applied.ok) {
      return null;
    }
    state = applied.value;
  }
}

/**
 * The Worker the screen works a Tactical combat out in, or, where the browser offers none, the operations of the
 * Session in its place, answered in the same way.
 */
export class TacticalRunner {
  private readonly worker: Worker | null;
  private next = 1;
  private readonly waiting = new Map<number, (answer: TacticalAnswer) => void>();
  /** The states the Worker handed out, by the number it gave each, and the greatest number it gave. */
  private readonly numbers = new WeakMap<TacticalCombatState, number>();
  private newest = 0;
  private readonly session: TacticalTools;

  constructor(session: TacticalTools) {
    this.session = session;
    this.worker =
      typeof Worker === 'undefined'
        ? null
        : new Worker(new URL('./tactical-worker.ts', import.meta.url), { type: 'module' });
    this.worker?.addEventListener('message', (event: MessageEvent<TacticalAnswer>) => {
      const answer = event.data;
      const resolve = this.waiting.get(answer.id);
      this.waiting.delete(answer.id);
      resolve?.(answer);
    });
  }

  /** Turns the probes of the Worker on or off. */
  profile(on: boolean): void {
    this.worker?.postMessage({ id: this.next++, kind: 'profile', on } satisfies TacticalRequest);
  }

  /** The Tactical combat `from` taken on by `ticks` Ticks. */
  advance(from: TacticalCombatState, ticks: number): Promise<Result<Worked>> {
    if (this.worker === null) {
      return Promise.resolve(this.local(() => this.session.advanceTacticalCombat(from, ticks)));
    }
    return this.ask(from, { id: this.next++, kind: 'advance', from: this.refOf(from), ticks });
  }

  /** The Tactical combat `from` taken on to the time `target` with the Tactical inputs `inputs`; see `playedOn`. */
  playOn(
    from: TacticalCombatState,
    inputs: readonly TacticalInputRecord[],
    target: number,
  ): Promise<Result<Worked>> {
    if (this.worker === null) {
      return Promise.resolve(
        this.local(() => {
          const state = playedOn(this.session, inputs, from, target);
          return state === null
            ? {
                ok: false,
                error: { code: 'rejected', message: 'The replay cannot be played on.', reason: null },
              }
            : { ok: true, value: state, autosaveFailures: [] };
        }),
      );
    }
    return this.ask(from, { id: this.next++, kind: 'playOn', from: this.refOf(from), inputs, target });
  }

  /** The Exposures of the Combatants of `state`, as `session.combatSimulator.getExposures` gives them. */
  exposures(state: TacticalCombatState): Promise<Result<ExposuresRead>> {
    if (this.worker === null) {
      const started = performance.now();
      const result = this.session.getExposures(state);
      return Promise.resolve(
        result.ok
          ? {
              ok: true,
              value: { exposures: result.value, milliseconds: performance.now() - started, probes: null },
              autosaveFailures: [],
            }
          : result,
      );
    }
    const worker = this.worker;
    const request: TacticalRequest = { id: this.next++, kind: 'exposures', from: this.refOf(state) };
    return new Promise((resolve) => {
      this.waiting.set(request.id, (answer) => {
        if (!answer.ok || answer.kind !== 'exposures') {
          const message = answer.ok ? 'The Worker gave no Exposures.' : answer.message;
          resolve({ ok: false, error: { code: 'rejected', message, reason: null } });
          return;
        }
        resolve({
          ok: true,
          value: { exposures: answer.exposures, milliseconds: answer.milliseconds, probes: answer.probes },
          autosaveFailures: [],
        });
      });
      worker.postMessage(request);
    });
  }

  /**
   * CSIM2, Sight: what `session.combatSimulator.getSightTiles` gives for `state` and `who`, worked out apart from the
   * drawing, so that the Line of sight of a side of a hundred Combatants holds up no frame.
   */
  sightTiles(state: TacticalCombatState, who: SightTilesOf): Promise<Result<SightTilesRead>> {
    if (this.worker === null) {
      const started = performance.now();
      const result = this.session.getSightTiles(state, who);
      return Promise.resolve(
        result.ok
          ? {
              ok: true,
              value: { tiles: result.value, milliseconds: performance.now() - started, probes: null },
              autosaveFailures: [],
            }
          : result,
      );
    }
    const worker = this.worker;
    const request: TacticalRequest = { id: this.next++, kind: 'sightTiles', from: this.refOf(state), who };
    return new Promise((resolve) => {
      this.waiting.set(request.id, (answer) => {
        if (!answer.ok || answer.kind !== 'sightTiles') {
          const message = answer.ok ? 'The Worker gave no Line of sight.' : answer.message;
          resolve({ ok: false, error: { code: 'rejected', message, reason: null } });
          return;
        }
        resolve({
          ok: true,
          value: { tiles: answer.tiles, milliseconds: answer.milliseconds, probes: answer.probes },
          autosaveFailures: [],
        });
      });
      worker.postMessage(request);
    });
  }

  /**
   * SSIM, Fire mode: the Volleys of one press, fired in the Worker, so that the screen answers its controls while a
   * hundred Volleys are fired; or the engine's message where it refuses a Tactical input.
   */
  fire(order: FireOrder): Promise<Result<readonly FiredVolley[]>> {
    const failed = (message: string): Result<readonly FiredVolley[]> => ({
      ok: false,
      error: { code: 'rejected', message, reason: null },
    });
    if (this.worker === null) {
      const fired = fireVolleys(this.session, order);
      return Promise.resolve(
        fired.ok ? { ok: true, value: fired.volleys, autosaveFailures: [] } : failed(fired.message),
      );
    }
    const worker = this.worker;
    const request: TacticalRequest = { id: this.next++, kind: 'fire', order };
    return new Promise((resolve) => {
      this.waiting.set(request.id, (answer) => {
        if (!answer.ok || answer.kind !== 'fired') {
          resolve(failed(answer.ok ? 'The Worker fired no Volley.' : answer.message));
          return;
        }
        resolve({ ok: true, value: answer.volleys, autosaveFailures: [] });
      });
      worker.postMessage(request);
    });
  }

  /** Ends the Worker; every answer still awaited is dropped. */
  close(): void {
    this.worker?.terminate();
    this.waiting.clear();
  }

  private refOf(state: TacticalCombatState): StateRef {
    const number = this.numbers.get(state);
    return number !== undefined && number > this.newest - STATES_KEPT
      ? { kind: 'kept', number }
      : { kind: 'given', state };
  }

  private local(run: () => Result<TacticalCombatState>): Result<Worked> {
    const started = performance.now();
    const result = run();
    return result.ok
      ? {
          ok: true,
          value: { state: result.value, milliseconds: performance.now() - started, probes: null },
          autosaveFailures: [],
        }
      : result;
  }

  /** Asks the Worker for a state worked out from the state `from`, which `request` names. */
  private ask(from: TacticalCombatState, request: TacticalRequest): Promise<Result<Worked>> {
    const worker = this.worker as Worker;
    return new Promise((resolve) => {
      this.waiting.set(request.id, (answer) => {
        if (!answer.ok || answer.kind !== 'state') {
          const message = answer.ok ? 'The Worker gave no state.' : answer.message;
          resolve({ ok: false, error: { code: 'rejected', message, reason: null } });
          return;
        }
        // The state is handed to the Session once, so that every other operation takes it with no copy and no check.
        // No one but the screen holds what crossed, and what it shares with `from` is frozen already, so it is frozen
        // first, and the Session checks it without copying it again.
        const adopted = inEngine(() =>
          this.session.advanceTacticalCombat(deepFreeze(withChanges(from, answer.changes)), 0),
        );
        if (!adopted.ok) {
          resolve(adopted);
          return;
        }
        this.numbers.set(adopted.value, answer.number);
        this.newest = Math.max(this.newest, answer.number);
        resolve({
          ok: true,
          value: { state: adopted.value, milliseconds: answer.milliseconds, probes: answer.probes },
          autosaveFailures: [],
        });
      });
      worker.postMessage(request);
    });
  }
}
