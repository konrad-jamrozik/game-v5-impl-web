/**
 * Tests of CSIM, Selected Combatant, on the modules that decide it without a browser: when an Explosive is marked
 * for a Use explosive by pointer, and the Order input of that Use explosive.
 */
import { describe, expect, it } from 'vite-plus/test';
import { type TacticalCombatState } from '../../src/engine/index.ts';
import { useExplosiveInput, explosiveMarked, orderLine } from '../../src/web/tactical-combat/combat-model.ts';
import {
  TEST_CHARGE,
  TEST_FRAG,
  TEST_INCENDIARY,
  TEST_ROCKET,
  after,
  applied,
  at,
  begunByHand,
  combatant,
  field,
  scene,
} from '../helpers/tactical-combat.ts';

/**
 * A fight by hand on a field: Agent 1 on (3, 3) with the Facing east, carrying one of each Fixture Explosive, Agent 2
 * and Agent 3 behind it, and Soldier 1 and Soldier 2 to the east.
 */
function fight(map = field()): TacticalCombatState {
  const explosives = Object.fromEntries(
    [TEST_FRAG, TEST_INCENDIARY, TEST_ROCKET, TEST_CHARGE].map((explosive) => [explosive.id, 1]),
  );
  return begunByHand(
    scene(
      map,
      [
        { tile: at(2, 2), setup: { name: 'Agent 1', explosives }, values: { facing: 'east' } },
        { tile: at(0, 5), setup: { name: 'Agent 2' }, values: { facing: 'east' } },
        { tile: at(0, 7), setup: { name: 'Agent 3' }, values: { facing: 'east' } },
      ],
      [
        { tile: at(10, 6), setup: { name: 'Soldier 1' }, values: { facing: 'west' } },
        { tile: at(8, 3), setup: { name: 'Soldier 2' }, values: { facing: 'west' } },
      ],
    ),
  );
}

describe('CSIM: Selected Combatant, Explosive buttons', () => {
  const state = fight();
  const agent = combatant(state, 'agents-1');

  it('an Explosive is marked while the fight goes on and the selected Combatant is Able to fight and carries it', () => {
    expect(explosiveMarked(state, agent, TEST_FRAG.id)).toBe(TEST_FRAG.id);
    expect(explosiveMarked(state, agent, TEST_ROCKET.id)).toBe(TEST_ROCKET.id);
    // None was pressed, or none is selected.
    expect(explosiveMarked(state, agent, null)).toBeNull();
    expect(explosiveMarked(state, null, TEST_FRAG.id)).toBeNull();
    expect(explosiveMarked(null, agent, TEST_FRAG.id)).toBeNull();
    expect(explosiveMarked(state, agent, 'no_explosive')).toBeNull();
    // Another Combatant, which carries none of it, has no mark.
    expect(explosiveMarked(state, combatant(state, 'agents-2'), TEST_FRAG.id)).toBeNull();
    expect(explosiveMarked(state, { ...agent, condition: 'dead' }, TEST_FRAG.id)).toBeNull();
    // The mark goes once the Combatant has made the Release of the last it carried.
    const thrown = after(
      applied(state, useExplosiveInput('agents-1', TEST_FRAG.id, at(8, 2))),
      TEST_FRAG.releaseTime,
    );
    expect(combatant(thrown, 'agents-1').explosives[TEST_FRAG.id] ?? 0).toBe(0);
    expect(explosiveMarked(thrown, combatant(thrown, 'agents-1'), TEST_FRAG.id)).toBeNull();
    expect(explosiveMarked(thrown, combatant(thrown, 'agents-1'), TEST_ROCKET.id)).toBe(TEST_ROCKET.id);
    // And outside the fight, e.g. once the Tactical combat has ended.
    expect(explosiveMarked({ ...state, stage: 'ended' }, agent, TEST_FRAG.id)).toBeNull();
  });

  it('Use explosive by pointer: the Order input gives the selected Combatant the Use explosive with the marked Explosive at the Tile', () => {
    const input = useExplosiveInput('agents-1', TEST_FRAG.id, at(8, 2));
    expect(input).toEqual({
      kind: 'order',
      combatant: 'agents-1',
      order: { kind: 'bomb', explosive: TEST_FRAG.id, tile: at(8, 2) },
    });
    const sent = applied(state, input);
    expect(orderLine(sent, combatant(sent, 'agents-1'))).toBe(
      `Use explosive (9, 3) with a ${TEST_FRAG.name} by hand`,
    );
  });
});
