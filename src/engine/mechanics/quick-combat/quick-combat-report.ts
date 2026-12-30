/**
 * QCOMBAT: Quick combats that belong to no Campaign: one of them with all that a replay of it shows, how many of many
 * end in each Combat outcome, and what is foretold of them before any is fought: the Combat rating of each side, and the
 * odds of the Agents. None of them keeps anything.
 */
import { isPermittedSeed } from '../../../kernel/index.ts';
import { GAME_BUILD } from '../../game-build.ts';
import { isRejection, reject, type Rejection } from '../../result.ts';
import type { CombatOutcome } from '../../state/types.ts';
import { ratingOfSide } from '../combat/combat-rating.ts';
import { averageLevel, type Attributes } from '../tactical-combat/attributes.ts';
import type { CombatantResult, TacticalCombatResult } from '../tactical-combat/combat-result.ts';
import type { Side } from '../tactical-combat/map.ts';
import { decodeTacticalSetupSeed, encodeTacticalSetupSeed } from '../tactical-combat/setup-seed.ts';
import { ratedOf, suppliedSidesOf } from '../tactical-combat/supplied-sides.ts';
import { isRecord } from '../tactical-combat/tactical-state.ts';
import {
  foughtQuickly,
  mapOfQuickSetup,
  type QuickBuild,
  type QuickRecord,
  type QuickSetup,
} from './quick-combat.ts';

/** Somebody who fought in a Quick combat. */
export interface QuickCombatant {
  readonly side: Side;
  readonly name: string;
  readonly attributes: Attributes;
  /** Their Average level, in hundredths. */
  readonly averageLevel: number;
  readonly mostHealthHundredths: number;
  /** References to a Weapon GDR and an Armor GDR. */
  readonly weapon: string;
  readonly armor: string;
}

/** A Quick combat with all that a replay of it shows. */
export interface QuickCombatReport {
  /** TCOMBAT, Tactical setup seed: what the same two sides fight a Tactical combat from. */
  readonly setupSeed: string;
  /** The `id` of the Combat map on whose numbers it was fought. */
  readonly map: string;
  readonly seed: string;
  readonly result: TacticalCombatResult;
  /** The Agents and then the Enemies, each side in the order in which it was supplied, as `record` counts them. */
  readonly combatants: readonly QuickCombatant[];
  /**
   * COMBAT, Combat rating: that of each side at Combat start, as `quickCombatRatingsOf` gives them before the Quick combat,
   * and after each Combat round.
   */
  readonly ratings: readonly Readonly<Record<Side, number>>[];
  readonly record: QuickRecord;
}

/** How many of some Quick combats of the same two sides ended in each Combat outcome, and what they cost. */
export interface QuickCombatTotals {
  readonly fought: number;
  readonly outcomes: Readonly<Record<CombatOutcome, number>>;
  /** How many of each side were dead, and how many Incapacitated, as they ended, over all of them. */
  readonly fallen: Readonly<Record<Side, { readonly dead: number; readonly incapacitated: number }>>;
}

/** The most Quick combats that are fought in one call. */
export const QUICK_COMBATS_MOST = 10_000;

/** QCOMBAT, Quick win rate: of how many Quick combats the wins are counted. */
export const RATE_COMBATS = 200;

/** QCOMBAT, Quick win rate: the seed from which they get theirs, whoever fights where, so that the luck stays the same. */
export const RATE_SEED = 'odds';

/** A Quick combat is fought in no time that passes for whoever leads the Agents: it takes Begin alone. */
const BEGIN_ALONE = [{ time: 0, input: { kind: 'begin' } }] as const;

/** Who fights, as a Tactical setup seed names them: from its text, or from a value of the same form. */
export function quickSetupOf(value: unknown): QuickSetup | Rejection {
  if (typeof value === 'string') {
    const held = decodeTacticalSetupSeed(value);
    return isRejection(held) ? held : { ...held, variant: held.variant ?? null };
  }
  if (!isRecord(value) || typeof value['map'] !== 'string' || !isPermittedSeed(value['seed'])) {
    return reject(
      'malformed_setup',
      'A Quick combat is fought from a Tactical setup seed, or from its agents, enemies, map, and seed.',
      'invalid_input',
    );
  }
  // What each side holds is read when the Quick combat is fought, as that of a Tactical combat is.
  return value as unknown as QuickSetup;
}

const setupSeedOf = ({ content: { variant } }: QuickBuild, setup: QuickSetup): string =>
  encodeTacticalSetupSeed({
    gameBuild: GAME_BUILD,
    map: setup.map,
    agents: setup.agents,
    enemies: setup.enemies,
    seed: setup.seed,
    mode: 'simultaneous',
    plainView: false,
    ...(variant === undefined ? {} : { variant }),
    values: {},
    inputs: BEGIN_ALONE,
  });

/** Fights one Quick combat, and tells all that a replay of it shows. */
export function quickCombatReportOf(build: QuickBuild, setup: QuickSetup): QuickCombatReport | Rejection {
  const everybody = suppliedSidesOf(build.content, setup);
  if (isRejection(everybody)) {
    return everybody;
  }
  const fought = foughtQuickly(build, setup, true);
  if (isRejection(fought)) {
    return fought;
  }
  const { result, record } = fought;
  const combatants = (['agents', 'enemies'] as const).flatMap((side) =>
    everybody[side].map((person) => ({
      side,
      name: person.name,
      attributes: person.attributes,
      averageLevel: averageLevel(person.attributes),
      mostHealthHundredths: person.mostHealthHundredths,
      weapon: person.weapon,
      armor: person.armor,
    })),
  );
  const atStart = (side: Side): number =>
    record.start.reduce((sum, { rating }, index) => sum + (combatants[index]?.side === side ? rating : 0), 0);
  return {
    setupSeed: setupSeedOf(build, setup),
    map: mapOfQuickSetup(setup),
    seed: setup.seed,
    result,
    combatants,
    ratings: [
      { agents: atStart('agents'), enemies: atStart('enemies') },
      ...record.rounds.map(({ ratings }) => ratings),
    ],
    record,
  };
}

/** A whole number of at least 1. */
const isPositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;

/**
 * Fights `count` Quick combats of the same two sides, from number `first` on, number `i` of them with the seed
 * `<seed>#<i>`, and adds up how they ended. So many of them can be fought in parts, by several threads.
 */
export function quickCombatTotalsOf(
  build: QuickBuild,
  setup: QuickSetup,
  count: unknown,
  first: unknown = 1,
): QuickCombatTotals | Rejection {
  if (!isPositive(count) || count > QUICK_COMBATS_MOST || !isPositive(first)) {
    return reject(
      'invalid_count',
      `The number of Quick combats is a whole number from 1 to ${QUICK_COMBATS_MOST}, and they are counted from 1.`,
      'invalid_input',
    );
  }
  const outcomes: Record<CombatOutcome, number> = { Won: 0, Retreated: 0, Wiped: 0 };
  const fallen = { agents: { dead: 0, incapacitated: 0 }, enemies: { dead: 0, incapacitated: 0 } };
  for (let i = first; i < first + count; i += 1) {
    const fought = foughtQuickly(build, { ...setup, seed: `${setup.seed}#${i}` });
    if (isRejection(fought)) {
      return fought;
    }
    const { result } = fought;
    outcomes[result.outcome] += 1;
    for (const side of ['agents', 'enemies'] as const) {
      const have = (condition: CombatantResult['condition']): number =>
        result[side].filter((each) => each.condition === condition).length;
      fallen[side].dead += have('dead');
      fallen[side].incapacitated += have('incapacitated');
    }
  }
  return { fought: count, outcomes, fallen };
}

/** COMBAT, Combat rating: that of each side before a Quick combat. */
export function quickCombatRatingsOf(
  build: QuickBuild,
  setup: QuickSetup,
): Readonly<Record<Side, number>> | Rejection {
  const everybody = suppliedSidesOf(build.content, setup);
  if (isRejection(everybody)) {
    return everybody;
  }
  const { rating } = build.content;
  return {
    agents: ratingOfSide(everybody.agents.map(ratedOf), rating),
    enemies: ratingOfSide(everybody.enemies.map(ratedOf), rating),
  };
}
