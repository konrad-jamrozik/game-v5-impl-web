/**
 * QCOMBAT: a Quick combat of the Quick combat simulator, with all that a replay of it shows, and the Combat rating of each
 * side before it. It belongs to no Campaign, and nothing is kept of it.
 */
import { isPermittedSeed } from '../../../kernel/index.ts';
import { GAME_BUILD } from '../../game-build.ts';
import { isRejection, reject, type Rejection } from '../../result.ts';
import { ratingOfSide } from '../combat/combat-rating.ts';
import { averageLevel, type Attributes } from '../tactical-combat/attributes.ts';
import type { TacticalCombatResult } from '../tactical-combat/combat-result.ts';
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
