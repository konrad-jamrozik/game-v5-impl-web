/**
 * TREC: what the game keeps of one Tactical combat by itself, a Tactical recording, and the Flags that mark moments of
 * it. It holds the Tactical setup seed, from which the Tactical combat is fought again, and what a list tells of it. What
 * was seen of it is larger and kept apart; see `seen.ts`. Nothing here reads a browser.
 */
import {
  SIDES,
  TIME_UNIT,
  compactJson,
  decodeTacticalSetupSeed,
  type CombatMode,
  type CombatOutcome,
  type FightRecord,
  type Side,
  type TacticalCombatState,
  type TacticalSetupSeed,
  valueOfCompactJson,
} from '../../engine/index.ts';
import { SIMULATOR_QUERIES, type Simulator } from '../addresses.ts';

/** CSIM, Camera: where the camera of a Map view stands. East is +x, and south is +z, in metres. */
export interface CameraState {
  /** The point of the floor the camera looks at. */
  readonly targetX: number;
  readonly targetZ: number;
  /** The side the camera stands on, as an angle in radians from east toward south: 0 is east, a quarter turn south. */
  readonly azimuth: number;
  /** How many metres the height of the Map view shows, across the camera's line of sight. */
  readonly viewHeight: number;
}

/** TREC, Flags: one moment of a Tactical combat that the Game designer marked. */
export interface Flag {
  /** When it was set, as an ISO time, by which it is told apart from the others of its Tactical recording. */
  readonly set: string;
  /** The time of the Tactical combat, in Ticks. */
  readonly time: number;
  readonly note: string;
  /** The Combatants who were selected, the selected Combatant first. */
  readonly selected: readonly string[];
  /** Where the camera of the Map view stood, which tells what the Game designer looked at; null without a Map view. */
  readonly camera: CameraState | null;
  /** How everybody stood at that time; see `markOf`. */
  readonly mark: string;
}

/** TREC, What is recorded: what the game finds in a Tactical combat once it has fought it again. */
export type Findings = Pick<FightRecord, 'rounds' | 'won' | 'nonsense'> & {
  /** Those who stopped being Able to fight, in the order in which they did. */
  readonly fell: readonly {
    readonly id: string;
    readonly name: string;
    readonly side: Side;
    readonly round: number;
    readonly time: number;
    /** The name of whoever brought them down; null where nobody did. */
    readonly by: string | null;
  }[];
};

/** The screens on which a Tactical combat is recorded. */
export type RecordedOn = Extract<Simulator, 'combatSimulator' | 'tacticsSimulator' | 'testSuite'>;

export interface TacticalRecording {
  readonly format: typeof RECORDING_FORMAT;
  /** The time it was made at and a few random letters, e.g. "20261227-074213-k3f9"; its file is named after it. */
  readonly id: string;
  /** When the Tactical combat was begun, as an ISO time. */
  readonly begun: string;
  readonly screen: RecordedOn;
  /** What it was fought on: the name of the Combat map, of the Drill, or of the fight of the Tactical AI test suite. */
  readonly ground: string;
  /**
   * The Combat of the Autopilot simulator that it is, by its whole name, e.g. "20261228-212400-k3f9-7/12", by which what
   * was seen of it is found; none for any other Tactical combat.
   */
  readonly combat?: string;
  /** The text of its Tactical setup seed, and what that says of it. */
  readonly setup: string;
  readonly gameBuild: string;
  readonly mode: CombatMode;
  readonly seed: string;
  readonly sides: Readonly<Record<Side, readonly NamedKind[]>>;
  /**
   * The time up to which it was fought, in Ticks, how everybody then stood, and its Combat outcome once it had ended. How
   * everybody stood is empty where nobody told it, i.e. in the Tactical combat of a Mission, which no screen showed.
   */
  readonly time: number;
  readonly mark: string;
  readonly outcome: CombatOutcome | null;
  readonly flags: readonly Flag[];
  /** Null until the game has fought it again, which it does by itself; see `recordings.ts`. */
  readonly findings: Findings | null;
  /** The Game build that tried that last and fought it otherwise than it was recorded; null where none did. */
  readonly otherwise: string | null;
}

export const RECORDING_FORMAT = 1;

/** Several Combatants of a side with one name but for its number, e.g. "Marksman 1" and "Marksman 2". */
export interface NamedKind {
  readonly name: string;
  readonly count: number;
}

/** The name of a Combatant without its number, which is mostly that of their Combatant archetype. */
export const kindOfName = (name: string): string => name.replace(/\s+\d+$/, '');

/** The Combatants of a side by their names without the numbers, in the order in which they first come. */
function kindsOf(names: readonly string[]): readonly NamedKind[] {
  const counts = new Map<string, number>();
  for (const name of names) {
    const kind = kindOfName(name);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count }));
}

/** What of a Tactical recording its Tactical setup seed says. */
export const toldBySetup = ({
  gameBuild,
  mode,
  seed,
  agents,
  enemies,
}: TacticalSetupSeed): Pick<TacticalRecording, 'gameBuild' | 'mode' | 'seed' | 'sides'> => ({
  gameBuild,
  mode,
  seed,
  sides: {
    agents: kindsOf(agents.map(({ name }) => name)),
    enemies: kindsOf(enemies.map(({ name }) => name)),
  },
});

/** A few letters that another text hardly ever has. */
export function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let place = 0; place < text.length; place += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(place), 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * How everybody stands in a state, made short. Two courses of a Tactical combat that are the same up to a time have the
 * same one then, and two that are not hardly ever do.
 */
export const markOf = ({ combatants }: Pick<TacticalCombatState, 'combatants'>): string =>
  shortHash(
    combatants
      .map(({ tile, facing, kneeling, condition }) => [tile.x, tile.y, facing, kneeling, condition].join())
      .join(';'),
  );

/** The identifier of a Tactical recording made at `now`: the time by the clock of the computer, and random letters. */
export function recordingId(now: Date, random: number): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  const day = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  const time = `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  return `${day}-${time}-${Math.floor(random * 36 ** 4)
    .toString(36)
    .padStart(4, '0')}`;
}

const ID = /^\d{8}-\d{6}-[0-9a-z]{4}$/;

/** The Flags of a Tactical recording in the order of their times. */
export const inOrder = (flags: readonly Flag[]): readonly Flag[] =>
  [...flags].sort((a, b) => a.time - b.time || a.set.localeCompare(b.set));

/* Reading a Tactical recording from outside, e.g. from a file or a link. */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isMoment = (value: unknown): value is string => isText(value) && !Number.isNaN(Date.parse(value));

const RECORDED_ON: readonly RecordedOn[] = ['combatSimulator', 'tacticsSimulator', 'testSuite'];
/** What a Tactical recording that was made before 2026-12-28 calls the Combat simulator. */
const FORMER_COMBAT_SIMULATOR = 'combatSimulatorV2';
const OUTCOMES: Readonly<Record<CombatOutcome, true>> = { Won: true, Wiped: true, Retreated: true };

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The camera that a value holds, to a hundredth, which is all that a Flag tells of it; null where it holds none. */
export function cameraOf(value: unknown): CameraState | null {
  if (!isRecord(value)) {
    return null;
  }
  const { targetX, targetZ, azimuth, viewHeight } = value;
  if (!isNumber(targetX) || !isNumber(targetZ) || !isNumber(azimuth) || !isNumber(viewHeight)) {
    return null;
  }
  const short = (number: number): number => Math.round(100 * number) / 100;
  return viewHeight < 1
    ? null
    : {
        targetX: short(targetX),
        targetZ: short(targetZ),
        azimuth: short(azimuth),
        viewHeight: short(viewHeight),
      };
}

function flagOf(value: unknown): Flag | null {
  if (!isRecord(value)) {
    return null;
  }
  const { set, time, note, selected, mark } = value;
  return isMoment(set) &&
    isTime(time) &&
    isText(note) &&
    isText(mark) &&
    Array.isArray(selected) &&
    (selected as unknown[]).every(isText)
    ? { set, time, note, selected: selected as readonly string[], camera: cameraOf(value['camera']), mark }
    : null;
}

/** What a value holds of the findings; null where it holds none, or none whole. */
function findingsOf(value: unknown): Findings | null {
  if (!isRecord(value) || !isTime(value['rounds'])) {
    return null;
  }
  const { nonsense, fell } = value;
  const told = (list: unknown): boolean =>
    Array.isArray(list) &&
    (list as unknown[]).every(
      (one) =>
        isRecord(one) &&
        isTime(one['time']) &&
        isTime(one['round']) &&
        SIDES.some((side) => side === one['side']),
    );
  return told(nonsense) && told(fell) ? (value as unknown as Findings) : null;
}

/** The Tactical recording that a value holds, or null where it holds none that this Game build reads. */
export function recordingOf(value: unknown): TacticalRecording | null {
  if (!isRecord(value) || value['format'] !== RECORDING_FORMAT) {
    return null;
  }
  const { id, begun, ground, setup, time, mark, outcome } = value;
  const screen = value['screen'] === FORMER_COMBAT_SIMULATOR ? 'combatSimulator' : value['screen'];
  const held = isText(setup) ? decodeTacticalSetupSeed(setup) : null;
  const flags = Array.isArray(value['flags']) ? (value['flags'] as unknown[]).map(flagOf) : [null];
  if (
    held === null ||
    !held.ok ||
    !isText(id) ||
    !ID.test(id) ||
    !isMoment(begun) ||
    !RECORDED_ON.some((each) => each === screen) ||
    !isText(ground) ||
    !isTime(time) ||
    !isText(mark) ||
    (outcome !== null && !(isText(outcome) && Object.hasOwn(OUTCOMES, outcome))) ||
    flags.includes(null)
  ) {
    return null;
  }
  return {
    format: RECORDING_FORMAT,
    id,
    begun,
    screen: screen as RecordedOn,
    ground,
    ...(isText(value['combat']) ? { combat: value['combat'] } : {}),
    setup: setup as string,
    ...toldBySetup(held.value),
    time,
    mark,
    outcome: outcome as CombatOutcome | null,
    flags: flags as readonly Flag[],
    findings: findingsOf(value['findings']),
    otherwise: isText(value['otherwise']) ? value['otherwise'] : null,
  };
}

/* Links: everything a link holds stands after its "#", which a browser never sends to the server. */

/**
 * TREC, Coming back to a fight: the end of the address at which the game opens a Tactical recording at a time, in any
 * browser: what the list tells of it, its Flags, and the Tactical setup seed, from which that browser fights it again.
 */
export function recordingAddress(recording: TacticalRecording, time: number): string {
  const { format, id, begun, screen, ground, combat, time: end, mark, outcome, flags } = recording;
  const about = { format, id, begun, screen, ground, time: end, mark, outcome, flags };
  const named = new URLSearchParams({
    fight: recording.setup,
    about: compactJson(combat === undefined ? about : { ...about, combat }),
    at: String(time / TIME_UNIT),
  });
  return `?${SIMULATOR_QUERIES.combatSimulator}#${named.toString()}`;
}

/** What the part of an address after its "#" holds of a Tactical recording. */
type RecordingLink =
  | { readonly kind: 'none' }
  | { readonly kind: 'damaged' }
  | { readonly kind: 'recording'; readonly recording: TacticalRecording; readonly time: number };

export function recordingOfAddress(hash: string): RecordingLink {
  const named = new URLSearchParams(hash.replace(/^#/, ''));
  const setup = named.get('fight');
  if (setup === null) {
    return { kind: 'none' };
  }
  const about = valueOfCompactJson(named.get('about') ?? '');
  const recording = isRecord(about) ? recordingOf({ ...about, setup }) : null;
  const at = Number(named.get('at') ?? 0);
  return recording === null
    ? { kind: 'damaged' }
    : { kind: 'recording', recording, time: at >= 0 ? Math.round(at * TIME_UNIT) : 0 };
}
