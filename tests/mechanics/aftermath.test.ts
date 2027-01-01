/**
 * Tests of ODDS, Aftermath, and MISSION, Settling a Mission quickly: that whatever is drawn is something that a fight could
 * have come to, whatever the numbers of the Aftermath model are.
 */
import { describe, expect, it } from 'vite-plus/test';
import { gdrsOfVariant, type TacticalCombatantSetup } from '../../src/engine/index.ts';
import { oddsOfMeeting, settledFight } from '../../src/engine/mechanics/missions/settling.ts';
import type { TacticalCombatResult } from '../../src/engine/mechanics/tactical-combat/combat-result.ts';
import { suppliedSidesOf } from '../../src/engine/mechanics/tactical-combat/supplied-sides.ts';
import { tacticalContentOf } from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import { conditionOf } from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import { isRejection, type Rejection } from '../../src/engine/result.ts';
import type { CombatOutcome } from '../../src/engine/state/types.ts';
import { agentsOf, enemiesAt, type AlikeAgents } from '../../src/simulators/teams.ts';
import { ok } from '../helpers/engine.ts';
import { expectDefective } from '../helpers/game.ts';

const GAME = ok(gdrsOfVariant(null));
const CONTENT = tacticalContentOf(GAME);
const SIDES = ['agents', 'enemies'] as const;
const OUTCOMES: readonly CombatOutcome[] = ['Won', 'Retreated', 'Wiped'];

const accepted = <T>(value: T | Rejection): T => {
  if (isRejection(value)) {
    throw new Error(value.message);
  }
  return value;
};

/** A team that meets the Enemies of a Mission site, each Agent with a few rounds. */
function meetingAt(id: string, team: readonly AlikeAgents[]) {
  const site = GAME.missionSiteArchetypes.find((each) => each.id === id)!;
  return {
    map: site.combatMap,
    agents: agentsOf(team).map((agent): TacticalCombatantSetup =>
      GAME.weapons.get(agent.weapon)?.ammoType === null ? agent : { ...agent, rounds: 60 },
    ),
    enemies: enemiesAt(site, GAME),
  };
}

const [grenade] = Object.keys(GAME.oddsModel.explosives);
const armor = GAME.equipment.fallbackArmor;
const RECRUITS = { level: 300, weapon: 'combat_pistol', armor, explosives: {} };
const VETERANS = {
  level: 600,
  exhaustion: 85,
  weapon: 'rifle',
  armor: 'tactical_armor',
  explosives: { [grenade as string]: 3 },
};
const MEETINGS = [
  meetingAt('apprehend_member', [{ ...RECRUITS, agents: 1 }]),
  meetingAt('raid_outpost', [
    { ...RECRUITS, agents: 4 },
    { ...VETERANS, agents: 3 },
  ]),
  meetingAt('counter_civilian_terror', [{ ...VETERANS, agents: 24 }]),
];
const SEEDS = Array.from({ length: 40 }, (_, at) => `seed-${at}`);
const FATES = ['unhurt', 'hurt', 'incapacitated', 'dead'];
const fateOf = ({ condition, damageTakenHundredths }: TacticalCombatResult['agents'][number]): number =>
  FATES.indexOf(condition === 'ableToFight' ? (damageTakenHundredths > 0 ? 'hurt' : 'unhurt') : condition);

describe('ODDS: the Aftermath', () => {
  it('fits how the fight ended and what everybody set out with', () => {
    for (const meeting of MEETINGS) {
      const sides = accepted(suppliedSidesOf(CONTENT, meeting));
      for (const outcome of OUTCOMES) {
        for (const seed of SEEDS) {
          const result = accepted(settledFight({ ...meeting, seed }, GAME, outcome));
          const isUp = (side: 'agents' | 'enemies'): boolean =>
            result[side].some(({ condition }) => condition === 'ableToFight');
          expect([result.outcome, isUp('agents'), isUp('enemies')]).toEqual([
            outcome,
            outcome !== 'Wiped',
            outcome !== 'Won',
          ]);
          for (const side of SIDES) {
            result[side].forEach((end, place) => {
              const before = sides[side][place]!;
              const { mostHealthHundredths } = before;
              expect(end.condition).toBe(conditionOf({ ...end, mostHealthHundredths }, CONTENT));
              expect(end.damageTakenHundredths).toBe(before.healthHundredths - end.healthHundredths);
              expect(end.damageTakenHundredths).toBeGreaterThanOrEqual(0);
              expect(end.exhaustionHundredths).toBeGreaterThanOrEqual(before.exhaustionHundredths);
              expect(end.killedBy === null).toBe(end.condition !== 'dead');
              expect(end.rounds === null).toBe(before.rounds === null);
              expect(end.rounds ?? 0).toBeGreaterThanOrEqual(0);
              expect(end.rounds ?? 0).toBeLessThanOrEqual(before.rounds ?? 0);
              for (const [id, left] of Object.entries(end.explosives)) {
                expect(left).toBeGreaterThan(0);
                expect(left).toBeLessThanOrEqual(before.explosives[id] ?? 0);
              }
            });
          }
          const sum = (side: 'agents' | 'enemies', of: 'damageTakenHundredths' | 'damageDealtHundredths') =>
            result[side].reduce((all, end) => all + end[of], 0);
          expect(sum('agents', 'damageDealtHundredths')).toBe(sum('enemies', 'damageTakenHundredths'));
          expect(sum('enemies', 'damageDealtHundredths')).toBe(sum('agents', 'damageTakenHundredths'));
        }
      }
    }
  });

  it('follows from the seed alone, by which no Agent of a stronger team fares worse in a fight that ends alike', () => {
    const team = (level: number) => meetingAt('raid_outpost', [{ ...RECRUITS, level, agents: 8 }]);
    for (const seed of SEEDS) {
      const [weak, strong, again] = [300, 600, 600].map((level) =>
        accepted(settledFight({ ...team(level), seed }, GAME, 'Won')),
      ) as [TacticalCombatResult, TacticalCombatResult, TacticalCombatResult];
      expect(again).toEqual(strong);
      strong.agents.forEach((agent, place) => {
        expect(fateOf(agent)).toBeLessThanOrEqual(fateOf(weak.agents[place]!));
      });
    }
  });
});

describe('ODDS: who has harmed whom in the Aftermath', () => {
  const MIXED = [
    { ...RECRUITS, agents: 4 },
    { ...VETERANS, agents: 3 },
  ];
  const wonBy = (team: readonly AlikeAgents[]): readonly TacticalCombatResult[] =>
    SEEDS.map((seed) => accepted(settledFight({ ...meetingAt('raid_outpost', team), seed }, GAME, 'Won')));

  it('is as likely to be a weak Agent as a strong one', () => {
    const named = MIXED.flatMap(({ agents }) => Array.from({ length: agents }, () => 0));
    for (const { killedBy } of wonBy(MIXED).flatMap(({ enemies }) => enemies)) {
      if (killedBy !== null) {
        named[killedBy.place]! += 1;
      }
    }
    const even = named.reduce((sum, each) => sum + each, 0) / named.length;
    for (const each of named) {
      expect(Math.abs(each - even)).toBeLessThan(4 * Math.sqrt(even));
    }
  });

  it('does not depend on how good anybody is', () => {
    const swapped = wonBy(MIXED.toReversed());
    wonBy(MIXED).forEach(({ enemies }, fight) => {
      enemies.forEach(({ killedBy }, place) => {
        const other = swapped[fight]!.enemies[place]!.killedBy;
        if (killedBy !== null && other !== null) {
          expect(other).toEqual(killedBy);
        }
      });
    });
  });
});

describe('MISSION: Settling a Mission quickly', () => {
  it('wins as often as the odds say, and the stronger team with every seed with which the weaker one does', () => {
    const team = (agents: number) =>
      meetingAt('raid_safehouse', [{ ...VETERANS, exhaustion: 0, explosives: {}, agents }]);
    const seeds = Array.from({ length: 600 }, (_, at) => `settled-${at}`);
    const wonBy = (agents: number): readonly boolean[] =>
      seeds.map((seed) => accepted(settledFight({ ...team(agents), seed }, GAME)).outcome === 'Won');
    // Of all sizes of a team, the one with the most even odds, on which chance has the most say.
    const [size, odds] = Array.from({ length: 30 }, (_, at): [number, number] => [
      at + 1,
      accepted(oddsOfMeeting(team(at + 1), GAME))!,
    ]).toSorted(([, a], [, b]) => Math.abs(a - 0.5) - Math.abs(b - 0.5))[0]!;
    const won = wonBy(size);
    const share = won.filter(Boolean).length / seeds.length;
    expect(Math.abs(share - odds)).toBeLessThan(4 * Math.sqrt((odds * (1 - odds)) / seeds.length));
    const byMore = wonBy(size + 1);
    expect(won.every((each, at) => !each || byMore[at])).toBe(true);
  });

  it('is for the Combat map of a Mission site only', () => {
    const [meeting] = MEETINGS;
    const { id: map } = GAME.combatMaps.find(({ id }) =>
      GAME.missionSiteArchetypes.every(({ combatMap }) => combatMap !== id),
    )!;
    const elsewhere = settledFight({ ...meeting!, map, seed: 'a' }, GAME);
    expect(isRejection(elsewhere) && elsewhere.reason).toBe('no_mission_site');
  });
});

describe('ODDS: AftermathModel', () => {
  it('has numbers for every Mission site, and for every Weapon with rounds that an Agent can have', () => {
    for (const [group, property] of [
      ['exhaustion', 'mission_sites'],
      ['rounds', 'weapons'],
    ]) {
      expectDefective((raw) => {
        const held = raw.get('aftermath_model')[group as string].$entries as [string, any][];
        held.find(([name]) => name === property)![1].$entries.pop();
      });
    }
  });

  it('never has more people dead than out of the fight', () => {
    expectDefective((raw) => {
      const fares = raw.get('aftermath_model')['agents_won'].$entries as [string, any][];
      fares.find(([name]) => name === 'dead')![1] = 1;
    });
  });
});
