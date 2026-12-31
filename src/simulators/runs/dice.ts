/**
 * VARIANT, Cheats, Assumed odds: what they make of the Combat of a Mission. One draw against them decides whether it is Won.
 * What it costs is nothing, or the Aftermath model draws it. Nobody fights here, so there is nothing to watch. Nothing here
 * reads a browser.
 */
import {
  LEVEL_DEFAULT,
  mostHealthOf,
  nextU32,
  seedRng,
  type CombatantResult,
  type QuickSetup,
  type Result,
  type TacticalCombatResult,
  type TacticalCombatantSetup,
  type TacticalRules,
} from '../../engine/index.ts';
import type { MissionsByDice } from '../variants/variant.ts';

/** What the text of a Combat does not hold of its two sides, since each Game build and each Variant has its own. */
export interface SidesData {
  readonly rules: TacticalRules;
  readonly armors: readonly { readonly id: string; readonly armor: number }[];
  readonly drawAftermath: (setup: QuickSetup, isWon: boolean) => Result<TacticalCombatResult>;
}

/**
 * Whether the Mission of a Combat is Won. The seed of the Combat decides. So of two Variants that differ only in how many are
 * Won, the one that wins more also wins each Mission that the other one wins, as long as the same Missions come about.
 */
const isWonAt = (won: number, seed: string): boolean =>
  (100 * nextU32(seedRng(`${seed}\u0000dice`))) / 2 ** 32 < won;

/** The Health of somebody as their Combat begins, in hundredths; whoever is unhurt has all that they can have. */
const healthAtStart = (
  { currentHealth, attributes }: TacticalCombatantSetup,
  { rules }: Pick<SidesData, 'rules'>,
): number =>
  currentHealth === undefined
    ? mostHealthOf(rules, attributes?.toughness ?? LEVEL_DEFAULT)
    : Math.round(100 * currentHealth);

/** Somebody after a Combat that has cost them nothing, or their life. They still have all that they had on them. */
function unspent(
  person: TacticalCombatantSetup,
  condition: 'ableToFight' | 'dead',
  data: SidesData,
): CombatantResult {
  const start = healthAtStart(person, data);
  const isDead = condition === 'dead';
  const { armor, exhaustion = 0, explosives = {}, rounds = null } = person;
  return {
    healthHundredths: isDead ? 0 : start,
    armorPoints: isDead ? 0 : (data.armors.find(({ id }) => id === armor)?.armor ?? 0),
    exhaustionHundredths: Math.round(100 * exhaustion),
    condition,
    unconscious: false,
    killedBy: null,
    damageDealtHundredths: 0,
    damageTakenHundredths: isDead ? start : 0,
    rounds,
    explosives,
  };
}

/** How the Mission of a Combat ends by Assumed odds. */
export function resultByDice(
  held: QuickSetup,
  { won, aftermath, losses }: MissionsByDice,
  data: SidesData,
): TacticalCombatResult {
  if (losses !== undefined) {
    throw new Error(
      'This Variant says what the Agents lose as an earlier Game build read it, so it cannot be played any more. A Modeled aftermath has taken its place.',
    );
  }
  const isWon = isWonAt(won, held.seed);
  if (aftermath === undefined) {
    return {
      outcome: isWon ? 'Won' : 'Retreated',
      time: 0,
      agents: held.agents.map((agent) => unspent(agent, 'ableToFight', data)),
      enemies: held.enemies.map((enemy) => unspent(enemy, isWon ? 'dead' : 'ableToFight', data)),
    };
  }
  const drawn = data.drawAftermath(held, isWon);
  if (!drawn.ok) {
    throw new Error(`The Aftermath of a Mission was not drawn: ${drawn.error.message}`);
  }
  return drawn.value;
}
