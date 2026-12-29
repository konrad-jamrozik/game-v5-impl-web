/**
 * Tests of CSIM, Setup, Teams, on the modules that decide it without a browser: the teams it opens with, what a row
 * gives its Combatant, the Tactical combat that Place starts, and that the many Tactical combats are the same ones.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  allAt,
  decodeTacticalSetupSeed,
  layoutOf,
  levelAfterMissions,
  mostHealthOf,
  setupOfTacticalSetupSeed,
  startingAreaTiles,
  type CombatantArchetype,
  type Side,
  type TacticalCombatant,
} from '../../src/engine/index.ts';
import { OPENING_SEED } from '../../src/web/tactical-combat/combat-model.ts';
import { pieceCatalogOfTools } from '../../src/simulators/pieces.ts';
import {
  combatantsOfTeams,
  keptTeams,
  mostHealthText,
  openingTeams,
  rowsOfTeam,
  setupContentOf,
  tacticalSetupOf,
  withAddedRow,
  withRowExplosive,
  withRowValue,
  type CombatantRow,
  type SetupContent,
  type TeamsSetup,
} from '../../src/simulators/team-rows.ts';
import { pairingSetUp } from '../../src/simulators/teams.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { field, layout, open } from '../helpers/tactical-combat.ts';

/** What the Game build gives the setup, and the Combatants that Place puts on the first Combat map of some rows. */
async function setup() {
  const tools = (await startEngine()).engine.session.combatSimulator;
  const content = setupContentOf(tools)!;
  const [map] = ok(tools.getCombatMaps());
  const teamsOf = (agents: readonly CombatantRow[], enemies: readonly CombatantRow[]): TeamsSetup => ({
    agents: { team: '', rows: agents },
    enemies: { team: '', rows: enemies },
  });
  const started = (teams: TeamsSetup, filled: SetupContent = content) =>
    tools.startTacticalCombat(tacticalSetupOf(filled, map!, teams, { seed: OPENING_SEED }));
  const archetypeOf = (side: Side, place = 0): CombatantArchetype =>
    content.archetypes.filter((item) => item.side === side)[place]!;
  return { tools, content, teamsOf, started, archetypeOf };
}

/** What a Combatant has of its Combatant archetype, as a Tactical combat holds it. */
const hasOf = (combatant: TacticalCombatant) => ({
  attributes: combatant.attributes,
  terror: combatant.terror,
  weapon: combatant.weapon,
  armor: combatant.armor,
  explosives: combatant.explosives,
  healthHundredths: combatant.healthHundredths,
  exhaustionHundredths: combatant.exhaustionHundredths,
});

describe('CSIM: Setup, Teams', () => {
  it('opens with the first team of each side that has room in the Starting area of its side', async () => {
    const { content, archetypeOf } = await setup();
    const map = field();
    const room = startingAreaTiles(layout(map), 'enemies').length;
    const sized = (side: Side, id: string, count: number) => ({
      type: 'TacticalCombatTeam' as const,
      id,
      name: id,
      side,
      combatants: [
        {
          archetype: archetypeOf(side).id,
          count,
          missions: 0,
          weapon: null,
          armor: null,
          explosives: null,
        },
      ],
    });
    const fixture = {
      ...content,
      teams: [
        sized('enemies', 'crowded', room + 1),
        sized('enemies', 'full', room),
        sized('enemies', 'small', 1),
        sized('agents', 'squad', 1),
      ],
    };
    const teams = openingTeams(fixture, layout(map));
    expect(teams.agents).toEqual({ team: 'squad', rows: [{ archetype: archetypeOf('agents').id }] });
    expect(teams.enemies.team).toBe('full');
    expect(teams.enemies.rows).toHaveLength(room);
    // A Combat map with no Starting area has room for none, and the first team of the side is taken.
    expect(openingTeams(fixture, layout(open(4, 4))).enemies.team).toBe('crowded');
  });

  it('Place: on every Combat map of the Game build, each Combatant has what their Combatant archetype and the line of their team give them', async () => {
    const { tools, content } = await setup();
    const pieces = pieceCatalogOfTools(tools);
    for (const map of ok(tools.getCombatMaps())) {
      const teams = openingTeams(content, layoutOf(map, pieces));
      const placing = ok(
        tools.startTacticalCombat(tacticalSetupOf(content, map, teams, { seed: OPENING_SEED })),
      );
      expect(placing.stage).toBe('placement');
      expect(placing.combatants.map(hasOf), map.id).toEqual(
        [...teams.agents.rows, ...teams.enemies.rows].map(({ archetype, given = {} }) => {
          const { level, terror, weapon, armor, explosives } = content.archetypes.find(
            (item) => item.id === archetype,
          )!;
          const reached = levelAfterMissions(content.attributes, level, given.missions ?? 0);
          return {
            attributes: allAt(reached),
            terror,
            weapon: given.weapon ?? weapon,
            armor: given.armor ?? armor,
            explosives: given.explosives ?? explosives,
            healthHundredths: mostHealthOf(content.rules, reached),
            exhaustionHundredths: 0,
          };
        }),
      );
    }
  });

  it('Many Tactical combats: the one with a number begins as that of Place and Begin with this number as the seed', async () => {
    const { tools, content } = await setup();
    const [builtIn] = ok(tools.getCombatMaps());
    const own = { ...builtIn!, id: 'one-of-my-own' };
    const teams = openingTeams(content, layoutOf(builtIn!, pieceCatalogOfTools(tools)));
    const sides = combatantsOfTeams(content, teams);
    for (const { map, mode, plainView } of [
      { map: builtIn!, mode: 'simultaneous', plainView: false },
      { map: own, mode: 'turnBased', plainView: true },
    ] as const) {
      const { setupSeedOf } = pairingSetUp(
        { ...sides, map: map === own ? own : map.id, mode, plainView },
        null,
      );
      const held = ok(decodeTacticalSetupSeed(setupSeedOf(7)));
      expect(held.inputs).toEqual([{ time: 0, input: { kind: 'begin' } }]);
      expect(ok(tools.startTacticalCombat(ok(setupOfTacticalSetupSeed(held))))).toEqual(
        ok(tools.startTacticalCombat(tacticalSetupOf(content, map, teams, { seed: '7', mode, plainView }))),
      );
    }
  });

  it('Names: after the Combatant archetype and the place among all of it, those of the Agents’ side first', async () => {
    const { teamsOf, started, archetypeOf } = await setup();
    const [one, other] = [archetypeOf('agents'), archetypeOf('enemies', 1)];
    const enemy = archetypeOf('enemies');
    const rowsOf = (...archetypes: CombatantArchetype[]) => archetypes.map(({ id }) => ({ archetype: id }));
    const { combatants } = ok(started(teamsOf(rowsOf(one, other, one), rowsOf(one, enemy))));
    expect(combatants.map((combatant) => combatant.name)).toEqual([
      `${one.name} 1`,
      `${other.name} 1`,
      `${one.name} 2`,
      `${one.name} 3`,
      `${enemy.name} 1`,
    ]);
  });

  it('what is set in a row stands in place of what its Combatant archetype gives, and that set again sets nothing', async () => {
    const { content: built, teamsOf, started, archetypeOf } = await setup();
    const [carried, other, explosive] = built.explosives.map((item) => item.id) as [string, string, string];
    const archetype = { ...archetypeOf('agents'), explosives: { [carried]: 1, [other]: 2 } };
    const content: SetupContent = {
      ...built,
      archetypes: built.archetypes.map((item) => (item.id === archetype.id ? archetype : item)),
    };
    const row: CombatantRow = { archetype: archetype.id };
    const enemies = [{ archetype: archetypeOf('enemies').id }];
    const weapon = content.weapons.find((item) => item.id !== archetype.weapon)!.id;
    const armor = content.armors.find((item) => item.id !== archetype.armor)!.id;
    let set = withRowValue(content, row, 'weapon', weapon);
    set = withRowValue(content, set, 'armor', armor);
    set = withRowValue(content, set, 'currentHealth', '12.5');
    set = withRowValue(content, set, 'exhaustion', '30');
    set = withRowExplosive(content, set, explosive, 2);
    set = withRowExplosive(content, set, carried, 0);
    expect(hasOf(ok(started(teamsOf([set], enemies), content)).combatants[0]!)).toEqual({
      attributes: allAt(archetype.level),
      terror: archetype.terror,
      weapon,
      armor,
      explosives: { [other]: 2, [explosive]: 2 },
      healthHundredths: 1250,
      exhaustionHundredths: 3000,
    });
    set = withRowValue(content, set, 'weapon', archetype.weapon);
    set = withRowValue(content, set, 'armor', archetype.armor);
    set = withRowValue(content, set, 'currentHealth', mostHealthText(content, row));
    set = withRowValue(content, set, 'exhaustion', '0');
    set = withRowExplosive(content, set, explosive, 0);
    set = withRowExplosive(content, set, carried, 1);
    expect(set).toEqual(row);
    // A field that holds no number, and one of Missions that holds no whole number, has the setup rejected.
    for (const [part, text] of [
      ['exhaustion', ''],
      ['missions', ''],
      ['missions', '1.5'],
    ] as const) {
      expect(started(teamsOf([withRowValue(content, row, part, text)], enemies), content).ok, part).toBe(
        false,
      );
    }
  });

  it('the Missions that an Agent has survived raise every level of theirs, and with it their most Health', async () => {
    const { content, teamsOf, started, archetypeOf } = await setup();
    const { id, level } = archetypeOf('agents');
    const row = withRowValue(content, { archetype: id }, 'missions', '7');
    const [agent] = ok(started(teamsOf([row], [{ archetype: archetypeOf('enemies').id }]))).combatants;
    const reached = levelAfterMissions(content.attributes, level, 7);
    expect(reached).toBeGreaterThan(level);
    expect(agent).toMatchObject({
      attributes: allAt(reached),
      healthHundredths: mostHealthOf(content.rules, reached),
    });
  });

  it('Add appends a copy of the last row, or a row of the first Combatant archetype made for an empty side', async () => {
    const { content, archetypeOf } = await setup();
    const last: CombatantRow = { archetype: archetypeOf('enemies', 1).id, exhaustion: '20' };
    const rows = [{ archetype: archetypeOf('agents').id }, last];
    expect(withAddedRow(content, 'agents', rows)).toEqual([...rows, last]);
    expect(withAddedRow(content, 'enemies', [])).toEqual([{ archetype: archetypeOf('enemies').id }]);
  });

  it('offers only the Weapons that a WeaponHandling names', async () => {
    const { tools, content } = await setup();
    const [taken, ...others] = ok(tools.getWeaponHandlings());
    const offered = setupContentOf({
      ...tools,
      getWeaponHandlings: () => ({ ok: true, value: others, autosaveFailures: [] }),
    });
    expect(offered!.weapons).toEqual(content.weapons.filter((weapon) => weapon.id !== taken!.weapon));
  });

  it('View options: teams that name what the Game build no longer has are dropped', async () => {
    const { content, teamsOf, archetypeOf } = await setup();
    const row: CombatantRow = { archetype: archetypeOf('agents').id };
    const teams = teamsOf([row], [{ archetype: archetypeOf('enemies').id }]);
    expect(keptTeams(content, teams)).toEqual(teams);
    for (const gone of [
      { archetype: 'gone' },
      { ...row, weapon: 'gone' },
      { ...row, armor: 'gone' },
      { ...row, explosives: { gone: 1 } },
      { ...row, given: { weapon: 'gone' } },
    ]) {
      expect(keptTeams(content, teamsOf([row, gone], teams.enemies.rows)), JSON.stringify(gone)).toBeNull();
    }
  });

  it('a team has one row for each of its Combatants, with what its line gives them', async () => {
    const { content, archetypeOf } = await setup();
    const { id } = archetypeOf('agents');
    const line = { archetype: id, missions: 0, weapon: null, armor: null, explosives: null };
    const [weapon] = content.weapons;
    const team = {
      ...content.teams[0]!,
      combatants: [
        { ...line, count: 2 },
        { ...line, count: 1, missions: 5, weapon: weapon!.id, explosives: {} },
      ],
    };
    expect(rowsOfTeam({ ...content, teams: [team] }, team.id)).toEqual([
      { archetype: id },
      { archetype: id },
      { archetype: id, given: { missions: 5, weapon: weapon!.id, explosives: {} } },
    ]);
  });
});
