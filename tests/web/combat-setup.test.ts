/**
 * Tests of CSIM2, Setup, Teams, on the module that decides it without a browser: the teams it opens with, what a row
 * gives its Combatant, and the Tactical combat that Place starts.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  layoutOf,
  startingAreaTiles,
  type CombatantArchetypeGdr,
  type Side,
  type TacticalCombatant,
} from '../../src/engine/index.ts';
import { OPENING_SEED } from '../../src/web/combat-v2/combat-model.ts';
import { pieceCatalogOfTools } from '../../src/web/combat-v2/map-model.ts';
import {
  keptTeams,
  openingTeams,
  setupContentOf,
  setupContentWith,
  tacticalSetupOf,
  withAddedRow,
  withRowExplosive,
  withRowValue,
  type CombatantRow,
  type SetupContent,
  type TeamsSetup,
} from '../../src/web/combat-v2/team-rows.ts';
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
  const archetypeOf = (side: Side, place = 0): CombatantArchetypeGdr =>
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

describe('CSIM2: Setup, Teams', () => {
  it('opens with the first team of each side that has room in the Starting area of its side', async () => {
    const { content, archetypeOf } = await setup();
    const map = field();
    const room = startingAreaTiles(layout(map), 'enemies').length;
    const sized = (side: Side, id: string, count: number) => ({
      type: 'TacticalCombatTeam' as const,
      id,
      name: id,
      side,
      combatants: [{ archetype: archetypeOf(side).id, count }],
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

  it('Place: on every Combat map of the Game build, each Combatant has all that its Combatant archetype has', async () => {
    const { tools, content } = await setup();
    const pieces = pieceCatalogOfTools(tools);
    for (const map of ok(tools.getCombatMaps())) {
      const teams = openingTeams(content, layoutOf(map, pieces));
      const placing = ok(
        tools.startTacticalCombat(tacticalSetupOf(content, map, teams, { seed: OPENING_SEED })),
      );
      expect(placing.stage).toBe('placement');
      expect(placing.combatants.map(hasOf), map.id).toEqual(
        [...teams.agents.rows, ...teams.enemies.rows].map((row) => {
          const { attributes, terror, weapon, armor, explosives } = content.archetypes.find(
            (item) => item.id === row.archetype,
          )!;
          const unhurt = { healthHundredths: attributes.health * 100, exhaustionHundredths: 0 };
          return { attributes, terror, weapon, armor, explosives, ...unhurt };
        }),
      );
    }
  });

  it('Names: after the Combatant archetype and the place among all of it, those of the Agents’ side first', async () => {
    const { teamsOf, started, archetypeOf } = await setup();
    const [one, other] = [archetypeOf('agents', 0), archetypeOf('agents', 1)];
    const enemy = archetypeOf('enemies');
    const rowsOf = (...archetypes: CombatantArchetypeGdr[]) =>
      archetypes.map(({ id }) => ({ archetype: id }));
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
    const { content, teamsOf, started, archetypeOf } = await setup();
    const archetype = archetypeOf('agents');
    const row: CombatantRow = { archetype: archetype.id };
    const enemies = [{ archetype: archetypeOf('enemies').id }];
    const weapon = content.weapons.find((item) => item.id !== archetype.weapon)!.id;
    const armor = content.armors.find((item) => item.id !== archetype.armor)!.id;
    const explosive = content.explosives.find((item) => archetype.explosives[item.id] === undefined)!.id;
    const carried = Object.keys(archetype.explosives)[0]!;
    let set = withRowValue(content, row, 'weapon', weapon);
    set = withRowValue(content, set, 'armor', armor);
    set = withRowValue(content, set, 'currentHealth', '12.5');
    set = withRowValue(content, set, 'exhaustion', '30');
    set = withRowExplosive(content, set, explosive, 2);
    set = withRowExplosive(content, set, carried, 0);
    const { [carried]: _none, ...others } = archetype.explosives;
    expect(hasOf(ok(started(teamsOf([set], enemies))).combatants[0]!)).toEqual({
      attributes: archetype.attributes,
      terror: archetype.terror,
      weapon,
      armor,
      explosives: { ...others, [explosive]: 2 },
      healthHundredths: 1250,
      exhaustionHundredths: 3000,
    });
    set = withRowValue(content, set, 'weapon', archetype.weapon);
    set = withRowValue(content, set, 'armor', archetype.armor);
    set = withRowValue(content, set, 'currentHealth', String(archetype.attributes.health));
    set = withRowValue(content, set, 'exhaustion', '0');
    set = withRowExplosive(content, set, explosive, 0);
    set = withRowExplosive(content, set, carried, archetype.explosives[carried]!);
    expect(set).toEqual(row);
    // A field that holds no number has the setup rejected.
    const empty = withRowValue(content, row, 'exhaustion', '');
    expect(started(teamsOf([empty], enemies)).ok).toBe(false);
  });

  it('each Combatant has the Attributes that the Combatant archetypes tab holds for its kind', async () => {
    const { content, teamsOf, started, archetypeOf } = await setup();
    const archetype = archetypeOf('agents');
    const health = archetype.attributes.health + 10;
    const tried = setupContentWith(content, { [archetype.id]: { health, speed: 130 } });
    const teams = teamsOf([{ archetype: archetype.id }], [{ archetype: archetypeOf('enemies').id }]);
    expect(hasOf(ok(started(teams, tried)).combatants[0]!)).toMatchObject({
      attributes: { ...archetype.attributes, health, speed: 130 },
      healthHundredths: health * 100,
    });
  });

  it('Add appends a copy of the last row, or a row of the first Combatant archetype made for an empty side', async () => {
    const { content, archetypeOf } = await setup();
    const last: CombatantRow = { archetype: archetypeOf('agents', 1).id, exhaustion: '20' };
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
    ]) {
      expect(keptTeams(content, teamsOf([row, gone], teams.enemies.rows)), JSON.stringify(gone)).toBeNull();
    }
  });
});
