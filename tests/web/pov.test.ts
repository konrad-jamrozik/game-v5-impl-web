/**
 * Tests of CSIM2, Combatant menu and PoV view: which click of the secondary mouse button opens the Combatant menu, whom
 * the PoV view shows, and where it looks.
 */
import { describe, expect, it } from 'vite-plus/test';
import { TILE_VOXELS, type TacticalCombatState, type TilePosition } from '../../src/engine/index.ts';
import { NO_SELECTION, menuCombatant, selectionOf } from '../../src/web/combat-v2/combat-model.ts';
import { facingTurn, type FigurePose } from '../../src/web/combat-v2/combat-view.ts';
import type { KnowledgeChoice } from '../../src/web/combat-v2/known-view.ts';
import { POV_AIMING, POV_LOOKING, povEye, povLook, povMessage } from '../../src/web/combat-v2/pov.ts';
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

describe('CSIM2: Combatant menu', () => {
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

describe('CSIM2: PoV view', () => {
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
