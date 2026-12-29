/**
 * TCOMBAT, Tactical setup seed: all that a Tactical combat is fought again from, as a value of plain JSON and as one line
 * of text. The value holds both sides as whoever starts a Tactical combat supplies them, the Combat map, the seed, the
 * Combat mode, and every Tactical input with its time, those of Placement included. It is made from the state alone, so
 * whoever holds a state can make it at any time, e.g. at the end of a Tactical combat.
 *
 * It names no single Attribute and no single value of the rules: a Combatant and the values are held as the setup gives
 * them, so that what a Combatant is made of can change without a change here.
 *
 * The text is `ts1-` followed by what `compactJson` makes of it, with equal Combatants written once. It fits into a link
 * even for the largest Tactical combats.
 */
import { isRulesVariant, type RulesVariant } from '../../../gdr/index.ts';
import { compactJson, deepEqual, isPermittedSeed, valueOfCompactJson } from '../../../kernel/index.ts';
import { isRejection, reject, type Rejection } from '../../result.ts';
import type { CombatMap, Side } from './map.ts';
import { placeInputs, placesOf, type PlaceInput } from './placing.ts';
import { TICK, type WeaponHandling } from './shots.ts';
import {
  ADVANCE_MAX_TICKS,
  advanceTacticalCombat,
  applyTacticalInput,
  startTacticalCombat,
  type TacticalContent,
} from './tactical-combat.ts';
import {
  COMBAT_MODES,
  isRecord,
  isWhole,
  issue,
  type CombatMode,
  type TacticalAiRules,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalCombatantSetup,
  type TacticalDetectionRules,
  type TacticalInput,
  type TacticalInputRecord,
  type TacticalRules,
  type TacticalStrainRules,
} from './tactical-state.ts';
import { lastingThroughPhases } from './turn-based/lasting.ts';

/**
 * The values of a Tactical combat that are not those of the Game build: of each GDR only the properties whose values are
 * others, so that a later Game build adds its own for the rest.
 */
interface TacticalOwnValues {
  readonly weaponHandlings?: readonly (Partial<WeaponHandling> & { readonly weapon: string })[];
  readonly parameters?: Partial<TacticalRules>;
  readonly aiParameters?: Partial<TacticalAiRules>;
  readonly detectionParameters?: Partial<TacticalDetectionRules>;
  readonly strainParameters?: Partial<TacticalStrainRules>;
}

/** What a Tactical setup seed holds. */
export interface TacticalSetupSeed {
  /** The Game build the Tactical combat was fought with. */
  readonly gameBuild: string;
  /** The Combat map: by its identifier where the Game build holds it, and whole otherwise. */
  readonly map: string | CombatMap;
  readonly agents: readonly TacticalCombatantSetup[];
  readonly enemies: readonly TacticalCombatantSetup[];
  readonly seed: string;
  readonly mode: CombatMode;
  readonly plainView: boolean;
  /** VARIANT: the one whose values the Tactical combat is fought with; absent where they are those of the game. */
  readonly variant?: RulesVariant;
  /** What else is otherwise in it, beside the values of the Variant or of the game. */
  readonly values: TacticalOwnValues;
  /** Every Tactical input with its time, in order: those of Placement and Begin at the time 0, then those of the fight. */
  readonly inputs: readonly TacticalInputRecord[];
}

/** What a Tactical setup seed is made for and fought again with: the values and the Combat maps of a Game build. */
export interface SetupSeedBuild {
  readonly content: TacticalContent;
  readonly maps: readonly CombatMap[];
  readonly gameBuild: string;
}

/** Each GDR of numbers that a setup may give values of, by its name in the setup and in a state. */
const VALUES = [
  ['parameters', 'rules'],
  ['aiParameters', 'ai'],
  ['detectionParameters', 'detection'],
  ['strainParameters', 'strain'],
] as const;

type Held = Pick<TacticalCombatState, (typeof VALUES)[number][1]>;

const isEmpty = (value: object): boolean => Object.keys(value).length === 0;

/** The properties of `held` whose values are not those of `built`. */
function otherThan(held: object, built: object): Record<string, unknown> {
  const of = built as Readonly<Record<string, unknown>>;
  return Object.fromEntries(Object.entries(held).filter(([key, value]) => !deepEqual(value, of[key])));
}

/** The values that a state of a Combat mode holds when it is started with the values `given`. */
const heldBy = (given: Held, mode: CombatMode, { explosives }: TacticalContent): Held =>
  mode === 'turnBased' ? { ...given, ...lastingThroughPhases({ ...given, explosives }) } : given;

/** TacticalOwnValues of a Tactical combat, from what its state holds. */
function ownValuesOf(content: TacticalContent, state: TacticalCombatState): TacticalOwnValues {
  const built = heldBy(content, state.mode, content);
  const other = VALUES.map(([given, held]) => [given, held, otherThan(state[held], built[held])] as const);
  // A Turn-based Tactical combat holds some times as twice what the setup gives: see `lastingThroughPhases`.
  const again = heldBy(
    Object.fromEntries(other.map(([, held, own]) => [held, { ...content[held], ...own }])) as unknown as Held,
    state.mode,
    content,
  );
  const own: Record<string, unknown> = {};
  for (const [given, held, values] of other) {
    const doubled = otherThan(again[held], state[held]);
    if (!isEmpty(values)) {
      own[given] = Object.fromEntries(
        Object.entries(values).map(([key, value]) => [
          key,
          key in doubled && typeof value === 'number' ? value / 2 : value,
        ]),
      );
    }
  }
  const weaponHandlings = state.handlings.flatMap((handling) => {
    const { weapon } = handling;
    const values = otherThan(handling, handlingOf(content, state.mode, weapon) ?? {});
    return isEmpty(values) ? [] : [{ ...values, weapon }];
  });
  return { ...own, ...(weaponHandlings.length > 0 ? { weaponHandlings } : {}) };
}

/** The Weapon handling of the Game build for a Weapon, as a Tactical combat of a Combat mode holds it. */
const handlingOf = (content: TacticalContent, mode: CombatMode, weapon: string): WeaponHandling | undefined =>
  (mode === 'turnBased' ? content.turnBasedHandlings : content.handlings).find(
    (handling) => handling.weapon === weapon,
  );

/** A Combatant of a state as whoever starts a Tactical combat supplies them, without what they were changed in. */
const setupOf = (combatant: TacticalCombatant): TacticalCombatantSetup => ({
  name: combatant.name,
  attributes: combatant.attributes,
  terror: combatant.terror,
  weapon: combatant.weapon,
  armor: combatant.armor,
  explosives: combatant.explosives,
  ...(combatant.spareRounds === null ? {} : { rounds: combatant.spareRounds + combatant.magazine }),
  ...(combatant.invincible === true ? { invincible: true } : {}),
});

/** The same with what the state holds otherwise than `plain`, the Combatant that this setup starts as. */
const setupBeside = (combatant: TacticalCombatant, plain: TacticalCombatant): TacticalCombatantSetup => ({
  ...setupOf(combatant),
  ...(combatant.weaponDamage === plain.weaponDamage ? {} : { effectiveWeaponDamage: combatant.weaponDamage }),
  ...(combatant.effectiveArmor === plain.effectiveArmor ? {} : { effectiveArmor: combatant.effectiveArmor }),
  ...(combatant.healthHundredths === plain.healthHundredths
    ? {}
    : { currentHealth: combatant.healthHundredths / 100 }),
  ...(combatant.exhaustionHundredths === plain.exhaustionHundredths
    ? {}
    : { exhaustion: combatant.exhaustionHundredths / 100 }),
});

const BEGIN: TacticalInputRecord = { time: 0, input: { kind: 'begin' } };

/**
 * What a Tactical combat is fought again from, by its state at any time: during its Placement, in its fight, or after
 * its end. The Place inputs are those that the present places ask for, not those that were made: only Combatants who
 * stand otherwise than the seed drew them have one.
 */
export function tacticalSetupSeedOf(
  { content, maps, gameBuild }: SetupSeedBuild,
  state: TacticalCombatState,
): TacticalSetupSeed | Rejection {
  const first = state.begun ?? state.combatants;
  const sideOf = <T>(side: Side, read: (combatant: TacticalCombatant) => T): T[] =>
    first.filter((combatant) => combatant.side === side).map(read);
  const known = maps.some((map) => map.id === state.map.id && deepEqual(map, state.map));
  const held: TacticalSetupSeed = {
    gameBuild,
    map: known ? state.map.id : state.map,
    agents: sideOf('agents', setupOf),
    enemies: sideOf('enemies', setupOf),
    seed: state.seed,
    mode: state.mode,
    plainView: state.plainView,
    ...(content.variant === undefined ? {} : { variant: content.variant }),
    values: ownValuesOf(content, state),
    inputs: [],
  };
  const setup = setupOfSetupSeed({ content, maps }, held);
  const plain = isRejection(setup) ? setup : startTacticalCombat(content, setup);
  if (isRejection(plain)) {
    return plain;
  }
  const drawn = new Map(plain.combatants.map((combatant) => [combatant.id, combatant]));
  const beside = (combatant: TacticalCombatant): TacticalCombatantSetup =>
    setupBeside(combatant, drawn.get(combatant.id) ?? combatant);
  const drawnPlaces = new Map(placesOf(plain).map((input) => [input.combatant, input]));
  const others = placesOf({ combatants: first }).filter(
    (input) => !deepEqual(input, drawnPlaces.get(input.combatant)),
  );
  return {
    ...held,
    agents: sideOf('agents', beside),
    enemies: sideOf('enemies', beside),
    inputs: [
      ...placeInputs(others, plain).map((input) => ({ time: 0, input })),
      ...(state.begun === null ? [] : [BEGIN]),
      ...state.inputs,
    ],
  };
}

/** The setup that starts the Tactical combat of a Tactical setup seed, or why this Game build has none for it. */
export function setupOfSetupSeed(
  { content, maps }: Pick<SetupSeedBuild, 'content' | 'maps'>,
  held: TacticalSetupSeed,
): TacticalCombatSetup | Rejection {
  const { values } = held;
  let { map } = held;
  if (typeof map === 'string') {
    const named = map;
    const known = maps.find(({ id }) => id === named);
    if (known === undefined) {
      return reject('unknown_combat_map', `The Game build has no Combat map “${named}”.`);
    }
    map = known;
  }
  const given = VALUES.flatMap(([name, state]) => {
    const own = values[name];
    return own === undefined ? [] : [[name, { ...content[state], ...own }]];
  });
  return {
    map,
    agents: held.agents,
    enemies: held.enemies,
    seed: held.seed,
    variant: held.variant ?? null,
    mode: held.mode,
    plainView: held.plainView,
    ...(Object.fromEntries(given) as Partial<TacticalCombatSetup>),
    ...(values.weaponHandlings === undefined
      ? {}
      : {
          weaponHandlings: values.weaponHandlings.map(
            (own) => ({ ...handlingOf(content, held.mode, own.weapon), ...own }) as WeaponHandling,
          ),
        }),
  };
}

/**
 * Fights the Tactical combat of a Tactical setup seed again: the state at the time `until`, after every Tactical input made
 * by then, or without it at the end of the Tactical combat, or where it stands still because a side that somebody plays
 * by hand waits for them. A Tactical input that the rules no longer allow at its time is the rejection of it. With `trace`
 * the state keeps a Decision trace, which changes nothing of the fight. `each`, where given, is handed the state after
 * each Tick, as `advanceTacticalCombat` hands it.
 */
export function foughtAgain(
  build: Pick<SetupSeedBuild, 'content' | 'maps'>,
  held: TacticalSetupSeed,
  until: number | null = null,
  trace = false,
  each?: (state: TacticalCombatState) => void,
): TacticalCombatState | Rejection {
  const { content } = build;
  // Each state is handed on as one that the engine made, so that no step of it checks it again.
  const made = (next: TacticalCombatState | Rejection): TacticalCombatState | Rejection =>
    isRejection(next) ? next : issue(next, content);
  const setup = setupOfSetupSeed(build, held);
  let state = isRejection(setup) ? setup : made(startTacticalCombat(content, { ...setup, trace }));
  for (const { time, input } of held.inputs) {
    if (isRejection(state) || (until !== null && time > until)) {
      break;
    }
    if (time > state.time) {
      state = made(advanceTacticalCombat(content, state, (time - state.time) / TICK, undefined, each));
    }
    state = isRejection(state) ? state : made(applyTacticalInput(content, state, input));
  }
  if (isRejection(state) || state.stage !== 'fight') {
    return state;
  }
  const ticks = until === null ? ADVANCE_MAX_TICKS : Math.max(0, (until - state.time) / TICK);
  return made(advanceTacticalCombat(content, state, ticks, undefined, each));
}

/* The text of a Tactical setup seed. */

const PREFIX = 'ts1-';
const ANY_FORMAT = /^ts\d+-/;

/** Several Combatants in a row that are equal but for their names: the place of what they are, and their names. */
type Run = [number, ...string[]];

/** The Combatants of a side, with each that is equal to another but for the name told once in `kinds`. */
function runsOf(
  side: readonly TacticalCombatantSetup[],
  kinds: object[],
  places: Map<string, number>,
): Run[] {
  const runs: Run[] = [];
  for (const { name, ...kind } of side) {
    const key = JSON.stringify(kind);
    let place = places.get(key);
    if (place === undefined) {
      place = kinds.push(kind) - 1;
      places.set(key, place);
    }
    const last = runs.at(-1);
    if (last !== undefined && last[0] === place) {
      last.push(name);
    } else {
      runs.push([place, name]);
    }
  }
  return runs;
}

/** The Combatants of a side as `runsOf` told them, or null. */
function sideOfRuns(value: unknown, kinds: readonly unknown[]): TacticalCombatantSetup[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const side: TacticalCombatantSetup[] = [];
  for (const run of value as unknown[]) {
    const [place, ...names] = Array.isArray(run) ? (run as unknown[]) : [];
    const kind = typeof place === 'number' ? kinds[place] : undefined;
    if (!isRecord(kind) || !names.every((name) => typeof name === 'string')) {
      return null;
    }
    // What a Combatant holds is read when the Tactical combat is started, as that of every setup is.
    side.push(...names.map((name) => ({ name, ...kind }) as unknown as TacticalCombatantSetup));
  }
  return side;
}

/** A Place input as a list: the Combatant, their Tile, their Facing, whether they are Kneeling, and their Lean or 0. */
const placeTold = ({ combatant, tile, facing, kneeling, lean }: PlaceInput): unknown[] => [
  combatant,
  tile.x,
  tile.y,
  facing,
  kneeling === true ? 1 : 0,
  lean ?? 0,
];

function placeOf(value: unknown): TacticalInputRecord | null {
  if (!Array.isArray(value) || value.length !== 6) {
    return null;
  }
  const [combatant, x, y, facing, kneeling, lean] = value as unknown[];
  return {
    time: 0,
    input: {
      kind: 'place',
      combatant,
      tile: { x, y },
      facing,
      kneeling: kneeling === 1,
      lean: lean === 0 ? null : lean,
    } as unknown as TacticalInput,
  };
}

function inputOf(value: unknown): TacticalInputRecord | null {
  const [time, input] = Array.isArray(value) ? (value as unknown[]) : [];
  return isWhole(time, 0, Number.MAX_SAFE_INTEGER) && isRecord(input) && typeof input['kind'] === 'string'
    ? { time, input: input as unknown as TacticalInput }
    : null;
}

/** TCOMBAT, Tactical setup seed: the text of one. */
export function encodeTacticalSetupSeed(held: TacticalSetupSeed): string {
  const kinds: object[] = [];
  const places = new Map<string, number>();
  const begun = held.inputs.findIndex(({ input }) => input.kind !== 'place');
  const placed = held.inputs.slice(0, begun < 0 ? held.inputs.length : begun);
  // Only a setup of more than two million characters is too long, which no Combat map and no fight come near.
  return `${PREFIX}${compactJson({
    b: held.gameBuild,
    m: held.map,
    c: held.mode,
    v: held.plainView ? 1 : 0,
    s: held.seed,
    a: runsOf(held.agents, kinds, places),
    e: runsOf(held.enemies, kinds, places),
    k: kinds,
    o: held.values,
    p: placed.map(({ input }) => placeTold(input as PlaceInput)),
    i: held.inputs.slice(placed.length).map(({ time, input }) => [time, input]),
    ...(held.variant === undefined ? {} : { w: held.variant }),
  })}`;
}

/** Whether a text is meant as a Tactical setup seed. */
export const isTacticalSetupSeedText = (text: string): boolean => ANY_FORMAT.test(text.trim());

const damaged = (): Rejection =>
  reject(
    'tactical_setup_seed_damaged',
    'This Tactical setup seed is damaged, e.g. because a part of it was not copied.',
  );

/** TCOMBAT, Tactical setup seed: what a text holds, or a rejection of one that is damaged or is none of this format. */
export function decodeTacticalSetupSeed(text: string): TacticalSetupSeed | Rejection {
  const given = text.trim();
  if (!given.startsWith(PREFIX)) {
    return isTacticalSetupSeedText(given)
      ? reject(
          'tactical_setup_seed_of_another_format',
          'This Tactical setup seed is of a format that this Game build does not read.',
        )
      : reject('not_a_tactical_setup_seed', 'This text is no Tactical setup seed.');
  }
  const parsed = valueOfCompactJson(given.slice(PREFIX.length));
  if (!isRecord(parsed)) {
    return damaged();
  }
  const {
    b: gameBuild,
    m: map,
    c: mode,
    v: plainView,
    s: seed,
    a,
    e,
    k,
    o: values,
    p,
    i,
    w: variant,
  } = parsed;
  const kinds: readonly unknown[] = Array.isArray(k) ? (k as unknown[]) : [];
  const agents = sideOfRuns(a, kinds);
  const enemies = sideOfRuns(e, kinds);
  const placed = Array.isArray(p) ? (p as unknown[]).map(placeOf) : [null];
  const made = Array.isArray(i) ? (i as unknown[]).map(inputOf) : [null];
  const inputs = [...placed, ...made].filter((record) => record !== null);
  if (
    typeof gameBuild !== 'string' ||
    (typeof map !== 'string' && !isRecord(map)) ||
    !COMBAT_MODES.some((each) => each === mode) ||
    !isPermittedSeed(seed) ||
    !isRecord(values) ||
    (variant !== undefined && !isRulesVariant(variant)) ||
    agents === null ||
    enemies === null ||
    inputs.length < placed.length + made.length ||
    made.some((record, place) => (record?.time ?? 0) < (made[place - 1]?.time ?? 0))
  ) {
    return damaged();
  }
  return {
    gameBuild,
    map: map as string | CombatMap,
    agents,
    enemies,
    seed,
    mode: mode as CombatMode,
    plainView: plainView === 1,
    ...(variant === undefined ? {} : { variant }),
    values: values,
    inputs,
  };
}
