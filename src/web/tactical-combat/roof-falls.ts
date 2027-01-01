/**
 * CSIM, Demolition simulator, Roofs: how the roofs of a Combat map come down as the Pieces under them fall. A roof is only
 * drawn and no rule knows it, so a Blast breaks open what of it is within its `breach_radius`, and everything else would
 * hang in the air once the walls are gone. Here it falls in over each wall that falls, or of whose top a rail weapon left
 * less than half, and comes down whole once more than half of what carries it has fallen. Nothing here reads a browser.
 */
import { edgePieceOn, type BrokenPiece, type TileObject } from '../../engine/index.ts';
import { chunksOfFall, type ThrownChunks } from './blast-effects.ts';
import type { ScenePoint } from './combat-view.ts';
import { roofBoxes } from './map-look.ts';
import { brokenPlace, type Burst, type MapShown } from './map-model.ts';
import { NO_HOLES, carriesNothing, type Holes } from './voxel-holes.ts';

/** How far around the middle of a wall that fell a roof falls in, and how near to each other the holes of one that fell whole lie, in Tiles. */
const FALLS_IN = 1;
const WHOLE = { radius: 0.5, every: 0.7 } as const;
/** Into how many chunks a roof breaks at most: where it falls in, and where it comes down whole. */
const CHUNKS = { fallsIn: 10, whole: 320, shot: 4 } as const;
/** What carries a roof that no wall does, e.g. a canopy on posts, is at least this high, in Voxels. */
const CARRIES_FROM = 25;

/** What has come down of the roofs of a Combat map. */
interface RoofFalls {
  /** The broken Voxel columns and the holes looked at last, by which a state that broke nothing more is told. */
  readonly broken: readonly BrokenPiece[];
  readonly shot: Holes;
  /** What carried a roof and has fallen, by its key, and the roofs that came down whole, by their places. */
  readonly gone: ReadonlySet<string>;
  readonly whole: ReadonlySet<number>;
  /** Where the roofs are open, as the Blasts that would have opened them. */
  readonly holes: readonly Burst[];
  readonly thrown: readonly ThrownChunks[];
}

export const NO_ROOF_FALLS: RoofFalls = {
  broken: [],
  shot: NO_HOLES,
  gone: new Set(),
  whole: new Set(),
  holes: [],
  thrown: [],
};

/** What carries a roof: the middle of it, by its key. */
type Carriers = ReadonlyMap<string, { readonly x: number; readonly z: number }>;

const carriersKept = new WeakMap<MapShown['layout'], readonly Carriers[]>();

/** For each roof of a Combat map: the Edge pieces along its sides, or the high Tile objects under it where it has none. */
function carriersOf({ map, layout, pieces }: MapShown): readonly Carriers[] {
  let carriers = carriersKept.get(layout);
  if (carriers === undefined) {
    carriers = map.roofs.map(({ x, y, width, depth }) => {
      const along = (count: number) => Array.from({ length: count }, (_, place) => place);
      const sides = [
        ...along(width).flatMap((step) =>
          [y, y + depth].map((line) => ({ line: 'north' as const, x: x + step, y: line })),
        ),
        ...along(depth).flatMap((step) =>
          [x, x + width].map((line) => ({ line: 'west' as const, x: line, y: y + step })),
        ),
      ].filter((edge) => edgePieceOn(layout, edge) !== null);
      if (sides.length > 0) {
        return new Map(
          sides.map((edge) => [
            brokenPlace({ edge }),
            edge.line === 'north' ? { x: edge.x + 0.5, z: edge.y } : { x: edge.x, z: edge.y + 0.5 },
          ]),
        );
      }
      const under = ({ kind, ...at }: TileObject): boolean =>
        at.x < x + width &&
        at.x + at.width > x &&
        at.y < y + depth &&
        at.y + at.depth > y &&
        pieces.form(kind.id).voxels.height >= CARRIES_FROM;
      return new Map(
        layout.objects
          .filter(under)
          .map((object) => [
            brokenPlace({ tile: object }),
            { x: object.x + object.width / 2, z: object.y + object.depth / 2 },
          ]),
      );
    });
    carriersKept.set(layout, carriers);
  }
  return carriers;
}

/** How many Voxel columns a broken Piece had; null where the Combat map has no such Piece. */
function columnsOf({ layout, pieces }: MapShown, piece: BrokenPiece): number | null {
  const kind =
    'edge' in piece
      ? edgePieceOn(layout, piece.edge)?.kind
      : layout.objects.find(({ x, y }) => x === piece.tile.x && y === piece.tile.y)?.kind;
  return kind === undefined ? null : pieces.form(kind.id).columns.length;
}

/** Opens the roofs where a shot of a rail weapon went into them, `radius` Tiles wide to each side, at a time in Time Units. */
export function roofsShot(
  shown: MapShown,
  falls: RoofFalls,
  points: readonly ScenePoint[],
  radius: number,
  at: number,
): RoofFalls {
  if (points.length === 0) {
    return falls;
  }
  const holes = [...falls.holes];
  const thrown = [...falls.thrown];
  for (const { x, z } of points) {
    const hole: Burst = { x, z, breachRadius: radius, blastRadius: 0 };
    const boxes = roofBoxes(shown, { ...hole, breachRadius: Math.max(radius, 0.25) }, holes);
    thrown.push({
      at,
      chunks: chunksOfFall(boxes, { seed: thrown.length + holes.length, most: CHUNKS.shot }, shown.map),
    });
    holes.push(hole);
  }
  return { ...falls, holes, thrown };
}

/** Whether a roof is open over a point: a Blast, a fall, or a shot made a hole there. */
export const isRoofOpen = (holes: readonly Burst[], x: number, z: number): boolean =>
  holes.some((hole) => Math.hypot(hole.x - x, hole.z - z) <= hole.breachRadius);

/**
 * What of the roofs has come down once the Voxel columns `broken` are and the rail weapons shot the holes `shot`, at a time
 * in Time Units. `shown` holds the Pieces as the Combat map has them.
 */
export function roofsFallen(
  shown: MapShown,
  broken: readonly BrokenPiece[],
  shot: Holes,
  falls: RoofFalls,
  at: number,
): RoofFalls {
  if (broken === falls.broken && shot === falls.shot) {
    return falls;
  }
  const carriers = carriersOf(shown);
  const carries = new Set(carriers.flatMap((each) => [...each.keys()]));
  const isFresh = (key: string): boolean => carries.has(key) && !falls.gone.has(key);
  const fresh = [
    ...new Set([
      ...broken
        .filter((piece) => isFresh(brokenPlace(piece)) && piece.columns.length === columnsOf(shown, piece))
        .map(brokenPlace),
      ...[...shot.pieces.values()]
        .filter((piece) => isFresh(piece.key) && carriesNothing(piece))
        .map(({ key }) => key),
    ]),
  ];
  if (fresh.length === 0) {
    return { ...falls, broken, shot };
  }
  const gone = new Set([...falls.gone, ...fresh]);
  const whole = new Set(falls.whole);
  const holes = [...falls.holes];
  const thrown = [...falls.thrown];
  const open = (added: readonly Burst[], boxes: ReturnType<typeof roofBoxes>, most: number): void => {
    if (boxes.length > 0) {
      thrown.push({ at, chunks: chunksOfFall(boxes, { seed: gone.size + thrown.length, most }, shown.map) });
    }
    holes.push(...added);
  };
  carriers.forEach((carrying, place) => {
    const roof = shown.map.roofs[place];
    if (roof === undefined || whole.has(place)) {
      return;
    }
    const left = [...carrying.keys()].filter((key) => !gone.has(key)).length;
    if (2 * left < carrying.size) {
      whole.add(place);
      const middle = { x: roof.x + roof.width / 2, z: roof.y + roof.depth / 2 };
      const all: Burst = { ...middle, breachRadius: Math.hypot(roof.width, roof.depth), blastRadius: 0 };
      const over = (box: { readonly x: number; readonly z: number }): boolean =>
        Math.abs(box.x - middle.x) <= roof.width / 2 && Math.abs(box.z - middle.z) <= roof.depth / 2;
      const added: Burst[] = [];
      for (let z = roof.y; z < roof.y + roof.depth + WHOLE.every; z += WHOLE.every) {
        for (let x = roof.x; x < roof.x + roof.width + WHOLE.every; x += WHOLE.every) {
          added.push({
            x: Math.min(x, roof.x + roof.width),
            z: Math.min(z, roof.y + roof.depth),
            breachRadius: WHOLE.radius,
            blastRadius: 0,
          });
        }
      }
      open(added, roofBoxes(shown, all, holes).filter(over), CHUNKS.whole);
      return;
    }
    for (const key of fresh) {
      const over = carrying.get(key);
      if (over !== undefined) {
        const hole: Burst = { ...over, breachRadius: FALLS_IN, blastRadius: 0 };
        open([hole], roofBoxes(shown, hole, holes), CHUNKS.fallsIn);
      }
    }
  });
  return { broken, shot, gone, whole, holes, thrown };
}
