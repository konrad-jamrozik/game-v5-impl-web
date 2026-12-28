/**
 * Results of the Tactical combats of Missions that nobody fights, because a real one takes from a second to more than a
 * minute: those that a test decides by itself, and those that a test of many Turns has decided at once.
 */
import { averageLevel, allAt, mostHealthOf } from '../../src/engine/mechanics/combat-v2/attributes.ts';
import type {
  CombatantResult,
  TacticalCombatResult,
} from '../../src/engine/mechanics/combat-v2/combat-result.ts';
import { decodeTacticalSetupSeed } from '../../src/engine/mechanics/combat-v2/setup-seed.ts';
import {
  conditionOf,
  type TacticalCombatantSetup,
  type TacticalCondition,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { personOfAgent, personOfEnemy, type Person } from '../../src/engine/mechanics/agents/agents.ts';
import type { MissionFight } from '../../src/engine/mechanics/missions/mission-fight.ts';
import { isRejection } from '../../src/engine/result.ts';
import type { CombatOutcome } from '../../src/engine/state/types.ts';
import { bootstrapGdrCatalog, type GdrCatalog } from '../../src/gdr/index.ts';
import { must, seedRng, uniformInt } from '../../src/kernel/index.ts';

/** What a test decides of how one Combatant comes out of the Tactical combat of a Mission. */
export interface Fate {
  /** The Health they lose, in points; whoever is dead loses all of it. */
  readonly healthLost?: number;
  /** The exhaustion that the Tactical combat costs them, in points; by default none. */
  readonly exhaustion?: number;
  readonly condition?: TacticalCondition;
  /** Of one who is dead: who killed them, by default the first of the other side; null for a burn. */
  readonly killedBy?: string | null;
  /** How many rounds they shoot, and how many of each Explosive they use; by default none. */
  readonly shot?: number;
  readonly used?: Readonly<Record<string, number>>;
}

/** What somebody has left of what they carry, by the identifier of each Explosive. */
const leftOf = (
  explosives: Readonly<Record<string, number>>,
  used: Readonly<Record<string, number>>,
): Record<string, number> =>
  Object.fromEntries(
    Object.entries(explosives).flatMap(([id, count]) => {
      const left = count - (used[id] ?? 0);
      return left > 0 ? [[id, left]] : [];
    }),
  );

/** How the Tactical combat of a Mission ends, decided by a test. */
export type Fight = (fight: MissionFight, gdrs: GdrCatalog) => TacticalCombatResult;

/** How long a decided Tactical combat takes, in Ticks. */
export const DECIDED_TIME = 500;

/**
 * A Tactical combat that ends with `outcome`. Where `fates` say nothing of a Combatant, they come out unhurt, except
 * that every Enemy is dead when it is Won, and every Agent when it is Wiped.
 */
export function ending(outcome: CombatOutcome, fates: Readonly<Record<string, Fate>> = {}): Fight {
  return ({ team, enemies, rounds }, gdrs) => {
    const sides = {
      agents: team.map((agent, place) => ({
        id: agent.id,
        person: personOfAgent(agent.state, gdrs),
        rounds: rounds[place] ?? null,
        explosives: agent.state.explosives,
      })),
      enemies: enemies.map((enemy) => ({
        id: enemy.id,
        person: personOfEnemy(enemy.state, gdrs),
        rounds: null,
        explosives: must(gdrs.enemyArchetypes.get(enemy.archetype), 'EnemyArchetype').explosives,
      })),
    };
    const sideResult = (side: 'agents' | 'enemies'): CombatantResult[] => {
      const other = side === 'agents' ? 'enemies' : 'agents';
      const falls = outcome === (side === 'agents' ? 'Wiped' : 'Won');
      return sides[side].map(({ id, person, rounds: had, explosives }): CombatantResult => {
        const fate = fates[id] ?? {};
        const condition = fate.condition ?? (falls ? 'dead' : 'ableToFight');
        const lost =
          condition === 'dead' ? person.healthHundredths : Math.round((fate.healthLost ?? 0) * 100);
        const killer = fate.killedBy === undefined ? sides[other][0]?.id : fate.killedBy;
        const own = sides[side].findIndex((item) => item.id === killer);
        return {
          healthHundredths: person.healthHundredths - lost,
          armorPoints: lost > 0 ? 0 : armorPoints(person, gdrs),
          exhaustionHundredths: person.exactExhaustionHundredths + Math.round((fate.exhaustion ?? 0) * 100),
          condition,
          unconscious: false,
          killedBy:
            condition !== 'dead' || killer === null
              ? null
              : own >= 0
                ? { side, place: own }
                : { side: other, place: sides[other].findIndex((item) => item.id === killer) },
          damageDealtHundredths: 0,
          damageTakenHundredths: lost,
          rounds: had === null ? null : had - (fate.shot ?? 0),
          explosives: leftOf(explosives, fate.used ?? {}),
        };
      });
    };
    const result = { agents: sideResult('agents'), enemies: sideResult('enemies') };
    // The first of each side did all the harm there is to the other side.
    const harmTo = (side: 'agents' | 'enemies') =>
      result[side].reduce((sum, item) => sum + item.damageTakenHundredths, 0);
    const dealing = (items: readonly CombatantResult[], harm: number) =>
      items.map((item, place) => (place === 0 ? { ...item, damageDealtHundredths: harm } : item));
    return {
      outcome,
      time: DECIDED_TIME,
      agents: dealing(result.agents, harmTo('enemies')),
      enemies: dealing(result.enemies, harmTo('agents')),
    };
  };
}

const armorPoints = (person: Pick<Person, 'armor'>, gdrs: GdrCatalog): number =>
  must(gdrs.armors.get(person.armor), `Armor ${person.armor}`).armor;

/**
 * CTEST: a Result for a Tactical setup seed that nobody fights, for a test of many Turns, which needs that Missions end
 * in every way and not that they end as the Tactical combat would. The side of the higher levels wins the more often,
 * and the seed decides the rest, so that the same setup always ends the same.
 */
export function decidedAtOnce(
  setupSeed: string,
  gdrs: GdrCatalog = bootstrapGdrCatalog(),
): TacticalCombatResult {
  const held = decodeTacticalSetupSeed(setupSeed);
  if (isRejection(held)) {
    throw new Error(held.message);
  }
  const rng = seedRng(held.seed);
  // What each of them uses up is drawn apart, so that it changes nothing of who falls.
  const spending = seedRng(`${held.seed}-spending`);
  const worth = (side: readonly TacticalCombatantSetup[]) =>
    side.reduce((sum, item) => sum + averageLevel({ ...allAt(500), ...item.attributes }), 0);
  const agents = worth(held.agents);
  const enemies = worth(held.enemies);
  const won = uniformInt(rng, 1, agents + enemies) <= agents;
  const wiped = !won && uniformInt(rng, 1, 4) === 1;
  const outcome: CombatOutcome = won ? 'Won' : wiped ? 'Wiped' : 'Retreated';
  const sideResult = (
    side: readonly TacticalCombatantSetup[],
    { deadPct, unconscious, other }: { deadPct: number; unconscious: boolean; other: 'agents' | 'enemies' },
  ): CombatantResult[] =>
    side.map((item): CombatantResult => {
      const attributes = { ...allAt(500), ...item.attributes };
      const mostHealthHundredths = mostHealthOf(gdrs.tacticalCombatParameters, attributes.toughness);
      const health =
        item.currentHealth === undefined ? mostHealthHundredths : Math.round(item.currentHealth * 100);
      const drawn = uniformInt(rng, 1, 100);
      const healthHundredths =
        drawn <= deadPct ? 0 : drawn <= deadPct + 30 ? Math.max(1, Math.floor(health / 2)) : health;
      const exhaustionHundredths = Math.round((item.exhaustion ?? 0) * 100) + 100 * uniformInt(rng, 0, 20);
      const condition = conditionOf(
        { mostHealthHundredths, healthHundredths, exhaustionHundredths, unconscious },
        { rules: gdrs.tacticalCombatParameters, strain: gdrs.tacticalStrainParameters },
      );
      return {
        healthHundredths,
        armorPoints: 0,
        exhaustionHundredths,
        condition,
        unconscious: condition === 'incapacitated' && unconscious,
        killedBy: condition === 'dead' ? { side: other, place: 0 } : null,
        damageDealtHundredths: 0,
        damageTakenHundredths: health - healthHundredths,
        rounds: item.rounds === undefined ? null : uniformInt(spending, 0, item.rounds),
        explosives: leftOf(
          item.explosives ?? {},
          Object.fromEntries(
            Object.entries(item.explosives ?? {}).map(([id, count]) => [id, uniformInt(spending, 0, count)]),
          ),
        ),
      };
    });
  return {
    outcome,
    time: DECIDED_TIME,
    agents: sideResult(held.agents, {
      deadPct: won ? 5 : wiped ? 60 : 25,
      unconscious: wiped,
      other: 'enemies',
    }),
    enemies: sideResult(held.enemies, { deadPct: won ? 100 : 20, unconscious: false, other: 'agents' }),
  };
}
