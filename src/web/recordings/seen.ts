/**
 * TREC, What is recorded: where everybody was and what they did over the time of a Tactical combat, with its Tactical
 * log and its Decision trace, so that it can be watched and read also where a later Game build fights it otherwise. It
 * is kept as what changed from one moment to the next, a few times a Time Unit, and compressed.
 *
 * What a Combatant holds is kept by whatever names their fields have, but for those that only the rules read. So what a
 * Combatant is made of can change without a change here, and an older recording still says what it said. Nothing here
 * reads a page: the game, its Workers, and the scripts all use it.
 */
import type {
  CombatMap,
  CombatMode,
  FireTeam,
  Side,
  TacticalCombatState,
  TacticalCombatant,
  TacticalInputRecord,
  TacticalLogEntry,
  TacticalPlan,
  TacticalTraceEntry,
} from '../../engine/index.ts';

/** Some of the fields of a state or of a Combatant, by their names. */
export type Fields = Readonly<Record<string, unknown>>;

/**
 * What holds otherwise from a time on: that time, the fields of the Tactical combat, or 0 where they stay, and those of
 * each Combatant who changed, with their place among the Combatants.
 */
export type SeenMoment = readonly [
  time: number,
  whole: Fields | 0,
  combatants: readonly (readonly [number, Fields])[],
];

export interface Seen {
  readonly format: 1;
  readonly mode: CombatMode;
  readonly plainView: boolean;
  readonly map: CombatMap;
  readonly moments: readonly SeenMoment[];
  readonly log: readonly TacticalLogEntry[];
  readonly trace: readonly TacticalTraceEntry[];
}

/** Every so many Ticks a moment is kept: twice a Time Unit. */
export const SEEN_EVERY = 5;

/** What a Combatant holds that only the rules read, or that the Tactical setup seed holds already. */
const LEFT_OUT: ReadonlySet<string> = new Set([
  'handling',
  'attributes',
  'ai',
  'settled',
  'refilled',
  'lastStep',
  'left',
  'overlookedBy',
  'spottedBefore',
]);

/** The fields of a Tactical combat itself that a moment holds. */
const WHOLE = [
  'stage',
  'outcome',
  'openDoors',
  'broken',
  'burning',
  'underWay',
  'aiOn',
  'retreating',
] as const satisfies readonly (keyof TacticalCombatState)[];

/** A number that changes on and on, e.g. the Energy of a Combatant who runs, is told anew once it is off by this share. */
const DRIFT = 0.05;
/** And every so many Ticks in any case. */
const TOLD_ANEW = 100;
/** A number that has not changed for so many moments is at rest. */
const AT_REST = 4;

/** Numbers to the hundredth, which is finer than anything that is drawn or read. */
const rounded = (_key: string, value: unknown): unknown =>
  typeof value === 'number' && !Number.isInteger(value) ? Math.round(value * 100) / 100 : value;

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** One field over the moments: what was told of it last, what it held at the last moment, and for how many it has held that. */
class Told {
  private value: unknown;
  private text: string | null = null;
  private before: unknown;
  private held = AT_REST;
  private readonly exact: boolean;

  /** With `exact` a number is told whenever it changes. */
  constructor(exact: boolean) {
    this.exact = exact;
  }

  /** Whether `value`, which the field holds at a time, has to be told; it counts as told then. */
  isNews(value: unknown, time: number, first: boolean): boolean {
    const rested = this.held >= AT_REST;
    this.held = first ? AT_REST : value === this.before ? this.held + 1 : 0;
    this.before = value;
    const news = first || (value !== this.value && this.differs(value, time, rested));
    if (news) {
      this.value = value;
      this.text = isObject(value) ? JSON.stringify(value) : null;
    }
    return news;
  }

  private differs(value: unknown, time: number, rested: boolean): boolean {
    if (isObject(value)) {
      return JSON.stringify(value) !== this.text;
    }
    // A number that changes from rest, or that comes to rest, is told exactly; one that goes on changing, once it is off.
    return (
      this.exact ||
      typeof value !== 'number' ||
      typeof this.value !== 'number' ||
      rested ||
      this.held >= AT_REST ||
      time % TOLD_ANEW === 0 ||
      Math.abs(value - this.value) > DRIFT * Math.abs(this.value)
    );
  }
}

/** The fields of `held` that `told` does not say yet, which it says from then on; null where there are none. */
function newsOf(
  told: Map<string, Told>,
  held: Fields,
  names: readonly string[],
  time: number,
  exact: boolean,
): Fields | null {
  let news: Record<string, unknown> | null = null;
  for (const name of names) {
    const known = told.get(name);
    const field = known ?? new Told(exact);
    if (known === undefined) {
      told.set(name, field);
    }
    if (field.isNews(held[name], time, known === undefined)) {
      (news ??= {})[name] = held[name];
    }
  }
  return news;
}

/** Writes what is seen of a Tactical combat, whose states it is given one after the other. */
export class SeenWriter {
  private readonly moments: SeenMoment[] = [];
  private readonly whole = new Map<string, Told>();
  private readonly each: Map<string, Told>[] = [];
  private last: TacticalCombatState | null = null;

  /** Takes a state in; only those at a time for a moment are kept, and the last. */
  add(state: TacticalCombatState): void {
    this.last = state;
    if (state.time % SEEN_EVERY === 0) {
      this.keep(state);
    }
  }

  private keep(state: TacticalCombatState): void {
    const { time, turn, combatants } = state;
    const held: Record<string, unknown> = {
      ...Object.fromEntries(WHOLE.map((name) => [name, state[name]])),
      log: state.log.length,
      trace: state.trace?.length ?? 0,
      inputs: state.inputs.length,
      ...(turn === null
        ? {}
        : { side: turn.side, number: turn.number, started: turn.started, ended: turn.ended }),
    };
    const whole = newsOf(this.whole, held, Object.keys(held), time, true);
    const changed: [number, Fields][] = [];
    combatants.forEach((combatant, place) => {
      const told = (this.each[place] ??= new Map<string, Told>());
      const names = Object.keys(combatant).filter((name) => !LEFT_OUT.has(name));
      const news = newsOf(told, combatant as unknown as Fields, names, time, false);
      if (news !== null) {
        changed.push([place, news]);
      }
    });
    if (whole !== null || changed.length > 0) {
      this.moments.push([time, whole ?? 0, changed]);
    }
  }

  /** The JSON of what was seen, once the last state was taken in; null where there was none. */
  text(): string | null {
    const { last } = this;
    if (last === null) {
      return null;
    }
    if (last.time % SEEN_EVERY !== 0) {
      this.keep(last);
    }
    const { mode, plainView, map, log, trace } = last;
    const seen: Seen = { format: 1, mode, plainView, map, moments: this.moments, log, trace: trace ?? [] };
    return JSON.stringify(seen, rounded);
  }
}

/** The fields of a moment that tell of the Phase under way, by the names that a state gives them in its `turn`. */
const OF_THE_PHASE = ['side', 'number', 'started', 'ended'] as const;

/** What held at one time of a Tactical combat that was seen. */
export interface SeenAt {
  readonly time: number;
  readonly whole: Fields;
  /** The Combatants in their order: those of the Agents' side first. */
  readonly combatants: readonly Fields[];
  readonly log: readonly TacticalLogEntry[];
  readonly trace: readonly TacticalTraceEntry[];
}

/** Reads what was seen of a Tactical combat at any time of it. */
export class SeenReader {
  readonly seen: Seen;
  private taken = 0;
  private whole: Record<string, unknown> = {};
  private combatants: Record<string, unknown>[] = [];

  constructor(seen: Seen) {
    this.seen = seen;
  }

  /** What held at a time: at the last moment kept by then, which is less than one Time Unit before it. */
  at(time: number): SeenAt {
    const { moments, log, trace } = this.seen;
    if (this.taken > 0 && (moments[this.taken - 1]?.[0] ?? 0) > time) {
      this.taken = 0;
      this.whole = {};
      this.combatants = [];
    }
    for (;;) {
      const moment = moments[this.taken];
      if (moment === undefined || (moment[0] > time && this.taken > 0)) {
        break;
      }
      const [, whole, changed] = moment;
      if (whole !== 0) {
        this.whole = { ...this.whole, ...whole };
      }
      for (const [place, news] of changed) {
        this.combatants[place] = { ...this.combatants[place], ...news };
      }
      this.taken += 1;
    }
    return {
      time,
      whole: this.whole,
      combatants: [...this.combatants],
      log: log.slice(0, Number(this.whole['log'] ?? 0)),
      trace: trace.slice(0, Number(this.whole['trace'] ?? 0)),
    };
  }
}

/**
 * The time at which everybody stood as `SeenReader` tells it for a time: that of the last moment kept by then. `end` is
 * the time up to which the Tactical combat was seen, at which a moment is kept in any case.
 */
export const seenAsOf = (time: number, end: number): number =>
  time >= end ? end : time - (time % SEEN_EVERY);

/** Reads the JSON that `SeenWriter` wrote; null for one of another format or one that is damaged. */
export function seenOf(text: string): Seen | null {
  try {
    const value = JSON.parse(text) as Seen;
    return value.format === 1 && Array.isArray(value.moments) && value.moments.length > 0 ? value : null;
  } catch {
    return null;
  }
}

/** What the least that is shown of what was seen needs: where everybody stands, and whether it has ended. */
export const SEEN_AT_LEAST: readonly string[] = [
  'id',
  'name',
  'tile',
  'facing',
  'kneeling',
  'lean',
  'ducking',
  'stage',
  'outcome',
];

/** The names of all that was seen at a time beside that, of the Tactical combat and of its Combatants. */
export const seenBeside = ({ combatants }: SeenAt): readonly string[] =>
  [...new Set([...WHOLE, ...combatants.flatMap((combatant) => Object.keys(combatant))])].filter(
    (name) => !SEEN_AT_LEAST.includes(name),
  );

/** The Plans of a side at a time, by the last entry of the Decision trace for each of its Fire teams. */
function plansSeen(
  { trace }: SeenAt,
  side: Side,
  combatants: readonly TacticalCombatant[],
  { width }: CombatMap,
): readonly TacticalPlan[] {
  const last = new Map<FireTeam, TacticalTraceEntry>();
  for (const entry of trace) {
    if (entry.side === side) {
      last.set(entry.fireTeam, entry);
    }
  }
  return [...last.values()]
    .sort((a, b) => a.fireTeam - b.fireTeam)
    .map(({ fireTeam, plan, round, time, jobs }) => ({
      fireTeam,
      kind: plan,
      round,
      made: time,
      looked: time,
      // The Decision trace tells neither the Goal Tile nor any way, so each Job says the Tile on which its Combatant is.
      goal: null,
      engaged: 0,
      against: [],
      jobs: jobs.map((job) => {
        const { x, y } = combatants.find(({ id }) => id === job.combatant)?.tile ?? { x: 0, y: 0 };
        const rest = { kneeling: false, facing: null, covered: false, health: 0, trail: [], busy: 0 };
        return { ...job, ...rest, way: [y * width + x] };
      }),
    }));
}

/**
 * The state of a Tactical combat as it was seen, for the screens and the operations that read one: `base`, a state of it
 * right after Begin by the present Game build, with what was seen in place of its own, and the first of the Tactical
 * inputs `inputs` of its fight. Only what is in `names` goes into it, or, where that is null, all that was seen.
 */
export function stateSeen(
  base: TacticalCombatState,
  inputs: readonly TacticalInputRecord[],
  at: SeenAt,
  names: ReadonlySet<string> | null,
): TacticalCombatState {
  const { turn, tacticians } = base;
  const isTaken = (name: string): boolean => names?.has(name) ?? true;
  const phase = Object.fromEntries(OF_THE_PHASE.map((name) => [name, at.whole[name]]));
  const combatants = base.combatants.map((combatant, place): TacticalCombatant => {
    const seen = at.combatants[place] ?? {};
    const taken = Object.fromEntries(Object.entries(seen).filter(([name]) => isTaken(name)));
    // Whoever had fallen lies there also where their health is not taken.
    const fell = (seen['condition'] ?? 'ableToFight') !== 'ableToFight' && !isTaken('healthHundredths');
    return { ...combatant, ...taken, ...(fell ? { healthHundredths: 0 } : {}) };
  });
  const plansOf = (side: Side) => ({
    ...tacticians[side],
    search: null,
    lost: null,
    plans: plansSeen(at, side, combatants, base.map),
  });
  return {
    ...base,
    ...Object.fromEntries(WHOLE.filter(isTaken).map((name) => [name, at.whole[name] ?? base[name]])),
    time: at.time,
    turn:
      turn === null
        ? null
        : { ...turn, ...phase, shown: Number(phase['started'] ?? 0), done: [], pending: [] },
    combatants,
    tacticians: { agents: plansOf('agents'), enemies: plansOf('enemies') },
    inputs: inputs.slice(0, Number(at.whole['inputs'] ?? 0)),
    log: at.log,
    trace: at.trace,
  };
}

/** What an entry of the Tactical log tells of the course: what happened, when, and to whom, whatever else it holds. */
function courseOfEntry(entry: TacticalLogEntry): string {
  const held = entry as unknown as Fields;
  const hit = Array.isArray(held['shots'])
    ? (held['shots'] as unknown[]).map((shot) => (isObject(shot) ? (shot as Fields)['combatant'] : null))
    : [];
  return JSON.stringify([
    entry.time,
    entry.kind,
    ...['shooter', 'combatant', 'side', 'outcome'].map((name) => held[name] ?? null),
    hit,
  ]);
}

const courseOfTrace = ({ time, side, fireTeam, plan, jobs }: TacticalTraceEntry): string =>
  JSON.stringify([time, side, fireTeam, plan, jobs.map(({ combatant, kind }) => [combatant, kind])]);

/** The time of the first entry of two lists that is not the same in both; null where one is as the other. */
function partedAt<T extends { readonly time: number }>(
  was: readonly T[],
  now: readonly T[],
  tell: (entry: T) => string,
): number | null {
  for (let place = 0; place < Math.max(was.length, now.length); place += 1) {
    const [a, b] = [was[place], now[place]];
    if (a === undefined || b === undefined || tell(a) !== tell(b)) {
      return Math.min(a?.time ?? Infinity, b?.time ?? Infinity);
    }
  }
  return null;
}

/**
 * From which time on the present Game build fights a Tactical combat otherwise than it was seen: that of the first entry
 * of the Tactical log or of the Decision trace that is not the same, by the state it took it to, at the time up to which
 * it was seen. Null where it goes as it was seen.
 */
export function otherwiseFrom(
  { log, trace }: Pick<Seen, 'log' | 'trace'>,
  now: Pick<TacticalCombatState, 'log' | 'trace'>,
): number | null {
  const parted = [partedAt(log, now.log, courseOfEntry), partedAt(trace, now.trace ?? [], courseOfTrace)];
  const times = parted.filter((time) => time !== null);
  return times.length === 0 ? null : Math.min(...times);
}

/* What was seen is kept and written into files compressed. */

/** The bytes of a text, compressed as a gzip file is. */
export async function packed(text: string): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The text of bytes that `packed` made. */
export function unpacked(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
