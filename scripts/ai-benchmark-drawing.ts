/**
 * TBENCH, The benchmarks in pictures: draws one fight from above as SVG, i.e. what stands on its ground, the way that
 * each Combatant went, whom it shot at, and who fell. The ground is turned so that the Agents come from the left.
 */
import {
  layoutOf,
  type CombatMap,
  type PieceKinds,
  type Side,
  type TilePosition,
} from '../src/engine/index.ts';
import type { FightRecord } from '../src/web/tactics/fight-record.ts';

/** The size of a drawing, in the units of its `viewBox`, and what stays free along its border. */
export const DRAWING = { width: 224, height: 150 } as const;
const MARGIN = 6;

/** From how many units for a Tile on the marks of a Combatant are drawn in full size. */
const ROOMY = 4.5;

/** How the classes of a drawing look. The page and the overview both hold it, so that they show the same. */
export const DRAWING_STYLE = `
.agents { --own: #3987e5; }
.enemies { --own: #d95926; }
.wall { stroke: #ededeb; stroke-width: 2.2; stroke-linecap: square; fill: none; }
.low { stroke: #a9a9a6; stroke-width: 1; stroke-linecap: square; fill: none; }
.door { stroke: #a9a9a6; stroke-width: 2.2; stroke-dasharray: 1.6 1.6; fill: none; }
.cover { fill: #a9a9a6; fill-opacity: 0.35; }
.shot { stroke: var(--own); stroke-width: 0.8; stroke-opacity: 0.45; fill: none; }
.way { stroke: var(--own); stroke-width: 1.6; stroke-linejoin: round; stroke-linecap: round; fill: none; }
.start { fill: #25282d; stroke: var(--own); stroke-width: 1.4; }
.end { fill: var(--own); stroke: #25282d; stroke-width: 1.2; }
.fell { stroke: var(--own); stroke-width: 2.4; stroke-linecap: round; fill: none; }`;

type Point = readonly [x: number, y: number];

const rounded = (value: number): number => Math.round(value * 10) / 10;

/** The lines and the Tiles that stand on a Combat map, by how a drawing shows them. */
function groundOf(map: CombatMap, kinds: PieceKinds) {
  const layout = layoutOf(map, kinds);
  const lines: Record<'wall' | 'low' | 'door', (readonly [Point, Point])[]> = { wall: [], low: [], door: [] };
  const add = (piece: (typeof layout.northEdges)[number] | undefined, from: Point, to: Point): void => {
    if (piece !== null && piece !== undefined) {
      const { movement, opensAs, sight } = piece.kind;
      lines[movement === 'open' || opensAs !== null ? 'door' : sight === 'blocked' ? 'wall' : 'low'].push([
        from,
        to,
      ]);
    }
  };
  const { width, height } = layout;
  for (let y = 0; y <= height; y += 1) {
    for (let x = 0; x <= width; x += 1) {
      if (x < width) {
        add(layout.northEdges[y * width + x], [x, y], [x + 1, y]);
      }
      if (y < height) {
        add(layout.westEdges[y * (width + 1) + x], [x, y], [x, y + 1]);
      }
    }
  }
  return { lines, objects: layout.objects };
}

/** Where the Agents start from as seen from the Enemies decides by how much the ground is turned. */
function turnOf(fight: FightRecord): (x: number, y: number) => Point {
  const middle = (side: Side, axis: 'x' | 'y'): number => {
    const own = fight.combatants.filter((each) => each.side === side);
    return own.reduce((sum, { start }) => sum + start[axis], 0) / own.length;
  };
  const dx = middle('agents', 'x') - middle('enemies', 'x');
  const dy = middle('agents', 'y') - middle('enemies', 'y');
  if (Math.abs(dy) >= Math.abs(dx)) {
    return dy > 0 ? (x, y) => [-y, x] : (x, y) => [y, -x];
  }
  return dx < 0 ? (x, y) => [x, y] : (x, y) => [-x, -y];
}

/** What a drawing of a fight holds: marks in a box of the size `DRAWING`, for an `svg` with `DRAWING_STYLE`. */
export function drawnFight(map: CombatMap, kinds: PieceKinds, fight: FightRecord): string {
  const { lines, objects } = groundOf(map, kinds);
  const ways = fight.combatants.map((each) => ({
    ...each,
    tiles: [each.start, ...fight.steps.filter((step) => step.by === each.id).map((step) => step.to)],
    shots: fight.shots.filter((shot) => shot.by === each.id).length,
  }));

  // Only the part of the ground on which something stands or somebody goes is drawn, as large as fits.
  const turned = turnOf(fight);
  const corners = [
    ...Object.values(lines).flat(2),
    ...objects.flatMap(({ x, y, width, depth }): Point[] => [
      [x, y],
      [x + width, y + depth],
    ]),
    ...ways.flatMap(({ tiles }) =>
      tiles.flatMap(({ x, y }): Point[] => [
        [x, y],
        [x + 1, y + 1],
      ]),
    ),
  ].map(([x, y]) => turned(x, y));
  const least = [0, 1].map((axis) => Math.min(...corners.map((point) => point[axis] as number)) - 0.5) as [
    number,
    number,
  ];
  const most = [0, 1].map((axis) => Math.max(...corners.map((point) => point[axis] as number)) + 0.5) as [
    number,
    number,
  ];
  const scale = Math.min(
    (DRAWING.width - 2 * MARGIN) / (most[0] - least[0]),
    (DRAWING.height - 2 * MARGIN) / (most[1] - least[1]),
  );
  const at = (x: number, y: number): Point => {
    const [across, down] = turned(x, y);
    return [
      rounded(DRAWING.width / 2 + scale * (across - (least[0] + most[0]) / 2)),
      rounded(DRAWING.height / 2 + scale * (down - (least[1] + most[1]) / 2)),
    ];
  };
  const middleOf = ({ x, y }: TilePosition): Point => at(x + 0.5, y + 0.5);
  const parts: string[] = [];

  if (objects.length > 0) {
    // One path for all of them, so that no seam shows between two that stand side by side.
    const boxes = objects.map(({ x, y, width, depth }) =>
      [at(x, y), at(x + width, y), at(x + width, y + depth), at(x, y + depth)].map((point) =>
        point.join(' '),
      ),
    );
    parts.push(`<path class="cover" d="${boxes.map((box) => `M${box.join('L')}Z`).join('')}"/>`);
  }
  for (const [name, own] of Object.entries(lines)) {
    if (own.length > 0) {
      const d = own.map(([from, to]) => `M${at(...from).join(' ')}L${at(...to).join(' ')}`).join('');
      parts.push(`<path class="${name}" d="${d}"/>`);
    }
  }
  for (const side of ['agents', 'enemies'] as const) {
    const shots = new Set(
      fight.shots
        .filter((shot) => shot.side === side)
        .map((shot) => `M${middleOf(shot.from).join(' ')}L${middleOf(shot.to).join(' ')}`),
    );
    if (shots.size > 0) {
      parts.push(`<path class="shot ${side}" d="${[...shots].join('')}"/>`);
    }
  }

  const roomy = scale >= ROOMY;
  const r = roomy ? 4 : 2.6;
  ways.forEach(({ name, side, tiles, shots, out }, place) => {
    // Ways along the same Tiles lie beside each other, so that it shows how many went there.
    const beside = tiles.length > 1 ? ((place % 5) - 2) * (roomy ? 1.1 : 0.7) : 0;
    const points = tiles.map(middleOf).map(([x, y]): Point => [rounded(x + beside), rounded(y + beside)]);
    const [fromX, fromY] = points[0] as Point;
    const [x, y] = points.at(-1) as Point;
    const did = [
      `${tiles.length - 1} ${tiles.length === 2 ? 'Step' : 'Steps'}`,
      `${shots} ${shots === 1 ? 'shot' : 'shots'}`,
      ...(out === null ? [] : [`fell in Combat round ${out.round}`]),
    ];
    const marks = [`<title>${name}: ${did.join(', ')}</title>`];
    if (points.length > 1) {
      marks.push(
        `<polyline class="way" points="${points.map((point) => point.join(',')).join(' ')}"/>`,
        `<circle class="start" cx="${fromX}" cy="${fromY}" r="${rounded(r * 0.7)}"/>`,
      );
    }
    const [left, top] = [rounded(x - r), rounded(y - r)];
    marks.push(
      out !== null
        ? `<path class="fell" d="M${left} ${top}l${2 * r} ${2 * r}m0 ${-2 * r}l${-2 * r} ${2 * r}"/>`
        : side === 'agents'
          ? `<circle class="end" cx="${x}" cy="${y}" r="${r}"/>`
          : `<rect class="end" x="${left}" y="${top}" width="${2 * r}" height="${2 * r}"/>`,
    );
    parts.push(`<g class="${side}">${marks.join('')}</g>`);
  });
  return parts.join('\n');
}
