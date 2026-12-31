/**
 * VARIANT, Cheats, Assumed odds: what a draw against them makes of the Combat of a Mission, and how Agents fared in Combats
 * that were fought, by which such dice are set so that they fare as usual. Nobody fights here, so there is nothing to
 * watch. Nothing here reads a browser.
 */
import {
  LEVEL_DEFAULT,
  mostHealthOf,
  nextU32,
  seedRng,
  type CombatOutcome,
  type CombatantResult,
  type TacticalCombatResult,
  type TacticalCombatantSetup,
  type TacticalRules,
  type TacticalSetupSeed,
} from '../../engine/index.ts';
import type { MissionLosses, MissionsByDice, Toll } from '../variants/variant.ts';

/** What the text of a Combat does not hold of its two sides, since each Game build and each Variant has its own. */
export interface SidesData {
  readonly rules: TacticalRules;
  readonly armors: readonly { readonly id: string; readonly armor: number }[];
}

/** Numbers from 0 to 100, 100 itself not among them, which are always the same for the same text. */
function rolls(text: string): () => number {
  const state = seedRng(text);
  return () => (100 * nextU32(state)) / 2 ** 32;
}

/** The Health of somebody as their Combat begins, in hundredths; whoever is unhurt has all that they can have. */
const healthAtStart = (
  { currentHealth, attributes }: TacticalCombatantSetup,
  { rules }: Pick<SidesData, 'rules'>,
): number =>
  currentHealth === undefined
    ? mostHealthOf(rules, attributes?.toughness ?? LEVEL_DEFAULT)
    : Math.round(100 * currentHealth);

const NOTHING_LOST: Toll = {
  dead: 0,
  incapacitated: 0,
  hurt: 0,
  health_lost_incapacitated: 0,
  health_lost_hurt: 0,
  exhaustion: 0,
  rounds_used: 0,
  explosives_used: 0,
};

/** What a Combat outcome is called in the losses of the dice. */
const BY_OUTCOME = { Won: 'won', Retreated: 'retreated', Wiped: 'wiped' } as const satisfies Record<
  CombatOutcome,
  keyof MissionLosses
>;

/**
 * How the Mission of a Combat ends by dice. The seed of the Combat throws them, and the first one decides whether the
 * Mission is Won. So of two Variants that differ only in how many are Won, the one that wins more also wins each Mission
 * that the other one wins, as long as the same Missions come about.
 */
export function resultByDice(
  held: Pick<TacticalSetupSeed, 'agents' | 'enemies' | 'seed'>,
  { won, enemies_left: enemiesLeft = 100, losses }: MissionsByDice,
  data: SidesData,
): TacticalCombatResult {
  const roll = rolls(`${held.seed}\u0000dice`);
  const isWon = roll() < won;
  const isWiped = roll() < (losses?.wiped_of_lost ?? 0);
  const outcome: CombatOutcome = isWon ? 'Won' : isWiped ? 'Wiped' : 'Retreated';
  const toll = losses?.[BY_OUTCOME[outcome]] ?? NOTHING_LOST;
  const left = (person: TacticalCombatantSetup, condition: CombatantResult['condition'], pct: number) => {
    const start = healthAtStart(person, data);
    const health = condition === 'dead' ? 0 : Math.max(1, Math.round((start * pct) / 100));
    const { armor, exhaustion = 0, explosives = {}, rounds } = person;
    return {
      healthHundredths: health,
      armorPoints: health < start ? 0 : (data.armors.find(({ id }) => id === armor)?.armor ?? 0),
      exhaustionHundredths: Math.round(100 * exhaustion) + Math.round(100 * toll.exhaustion),
      condition,
      unconscious: false,
      killedBy: null,
      damageDealtHundredths: 0,
      damageTakenHundredths: start - health,
      rounds: rounds === undefined ? null : Math.round(rounds * (1 - toll.rounds_used / 100)),
      explosives: Object.fromEntries(
        Object.entries(explosives).flatMap(([id, count]) => {
          const kept = Array.from({ length: count }, roll).filter(
            (each) => each >= toll.explosives_used,
          ).length;
          return kept === 0 ? [] : [[id, kept]];
        }),
      ),
    } satisfies CombatantResult;
  };
  return {
    outcome,
    time: 0,
    agents: held.agents.map((agent) => {
      const { dead, incapacitated, hurt } = toll;
      const fate = roll();
      return fate < dead
        ? left(agent, 'dead', 0)
        : fate < dead + incapacitated
          ? left(agent, 'incapacitated', 100 - toll.health_lost_incapacitated)
          : left(
              agent,
              'ableToFight',
              fate < dead + incapacitated + hurt ? 100 - toll.health_lost_hurt : 100,
            );
    }),
    enemies: held.enemies.map((enemy) =>
      isWon ? left(enemy, 'dead', 0) : left(enemy, 'ableToFight', enemiesLeft),
    ),
  };
}

/** A Combat that was fought: its two sides as it began, and how it ended. */
export interface FoughtCombat {
  readonly held: Pick<TacticalSetupSeed, 'agents' | 'enemies'>;
  readonly result: TacticalCombatResult;
}

/** One of the Agents of some Combats, or one of their Enemies, before and after. */
interface Person {
  readonly start: number;
  readonly setup: TacticalCombatantSetup;
  readonly result: CombatantResult;
}

/** What part one number is of another, in percent to a tenth; 0 of nothing. */
const percent = (part: number, whole: number): number =>
  whole === 0 ? 0 : Math.round((1000 * part) / whole) / 10;

const sumOf = <T>(list: readonly T[], of: (each: T) => number): number =>
  list.reduce((sum, each) => sum + of(each), 0);

const countOf = (explosives: Readonly<Record<string, number>> = {}): number =>
  sumOf(Object.values(explosives), (count) => count);

function tollOf(agents: readonly Person[], enemies: readonly Person[]): Toll {
  const alive = agents.filter(({ result }) => result.condition !== 'dead');
  const incapacitated = agents.filter(({ result }) => result.condition === 'incapacitated');
  const hurt = alive.filter(
    ({ start, result }) => result.condition === 'ableToFight' && result.healthHundredths < start,
  );
  const healthLost = (persons: readonly Person[]): number =>
    percent(
      sumOf(persons, ({ start, result }) => start - result.healthHundredths),
      sumOf(persons, ({ start }) => start),
    );
  const shooters = agents.filter(({ setup }) => setup.rounds !== undefined);
  const throwers = [...agents, ...enemies];
  const gained = sumOf(
    alive,
    ({ setup, result }) => result.exhaustionHundredths - Math.round(100 * (setup.exhaustion ?? 0)),
  );
  return {
    dead: percent(agents.length - alive.length, agents.length),
    incapacitated: percent(incapacitated.length, agents.length),
    hurt: percent(hurt.length, agents.length),
    health_lost_incapacitated: healthLost(incapacitated),
    health_lost_hurt: healthLost(hurt),
    exhaustion: alive.length === 0 ? 0 : Math.round(gained / alive.length / 10) / 10,
    rounds_used: percent(
      sumOf(shooters, ({ setup, result }) => (setup.rounds ?? 0) - (result.rounds ?? 0)),
      sumOf(shooters, ({ setup }) => setup.rounds ?? 0),
    ),
    explosives_used: percent(
      sumOf(throwers, ({ setup, result }) => countOf(setup.explosives) - countOf(result.explosives)),
      sumOf(throwers, ({ setup }) => countOf(setup.explosives)),
    ),
  };
}

/** How Agents fared in some Combats, by which dice let them fare in the same way, and how many Combats that says it of. */
export function usualLosses(
  fought: readonly FoughtCombat[],
  data: SidesData,
): Required<Pick<MissionsByDice, 'enemies_left' | 'losses'>> & {
  readonly counted: Readonly<Record<CombatOutcome, number>>;
} {
  const personsOf = (combats: readonly FoughtCombat[], side: 'agents' | 'enemies'): readonly Person[] =>
    combats.flatMap(({ held, result }) =>
      held[side].flatMap((setup, place) => {
        const ended = result[side][place];
        return ended === undefined ? [] : [{ start: healthAtStart(setup, data), setup, result: ended }];
      }),
    );
  const ended = (outcome: CombatOutcome): readonly FoughtCombat[] =>
    fought.filter(({ result }) => result.outcome === outcome);
  const [won, retreated, wiped] = [ended('Won'), ended('Retreated'), ended('Wiped')];
  const lost = [...retreated, ...wiped];
  const toll = (combats: readonly FoughtCombat[]): Toll =>
    tollOf(personsOf(combats, 'agents'), personsOf(combats, 'enemies'));
  const enemies = personsOf(lost, 'enemies');
  return {
    counted: { Won: won.length, Retreated: retreated.length, Wiped: wiped.length },
    enemies_left: percent(
      sumOf(enemies, ({ result }) => (result.condition === 'ableToFight' ? result.healthHundredths : 0)),
      sumOf(enemies, ({ start }) => start),
    ),
    losses: {
      wiped_of_lost: percent(wiped.length, lost.length),
      won: toll(won),
      retreated: toll(retreated),
      wiped: toll(wiped),
    },
  };
}
