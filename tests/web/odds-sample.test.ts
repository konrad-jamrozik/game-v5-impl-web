/**
 * Tests of ODDS, Which teams fight: which teams are drawn for an Odds sample. The Quick combats are made up, and nobody
 * fights a Tactical combat.
 */
import { describe, expect, it } from 'vite-plus/test';
import { ODDS_COMBATS, gdrsOfVariant } from '../../src/engine/index.ts';
import { chanceByShare } from '../../src/simulators/match-ups/comparing.ts';
import type { FightForOdds } from '../../src/simulators/match-ups/team-sizes.ts';
import { teamsDrawn } from '../../src/simulators/odds-sample/drawing.ts';
import { STAGES } from '../../src/simulators/odds-sample/odds-sample.ts';
import { stageOf } from '../../src/simulators/odds-sample/team-kinds.ts';
import { sizeOf } from '../../src/simulators/teams.ts';
import { ok } from '../helpers/engine.ts';

const GAME = ok(gdrsOfVariant(null));
const SITES = GAME.missionSiteArchetypes;

/** Quick combats that nobody fights: an Enemy is as good as an Agent, whatever anybody has. */
const madeUp: FightForOdds = (setups) =>
  Promise.resolve(
    setups.map(({ agents, enemies }) => ({
      fought: ODDS_COMBATS,
      won: Math.round(ODDS_COMBATS * chanceByShare(agents.length / enemies.length)),
    })),
  );

const numbers = (first: number, count: number): readonly number[] =>
  Array.from({ length: count }, (_, at) => first + at);

describe('ODDS: Which teams fight', () => {
  const ROUNDS = 10;

  it('are teams that can be sent, as many at each Mission site, in both parts', async () => {
    const drawn = await teamsDrawn(GAME, 'test', numbers(1, ROUNDS * SITES.length), madeUp);
    const items = new Set([
      ...GAME.weapons.keys(),
      ...GAME.armors.keys(),
      ...GAME.explosives.map(({ id }) => id),
    ]);
    for (const { id, teamLimit } of SITES) {
      const own = drawn.filter(({ site }) => site === id);
      expect(own.map(({ part }) => part).filter((part) => part === 'test').length, id).toBe(2);
      expect(own).toHaveLength(ROUNDS);
      for (const { teams, stage, draw } of own) {
        const [first] = teams;
        for (const { team } of teams) {
          expect(sizeOf(team)).toBeLessThanOrEqual(Math.min(teamLimit, stageOf(stage).transportCap));
          const carried = team.flatMap(({ weapon, armor, explosives }) => [
            weapon,
            armor,
            ...Object.keys(explosives),
          ]);
          expect(carried.filter((item) => !items.has(item))).toEqual([]);
          // Teams of one draw tell what a Weapon is worth, so nothing else may differ between them.
          const armedAlike = team.map((alike) => ({ ...alike, weapon: '' }));
          expect(armedAlike, String(draw)).toEqual(first?.team.map((alike) => ({ ...alike, weapon: '' })));
        }
      }
    }
    expect(new Set(drawn.map(({ stage }) => stage)).size).toBe(STAGES.length);
    expect(drawn.some(({ teams }) => teams.length > 1)).toBe(true);
  });

  it('do not depend on how many are drawn at once, so that a sample can go on', async () => {
    const together = await teamsDrawn(GAME, 'test', numbers(1, 40), madeUp);
    const later = await teamsDrawn(GAME, 'test', numbers(31, 10), madeUp);
    expect(together.slice(30)).toEqual(later);
  });
});
