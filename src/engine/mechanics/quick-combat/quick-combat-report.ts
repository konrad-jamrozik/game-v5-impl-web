/**
 * QCOMBAT: Quick combats that belong to no Campaign: one of them with all that a replay of it shows, how many of many
 * end in each Combat outcome, and the Combat rating of each side before any is fought. None of them keeps anything.
 */
import { isPermittedSeed } from '../../../kernel/index.ts';
import type { MissionSiteArchetypeGdr } from '../../../gdr/index.ts';
import { GAME_BUILD } from '../../game-build.ts';
import { isRejection, reject, type Rejection } from '../../result.ts';
import type { CombatOutcome } from '../../state/types.ts';
import { ratingOfPerson } from '../combat/combat-rating.ts';
import { averageLevel, type Attributes } from '../tactical-combat/attributes.ts';
import type { CombatantResult, TacticalCombatResult } from '../tactical-combat/combat-result.ts';
import type { Side } from '../tactical-combat/map.ts';
import { decodeTacticalSetupSeed, encodeTacticalSetupSeed } from '../tactical-combat/setup-seed.ts';
import { suppliedOf } from '../tactical-combat/tactical-combat.ts';
import { isRecord } from '../tactical-combat/tactical-state.ts';
import { onTheirGround } from '../missions/missions.ts';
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
   * COMBAT, Combat rating, and MISSION, Ground factor: that of each side at Combat start, and after each Combat round,
   * the Enemies' on the ground of the Combat map, as `quickCombatRatingsOf` gives them before the Quick combat.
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

/** A Quick combat is fought in no time that passes for whoever leads the Agents: it takes Begin alone. */
const BEGIN_ALONE = [{ time: 0, input: { kind: 'begin' } }] as const;

/** Who fights, as a Tactical setup seed names them: from its text, or from a value of the same form. */
function setupOfValue(value: unknown): QuickSetup | Rejection {
  if (typeof value === 'string') {
    return decodeTacticalSetupSeed(value);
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

const setupSeedOf = (setup: QuickSetup): string =>
  encodeTacticalSetupSeed({
    gameBuild: GAME_BUILD,
    map: setup.map,
    agents: setup.agents,
    enemies: setup.enemies,
    seed: setup.seed,
    mode: 'simultaneous',
    plainView: false,
    values: {},
    inputs: BEGIN_ALONE,
  });

/** Everybody of both sides, as a Quick combat starts with them. */
function everybodyOf({ content }: QuickBuild, setup: QuickSetup) {
  const { rules } = content;
  const agents = suppliedOf(setup.agents, 'agents', Infinity, content.handlings, content, {
    rules,
    mode: 'simultaneous',
  });
  const enemies = isRejection(agents)
    ? agents
    : suppliedOf(setup.enemies, 'enemies', Infinity, content.handlings, content, {
        rules,
        mode: 'simultaneous',
      });
  return isRejection(agents) ? agents : isRejection(enemies) ? enemies : { agents, enemies };
}

/** MISSION, Ground factor: the ratings of two sides with that of the Enemies on the ground of a Mission's Combat map. */
function onGroundOf(
  archetypes: readonly MissionSiteArchetypeGdr[],
  map: string,
  { agents, enemies }: Readonly<Record<Side, number>>,
): Readonly<Record<Side, number>> {
  const site = archetypes.find(({ combatMap }) => combatMap === map);
  return { agents, enemies: site === undefined ? enemies : onTheirGround(enemies, site) };
}

/** Fights one Quick combat, and tells all that a replay of it shows. */
export function quickCombatReportOf(
  build: QuickBuild,
  archetypes: readonly MissionSiteArchetypeGdr[],
  value: unknown,
): QuickCombatReport | Rejection {
  const setup = setupOfValue(value);
  if (isRejection(setup)) {
    return setup;
  }
  const everybody = everybodyOf(build, setup);
  if (isRejection(everybody)) {
    return everybody;
  }
  const fought = foughtQuickly(build, setup, true);
  if (isRejection(fought)) {
    return fought;
  }
  const { result, record } = fought;
  const map = mapOfQuickSetup(setup);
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
    setupSeed: setupSeedOf(setup),
    map,
    seed: setup.seed,
    result,
    combatants,
    ratings: [
      { agents: atStart('agents'), enemies: atStart('enemies') },
      ...record.rounds.map(({ ratings }) => ratings),
    ].map((ratings) => onGroundOf(archetypes, map, ratings)),
    record,
  };
}

/**
 * Fights `count` Quick combats of the same two sides, number `i` of them with the seed `<seed>#<i>`, and adds up how they
 * ended.
 */
export function quickCombatTotalsOf(
  build: QuickBuild,
  value: unknown,
  count: unknown,
): QuickCombatTotals | Rejection {
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1 || count > QUICK_COMBATS_MOST) {
    return reject(
      'invalid_count',
      `The number of Quick combats is a whole number from 1 to ${QUICK_COMBATS_MOST}.`,
      'invalid_input',
    );
  }
  const setup = setupOfValue(value);
  if (isRejection(setup)) {
    return setup;
  }
  const outcomes: Record<CombatOutcome, number> = { Won: 0, Retreated: 0, Wiped: 0 };
  const fallen = { agents: { dead: 0, incapacitated: 0 }, enemies: { dead: 0, incapacitated: 0 } };
  for (let i = 1; i <= count; i += 1) {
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

/**
 * COMBAT, Combat rating, and MISSION, Ground factor: the Combat rating of each side before a Quick combat, that of the
 * Enemies on their ground where the Combat map is that of a Mission site.
 */
export function quickCombatRatingsOf(
  build: QuickBuild,
  archetypes: readonly MissionSiteArchetypeGdr[],
  value: unknown,
): Readonly<Record<Side, number>> | Rejection {
  const setup = setupOfValue(value);
  const everybody = isRejection(setup) ? setup : everybodyOf(build, setup);
  if (isRejection(setup) || isRejection(everybody)) {
    return isRejection(setup) ? setup : (everybody as Rejection);
  }
  const ratingOf = (side: Side): number =>
    everybody[side].reduce(
      (sum, { attributes, weapon, explosives, healthHundredths, effectiveArmor, exhaustionHundredths }) =>
        sum +
        ratingOfPerson(
          {
            attributes,
            weapon,
            explosives,
            healthHundredths,
            armorPoints: effectiveArmor,
            exactExhaustionHundredths: exhaustionHundredths,
          },
          build.content.rating,
        ),
      0,
    );
  return onGroundOf(archetypes, mapOfQuickSetup(setup), {
    agents: ratingOf('agents'),
    enemies: ratingOf('enemies'),
  });
}
