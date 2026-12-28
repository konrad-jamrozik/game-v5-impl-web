/**
 * CSIM2, PoV view, Line of fire: the Voxels of the other Combatants in four colours, by whether they are of the side of
 * the selected Combatant and whether a shot of theirs can reach them. Which it can comes from `getVoxelsOfFire`. Nothing
 * here reads a browser.
 */
import type { CombatantVoxelsOfFire, Side } from '../../engine/index.ts';
import { VOXEL, heightOfVoxels } from './map-model.ts';
import { MAP_PALETTE } from './palette.ts';
import type { VoxelBox } from './piece-catalogue.ts';

/** Of whom a Voxel is, as the selected Combatant sees them, and whether a shot of theirs can reach it. */
export const FIRE_VOXEL_KINDS = ['opponentReached', 'opponentHidden', 'ownReached', 'ownHidden'] as const;
export type FireVoxelKind = (typeof FIRE_VOXEL_KINDS)[number];

/** Voxels that stand over one another and are of one kind, as one box. */
export interface FireVoxelBox extends VoxelBox {
  readonly kind: FireVoxelKind;
}

const NAMES: Readonly<Record<FireVoxelKind, string>> = {
  opponentReached: 'Other side: can be hit',
  opponentHidden: 'Other side: cannot be hit',
  ownReached: 'Own side: can be hit',
  ownHidden: 'Own side: cannot be hit',
};

/** What the PoV view names each colour by. */
export const FIRE_VOXEL_LEGEND: readonly {
  readonly kind: FireVoxelKind;
  readonly name: string;
  readonly colour: string;
}[] = FIRE_VOXEL_KINDS.map((kind) => ({ kind, name: NAMES[kind], colour: MAP_PALETTE.voxelsOfFire[kind] }));

/** The boxes of some Voxels, each given by its corner as `x`, `y`, and `z`, those of a Voxel column in their order. */
function boxesOf(corners: readonly number[], kind: FireVoxelKind): FireVoxelBox[] {
  const boxes: FireVoxelBox[] = [];
  let at = 0;
  while (at < corners.length) {
    const [x, y, from] = [corners[at] as number, corners[at + 1] as number, corners[at + 2] as number];
    let to = from + 1;
    at += 3;
    while (corners[at] === x && corners[at + 1] === y && corners[at + 2] === to) {
      to += 1;
      at += 3;
    }
    boxes.push({
      x: (x + 0.5) * VOXEL,
      y: heightOfVoxels((from + to) / 2),
      z: (y + 0.5) * VOXEL,
      sizeX: VOXEL,
      sizeY: heightOfVoxels(to - from),
      sizeZ: VOXEL,
      kind,
    });
  }
  return boxes;
}

/** The boxes of the Voxels of those Combatants of which the PoV view draws a figure; `own` is the side of its Combatant. */
export function fireVoxelBoxes(
  voxels: readonly CombatantVoxelsOfFire[],
  own: Side,
  sideOf: (combatant: string) => Side | null,
): FireVoxelBox[] {
  return voxels.flatMap(({ combatant, reached, hidden }) => {
    const side = sideOf(combatant);
    return side === null
      ? []
      : [
          ...boxesOf(reached, side === own ? 'ownReached' : 'opponentReached'),
          ...boxesOf(hidden, side === own ? 'ownHidden' : 'opponentHidden'),
        ];
  });
}
