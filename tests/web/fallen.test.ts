/**
 * Tests of CSIM, Combatants on the Map view, Fallen: the fall of a Combatant that a shot fells starts as the shot is
 * seen to reach it.
 */
import { describe, expect, it } from 'vite-plus/test';
import { damageBounds } from '../../src/engine/mechanics/combat/combat.ts';
import {
  NO_READINGS,
  NO_SELECTION,
  combatViewAt,
  figurePoses,
} from '../../src/web/tactical-combat/combat-model.ts';
import { landsAfter } from '../../src/web/tactical-combat/shot-effects.ts';
import { gdrs } from '../helpers/game.ts';
import {
  PIECES,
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
  toughnessFor,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const E1 = 'enemies-1';
const DAMAGE = damageBounds(TEST_DAMAGE, gdrs.combatParameters).lo;

describe('CSIM: Fallen', () => {
  it('a Combatant that a shot fells stands until the round that is drawn reaches it', () => {
    const begun = begunByHand(
      startedWith(field(), combatants(1), combatants(1, { attributes: { toughness: toughnessFor(DAMAGE) } })),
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

    // Symbols: it keeps its outline, its symbol, its name, and the Health bar it had until then too.
    const view = (time: number) =>
      combatViewAt({
        state,
        pieces: PIECES,
        time,
        selection: NO_SELECTION,
        shotOf: () => 'rifle',
        readings: { ...NO_READINGS, outlines: true, healthBars: true, taskSymbols: true, names: true },
      });
    const before = view(lands - 1);
    expect(before.outlined).toEqual(new Set([A1, E1]));
    expect(before.symbols.map((symbols) => symbols.health?.health)).toEqual([1, 1]);
    expect(before.symbols.every((symbols) => symbols.task !== null)).toBe(true);
    expect(before.labels).toHaveLength(2);
    const landed = view(lands);
    expect(landed.outlined).toEqual(new Set([A1]));
    expect(landed.symbols).toHaveLength(1);
    expect(landed.labels).toHaveLength(1);
  });
});
