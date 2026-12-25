/**
 * SSIM and CSIM2, Layout, Voxels: the bodies of Combatants whose Voxels are outlined, as the rules hold them. The
 * Voxels come from `getBodyVoxels`. Nothing here reads a browser.
 */
import {
  bodyBuildOf,
  bodyHoldOf,
  stanceOf,
  type BodyFigure,
  type BodyStance,
  type Direction,
  type Engine,
  type Facing,
  type Side,
  type TacticalBody,
  type TacticalCombatant,
  type TilePosition,
  type WeaponCarry,
} from '../../engine/index.ts';
import { ableToFight, type ShotOf } from './combat-model.ts';
import type { CombatView } from './combat-view.ts';
import { bodyOutlineBoxes, type OutlineBox } from './piece-catalogue.ts';

/** The operation of the Session that returns the Voxels of a body. */
export type BodyTools = Pick<Engine['session']['combatSimulator'], 'getBodyVoxels'>;

/** The body of one Combatant whose Voxels are outlined. */
export interface OutlinedBody {
  readonly combatant: string;
  readonly side: Side;
  readonly tile: TilePosition;
  readonly facing: Facing;
  readonly stance: BodyStance;
  readonly lean: Direction | null;
  readonly figure: BodyFigure;
}

/** The outline of the body of one Combatant. */
export interface BodyOutline {
  readonly combatant: string;
  readonly boxes: readonly OutlineBox[];
}

/**
 * The body of a Combatant as the rules hold it, on the Tile it stands on, which during a Step is the one it leaves.
 * `bodies` is what `getTacticalBodies` returns, and `carry` the height of its weapon.
 */
export function outlinedBody(
  combatant: TacticalCombatant,
  bodies: readonly TacticalBody[],
  shotOf: ShotOf,
  carry: WeaponCarry = combatant.carry,
): OutlinedBody {
  const shot = shotOf(combatant.weapon);
  const body = bodies.find((item) => item.combatant === combatant.id);
  return {
    combatant: combatant.id,
    side: combatant.side,
    tile: combatant.tile,
    facing: combatant.facing,
    stance: body?.low === true ? 'low' : stanceOf(combatant.kneeling, body?.kneelsUp ?? false),
    lean: combatant.lean,
    figure: {
      build: bodyBuildOf(combatant.effectiveArmor),
      hold: shot === null ? 'longWeapon' : bodyHoldOf(shot),
      carry,
    },
  };
}

/**
 * CSIM2, Layout, Voxels: the Combatants of which a view draws an outline: those Able to fight whose figure it draws on
 * their own Tile, and so none that it draws where a Contact shows it.
 */
export function outlinedIn(
  view: Pick<CombatView, 'figures'>,
  combatants: readonly TacticalCombatant[],
): string[] {
  const drawn = new Set(view.figures.filter((figure) => figure.ghost !== true).map((figure) => figure.id));
  return combatants.filter((item) => ableToFight(item) && drawn.has(item.id)).map((item) => item.id);
}

/**
 * The outline of each of `bodies`. `kept` holds the outlines formed the last time by what each was formed from, so that
 * only a body that changed is formed again, and is left holding those of now.
 */
export function bodyOutlinesOf(
  tools: BodyTools,
  bodies: readonly OutlinedBody[],
  kept: Map<string, readonly OutlineBox[]>,
): BodyOutline[] {
  const outlines = bodies.map((body) => {
    const { combatant, side, tile, facing, stance, lean, figure } = body;
    const key = JSON.stringify(body);
    let boxes = kept.get(key);
    if (boxes === undefined) {
      const voxels = tools.getBodyVoxels(facing, stance, lean, figure);
      boxes = voxels.ok ? bodyOutlineBoxes(voxels.value, tile, side) : [];
    }
    return { key, combatant, boxes };
  });
  kept.clear();
  for (const { key, boxes } of outlines) {
    kept.set(key, boxes);
  }
  return outlines.map(({ combatant, boxes }) => ({ combatant, boxes }));
}
