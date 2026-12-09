/**
 * Tests of TSIM, Drills, on the module that decides them without a browser: each Drill gives a valid Combat map on
 * which its Combatants are placed where it says and Begin gives each the Stance it sets.
 */
import { describe, expect, it } from 'vite-plus/test';
import { mapChecks } from '../../src/web/combat-v2/map-editor.ts';
import { pieceCatalogOfTools } from '../../src/web/combat-v2/map-model.ts';
import {
  DRILLS,
  drillBeginInputs,
  drillMap,
  drillPlaceInputs,
  drillSetup,
} from '../../src/web/tactics/drills.ts';
import { ok, startEngine } from '../helpers/engine.ts';

describe('TSIM: Drills', () => {
  it('each is fought on a valid Combat map, with its Combatants on their Tiles and with the Stances it sets', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const content = ok(tools.getContent());
    const pieces = pieceCatalogOfTools(tools);
    const builtIn = ok(tools.getCombatMaps());
    const ai = ok(tools.getTacticalAiParameters());
    for (const drill of DRILLS) {
      const map = drillMap(drill, pieces, builtIn);
      expect(map, drill.id).not.toBeNull();
      expect(
        mapChecks(map!, pieces).filter((check) => !check.holds),
        drill.id,
      ).toEqual([]);
      let state = ok(tools.startTacticalCombat(drillSetup(content, drill, map!, '1', ai)));
      expect(state.trace).toEqual([]);
      for (const input of drillPlaceInputs(drill, state)) {
        state = ok(tools.applyTacticalInput(state, input));
      }
      for (const side of ['agents', 'enemies'] as const) {
        const placed = state.combatants.filter((item) => item.side === side);
        drill[side].forEach((combatant, index) => {
          if (combatant.tile !== undefined) {
            expect(placed[index]!.tile, `${drill.id} ${side} ${index}`).toEqual(combatant.tile);
          }
        });
      }
      state = ok(tools.applyTacticalInput(state, { kind: 'begin' }));
      for (const input of drillBeginInputs(drill, state)) {
        state = ok(tools.applyTacticalInput(state, input));
      }
      for (const side of ['agents', 'enemies'] as const) {
        const placed = state.combatants.filter((item) => item.side === side);
        drill[side].forEach((combatant, index) => {
          if (combatant.stance !== undefined) {
            expect(placed[index]!.stance, `${drill.id} ${side} ${index}`).toBe(combatant.stance);
          }
        });
      }
    }
  });

  it('places its Combatants whatever Tiles Start drew for them, e.g. when one stands on the Tile of another', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const content = ok(tools.getContent());
    const pieces = pieceCatalogOfTools(tools);
    const builtIn = ok(tools.getCombatMaps());
    const ai = ok(tools.getTacticalAiParameters());
    for (const drill of DRILLS) {
      const map = drillMap(drill, pieces, builtIn)!;
      for (const seed of ['2', '3', '4', '5', '6', '7', '8']) {
        let state = ok(tools.startTacticalCombat(drillSetup(content, drill, map, seed, ai)));
        for (const input of drillPlaceInputs(drill, state)) {
          state = ok(tools.applyTacticalInput(state, input));
        }
        const placed = state.combatants.filter((item) => item.side === 'agents');
        drill.agents.forEach((combatant, index) => {
          if (combatant.tile !== undefined) {
            expect(placed[index]!.tile, `${drill.id} seed ${seed} ${index}`).toEqual(combatant.tile);
          }
        });
      }
    }
  });
});
