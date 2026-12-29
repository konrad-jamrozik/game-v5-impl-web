/** Reports of Quick combats that nobody fought, for tests of what the Quick combat replay shows of one. */
import type { QuickRound } from '../../src/engine/mechanics/quick-combat/quick-combat.ts';
import type { QuickCombatant } from '../../src/engine/mechanics/quick-combat/quick-combat-report.ts';
import type { QuickAttack, QuickCombatReport, QuickState, Side } from '../../src/engine/index.ts';
import { allAt } from '../../src/engine/mechanics/tactical-combat/attributes.ts';
import type { ReplaySource } from '../../src/web/quick-combat/replay.ts';

/** Somebody with 30 Health, unhurt and rested, who counts for 100 in the Combat rating of their side. */
export const stateOf = (values: Partial<QuickState> = {}): QuickState => ({
  healthHundredths: 3000,
  armorPoints: 0,
  exhaustionHundredths: 0,
  condition: 'ableToFight',
  unconscious: false,
  ducking: false,
  unnerved: false,
  rating: 100,
  ...values,
});

export const combatantOf = (
  side: Side,
  name: string,
  level: number,
  values: Partial<QuickCombatant> = {},
): QuickCombatant => ({
  side,
  name,
  attributes: allAt(level),
  averageLevel: level,
  mostHealthHundredths: 3000,
  weapon: 'gun',
  armor: 'vest',
  ...values,
});

/** An attack with shots that hits nobody. */
export const attackOf = (
  round: number,
  by: number,
  target: number,
  values: Partial<QuickAttack> = {},
): QuickAttack => ({
  round,
  by,
  target,
  kind: 'shots',
  explosive: null,
  distance: 14,
  covered: false,
  chance: 0.25,
  open: 0.25,
  fires: 5,
  harmed: [],
  changed: [],
  ...values,
});

const roundOf = (people: number, values: Partial<QuickRound> = {}): QuickRound => ({
  first: 'agents',
  distance: 14,
  covered: Array.from({ length: people }, () => false),
  placeless: Array.from({ length: people }, () => false),
  able: Array.from({ length: people }, () => true),
  ducking: Array.from({ length: people }, () => false),
  unnerved: Array.from({ length: people }, () => false),
  ratings: { agents: 0, enemies: 0 },
  changed: [],
  ...values,
});

/**
 * A report of these people and attacks, Won. Everybody starts as `start` has them, by default as `stateOf`; `rounds`
 * tells of each Combat round what is not as `roundOf` has it, and `ratings` the Combat ratings of every moment.
 */
export function reportOf({
  combatants,
  attacks = [],
  start = combatants.map(() => stateOf()),
  rounds = [],
  ratings = [],
  seed = 'seed-7',
}: {
  readonly combatants: readonly QuickCombatant[];
  readonly attacks?: readonly QuickAttack[];
  readonly start?: readonly QuickState[];
  readonly rounds?: readonly Partial<QuickRound>[];
  readonly ratings?: QuickCombatReport['ratings'];
  readonly seed?: string;
}): QuickCombatReport {
  const last = Math.max(rounds.length, ...attacks.map(({ round }) => round));
  return {
    setupSeed: 'ts1-fixture',
    map: 'motel',
    seed,
    result: { outcome: 'Won', time: last * 500, agents: [], enemies: [] },
    combatants,
    ratings,
    record: {
      start,
      attacks,
      rounds: Array.from({ length: last }, (_, at) => roundOf(combatants.length, rounds[at])),
    },
  };
}

/** What the replay of such a report reads of the Game build. */
export const SOURCE: ReplaySource = {
  weapons: [
    {
      id: 'gun',
      name: 'Gun',
      damage: 20,
      damageOfAHit: { min: 10, max: 30 },
      price: 10,
      ammoType: null,
      shot: 'rifle',
      ratingFactorHundredths: 100,
      handling: null,
      quickCombat: null,
    },
    {
      id: 'burst',
      name: 'Burst gun',
      damage: 10,
      damageOfAHit: { min: 5, max: 15 },
      price: 10,
      ammoType: null,
      shot: 'machine_gun',
      ratingFactorHundredths: 100,
      handling: null,
      quickCombat: null,
    },
  ],
  armors: [{ id: 'vest', name: 'Vest', armor: 20, price: 10 }],
  ranks: [
    { id: 'rank_1', name: 'Rank I', abbreviation: 'R I', minLevel: 0, mark: null, count: null },
    { id: 'rank_2', name: 'Rank II', abbreviation: 'R II', minLevel: 500, mark: 'chevron', count: 1 },
    { id: 'rank_3', name: 'Rank III', abbreviation: 'R III', minLevel: 750, mark: 'star', count: 1 },
  ],
  enemyArchetypes: [
    { id: 'initiate', name: 'Initiate', abbreviation: 'init', level: 200 },
    { id: 'operative', name: 'Operative', abbreviation: 'oper', level: 300 },
    { id: 'handler', name: 'Handler', abbreviation: 'hand', level: 400 },
    { id: 'soldier', name: 'Soldier', abbreviation: 'sold', level: 500 },
    { id: 'high_commander', name: 'High commander', abbreviation: 'hcmd', level: 1000 },
  ],
  explosives: [],
};

/**
 * Two Agents against two Enemies over two Combat rounds: in the first each of the four attacks once, the Agents before
 * the Enemies, and in the second the first Agent kills the first Enemy.
 */
export function smallReport(): QuickCombatReport {
  const hurt = stateOf({ healthHundredths: 2500, rating: 90 });
  return reportOf({
    combatants: [
      combatantOf('agents', 'Ada Nowak', 500),
      combatantOf('agents', 'Jan van Dyk', 750, { weapon: 'burst' }),
      combatantOf('enemies', 'Initiate 1', 200),
      combatantOf('enemies', 'High commander 1', 1000, { weapon: 'no such Weapon' }),
    ],
    start: [stateOf(), stateOf(), stateOf({ armorPoints: 20 }), stateOf()],
    attacks: [
      attackOf(1, 0, 2, {
        harmed: [{ combatant: 2, hits: 1, armorRemoved: 20, healthRemovedHundredths: 500, stun: 0 }],
        changed: [{ combatant: 2, now: hurt }],
      }),
      attackOf(1, 1, 3),
      attackOf(1, 2, 0),
      attackOf(1, 3, 1, { changed: [{ combatant: 1, now: stateOf({ ducking: true }) }] }),
      attackOf(2, 0, 2, {
        harmed: [{ combatant: 2, hits: 2, armorRemoved: 0, healthRemovedHundredths: 2500, stun: 0 }],
        changed: [{ combatant: 2, now: stateOf({ healthHundredths: 0, condition: 'dead', rating: 0 }) }],
      }),
    ],
    rounds: [
      { distance: 16, changed: [{ combatant: 1, now: stateOf({ exhaustionHundredths: 71 }) }] },
      { distance: 14 },
    ],
    ratings: [
      { agents: 500, enemies: 400 },
      { agents: 450, enemies: 300 },
      { agents: 440, enemies: 0 },
    ],
  });
}
