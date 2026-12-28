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
 *
 * CSIM2, End and replay: the Worker keeps the state of each Tick it worked out, in a `CourseStates`, so that the
 * replay shows a time the fight went through with no Tick worked out again. TSUITE, The same fight: a fight of a Test run
 * is played whole in it, by the code of the Test run, before any of it shows, so that what is watched is what was judged.
 */
import {
  TICK,
  deepEqual,
  deepFreeze,
  deepFreezeWhole,
  recordTacticalFight,
  sameCombatMap,
  type CombatMap,
  type CombatantExposure,
  type CombatantVoxelsOfFire,
  type FightRecord,
  type ProbeTotal,
  type Result,
  type Side,
  type SightTile,
  type SightTilesOf,
  type TacticalCombatState,
  type TacticalInputRecord,
  type TacticalLogEntry,
  type TacticalTools,
  type TacticalTraceEntry,
} from '../../engine/index.ts';
import { fireVolleys, type FireOrder, type FiredVolley } from '../shooting/fire.ts';
import { inEngine } from './frame-profile.ts';
import { finished, type FinishWhat } from './phase-steps.ts';

/** How many of the states it handed out last the Worker keeps. */
export const STATES_KEPT = 16;

/** When a fight that is recorded is over, though it has not ended, and which sides hold their Tiles in it. */
export interface RecordOptions {
  readonly rounds: number;
  readonly still: readonly Side[];
}

/** A state as a request names it: by the number the Worker gave it, or in full. */
export type StateRef =
  | { readonly kind: 'kept'; readonly number: number }
  | { readonly kind: 'given'; readonly state: TacticalCombatState };

/**
 * What the screen asks of the Worker. `course` names the course of the Tactical combat a state belongs to, as the
 * screen numbers them: a new one begins at Begin, at Restart combat, and once the Tactical combat is dropped.
 */
export type TacticalRequest =
  | {
      readonly id: number;
      readonly kind: 'advance';
      readonly from: StateRef;
      readonly ticks: number;
      readonly course: number;
    }
  | {
      readonly id: number;
      readonly kind: 'playOn';
      readonly from: StateRef;
      readonly inputs: readonly TacticalInputRecord[];
      readonly target: number;
      readonly course: number;
    }
  /** End and replay: the state in which `what` is finished, in a replay no later than `latest`; see `finished`. */
  | {
      readonly id: number;
      readonly kind: 'finish';
      readonly from: StateRef;
      readonly inputs: readonly TacticalInputRecord[];
      readonly latest: number | null;
      readonly what: FinishWhat;
      readonly course: number;
    }
  /** TSUITE, The same fight: the fight played from right after Begin until it is over; see `recordTacticalFight`. */
  | {
      readonly id: number;
      readonly kind: 'record';
      readonly from: StateRef;
      readonly options: RecordOptions;
      readonly course: number;
    }
  | { readonly id: number; readonly kind: 'exposures'; readonly from: StateRef }
  | { readonly id: number; readonly kind: 'sightTiles'; readonly from: StateRef; readonly who: SightTilesOf }
  | {
      readonly id: number;
      readonly kind: 'voxelsOfFire';
      readonly from: StateRef;
      readonly combatant: string;
    }
  | { readonly id: number; readonly kind: 'profile'; readonly on: boolean }
  /** SSIM, Fire mode: the Volleys of one press, fired apart from the drawing; see `shooting/fire.ts`. */
  | { readonly id: number; readonly kind: 'fire'; readonly order: FireOrder };

/**
 * A state as it crosses back from the Worker: the order of its fields, those of its fields that are not those of the
 * state it was worked out from, and the entries it added to each of that state's lists that only grow, its Tactical log
 * and its Decision trace, where its list goes on from that state's, or how many of that state's entries it keeps, where
 * its list is the start of that state's, e.g. in a replay taken back.
 */
export interface StateChanges {
  readonly keys: readonly string[];
  readonly changed: Readonly<Record<string, unknown>>;
  readonly added: Readonly<Record<string, readonly unknown[]>>;
  readonly cut: Readonly<Record<string, number>>;
}

/** The fields of a state that are lists which only grow as the fight goes on. */
const GROWING: ReadonlySet<string> = new Set(['log', 'trace']);

/**
 * The changes of the state `to` from the state `from` it was worked out from; `withChanges` makes `to` of them again.
 * A field, or an entry of a list that only grows, counts as changed where it is not the one of `from`, or, `byContent`,
 * where it does not hold the same as that one. CSIM2, End and replay: the Worker takes the replay on from a state it
 * kept, which the engine checks and so copies whole, e.g. its Combat map and its state at Begin, though nothing in them
 * changed; by content, what holds the same does not cross again at every frame of the replay.
 */
export function changesOf(
  from: TacticalCombatState,
  to: TacticalCombatState,
  byContent = false,
): StateChanges {
  const was = from as unknown as Readonly<Record<string, unknown>>;
  const now = to as unknown as Readonly<Record<string, unknown>>;
  const same = byContent ? deepEqual : (a: unknown, b: unknown): boolean => a === b;
  const changed: Record<string, unknown> = {};
  const added: Record<string, readonly unknown[]> = {};
  const cut: Record<string, number> = {};
  for (const key of Object.keys(now)) {
    const value = now[key];
    const before = was[key];
    if (value === before) {
      continue;
    }
    if (GROWING.has(key) && Array.isArray(value) && Array.isArray(before)) {
      if (goesOn(before, value, same)) {
        if (value.length > before.length) {
          added[key] = value.slice(before.length);
        }
        continue;
      }
      if (goesOn(value, before, same)) {
        cut[key] = value.length;
        continue;
      }
    }
    if (!byContent || !deepEqual(before, value)) {
      changed[key] = value;
    }
  }
  return { keys: Object.keys(now), changed, added, cut };
}

/** Whether the list `now` starts with the items of the list `was`, each the same by `same`, by default each one. */
function goesOn(
  was: readonly unknown[],
  now: readonly unknown[],
  same = (a: unknown, b: unknown) => a === b,
): boolean {
  return was === now || (now.length >= was.length && was.every((item, place) => same(now[place], item)));
}

/**
 * The state that `changes` make of the state `from`. A Combat map that crossed is the one of `from` where it is the
 * same Combat map, e.g. where the Worker took `from` as a copy and answered with its own copy of the Combat map, so
 * that what the screen keeps for the Combat map of `from`, e.g. its layout, its ground, and the shapes of its Pieces,
 * holds for the state too, and is not made again at the next Blast.
 */
export function withChanges(from: TacticalCombatState, changes: StateChanges): TacticalCombatState {
  const was = from as unknown as Readonly<Record<string, unknown>>;
  const state: Record<string, unknown> = {};
  for (const key of changes.keys) {
    const before = was[key];
    const added = changes.added[key];
    const cut = changes.cut[key];
    state[key] = Object.hasOwn(changes.changed, key)
      ? key === 'map' && sameMap(from.map, changes.changed[key] as CombatMap)
        ? from.map
        : changes.changed[key]
      : added !== undefined && Array.isArray(before)
        ? [...(before as readonly unknown[]), ...added]
        : cut !== undefined && Array.isArray(before)
          ? before.slice(0, cut)
          : before;
  }
  return state as unknown as TacticalCombatState;
}

/** Whether two Combat maps are one, with the same identifier. */
const sameMap = (a: CombatMap, b: CombatMap): boolean => a.id === b.id && sameCombatMap(a, b);

/**
 * What the Worker answers: a state with the number it gave it, as its changes from the state the request named, and for
 * a fight that it recorded what came of it, or the Exposures or the Line of sight of a state, with how long it took and
 * the probes of that time.
 */
export type TacticalAnswer =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'state';
      readonly number: number;
      readonly changes: StateChanges;
      readonly record: FightRecord | null;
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
      readonly kind: 'voxelsOfFire';
      readonly voxels: readonly CombatantVoxelsOfFire[];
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

/** What `getVoxelsOfFire` gives for a state as the Worker worked it out, with the time it took and its probes. */
export interface VoxelsOfFireRead {
  readonly voxels: readonly CombatantVoxelsOfFire[];
  readonly milliseconds: number;
  readonly probes: Readonly<Record<string, ProbeTotal>> | null;
}

/**
 * A state the Worker took a fight to, as the screen holds it, with what came of a fight that was recorded, null for any
 * other, and with the time the Worker took and its probes.
 */
export interface Worked {
  readonly state: TacticalCombatState;
  readonly record: FightRecord | null;
  readonly milliseconds: number;
  readonly probes: Readonly<Record<string, ProbeTotal>> | null;
}

/**
 * The operations of `session.combatSimulator` by which a state is played on, and what they answer where they refuse.
 * `advanceTacticalCombat` may also hand the state after each Tick to `each`, as the operations of the Worker do.
 */
export interface PlayTools<Refused extends { readonly ok: false } = { readonly ok: false }> {
  advanceTacticalCombat(
    state: TacticalCombatState,
    ticks: number,
    each?: (state: TacticalCombatState) => void,
  ): { readonly ok: true; readonly value: TacticalCombatState } | Refused;
  applyTacticalInput(
    state: TacticalCombatState,
    input: TacticalInputRecord['input'],
  ): { readonly ok: true; readonly value: TacticalCombatState } | Refused;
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
 * CSIM2, End and replay: at most this many states of a course the recording keeps, which for a fight of 129 Combatants
 * is about 45 MB. Past it, it keeps only every other one of them, and so on, so that a replay works out at most the
 * Ticks between two that it keeps.
 */
export const RECORDED_MOST = 8_000;

/**
 * A stretch of a course that was worked out by Ticks alone from one state on: the Tactical inputs of its states, each
 * also as text, and the longest Tactical log and Decision trace of its states, of which the list of each of its states
 * is the start.
 */
interface Stretch {
  readonly inputs: readonly TacticalInputRecord[];
  readonly texts: readonly string[];
  log: readonly TacticalLogEntry[];
  trace: readonly TacticalTraceEntry[] | null;
}

/**
 * A state as the recording keeps it: its fields, of which each object and list that holds the same as that of the
 * state kept before it is that one, and its Tactical log and its Decision trace by their lengths, in its stretch.
 */
interface Recorded {
  readonly time: number;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly log: number;
  readonly trace: number | null;
  readonly stretch: Stretch;
}

/** The fields of a state that the recording keeps by their stretch. */
const BY_STRETCH: ReadonlySet<string> = new Set(['log', 'trace', 'inputs']);

/** Whether a value is an object or a list. */
const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

/** How many fields of its own an object or a list has. */
function fieldCount(value: Readonly<Record<string, unknown>>): number {
  let count = 0;
  for (const key in value) {
    if (Object.hasOwn(value, key)) {
      count += 1;
    }
  }
  return count;
}

/** Whether two objects, or two lists, hold the same fields, each the same. */
function sameFields(a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, unknown>>): boolean {
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  let count = 0;
  for (const key in b) {
    if (a[key] !== b[key]) {
      return false;
    }
    count += 1;
  }
  return count === fieldCount(a);
}

/**
 * A value as one that stays: the value itself where it is no object or is frozen, and else a frozen copy, e.g. of a
 * Combatant of a state that `advanceTacticalCombat` handed out for a Tick and changes in the Ticks still to come.
 */
const stays = (value: unknown): unknown =>
  !isObject(value) || Object.isFrozen(value)
    ? value
    : Object.freeze(Array.isArray(value) ? [...value] : { ...value });

/** `now` as one that stays, or `before` where it holds the same fields, each the same. */
const sharedFields = (before: unknown, now: unknown): unknown =>
  now !== before && isObject(now) && isObject(before) && sameFields(before, now) ? before : stays(now);

/**
 * An object, e.g. the Tacticians, as a state kept shares it with `before`, the same field of the state kept before it:
 * `before` where it holds the same, and else each of its fields that holds the same as in `before` is that one. What
 * it keeps of `now` stays: `now` and each of its fields that is not frozen is kept as a frozen copy, as deep as
 * `advanceTacticalCombat` changes those of a state it handed out for a Tick.
 */
function shared(before: unknown, now: unknown): unknown {
  if (now === before || !isObject(now)) {
    return now;
  }
  const was: Readonly<Record<string, unknown>> = isObject(before) && !Array.isArray(before) ? before : {};
  let all = was === before;
  let same = true;
  const kept: Record<string, unknown> = {};
  let count = 0;
  for (const key in now) {
    const item = sharedFields(was[key], now[key]);
    kept[key] = item;
    all &&= item === was[key];
    same &&= item === now[key];
    count += 1;
  }
  return all && count === fieldCount(was) ? before : same && Object.isFrozen(now) ? now : Object.freeze(kept);
}

/** The fields of its own of an item of a list, in their order, against which another is compared fast. */
interface Listed {
  readonly list: boolean;
  readonly keys: readonly string[];
  readonly values: readonly unknown[];
}

const listedOf = (value: unknown): Listed | null =>
  isObject(value)
    ? { list: Array.isArray(value), keys: Object.keys(value), values: Object.values(value) }
    : null;

/** Whether an object or a list holds the fields listed, in their order, each the same. */
function holds(listed: Listed, value: Readonly<Record<string, unknown>>): boolean {
  const values = Object.values(value);
  if (values.length !== listed.values.length || Array.isArray(value) !== listed.list) {
    return false;
  }
  for (let place = 0; place < values.length; place += 1) {
    if (values[place] !== listed.values[place]) {
      return false;
    }
  }
  const keys = Object.keys(value);
  for (let place = 0; place < keys.length; place += 1) {
    if (keys[place] !== listed.keys[place]) {
      return false;
    }
  }
  return true;
}

/**
 * A list, e.g. the Combatants, as a state kept shares it with `before`, the same field of the state kept before it,
 * whose items are listed in `listed`: `before` where it holds the same, and else each of its items that holds the same
 * as in `before` is that one. What it keeps of `now` stays, as `shared` keeps it. It also gives its items listed.
 */
function sharedList(
  before: readonly unknown[] | null,
  listed: readonly (Listed | null)[] | null,
  now: readonly unknown[],
): { readonly list: readonly unknown[]; readonly listed: readonly (Listed | null)[] } {
  if (now === before && listed !== null) {
    return { list: now, listed };
  }
  let all = before !== null && listed !== null && now.length === before.length;
  let same = true;
  const list: unknown[] = [];
  const lists: (Listed | null)[] = [];
  for (let place = 0; place < now.length; place += 1) {
    const item = now[place];
    const was = before?.[place];
    const wasListed = listed?.[place] ?? null;
    const kept =
      item === was || (wasListed !== null && isObject(item) && holds(wasListed, item)) ? was : stays(item);
    list.push(kept);
    lists.push(kept === was ? wasListed : listedOf(kept));
    all &&= kept === was;
    same &&= kept === item;
  }
  if (all && before !== null) {
    return { list: before, listed: lists };
  }
  return { list: same && Object.isFrozen(now) ? now : Object.freeze(list), listed: lists };
}

/** Whether two lists hold the same entries, each the same. */
const sameEntries = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((item, place) => b[place] === item);

/** The state a recorded state was kept of. */
function builtBack(recorded: Recorded): TacticalCombatState {
  const { stretch } = recorded;
  const { log, trace } = stretch;
  // The lists are copied also where they are whole, since the Tactical combat that goes on may still add to them.
  return deepFreeze({
    ...recorded.fields,
    log: log.slice(0, recorded.log),
    trace: recorded.trace === null || trace === null ? null : trace.slice(0, recorded.trace),
    inputs: stretch.inputs,
  }) as unknown as TacticalCombatState;
}

/**
 * CSIM2, End and replay: the states of one course of a Tactical combat, one for each Tick, as the Worker worked them
 * out, so that the replay shows a time the fight went through with no Tick worked out again. A state is kept by its
 * time: a later one of the same time takes its place, e.g. the state after a Tactical input made at that time, or one
 * of a course taken again after an answer that was dropped. So the recording answers for a time only with a state
 * whose Tactical inputs are those of the Tactical combat the replay shows, up to that time; and where it keeps none,
 * the replay takes a state on as before.
 */
export class CourseStates {
  /** The course whose states are kept, as the screen numbers them; null while none is. */
  private course: number | null = null;
  /** The states kept, by their time in Ticks, each at a time that is a whole number of `spacing`. */
  private kept: (Recorded | undefined)[] = [];
  private count = 0;
  private spacing = 1;
  /**
   * What was kept of the state recorded last, from which the next goes on where it can, with the items of each of its
   * lists listed.
   */
  private last: {
    readonly fields: Readonly<Record<string, unknown>>;
    readonly stretch: Stretch;
    readonly lists: Readonly<Record<string, readonly (Listed | null)[]>>;
  } | null = null;

  /** How many states it keeps. */
  get size(): number {
    return this.count;
  }

  /** Keeps a state of the fight of the course `course`. A state of another course first lets every state kept go. */
  record(course: number, state: TacticalCombatState): void {
    if (state.begun === null) {
      return;
    }
    if (course !== this.course) {
      this.course = course;
      this.kept = [];
      this.count = 0;
      this.spacing = 1;
      this.last = null;
    }
    const last = this.last;
    const trace = state.trace ?? null;
    let stretch: Stretch;
    if (
      last !== null &&
      sameEntries(last.stretch.inputs, state.inputs) &&
      goesOn(last.stretch.log, state.log) &&
      (trace === null
        ? last.stretch.trace === null
        : last.stretch.trace !== null && goesOn(last.stretch.trace, trace))
    ) {
      stretch = last.stretch;
      stretch.log = state.log;
      stretch.trace = trace;
    } else {
      stretch = {
        inputs: [...state.inputs],
        texts: state.inputs.map((record) => JSON.stringify(record)),
        log: state.log,
        trace,
      };
    }
    const now = state as unknown as Readonly<Record<string, unknown>>;
    const fields: Record<string, unknown> = {};
    const lists: Record<string, readonly (Listed | null)[]> = {};
    for (const key of Object.keys(now)) {
      const value = now[key];
      const before = last?.fields[key];
      if (BY_STRETCH.has(key)) {
        fields[key] = null;
      } else if (Array.isArray(value)) {
        const made = sharedList(Array.isArray(before) ? before : null, last?.lists[key] ?? null, value);
        fields[key] = made.list;
        lists[key] = made.listed;
      } else {
        fields[key] = shared(before, value);
      }
    }
    Object.freeze(fields);
    this.last = { fields, stretch, lists };
    const tick = state.time / TICK;
    if (tick % this.spacing !== 0) {
      return;
    }
    if (this.kept[tick] === undefined) {
      this.count += 1;
    }
    this.kept[tick] = {
      time: state.time,
      fields,
      log: state.log.length,
      trace: trace === null ? null : trace.length,
      stretch,
    };
    if (this.count > RECORDED_MOST) {
      this.spacing *= 2;
      this.kept.forEach((recorded, at) => {
        if (recorded !== undefined && at % this.spacing !== 0) {
          this.kept[at] = undefined;
          this.count -= 1;
        }
      });
    }
  }

  /**
   * The latest state kept of the course `course` at a time later than `after` and no later than `target`, which the
   * Tactical combat whose Tactical inputs are `inputs` went through: its Tactical inputs are the first of them, and the
   * next of them, if any, comes no earlier than its time. Null where it keeps none.
   */
  latest(
    course: number,
    inputs: readonly TacticalInputRecord[],
    after: number,
    target: number,
  ): TacticalCombatState | null {
    if (course !== this.course) {
      return null;
    }
    let texts: readonly string[] | null = null;
    const fits = new Map<Stretch, boolean>();
    for (
      let tick = Math.floor(target / TICK / this.spacing) * this.spacing;
      tick * TICK > after;
      tick -= this.spacing
    ) {
      const recorded = this.kept[tick];
      if (recorded === undefined) {
        continue;
      }
      const { stretch } = recorded;
      const next = inputs[stretch.inputs.length];
      if (stretch.inputs.length > inputs.length || (next !== undefined && next.time < recorded.time)) {
        continue;
      }
      let fit = fits.get(stretch);
      if (fit === undefined) {
        const given = (texts ??= inputs.map((record) => JSON.stringify(record)));
        fit = stretch.texts.every((text, place) => text === given[place]);
        fits.set(stretch, fit);
      }
      if (fit) {
        return builtBack(recorded);
      }
    }
    return null;
  }

  /**
   * The operations `tools`, by which every state they work out is kept for the course `course`: the state after each
   * Tick, which `advanceTacticalCombat` of `tools` hands out, and the state after each Tactical input.
   */
  tools<Refused extends { readonly ok: false }>(
    tools: PlayTools<Refused>,
    course: number,
  ): PlayTools<Refused> {
    return {
      advanceTacticalCombat: (state, ticks) => {
        this.record(course, state);
        return tools.advanceTacticalCombat(state, ticks, (after) => {
          this.record(course, after);
        });
      },
      applyTacticalInput: (state, input) => {
        const applied = tools.applyTacticalInput(state, input);
        if (applied.ok) {
          this.record(course, applied.value);
        }
        return applied;
      },
    };
  }
}

/** What the Worker answers where it did what was asked. */
type Answered = Extract<TacticalAnswer, { readonly ok: true }>;

/** A request the Worker has not answered yet. */
interface Awaited {
  readonly answer: (answer: TacticalAnswer) => void;
  /** Works the request out on the page instead, once the Worker has failed. */
  readonly onPage: () => void;
}

const refused = (message: string): Extract<Result<never>, { readonly ok: false }> => ({
  ok: false,
  error: { code: 'rejected', message, reason: null },
});

const done = <T>(value: T): Result<T> => ({ ok: true, value, autosaveFailures: [] });

/** A state played on, or a refusal where the rules gave none. */
const playedOnResult = (state: TacticalCombatState | null): Result<TacticalCombatState> =>
  state === null ? refused('The Tactical combat cannot be played on.') : done(state);

/**
 * The Worker the screen works a Tactical combat out in, or, where the browser offers none, the operations of the
 * Session in its place, answered in the same way. A Worker that fails, e.g. since its file is gone from the server once
 * a newer Game build is out, tells of no request that it will not answer, so every request it left open is then worked
 * out on the page, as is all that is asked for afterwards.
 */
export class TacticalRunner {
  private worker: Worker | null;
  private next = 1;
  private readonly waiting = new Map<number, Awaited>();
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
      const awaited = this.waiting.get(answer.id);
      this.waiting.delete(answer.id);
      awaited?.answer(answer);
    });
    this.worker?.addEventListener('error', () => {
      this.worker?.terminate();
      this.worker = null;
      const left = [...this.waiting.values()];
      this.waiting.clear();
      for (const { onPage } of left) {
        onPage();
      }
    });
  }

  /** Turns the probes of the Worker on or off. */
  profile(on: boolean): void {
    this.worker?.postMessage({ id: this.next++, kind: 'profile', on } satisfies TacticalRequest);
  }

  /** The Tactical combat `from`, of the course `course`, taken on by `ticks` Ticks. */
  advance(from: TacticalCombatState, ticks: number, course: number): Promise<Result<Worked>> {
    return this.askState(
      from,
      { id: this.next++, kind: 'advance', from: this.refOf(from), ticks, course },
      () => this.session.advanceTacticalCombat(from, ticks),
    );
  }

  /**
   * The Tactical combat `from`, of the course `course`, taken on to the time `target` with the Tactical inputs
   * `inputs`; see `playedOn`. The Worker answers with the state it kept of that time where it keeps one.
   */
  playOn(
    from: TacticalCombatState,
    inputs: readonly TacticalInputRecord[],
    target: number,
    course: number,
  ): Promise<Result<Worked>> {
    return this.askState(
      from,
      { id: this.next++, kind: 'playOn', from: this.refOf(from), inputs, target, course },
      () => playedOnResult(playedOn(this.session, inputs, from, target)),
    );
  }

  /**
   * The Tactical combat `from`, of the course `course`, taken on until `what` is finished, with the Tactical inputs
   * `inputs`, and no later than `latest` in a replay; see `finished`.
   */
  finish(
    from: TacticalCombatState,
    inputs: readonly TacticalInputRecord[],
    latest: number | null,
    what: FinishWhat,
    course: number,
  ): Promise<Result<Worked>> {
    return this.askState(
      from,
      { id: this.next++, kind: 'finish', from: this.refOf(from), inputs, latest, what, course },
      () =>
        playedOnResult(
          finished(from, latest, what, (state) => playedOn(this.session, inputs, state, state.time + TICK)),
        ),
    );
  }

  /**
   * TSUITE, The same fight: the Tactical combat `begun`, which stands right after Begin, of the course `course`, played
   * until it is over, and what came of it; see `recordTacticalFight`. The Worker keeps its states for the replay.
   */
  record(begun: TacticalCombatState, options: RecordOptions, course: number): Promise<Result<Worked>> {
    return this.ask(
      { id: this.next++, kind: 'record', from: this.refOf(begun), options, course },
      (answer) => this.stateIn(begun, answer),
      () => {
        const started = performance.now();
        const played = recordTacticalFight(this.session, begun, options);
        return played.ok
          ? done({ ...played.value, milliseconds: performance.now() - started, probes: null })
          : played;
      },
    );
  }

  /** The Exposures of the Combatants of `state`, as `session.combatSimulator.getExposures` gives them. */
  exposures(state: TacticalCombatState): Promise<Result<ExposuresRead>> {
    return this.ask(
      { id: this.next++, kind: 'exposures', from: this.refOf(state) },
      (answer) =>
        answer.kind === 'exposures'
          ? done({
              exposures: answer.exposures,
              milliseconds: answer.milliseconds,
              probes: answer.probes,
            })
          : refused('The Worker gave no Exposures.'),
      () => {
        const started = performance.now();
        const result = this.session.getExposures(state);
        return result.ok
          ? done({ exposures: result.value, milliseconds: performance.now() - started, probes: null })
          : result;
      },
    );
  }

  /**
   * CSIM2, Sight: what `session.combatSimulator.getSightTiles` gives for `state` and `who`, worked out apart from the
   * drawing, so that the Line of sight of a side of a hundred Combatants holds up no frame.
   */
  sightTiles(state: TacticalCombatState, who: SightTilesOf): Promise<Result<SightTilesRead>> {
    return this.ask(
      { id: this.next++, kind: 'sightTiles', from: this.refOf(state), who },
      (answer) =>
        answer.kind === 'sightTiles'
          ? done({ tiles: answer.tiles, milliseconds: answer.milliseconds, probes: answer.probes })
          : refused('The Worker gave no Line of sight.'),
      () => {
        const started = performance.now();
        const result = this.session.getSightTiles(state, who);
        return result.ok
          ? done({ tiles: result.value, milliseconds: performance.now() - started, probes: null })
          : result;
      },
    );
  }

  /**
   * CSIM2, PoV view: what `session.combatSimulator.getVoxelsOfFire` gives for `state` and a Combatant, worked out apart
   * from the drawing, since a large fight has thousands of such Voxels.
   */
  voxelsOfFire(state: TacticalCombatState, combatant: string): Promise<Result<VoxelsOfFireRead>> {
    return this.ask(
      { id: this.next++, kind: 'voxelsOfFire', from: this.refOf(state), combatant },
      (answer) =>
        answer.kind === 'voxelsOfFire'
          ? done({ voxels: answer.voxels, milliseconds: answer.milliseconds, probes: answer.probes })
          : refused('The Worker gave no Line of fire.'),
      () => {
        const started = performance.now();
        const result = this.session.getVoxelsOfFire(state, combatant);
        return result.ok
          ? done({ voxels: result.value, milliseconds: performance.now() - started, probes: null })
          : result;
      },
    );
  }

  /**
   * SSIM, Fire mode: the Volleys of one press, fired in the Worker, so that the screen answers its controls while a
   * hundred Volleys are fired; or the engine's message where it refuses a Tactical input.
   */
  fire(order: FireOrder): Promise<Result<readonly FiredVolley[]>> {
    return this.ask(
      { id: this.next++, kind: 'fire', order },
      (answer) => (answer.kind === 'fired' ? done(answer.volleys) : refused('The Worker fired no Volley.')),
      () => {
        const fired = fireVolleys(this.session, order);
        return fired.ok ? done(fired.volleys) : refused(fired.message);
      },
    );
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

  /**
   * Has the Worker work `request` out and reads its answer with `read`. Without a Worker, or once it has failed, the
   * page works it out with `onPage`; what goes wrong there is answered as a refusal, so that every request is answered.
   */
  private ask<T>(
    request: TacticalRequest,
    read: (answer: Answered) => Result<T>,
    onPage: () => Result<T>,
  ): Promise<Result<T>> {
    return new Promise((resolve) => {
      const workOut = (): void => {
        try {
          resolve(onPage());
        } catch (error) {
          console.error(error);
          resolve(refused(error instanceof Error ? error.message : String(error)));
        }
      };
      if (this.worker === null) {
        workOut();
        return;
      }
      this.waiting.set(request.id, {
        answer: (answer) => {
          resolve(answer.ok ? read(answer) : refused(answer.message));
        },
        onPage: workOut,
      });
      this.worker.postMessage(request);
    });
  }

  /** The same for a state worked out from the state `from`, which `request` names. */
  private askState(
    from: TacticalCombatState,
    request: TacticalRequest,
    onPage: () => Result<TacticalCombatState>,
  ): Promise<Result<Worked>> {
    return this.ask(
      request,
      (answer) => this.stateIn(from, answer),
      () => {
        const started = performance.now();
        const result = onPage();
        return result.ok
          ? done({
              state: result.value,
              record: null,
              milliseconds: performance.now() - started,
              probes: null,
            })
          : result;
      },
    );
  }

  /** The state in an answer of the Worker, which it gives as its changes from the state `from`. */
  private stateIn(from: TacticalCombatState, answer: Answered): Result<Worked> {
    if (answer.kind !== 'state') {
      return refused('The Worker gave no state.');
    }
    // The state is handed to the Session once, so that every other operation takes it with no copy and no check.
    // No one but the screen holds what crossed, and what it shares with `from` is frozen already, so it is frozen
    // first, and the Session checks it without copying it again. The screen hands on only the whole state, so only
    // the whole state is kept as frozen, and not each of the thousand or so values within it at every Tick.
    const adopted = inEngine(() =>
      this.session.advanceTacticalCombat(deepFreezeWhole(withChanges(from, answer.changes)), 0),
    );
    if (!adopted.ok) {
      return adopted;
    }
    this.numbers.set(adopted.value, answer.number);
    this.newest = Math.max(this.newest, answer.number);
    return done({
      state: adopted.value,
      record: answer.record,
      milliseconds: answer.milliseconds,
      probes: answer.probes,
    });
  }
}
