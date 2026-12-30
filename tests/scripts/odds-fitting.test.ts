/**
 * Tests of ODDS, How the Odds model learns: whether the fits find the numbers again by which it was decided how made-up
 * fights ended and what they left behind. Nobody fights a Tactical combat.
 */
import { expect, it } from 'vite-plus/test';
import { RATE_COMBATS, gdrsOfVariant, type CombatOutcome } from '../../src/engine/index.ts';
import { aftermathOf } from '../../src/engine/mechanics/missions/aftermath.ts';
import { tacticalContentOf } from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import type { AftermathNumbers, OddsNumbers, SideFares } from '../../src/gdr/index.ts';
import { aftermathModelFrom, fightsWithEnds, type FightWithEnds } from '../../scripts/aftermath-fitting.ts';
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
async function fightsBy(model: OddsNumbers, atEach = 45): Promise<Pick<OddsSample, 'fights'>> {
  const draws = atEach * GAME.missionSiteArchetypes.length;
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
    level: 2.5,
    health: 1.6,
    weapons: { ...GAME.oddsModel.weapons, rifle: 1, combat_pistol: 0.8, laser_pistol: 1.6 },
    missionSites: Object.fromEntries(sites),
  };
  const sample = await fightsBy(model);
  const learned = oddsModelFrom(oddsFightsOf(sample, GAME, 'learn'), GAME).model;
  const { level, weapons } = learned;
  expect(Math.abs(Math.log(level / 2.5))).toBeLessThan(0.3);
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

  // However few fights there are to learn from, it knows more than nothing.
  const TOSS = Math.log(2);
  for (const count of [150, 200, 250, 300, 400, 500]) {
    const { model: early } = oddsModelFrom(all.slice(0, count), GAME);
    const loss = howExact(foretoldOf(toTest, oddsByModel(toTest, early), GAME), 'odds').loss;
    expect(loss, `after ${count} fights`).toBeLessThan(TOSS);
    expect(Object.values(early.missionSites).every(({ slope }) => slope > 0)).toBe(true);
  }
});

it('ODDS: the fit finds again what made-up fights left behind', async () => {
  const faring = (hurt: number, out: number, dead: number): SideFares => ({
    ...{ hurt, out, dead, strength: 0.6, alone: 0.5, aloneHurt: 0.8, toughness: 0.7, harshness: 0.3 },
  });
  const made: AftermathNumbers = {
    ...GAME.aftermathModel,
    wiped: 0.3,
    agents: { won: faring(0.7, 0.4, 0.25), retreated: faring(0.8, 0.7, 0.4), wiped: faring(1, 1, 0.6) },
    enemies: { won: faring(1, 1, 0.8), retreated: faring(0.7, 0.5, 0.3), wiped: faring(0.6, 0.4, 0.3) },
    healthLeft: 0.4,
    exhaustion: { ...GAME.aftermathModel.exhaustion, strength: 0.8, lost: 0.7, out: 0.5, spread: 0.2 },
    rounds: { ...GAME.aftermathModel.rounds, alone: 3, lost: 0.6 },
    explosives: { agents: 2, enemies: 0.4 },
  };
  const { oddsModel } = GAME;
  const content = tacticalContentOf(GAME);
  const { fights } = await fightsBy(oddsModel, 5);
  const head = { seed: 'made-up' } as OddsSample['head'];
  const endedBy = (all: readonly FightWithEnds[], aftermathModel: AftermathNumbers, seed: string) =>
    all.map((fight): FightWithEnds => ({
      ...fight,
      ends: aftermathOf(
        { ...fight, seed: `${fight.seed}-${seed}` },
        { aftermathModel: { ...GAME.aftermathModel, ...aftermathModel } },
        content,
      ),
    }));
  const met = fightsWithEnds({ head }, oddsFightsOf({ fights }, GAME, undefined), oddsModel, GAME);
  const outcomes: readonly CombatOutcome[] = ['Won', 'Retreated', 'Wiped'];
  const all = outcomes.flatMap((outcome) => met.map((fight) => ({ ...fight, outcome })));
  const learned = aftermathModelFrom(endedBy(all, made, 'learn'), GAME);
  expect(learned.healthLeft).toBeCloseTo(made.healthLeft, 1);
  expect(learned.exhaustion.lost).toBeCloseTo(made.exhaustion.lost, 1);
  expect(learned.explosives.enemies).toBeCloseTo(made.explosives.enemies, 1);

  // Both have as many people dead and out of the fight, whichever way it ends.
  const right = endedBy(all, made, 'test');
  const drawn = endedBy(all, learned, 'test');
  for (const outcome of outcomes) {
    for (const side of ['agents', 'enemies'] as const) {
      for (const isCounted of [
        (condition: string) => condition === 'dead',
        (condition: string) => condition !== 'ableToFight',
      ]) {
        const [asMade, asLearned] = [right, drawn].map((those) => {
          const ends = those.flatMap((fight) => (fight.outcome === outcome ? fight.ends[side] : []));
          return ends.filter(({ condition }) => isCounted(condition)).length / ends.length;
        }) as [number, number];
        expect(Math.abs(asMade - asLearned), `${side}, ${outcome}`).toBeLessThan(0.03);
      }
    }
  }
});
