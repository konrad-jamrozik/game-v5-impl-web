/**
 * Tests of CSIM, Demolition simulator, on the module that makes its Tactical combat: the Combatant is put on any free
 * Tile, what they broke stays broken, nothing harms them, and their Explosives never run out.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  TIME_UNIT,
  type CombatTools,
  type TacticalCombatState,
  type TilePosition,
} from '../../src/engine/index.ts';
import { pieceCatalogOfTools } from '../../src/simulators/pieces.ts';
import { setupContentOf } from '../../src/simulators/team-rows.ts';
import {
  DEMOLISHER,
  demolisherIn,
  demolitionOn,
  isUsingExplosive,
  ordered,
  putOn,
} from '../../src/web/tactical-combat/demolition.ts';
import { mapShown } from '../../src/web/tactical-combat/map-model.ts';
import { NO_RAIL_FIRE, RAIL_WEAPONS, pulled, railFired } from '../../src/web/tactical-combat/rail-weapons.ts';
import { ok, startEngine } from '../helpers/engine.ts';

/** The Tactical combat once the Combatant has sent the Explosive and it has burst. */
function afterBlast(tools: CombatTools, from: TacticalCombatState): TacticalCombatState {
  let state = from;
  for (let steps = 0; steps < 100 && (isUsingExplosive(state) || state.underWay.length > 0); steps += 1) {
    state = ok(tools.advanceTacticalCombat(state, 10));
  }
  return state;
}

/** A Tile that the Combatant reaches with a C4 charge, which would break something there. */
function breakableTile(tools: CombatTools, state: TacticalCombatState): TilePosition {
  for (let y = 0; y < state.map.height; y += 1) {
    for (let x = 0; x < state.map.width; x += 1) {
      const blast = ok(tools.getTacticalBlast(state, DEMOLISHER, 'c4_charge', { x, y }));
      if (blast.allowed && blast.pieces.length > 0) {
        return { x, y };
      }
    }
  }
  throw new Error('Nothing on the Combat map can be broken from where the Combatant stands');
}

describe('CSIM: Demolition simulator', () => {
  it('the Combatant goes on breaking the Combat map from wherever they are put, unharmed, with Explosives that never run out', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const pieces = pieceCatalogOfTools(tools);
    const content = setupContentOf(tools)!;
    const map = ok(tools.getCombatMaps())[0]!;
    let state = ok(demolitionOn(tools, content, map, pieces, null)!);
    const target = breakableTile(tools, state);
    const health = demolisherIn(state)!.healthHundredths;
    state = ok(putOn(tools, state, target, pieces));
    expect(demolisherIn(state)!.tile).toEqual(target);
    // More than anybody can carry of one Explosive, each of them on the very Tile on which the Combatant stands.
    let columns = 0;
    for (let used = 1; used <= 11; used += 1) {
      state = afterBlast(
        tools,
        ok(ordered(tools, state, { kind: 'bomb', explosive: 'c4_charge', tile: target }, pieces)),
      );
      expect(state.stage).toBe('fight');
      expect(state.log.filter((entry) => entry.kind === 'blast')).toHaveLength(used);
      columns = state.broken.reduce((sum, piece) => sum + piece.columns.length, 0);
    }
    expect(columns).toBeGreaterThan(0);
    expect(demolisherIn(state)).toMatchObject({ healthHundredths: health, condition: 'ableToFight' });
    // Put somewhere else, they leave what is broken as it is; the Combat map begun again is whole.
    const { broken } = state;
    const opening = demolisherIn(ok(demolitionOn(tools, content, map, pieces, null)!))!.tile;
    state = ok(putOn(tools, state, opening, pieces));
    expect(demolisherIn(state)!.tile).toEqual(opening);
    expect(state.broken).toEqual(broken);
    const whole = ok(demolitionOn(tools, content, map, pieces, target)!);
    expect(whole.broken).toEqual([]);
    expect(demolisherIn(whole)!.tile).toEqual(target);
  });

  it('the Elerium grenade breaks Pieces 1.5 times and the Elerium bomb twice as far as the C4 charge', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const pieces = pieceCatalogOfTools(tools);
    const map = ok(tools.getCombatMaps())[0]!;
    const state = ok(demolitionOn(tools, setupContentOf(tools)!, map, pieces, null)!);
    const target = breakableTile(tools, state);
    const { breachRadius, blastRadius } = state.explosives.find(({ id }) => id === 'c4_charge')!;
    for (const [id, larger] of [
      ['elerium_grenade', 1.5],
      ['elerium_bomb', 2],
    ] as const) {
      expect(state.explosives.find((explosive) => explosive.id === id)).toMatchObject({
        breachRadius: larger * breachRadius,
        blastRadius: larger * blastRadius,
      });
      const burst = afterBlast(
        tools,
        ok(ordered(tools, state, { kind: 'bomb', explosive: id, tile: target }, pieces)),
      );
      expect(burst.broken.length).toBeGreaterThan(0);
    }
  });

  it('a rail weapon goes on firing and breaking for as long as it is told to, and the Combat map stays broken', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const pieces = pieceCatalogOfTools(tools);
    const map = ok(tools.getCombatMaps())[0]!;
    const opened = ok(demolitionOn(tools, setupContentOf(tools)!, map, pieces, null)!);
    const target = breakableTile(tools, opened);
    const pointed = { point: { x: target.x + 0.5, z: target.y + 0.5 }, lean: { x: 0, z: 0 } };
    const shown = mapShown(map, pieces);
    for (const weapon of RAIL_WEAPONS) {
      let state = opened;
      let fire = pulled(NO_RAIL_FIRE, weapon, state.time);
      const spent = 20 * TIME_UNIT;
      for (let ticks = 0; ticks < spent; ticks += 2) {
        state = ok(tools.advanceTacticalCombat(state, 2));
        ({ state, fire } = railFired(tools, state, { combatant: DEMOLISHER, weapon, pointed, shown }, fire));
      }
      expect(fire.made).toBe(1 + Math.floor((spent - weapon.spinUp) / weapon.every));
      expect(state.broken.length).toBeGreaterThan(0);
      expect(ok(tools.advanceTacticalCombat(state, TIME_UNIT)).broken).toEqual(state.broken);
    }
  });
});
