/**
 * Tests of ODDS, How the Odds model learns: whether the fit finds the numbers again by which it was decided how made-up
 * fights ended. Nobody fights a Tactical combat.
 */
import { expect, it } from 'vite-plus/test';
import { RATE_COMBATS, gdrsOfVariant } from '../../src/engine/index.ts';
import type { OddsNumbers } from '../../src/gdr/index.ts';
import { oddsFightsOf } from '../../scripts/odds-fights.ts';
import { oddsLeftOut, oddsModelFrom } from '../../scripts/odds-fitting.ts';
import { foretoldOf, howExact, oddsByModel } from '../../scripts/odds-gaps.ts';
import { chanceByShare } from '../../src/simulators/match-ups/comparing.ts';
import type { FightForRate } from '../../src/simulators/match-ups/team-sizes.ts';
import { teamsDrawn } from '../../src/simulators/odds-sample/drawing.ts';
import type { OddsSample, SampleFight } from '../../src/simulators/odds-sample/odds-sample.ts';
import { ok } from '../helpers/engine.ts';

const GAME = ok(gdrsOfVariant(null));
const NOBODY = { dead: 0, incapacitated: 0, left: 1 };

/** Quick combats that nobody fights: an Enemy is as good as an Agent, whatever anybody has. */
const madeUp: FightForRate = (setups) =>
  Promise.resolve(
    setups.map(({ agents, enemies }) => ({
      fought: RATE_COMBATS,
      won: Math.round(RATE_COMBATS * chanceByShare(agents.length / enemies.length)),
    })),
  );

/** Some fights that ended as an Odds model says that they would, but for the luck of each. */
async function fightsBy(model: OddsNumbers): Promise<Pick<OddsSample, 'fights'>> {
  const draws = 45 * GAME.missionSiteArchetypes.length;
  const drawn = await teamsDrawn(
    GAME,
    'fit',
    Array.from({ length: draws }, (_, at) => at + 1),
    madeUp,
  );
  const fights = drawn.flatMap(({ teams, ...of }) =>
    teams.map((team): SampleFight => ({
      n: 0,
      ...of,
      ...team,
      combat: {
        outcome: 'Won',
        time: 1,
        agents: NOBODY,
        enemies: NOBODY,
        took: 1,
        fates: { agents: [], enemies: [] },
      },
    })),
  );
  const odds = oddsByModel(oddsFightsOf({ fights }, GAME), model);
  return {
    fights: fights.map((fight, at) => ({
      ...fight,
      combat: {
        ...fight.combat!,
        // The luck of a fight: an even spread over 0 to 1 by the golden section, with no pattern by site or by kind.
        outcome: (at * 0.6180339887498949) % 1 < (odds[at] ?? 0) ? 'Won' : 'Wiped',
      },
    })),
  };
}

it('ODDS: the fit finds the numbers by which made-up fights ended', async () => {
  const sites = GAME.missionSiteArchetypes.map(({ id, enemies }) => {
    const count = enemies.reduce((sum, [, many]) => sum + many, 0);
    return [id, { even: count, slope: 4 + 0.5 * Math.log(count / 20) }] as const;
  });
  const model: OddsNumbers = {
    ...GAME.oddsModel,
    level: 1.3,
    health: 1.6,
    weapons: { ...GAME.oddsModel.weapons, rifle: 1, combat_pistol: 0.8, laser_pistol: 1.6 },
    missionSites: Object.fromEntries(sites),
  };
  const sample = await fightsBy(model);
  const learned = oddsModelFrom(oddsFightsOf(sample, GAME, 'learn'), GAME).model;
  const { level, weapons } = learned;
  expect(Math.abs(Math.log(level / 1.3))).toBeLessThan(0.1);
  expect(weapons['laser_pistol']).toBeGreaterThan(weapons['combat_pistol'] as number);

  const toTest = oddsFightsOf(sample, GAME, 'test');
  const right = oddsByModel(toTest, model);
  const told = oddsByModel(toTest, learned);
  const off = told.reduce((sum, odds, at) => sum + Math.abs(odds - (right[at] ?? 0)), 0) / told.length;
  expect(off).toBeLessThan(0.08);
  // A fight that foretells itself would look better than it is.
  const all = oddsFightsOf(sample, GAME, 'learn');
  const seen = howExact(foretoldOf(all, oddsByModel(all, learned), GAME), 'odds').loss;
  expect(howExact(foretoldOf(all, oddsLeftOut(all, GAME), GAME), 'odds').loss).toBeGreaterThan(seen);
});
