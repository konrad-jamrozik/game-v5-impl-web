/**
 * Tests of CSIM2, Combatants on the Map view, Fallen: the fall of a Combatant that a shot fells starts as the shot is
 * seen to reach it.
 */
import { describe, expect, it } from 'vite-plus/test';
import { damageBounds } from '../../src/engine/mechanics/combat/combat.ts';
import { NO_SELECTION, figurePoses } from '../../src/web/combat-v2/combat-model.ts';
import { landsAfter } from '../../src/web/combat-v2/shot-effects.ts';
import { gdrs } from '../helpers/game.ts';
import {
  TEST_DAMAGE,
  after,
  begunByHand,
  combatants,
  field,
  firesOf,
  fixedShots,
  ordered,
  shootAt,
  startedWith,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const E1 = 'enemies-1';
const DAMAGE = damageBounds(TEST_DAMAGE, gdrs.combatParameters).lo;

describe('CSIM2: Fallen', () => {
  it('a Combatant that a shot fells stands until the round that is drawn reaches it', () => {
    const begun = begunByHand(
      startedWith(field(), combatants(1), combatants(1, { attributes: { health: DAMAGE } })),
    );
    const state = after(ordered(begun, A1, shootAt(E1)), 1000, fixedShots(true, DAMAGE));
    const fired = firesOf(state).at(-1)?.time ?? Number.NaN;
    const lands = fired + landsAfter('rifle') * 10;
    expect(lands).toBeGreaterThan(fired);
    const figure = (time: number) =>
      figurePoses(state, time, NO_SELECTION, () => 'rifle').find((pose) => pose.id === E1);

    const standing = figure(fired)?.limp?.points;
    expect(standing).toBeDefined();
    expect(figure(lands - 1)?.fallen).toBe(0);
    expect(figure(lands - 1)?.limp?.points).toEqual(standing);
    expect(figure(lands + 5)?.fallen).toBeGreaterThan(0);
    expect(figure(lands + 5)?.limp?.points).not.toEqual(standing);
  });
});
