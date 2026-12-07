/**
 * Tests of CSIM2, Setup, Explosives, on the module that decides it without a browser: what each Combatant carries
 * once it is placed.
 */
import { describe, expect, it } from 'vite-plus/test';
import { layoutOf } from '../../src/engine/index.ts';
import {
  OPENING_EXPLOSIVES,
  OPENING_SEED,
  openingTeams,
  tacticalSetupOf,
  withExplosiveCount,
} from '../../src/web/combat-v2/combat-model.ts';
import { pieceCatalogOfTools } from '../../src/web/combat-v2/map-model.ts';
import { ok, startEngine } from '../helpers/engine.ts';

describe('CSIM2: Setup, Explosives', () => {
  it('Place: each Combatant of a side carries what the fields of its side hold, of the Explosives of the Game build', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const content = ok(tools.getContent());
    const explosives = ok(tools.getExplosives());
    const map = ok(tools.getCombatMaps())[0]!;
    const teams = openingTeams(content, layoutOf(map, pieceCatalogOfTools(tools)));
    // As the fields open: one of each thrown Explosive, and none of any other.
    const opening = Object.fromEntries(
      explosives.filter((explosive) => explosive.delivery === 'thrown').map((explosive) => [explosive.id, 1]),
    );
    expect(Object.keys(opening).length).toBeGreaterThan(0);
    expect(Object.keys(opening).length).toBeLessThan(explosives.length);
    const opened = tacticalSetupOf(content, map, teams, OPENING_SEED, explosives, OPENING_EXPLOSIVES);
    for (const row of [...opened.agents, ...opened.enemies]) {
      expect(row.explosives).toEqual(opening);
    }
    // The Agents carry 2 of the last Explosive and none of the first, and the Enemies carry none at all.
    const [first, last] = [explosives[0]!, explosives.at(-1)!];
    let carried = withExplosiveCount(
      withExplosiveCount(OPENING_EXPLOSIVES, 'agents', first.id, 0),
      'agents',
      last.id,
      2,
    );
    for (const explosive of explosives) {
      carried = withExplosiveCount(carried, 'enemies', explosive.id, 0);
    }
    const setup = tacticalSetupOf(content, map, teams, OPENING_SEED, explosives, carried);
    const agentsCarry = { ...opening, [last.id]: 2 };
    delete agentsCarry[first.id];
    for (const row of setup.agents) {
      expect(row.explosives).toEqual(agentsCarry);
    }
    for (const row of setup.enemies) {
      expect(row.explosives).toEqual({});
    }
    const placing = ok(tools.startTacticalCombat(setup));
    expect(placing.combatants.map((item) => item.explosives)).toEqual([
      ...setup.agents.map(() => agentsCarry),
      ...setup.enemies.map(() => ({})),
    ]);
    // Without the Explosives of the Game build, no Combatant carries any.
    expect(tacticalSetupOf(content, map, teams, OPENING_SEED).agents[0]!.explosives).toEqual({});
  });
});
