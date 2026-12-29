/**
 * Tests of BPASS, Match-ups, and of VALUES, How well the winner is foretold: which Match-ups are built, what their
 * Tactical combats tell of the Combat ratings and of the prices, and which of them no longer count once a value is changed.
 * Made-up Combats end as each test needs it, and only the Agreement test (REUSE) fights one. That the screen shows what the
 * command has fought is tested in `e2e/values-screen.spec.ts`.
 */
import { describe, expect, it } from 'vite-plus/test';
import { foughtMission } from '../../scripts/fight-mission.ts';
import { setupSeedOfJob } from '../../scripts/mission-fight-setup.ts';
import {
  RATE_COMBATS,
  fightTacticalCombat,
  gdrsOfVariant,
  type GdrCatalog,
  type ValueGroups,
} from '../../src/engine/index.ts';
import { builtMatchUps, measureOf } from '../../src/simulators/match-ups/building.ts';
import type { FightForRate } from '../../src/simulators/match-ups/team-sizes.ts';
import { chanceByShare, comparisonOf, teamsCompared } from '../../src/simulators/match-ups/comparing.ts';
import { keptFileText, keptInText } from '../../src/simulators/kept-files.ts';
import { MATCH_UPS } from '../../src/simulators/match-ups/match-up-files.ts';
import {
  CHANGED_KINDS,
  seedOfCombat,
  type ChangedKind,
  type MatchUpCombat,
  type MatchUpRun,
  type MatchUpTeam,
} from '../../src/simulators/match-ups/match-up.ts';
import { MOMENTS, boughtBy, momentOf } from '../../src/simulators/match-ups/moments.ts';
import {
  combatsToFightAgain,
  countingWith,
  endedAlike,
  takingOver,
} from '../../src/simulators/match-ups/still-counts.ts';
import { agentsOf, enemiesAt } from '../../src/simulators/teams.ts';
import { ok } from '../helpers/engine.ts';

const GAME = ok(gdrsOfVariant(null));
const withValues = (values: ValueGroups): GdrCatalog => ok(gdrsOfVariant({ name: 'x', values }));

/** Quick combats that nobody fights: three Enemies are as good as an Agent, whatever anybody has. */
const madeUp: FightForRate = (setups) =>
  Promise.resolve(
    setups.map(({ agents, enemies }) => ({
      fought: RATE_COMBATS,
      won: Math.round(RATE_COMBATS * chanceByShare((3 * agents.length) / enemies.length)),
    })),
  );

const siteOf = (id: string) => GAME.missionSiteArchetypes.find((site) => site.id === id)!;

describe('BPASS: Which Match-ups count', () => {
  /** What an Agent is without what the things of a kind change. */
  const CHANGES: Readonly<Record<ChangedKind, string>> = {
    weapons: 'weapon',
    armors: 'armor',
    explosives: 'explosives',
    attributes: 'attributes',
    exhaustion: 'exhaustion',
    numbers: '',
  };
  const { fallbackArmor } = GAME.equipment;

  it('have teams that a Player could pay for and send by then, each with a single thing changed', async () => {
    const { matchUps } = await builtMatchUps(GAME, { kinds: CHANGED_KINDS }, madeUp);
    expect(new Set(matchUps.map(({ moment }) => moment)).size).toBe(MOMENTS.length);
    const items = [...GAME.weapons.values(), ...GAME.armors.values(), ...GAME.explosives];
    const prices = new Map(items.map(({ id, price }) => [id, price ?? 0]));
    for (const { n, moment: when, site, usual, teams } of matchUps) {
      const moment = momentOf(when);
      const bought = new Set([fallbackArmor, ...boughtBy(items, moment, GAME).map(({ id }) => id)]);
      const itemsOf = (team: MatchUpTeam['team']) =>
        agentsOf(team).flatMap(({ weapon, armor, explosives }) => [
          weapon,
          armor,
          ...Object.entries(explosives ?? {}).flatMap(([id, count]) => Array<string>(count).fill(id)),
        ]);
      const couldBe = (team: MatchUpTeam['team']): boolean =>
        itemsOf(team).every((id) => bought.has(id)) &&
        itemsOf(team).reduce((sum, id) => sum + (prices.get(id) ?? 0), 0) <= moment.money;
      const agents = agentsOf(usual);
      expect(couldBe(usual), `the usual team of Match-up ${n}`).toBe(true);
      for (const { team, shows } of teams) {
        const changed = agentsOf(team);
        expect(changed.length, `Match-up ${n}`).toBeLessThanOrEqual(
          Math.min(siteOf(site).teamLimit, moment.transportCap),
        );
        for (const { kind, what, by } of shows) {
          const of = `Match-up ${n}, ${kind} ${what} for ${by}`;
          const but = (each: object) => ({ ...each, [CHANGES[kind]]: null });
          if (kind === 'numbers') {
            // More or fewer Agents, and each of them the same as another one of the usual team, but for the name.
            expect(changed.length, of).toBe(Math.round((agents.length * Number(what)) / 100));
            const alike = agents.map((agent) => JSON.stringify({ ...agent, name: '' }));
            expect(
              changed.every((agent) => alike.includes(JSON.stringify({ ...agent, name: '' }))),
              of,
            ).toBe(true);
          } else {
            expect(changed.map(but), of).toEqual(agents.map(but));
          }
          // What the kind is measured against is fought everywhere, also where nobody could have it.
          expect(couldBe(team) || shows.some((each) => each.what === measureOf(each.kind, GAME)), of).toBe(
            true,
          );
          if (by === 'third') {
            const half = Math.ceil(agents.length / 2);
            expect(changed.slice(half), of).toEqual(agents.slice(half));
          }
        }
      }
    }
  });

  it('are the same whatever the Combat ratings are, since they are to check these', async () => {
    const rated = withValues({
      combat_rating_parameters: { base_rating: 50, level_form: 'add' },
      'weapons.shotgun': { combat_rating: 400 },
    });
    const kinds = ['weapons', 'armors'] as const;
    expect(await builtMatchUps(rated, { kinds }, madeUp)).toEqual(
      await builtMatchUps(GAME, { kinds }, madeUp),
    );
  });

  it.each([0, 1])('leave out those that always end the same way: %s of 1 Won', async (share) => {
    const same: FightForRate = (setups) =>
      Promise.resolve(setups.map(() => ({ fought: RATE_COMBATS, won: share * RATE_COMBATS })));
    const { matchUps, leftOut } = await builtMatchUps(GAME, { kinds: ['weapons'] }, same);
    expect(matchUps).toEqual([]);
    expect(leftOut).not.toEqual([]);
  });
});

/** So many Tactical combats that nobody fights, of which such a share is Won. Each takes another time. */
const decided = (chance: number, count: number, first: number): readonly MatchUpCombat[] =>
  Array.from({ length: count }, (_, at) => {
    const isWon = at < Math.round(chance * count);
    const [left, lost] = [1, 0].map((share) => ({ dead: 0, incapacitated: 0, left: share }));
    return {
      outcome: isWon ? 'Won' : 'Retreated',
      time: first + at,
      agents: (isWon ? left : lost)!,
      enemies: (isWon ? lost : left)!,
      took: 1,
    };
  });

/** A Match-up run in which each team has won as often as it should by its Combat rating with some values. */
async function runDecidedBy(
  gdrs: GdrCatalog,
  { sites, combats = 400 }: { readonly sites?: readonly string[]; readonly combats?: number } = {},
): Promise<MatchUpRun> {
  const kinds = ['weapons'] as const;
  const { matchUps, leftOut } = await builtMatchUps(
    GAME,
    { kinds, ...(sites === undefined ? {} : { sites }) },
    madeUp,
  );
  const chances = new Map(teamsCompared({ matchUps }, gdrs).map(({ team, by }) => [team, by.rating ?? 0]));
  let fought = 0;
  return {
    head: {
      id: '20261229-120000-test',
      begun: '2026-12-29T20:00:00.000Z',
      gameBuild: 'test',
      by: 'Test',
      why: 'For a test',
      kinds,
      seed: 'test',
      combats,
    },
    matchUps: matchUps.map((matchUp) => ({
      ...matchUp,
      teams: matchUp.teams.map((team) => {
        fought += combats;
        return { ...team, combats: decided(chances.get(team) ?? 0, combats, fought) };
      }),
    })),
    leftOut,
  };
}

describe('VALUES: How well the winner is foretold', () => {
  it('is judged by the Combat ratings as they are now, and tells which one each Weapon would need', async () => {
    // The Weapons decide who wins as if they had these Combat ratings; all are measured by the rifle, which keeps its own.
    const measure = measureOf('weapons', GAME);
    const real = new Map(
      boughtBy(GAME.weapons.values(), MOMENTS.at(-1)!, GAME).map(({ id, combatRating }, at) => [
        id,
        id === measure ? combatRating : at % 2 === 0 ? 140 : 75,
      ]),
    );
    const asReal = withValues(
      Object.fromEntries([...real].map(([id, rating]) => [`weapons.${id}`, { combat_rating: rating }])),
    );
    const run = await runDecidedBy(asReal);
    const now = comparisonOf(teamsCompared(run, GAME), GAME)!;
    expect(now.things).toHaveLength(2);
    for (const { by, things } of now.things) {
      expect(things.map(({ what }) => what)).toEqual([...real.keys()]);
      for (const { what, follows } of things) {
        // How much of a team a third of it is, is known only by the Combat ratings as they are now.
        const most = by === 'all' ? 0.05 : 0.15;
        expect(Math.abs(follows!.rating / real.get(what)! - 1), `${what} for ${by}`).toBeLessThan(most);
      }
    }
    for (const { cheaper, costlier, winsLess, isRatedNoHigher } of now.pairs) {
      const ratings = [cheaper, costlier].map((id) => GAME.weapons.get(id)!.combatRating);
      expect(winsLess, `${costlier} beside ${cheaper}`).toBe(real.get(costlier)! < real.get(cheaper)!);
      expect(isRatedNoHigher).toBe(ratings[1]! <= ratings[0]!);
    }

    // With these Combat ratings, the same Combats show that the winner is foretold.
    const offOf = ({ byShare }: typeof now): number =>
      Math.max(...byShare.map(({ by, won }) => Math.abs(by.rating! - won)));
    expect(offOf(comparisonOf(teamsCompared(run, asReal), asReal)!)).toBeLessThan(0.01);
    expect(offOf(now)).toBeGreaterThan(0.01);
  });

  describe('once a value is changed', () => {
    const everybody = (): boolean => true;
    const nobody = (): boolean => false;
    /** Whether somebody of either side has a Weapon. */
    const hasWeapon =
      (weapon: string) =>
      (site: string, team: MatchUpTeam['team']): boolean =>
        [...agentsOf(team), ...enemiesAt(siteOf(site), GAME)].some((each) => each.weapon === weapon);
    const hasEnemy =
      (enemy: string) =>
      (site: string): boolean =>
        siteOf(site).enemies.some(([id]) => id === enemy);

    it.each<readonly [string, ValueGroups, ReturnType<typeof hasWeapon>, ReturnType<typeof hasWeapon>]>([
      [
        'none for the formula of the Combat rating',
        { combat_rating_parameters: { base_rating: 90 }, 'weapons.shotgun': { combat_rating: 90 } },
        nobody,
        nobody,
      ],
      ['none for a price', { 'weapons.shotgun': { price: 1 } }, nobody, nobody],
      [
        'those of somebody who has a Weapon for what it does',
        { 'weapons.shotgun': { base_weapon_damage: 1 } },
        hasWeapon('shotgun'),
        hasWeapon('shotgun'),
      ],
      [
        'those against an Enemy for their level',
        { 'enemy_archetypes.initiate': { level: 12.5 } },
        hasEnemy('initiate'),
        hasEnemy('initiate'),
      ],
      [
        'only the Tactical combats for how the Tactical AI decides',
        { 'tactical_ai.weigh': { to_post: 0 } },
        everybody,
        nobody,
      ],
      [
        'only the Quick combats for what they reckon with',
        { quick_combat_model: { blows: 7 } },
        nobody,
        everybody,
      ],
    ])('no longer counts what would go otherwise: %s', async (_what, values, tactical, quick) => {
      const run = await runDecidedBy(GAME, { combats: 1 });
      const counts = countingWith(run, { values }, withValues(values));
      const teams = run.matchUps.flatMap((matchUp) => matchUp.teams.map((team) => ({ matchUp, team })));
      const some = teams.filter(({ matchUp, team }) => tactical(matchUp.site, team.team));
      expect(some.length < teams.length || tactical === everybody).toBe(true);
      for (const { matchUp, team } of teams) {
        expect(counts(matchUp, team)).toEqual({
          combats: !tactical(matchUp.site, team.team),
          quick: !quick(matchUp.site, team.team),
        });
      }
    });

    it('leaves only what would go otherwise to be fought in a run that takes over an earlier one', async () => {
      const earlier = await runDecidedBy(GAME, { combats: 3 });
      const values: ValueGroups = { 'weapons.shotgun': { base_weapon_damage: 1 } };
      const { matchUps } = takingOver(
        {
          ...earlier,
          head: { ...earlier.head, variant: { name: 'x', why: '', values }, combats: 2 },
          matchUps: earlier.matchUps.map((matchUp) => ({
            ...matchUp,
            teams: matchUp.teams.map((team) => ({ ...team, combats: [] })),
          })),
        },
        earlier,
        withValues(values),
      );
      expect(matchUps).toEqual(
        earlier.matchUps.map((matchUp) => ({
          ...matchUp,
          teams: matchUp.teams.map((team) => ({
            ...team,
            combats: hasWeapon('shotgun')(matchUp.site, team.team) ? [] : team.combats.slice(0, 2),
          })),
        })),
      );
    });

    it('fights the Combats of the command again for another Game build, one with each thing', async () => {
      const run = await runDecidedBy(GAME, { combats: 3 });
      const again = combatsToFightAgain(run)!;
      const all = run.matchUps.flatMap(({ site, teams }) =>
        teams.flatMap(({ team, shows, combats }) =>
          combats.map((combat, at) => ({ site, team, shows, combat, seed: seedOfCombat(run.head, at + 1) })),
        ),
      );
      const chosen = again.map(({ setupSeed, was }) => {
        const { shows, ...job } = all.find(({ combat }) => combat === was)!;
        expect(setupSeedOfJob(job, GAME)).toBe(setupSeed);
        return shows.filter(({ by }) => by === 'all').map(({ what }) => what);
      });
      expect(new Set(chosen.flat())).toEqual(
        new Set(
          run.matchUps.flatMap(({ teams }) => teams.flatMap(({ shows }) => shows.map(({ what }) => what))),
        ),
      );
    });

    it('finds a Combat of the command alike that the game fights again, and any other one not', () => {
      const team = [
        { agents: 3, level: 600, weapon: 'rifle', armor: 'ballistic_vest', explosives: { frag_grenade: 1 } },
      ];
      const jobOf = (seed: string) => ({ site: 'apprehend_member', team, seed });
      const byTheGame = (seed: string) => ok(fightTacticalCombat(setupSeedOfJob(jobOf(seed), GAME)));
      const was = foughtMission(jobOf('1'));
      expect(endedAlike(byTheGame('1'), was)).toBe(true);
      expect(endedAlike(byTheGame('2'), was)).toBe(false);
    });
  });

  it('reads a kept Match-up run as it was written, and none from a damaged file', async () => {
    const run = await runDecidedBy(GAME, { sites: ['apprehend_member'], combats: 2 });
    const text = keptFileText(MATCH_UPS, run);
    expect(keptInText(MATCH_UPS, text)).toEqual(run);
    expect(keptInText(MATCH_UPS, text.slice(0, -1))).toBeNull();
  });
});
