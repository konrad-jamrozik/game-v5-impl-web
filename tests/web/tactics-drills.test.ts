/**
 * Tests of TSIM, Drills, on the module that decides them without a browser: each Drill, and each Tactical AI benchmark,
 * which is one, gives a valid Combat map on which its Combatants are placed where it says and Begin gives each the
 * Stance it sets.
 */
import { describe, expect, it } from 'vite-plus/test';
import { mapChecks } from '../../src/web/combat-v2/map-editor.ts';
import { pieceCatalogOfTools } from '../../src/web/combat-v2/map-model.ts';
import { placeInputs, placesOf } from '../../src/web/combat-v2/placing.ts';
import { setupContentOf } from '../../src/web/combat-v2/team-rows.ts';
import { TACTICAL_AI_BENCHMARKS } from '../../src/web/tactics/benchmarks.ts';
import {
  DRILLS,
  drillBeginInputs,
  drillMap,
  drillPlaceInputs,
  drillSetup,
} from '../../src/web/tactics/drills.ts';
import type { TacticsValues } from '../../src/web/tactics/values.ts';
import type { Engine, TacticalCombatState } from '../../src/engine/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';

type Tools = Engine['session']['combatSimulator'];

const ALL = [...DRILLS, ...TACTICAL_AI_BENCHMARKS];

/** The Tactics values of the Game build. */
const valuesOfTools = (tools: Tools): TacticsValues => ({
  ai: ok(tools.getTacticalAiParameters()),
  detection: ok(tools.getTacticalDetectionParameters()),
  strain: ok(tools.getTacticalStrainParameters()),
});

describe('TSIM: Drills', () => {
  it('each is fought on a valid Combat map, with its Combatants on their Tiles and with the Stances it sets', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const content = setupContentOf(tools)!;
    const pieces = pieceCatalogOfTools(tools);
    const builtIn = ok(tools.getCombatMaps());
    const values = valuesOfTools(tools);
    expect(new Set(ALL.map(({ id }) => id)).size).toBe(ALL.length);
    for (const drill of ALL) {
      const map = drillMap(drill, pieces, builtIn);
      expect(map, drill.id).not.toBeNull();
      expect(
        mapChecks(map!, pieces).filter((check) => !check.holds),
        drill.id,
      ).toEqual([]);
      const fight = { seed: '1', plainView: drill.plainView === true, values };
      let state = ok(tools.startTacticalCombat(drillSetup(content, drill, map!, fight)));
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
          if (combatant.stanceTile !== undefined) {
            expect(placed[index]!.stanceGiven?.tile, `${drill.id} ${side} ${index}`).toEqual(
              combatant.stanceTile,
            );
          }
        });
      }
    }
  });

  it('Restart with new seed: puts each Combatant on the Tile it stood on, though the seed drew another', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const content = setupContentOf(tools)!;
    const drill = DRILLS.find((item) => item.id === 'compound')!;
    const map = drillMap(drill, pieceCatalogOfTools(tools), ok(tools.getCombatMaps()))!;
    const started = (seed: string) =>
      ok(
        tools.startTacticalCombat(
          drillSetup(content, drill, map, { seed, plainView: false, values: valuesOfTools(tools) }),
        ),
      );
    const tilesOf = (state: TacticalCombatState) => state.combatants.map((item) => item.tile);
    const first = started('1');
    let again = started('2');
    expect(tilesOf(again)).not.toEqual(tilesOf(first));
    for (const input of placeInputs(placesOf(first), again)) {
      again = ok(tools.applyTacticalInput(again, input));
    }
    expect(tilesOf(again)).toEqual(tilesOf(first));
  });

  it('places its Combatants whatever Tiles Start drew for them, e.g. when one stands on the Tile of another', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const content = setupContentOf(tools)!;
    const pieces = pieceCatalogOfTools(tools);
    const builtIn = ok(tools.getCombatMaps());
    const values = valuesOfTools(tools);
    for (const drill of ALL) {
      const map = drillMap(drill, pieces, builtIn)!;
      for (const seed of ['2', '3', '4', '5', '6', '7', '8']) {
        const fight = { seed, plainView: drill.plainView === true, values };
        let state = ok(tools.startTacticalCombat(drillSetup(content, drill, map, fight)));
        for (const input of drillPlaceInputs(drill, state)) {
          state = ok(tools.applyTacticalInput(state, input));
        }
        const placed = state.combatants.filter((item) => item.side === 'agents');
        drill.agents.forEach((combatant, index) => {
          if (combatant.tile !== undefined) {
            const { x, y } = placed[index]!.tile;
            const off = Math.max(Math.abs(x - combatant.tile.x), Math.abs(y - combatant.tile.y));
            // In a benchmark the seed has each start up to a Tile beside its own.
            expect(off, `${drill.id} seed ${seed} ${index}`).toBeLessThanOrEqual(
              drill.strays === true ? 1 : 0,
            );
          }
        });
      }
    }
  });
});
