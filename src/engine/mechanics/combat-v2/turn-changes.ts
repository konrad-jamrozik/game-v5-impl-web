/**
 * TCOMBAT, Phases, Shown: how what the rules make in a Phase comes to be shown. The rules make one Tactical
 * action after another, each by the state that the ones before it left, so the outcome of a Phase never depends on
 * what is shown when. Every Tactical action then becomes changes, each with the time from which it is shown, and
 * Tactical actions that do not depend on each other are shown at the same time: a change waits only for the changes made
 * before it that name one of its Combatants or one of its Tiles. So a hundred Combatants walk at once, while the second
 * of two that shoot at one opponent makes its Fire after that of the first has told, however long that one took to come.
 *
 * There are two times. The time of the Tactical combat is that of what is shown. What a rule lets last, e.g. how long a
 * Tile burns, counts the time of the rules instead, which grows by `phase_time` with each Phase; see
 * `rulesTimeOf` in `tactical-state.ts`.
 */
import type { EdgePosition } from './map.ts';
import type { Sim, Unit } from './tactical-sim.ts';
import type { ExplosiveUnderWay } from './explosives.ts';
import type {
  ShownField,
  TacticalAction,
  TacticalChange,
  TacticalCombatant,
  TacticalCombatState,
  TacticalLogEntry,
  TacticalPhase,
} from './tactical-state.ts';
import type { ShotRandom } from './tactical-ticks.ts';

/** What of a Turn-based Tactical combat is shown at its time; each value is replaced and never changed. */
interface Shown {
  combatants: TacticalCombatant[];
  openDoors: readonly EdgePosition[];
  broken: TacticalCombatState['broken'];
  burning: TacticalCombatState['burning'];
  underWay: TacticalCombatState['underWay'];
  stage: TacticalCombatState['stage'];
  outcome: TacticalCombatState['outcome'];
  log: TacticalLogEntry[];
}

/** A Turn-based Tactical combat while the rules work on it. */
export interface Turns {
  /** The Tactical combat as the rules have it, after everything they have made. */
  readonly sim: Sim;
  readonly shown: Shown;
  /** The time of the Tactical combat, i.e. of what is shown. */
  time: number;
  /** See `TacticalPhase`. */
  side: TacticalPhase['side'];
  number: number;
  started: number;
  showedLast: number;
  ended: boolean;
  acts: number;
  quiet: number;
  /** Each of these lists is replaced and never changed, since a state that was handed out holds it. */
  done: readonly string[];
  pending: readonly TacticalChange[];
  /** See `TacticalCombatState`; replaced and never changed as well. */
  made: TacticalCombatState['made'];
  looked: string;
  /** The Combatants as the changes recorded so far leave them, by their places, and the same of the ground. */
  readonly kept: TacticalCombatant[];
  readonly keptGround: {
    doors: number;
    broken: TacticalCombatState['broken'];
    burning: TacticalCombatState['burning'];
  };
  /** Until when each Combatant, by its place, and each Tile, by its index, is concerned by changes still to be shown. */
  readonly busyUnits: number[];
  readonly busyTiles: Map<number, number>;
  readonly randomOf: ShotRandom;
}

/**
 * TAI, Layers of command: what the layers of command of a side read of how a Tactical combat goes on. They are the same
 * in both Combat modes. In a Simultaneous Tactical combat both sides act in each Phase, and nothing is kept in `made`.
 */
export type Course = Pick<Turns, 'sim' | 'side' | 'number' | 'quiet' | 'made' | 'looked' | 'time'>;

/** How long after one Phase of a side its next one begins, by the time of the rules. */
export const phasesApart = ({ turnBased, rules }: Pick<Sim, 'turnBased' | 'rules'>): number =>
  (turnBased ? 2 : 1) * rules.phaseTime;

/** What one moment of the rules changed, before it is settled when it is shown. */
export interface Made {
  readonly combatants: Map<number, Partial<TacticalCombatant>>;
  readonly now: Partial<Pick<TacticalCombatState, ShownField>>;
  readonly doors: readonly EdgePosition[];
  /** The Explosive whose Release it is, and the one whose Blast it is, as either is shown under way. */
  sent?: ExplosiveUnderWay;
  burst?: ExplosiveUnderWay;
  readonly log: TacticalLogEntry[];
}

/**
 * The properties of a Combatant that no moment is asked about: what the Tactical AI of a Simultaneous Tactical combat
 * keeps, which nothing here reads, and those which say what a Combatant is doing. The rules have done that at once, so
 * they are given their values for whoever draws the Combatant, with `starts` and with the end of what it does.
 */
const NOT_COMPARED = new Set<string>(['ai', 'action', 'order']);

/**
 * What the rules have changed since they were asked last. The entries they added to the Tactical log are taken out of
 * it, since each is shown with its change.
 */
export function madeSince(turns: Turns): Made {
  const { sim, kept, keptGround } = turns;
  const combatants = new Map<number, Partial<TacticalCombatant>>();
  for (const { place, c } of sim.units) {
    const was = kept[place] as unknown as Record<string, unknown>;
    const is = c as unknown as Record<string, unknown>;
    let now: Record<string, unknown> | null = null;
    for (const key in is) {
      if (is[key] !== was[key] && !NOT_COMPARED.has(key)) {
        now ??= {};
        now[key] = is[key];
      }
    }
    if (now !== null) {
      combatants.set(place, now);
      kept[place] = { ...c };
      if ('healthHundredths' in now || 'currentArmor' in now) {
        turns.quiet = 0;
      }
    }
  }
  const now: { -readonly [Field in ShownField]?: TacticalCombatState[Field] } = {};
  if (sim.broken !== keptGround.broken) {
    now.broken = sim.broken;
    keptGround.broken = sim.broken;
  }
  if (sim.burning !== keptGround.burning) {
    now.burning = sim.burning;
    keptGround.burning = sim.burning;
  }
  const doors = sim.openDoors.slice(keptGround.doors);
  keptGround.doors = sim.openDoors.length;
  return { combatants, now, doors, log: sim.log.splice(0) };
}

/** The first time at which something that the rules make now may be shown. */
export const soonest = (turns: Turns): number => Math.max(turns.time, turns.started);

/** From when on a Combatant is free of what is still to be shown of it. */
export const freeFrom = (turns: Turns, unit: Pick<Unit, 'place'>): number =>
  Math.max(soonest(turns), turns.busyUnits[unit.place] ?? 0);

/** From when on a Tile is free of what is still to be shown on it. */
export const tileFreeFrom = (turns: Turns, tile: number): number =>
  Math.max(soonest(turns), turns.busyTiles.get(tile) ?? 0);

/** When everything the rules have made so far has been shown. */
export const allShownAt = (turns: Turns): number =>
  turns.pending.reduce((last, change) => Math.max(last, change.at), soonest(turns));

/**
 * What a change that is shown at `at` leaves of one that the rules made before it and that is shown later: the later of
 * the two by the rules has the last word on a value, so the earlier one no longer gives it one.
 */
function withoutLaterValues(before: TacticalChange, made: Made): TacticalChange {
  let changed = false;
  const combatants: TacticalChange['combatants'][number][] = [];
  for (const each of before.combatants) {
    const newer = made.combatants.get(each.place);
    if (newer === undefined || !Object.keys(each.now).some((key) => key in newer)) {
      combatants.push(each);
      continue;
    }
    changed = true;
    const now = Object.fromEntries(Object.entries(each.now).filter(([key]) => !(key in newer)));
    combatants.push({ place: each.place, now });
  }
  const fields = Object.entries(before.now).filter(([key]) => !(key in made.now));
  if (!changed && fields.length === Object.keys(before.now).length) {
    return before;
  }
  return { ...before, combatants, now: Object.fromEntries(fields) };
}

/** Whether a moment changed nothing at all. */
const isNothing = ({ combatants, now, doors, log, sent, burst }: Made): boolean =>
  combatants.size === 0 &&
  doors.length === 0 &&
  log.length === 0 &&
  sent === undefined &&
  burst === undefined &&
  Object.keys(now).length === 0;

/**
 * Settles that what a moment changed is shown at `at`. `units` and `tiles` are the Combatants and the Tiles that it
 * concerns, so that whatever is made after it with one of them is shown no sooner.
 */
export function show(
  turns: Turns,
  at: number,
  made: Made,
  units: Iterable<number>,
  tiles: Iterable<number>,
): void {
  if (isNothing(made)) {
    return;
  }
  const concerned = [...new Set(units)];
  const on = [...new Set(tiles)];
  for (const place of concerned) {
    turns.busyUnits[place] = Math.max(turns.busyUnits[place] ?? 0, at);
  }
  for (const tile of on) {
    turns.busyTiles.set(tile, Math.max(turns.busyTiles.get(tile) ?? 0, at));
  }
  const before =
    made.combatants.size > 0 || Object.keys(made.now).length > 0
      ? turns.pending.map((change) => (change.at > at ? withoutLaterValues(change, made) : change))
      : [...turns.pending];
  before.push({
    at,
    units: concerned,
    tiles: on,
    combatants: [...made.combatants].map(([place, now]) => ({ place, now })),
    now: made.now,
    doors: made.doors,
    sent: made.sent ?? null,
    burst: made.burst ?? null,
    log: made.log.map((entry) => ({ ...entry, time: at })),
  });
  turns.pending = before;
}

/** A moment that changed nothing but how one Combatant is drawn, e.g. that it has started a Step. */
export const drawn = (unit: Pick<Unit, 'place'>, now: Partial<TacticalCombatant>): Made => ({
  combatants: new Map([[unit.place, now]]),
  now: {},
  doors: [],
  log: [],
});

/** Keeps what a Combatant has made of their Time left; `action` has the times at which it is shown. */
export function keepMade(
  turns: Turns,
  unit: Unit,
  action: TacticalAction,
  cost: number,
  reaction = false,
): void {
  turns.made = [...turns.made, { combatant: unit.c.id, action, cost, reaction }];
}

/** Adds to a moment how one Combatant is drawn from then on. */
export function drawAlso(made: Made, unit: Pick<Unit, 'place'>, now: Partial<TacticalCombatant>): void {
  made.combatants.set(unit.place, { ...made.combatants.get(unit.place), ...now });
}

/**
 * The opponents of a Combatant that a moment made something visible of: that they came to be Spotted, that the side
 * learned where one is, or that they were hit, pressed, or drawn into a Reaction shot.
 */
export function opponentsShown(turns: Turns, unit: Unit, made: Made): number[] {
  const places: number[] = [];
  for (const [place, now] of made.combatants) {
    const other = turns.sim.units[place];
    if (
      other !== undefined &&
      other.c.side !== unit.c.side &&
      ('spotted' in now ||
        'healthHundredths' in now ||
        'composureDamageHundredths' in now ||
        'ducking' in now ||
        'condition' in now ||
        'timeLeft' in now ||
        (now.contact !== undefined && now.contact !== null && now.contact.lookedBy.length === 0))
    ) {
      places.push(place);
    }
  }
  return places;
}

/** Shows every change whose time has come, in the order the rules made them. */
export function showDue(turns: Turns): void {
  const { shown, time } = turns;
  if (!turns.pending.some((change) => change.at <= time)) {
    return;
  }
  const due = turns.pending.filter((change) => change.at <= time);
  turns.pending = turns.pending.filter((change) => change.at > time);
  turns.showedLast = time;
  shown.combatants = [...shown.combatants];
  const entries: TacticalLogEntry[] = [];
  for (const change of due) {
    apply(shown, change);
    entries.push(...change.log);
  }
  if (entries.length > 0) {
    shown.log = [...shown.log, ...entries.sort((a, b) => a.time - b.time)];
  }
  if (turns.pending.length === 0) {
    turns.busyTiles.clear();
  }
}

/** Gives what is shown the values of a change; its entries of the Tactical log are the caller's to add. */
function apply(shown: Omit<Shown, 'log'>, change: TacticalChange): void {
  for (const { place, now } of change.combatants) {
    shown.combatants[place] = { ...(shown.combatants[place] as TacticalCombatant), ...now };
  }
  if (change.doors.length > 0) {
    shown.openDoors = [...shown.openDoors, ...change.doors];
  }
  const { sent, burst } = change;
  if (sent !== null) {
    shown.underWay = [...shown.underWay, sent];
  }
  if (burst !== null) {
    shown.underWay = shown.underWay.filter(
      (each) => each.by !== burst.by || each.released !== burst.released,
    );
  }
  Object.assign(shown, change.now);
}

/**
 * The state of a Turn-based Tactical combat with everything shown that its rules have made, i.e. as it stands by the
 * rules, from which they go on. Its Tactical log is that of the state.
 */
export function withAllShown(state: TacticalCombatState): TacticalCombatState {
  const { turn } = state;
  if (turn === null || turn.pending.length === 0) {
    return state;
  }
  const shown = {
    combatants: [...state.combatants],
    openDoors: state.openDoors,
    broken: state.broken,
    burning: state.burning,
    underWay: state.underWay,
    stage: state.stage,
    outcome: state.outcome,
  };
  for (const change of turn.pending) {
    apply(shown, change);
  }
  return { ...state, ...shown, turn: { ...turn, pending: [] } };
}
