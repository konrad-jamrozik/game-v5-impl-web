/**
 * Tests of CSIM, Combatant menu and PoV view: which click of the secondary mouse button opens the Combatant menu, whom
 * the PoV view shows, and where it looks.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  TILE_VOXELS,
  type TacticalAction,
  type TacticalCombatState,
  type TilePosition,
} from '../../src/engine/index.ts';
import { outlinedIn } from '../../src/web/tactical-combat/body-outlines.ts';
import {
  NO_SELECTION,
  menuCombatant,
  newSeed,
  selectionOf,
  shotProgress,
} from '../../src/web/tactical-combat/combat-model.ts';
import { facingTurn, type FigurePose } from '../../src/web/tactical-combat/combat-view.ts';
import type { KnowledgeChoice } from '../../src/web/tactical-combat/known-view.ts';
import { POV_AIMING, POV_LOOKING, povEye, povLook, povMessage } from '../../src/web/tactical-combat/pov.ts';
import {
  at,
  begunByHand,
  bodiesOf,
  combatant,
  field,
  scene,
  withValues,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const E1 = 'enemies-1';

const placing = (): TacticalCombatState =>
  scene(field(14, 10), [{ tile: at(1, 1) }, { tile: at(1, 3) }], [{ tile: at(9, 1) }]);

describe('CSIM: Combatant menu', () => {
  const openedOn = (
    state: TacticalCombatState,
    tile: TilePosition,
    selected: string | null = null,
    ordersByPointer = false,
  ): string | null =>
    menuCombatant(state, selected === null ? NO_SELECTION : selectionOf(selected), tile, ordersByPointer)
      ?.id ?? null;

  it('opens on the figure of a Combatant of either side in the fight and at its end, and not during Placement', () => {
    const state = begunByHand(placing());
    expect(openedOn(state, at(1, 1))).toBe(A1);
    expect(openedOn(state, at(9, 1), A1)).toBe(E1);
    expect(openedOn(state, at(5, 5), A1)).toBeNull();
    expect(openedOn({ ...state, stage: 'ended' }, at(9, 1), A1, true)).toBe(E1);
    expect(openedOn(placing(), at(1, 1))).toBeNull();
  });

  it('leaves a click on an opponent of the Selection to Shoot or Strike while Orders by pointer is on', () => {
    const state = begunByHand(placing());
    expect(openedOn(state, at(9, 1), A1, true)).toBeNull();
    expect(openedOn(state, at(1, 3), A1, true)).toBe(A2);
    expect(openedOn(state, at(9, 1), null, true)).toBe(E1);
  });
});

describe('CSIM: Layout', () => {
  it('Voxels: outlines each Combatant Able to fight that a view draws on its own Tile', () => {
    const { combatants } = withValues(begunByHand(placing()), A2, { condition: 'incapacitated' });
    const figure = (id: string, ghost = false) => ({ id, ghost }) as FigurePose;
    expect(outlinedIn({ figures: [figure(A1), figure(A2), figure(E1)] }, combatants)).toEqual([A1, E1]);
    // A side sees an opponent that is not Spotted where its Contact shows it, if it knows of it at all.
    expect(outlinedIn({ figures: [figure(A1), figure(E1, true)] }, combatants)).toEqual([A1]);
    expect(outlinedIn({ figures: [figure(A1)] }, combatants)).toEqual([A1]);
  });

  it('Restart with new seed: draws a whole number other than the seed in force', () => {
    expect(newSeed(0, 'a seed')).toBe('1');
    expect(newSeed(0, '1')).toBe('2');
    expect(newSeed(1 - Number.EPSILON, '999999')).toBe('1');
  });
});

describe('CSIM: PoV view', () => {
  it('Progress of the shot: the Shot type, with what has passed and what is left of the Aim, or with the Fire', () => {
    const state = begunByHand(placing());
    const doing = (action: TacticalAction | null) =>
      shotProgress({ ...state, time: 107 }, { ...combatant(state, A1), action });
    const shot = { started: 100, ends: 110, target: E1 };
    expect(doing({ ...shot, kind: 'aim', shotType: 'aimedShot', startSpread: 4 })).toEqual({
      text: 'Aimed shot · 7 of 10 Ticks, 70% · 3 left, 30%',
      aimed: 0.7,
    });
    const { fires } = state.rules.shotTypes.burst;
    expect(doing({ ...shot, kind: 'fire', shotType: 'burst', fire: 1 })).toEqual({
      text: `Burst · Fire 2 of ${fires}`,
      aimed: null,
    });
    expect(doing({ kind: 'recover', started: 100, ends: 110 })).toBeNull();
    expect(doing(null)).toBeNull();
  });

  it('shows a Combatant that is Able to fight, and no opponent of the side whose knowledge alone is shown', () => {
    const state = begunByHand(placing());
    const fallen = withValues(state, A1, { condition: 'incapacitated' });
    const shown = (of: TacticalCombatState, id: string | null, knowledge: KnowledgeChoice): boolean =>
      povMessage(of, id === null ? null : combatant(of, id), knowledge) === null;
    expect(shown(state, A1, 'everything')).toBe(true);
    expect(shown(state, E1, 'everything')).toBe(true);
    expect(shown(state, null, 'everything')).toBe(false);
    expect(shown(fallen, A1, 'everything')).toBe(false);
    expect(shown(state, A1, 'agents')).toBe(true);
    expect(shown(state, E1, 'agents')).toBe(false);
  });

  it('looks at the Aim point, and closer, while there is one, and else the way its Combatant is turned', () => {
    const pose = { x: 1, y: 1, facing: facingTurn('south'), kneel: 0, lean: null } as FigurePose;
    const body = bodiesOf(begunByHand(placing()))[0]!;
    expect(povLook(pose, body)).toEqual({
      turn: facingTurn('south'),
      rise: 0,
      high: POV_LOOKING,
      spread: null,
    });
    const eye = povEye(pose);
    const aimPoint = { x: (eye.x + 5) * TILE_VOXELS, y: eye.z * TILE_VOXELS, z: 20 };
    const look = povLook(pose, { ...body, aimPoint, spread: 2 });
    expect(look.turn).toBeCloseTo(facingTurn('east'));
    expect(look).toMatchObject({ high: POV_AIMING, spread: 2 });
  });
});
