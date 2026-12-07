/**
 * Tests of CSIM2, Combatants on the Map view: what the Map view draws of a Tactical combat as plain values: the turn
 * of a figure, how far it has fallen and how dark it is for it, its aim line, the picture of the Tile tints, the
 * outline and the mark of a Tile, and the stretches of a line, on the module that decides them without a browser. The
 * figure itself, its parts and its poses, is tested in `figure.test.ts`.
 */
import { describe, expect, it } from 'vite-plus/test';
import { BODY_HEIGHT, FACINGS, facingStep, type TilePosition } from '../../src/engine/index.ts';
import { heightOfVoxels } from '../../src/web/combat-v2/map-model.ts';
import {
  COMBATANT_HEIGHT,
  DASH_GAP,
  DASH_LENGTH,
  FALLEN_SHADE,
  LINE_LOOKS,
  MARK_INSET,
  OUTLINE_INSET,
  TINT_OPACITY_MAX,
  TINT_OPACITY_MIN,
  TOPPLE_TIME,
  aimLine,
  destinationMark,
  facingTurn,
  figureShade,
  lineStretches,
  movedPose,
  outlookBars,
  pathSegments,
  scenePointOfVoxels,
  segmentBetween,
  tileOutline,
  tintOpacity,
  tintTexels,
  toppled,
  turnBetween,
  type FigurePose,
  type FloorBar,
  type ScenePoint,
  type TileTint,
  type TintColour,
} from '../../src/web/combat-v2/combat-view.ts';
import { muzzlePoint } from '../../src/web/combat-v2/figure-rig.ts';

const at = (x: number, y: number): TilePosition => ({ x, y });

/** A fixture figure: it stands on the Tile (3, 4), faces south, wears a vest, and holds a rifle level. */
const poseOf = (values: Partial<FigurePose> = {}): FigurePose => ({
  id: 'figure',
  side: 'agents',
  x: 3,
  y: 4,
  facing: 0,
  selected: false,
  build: 'vest',
  shot: 'rifle',
  stride: null,
  raised: 1,
  kick: 0,
  fallen: 0,
  kneel: 0,
  lean: null,
  aim: null,
  ...values,
});

/** A point as a figure has it: how far ahead of, to the left of, and above the middle of its place it is. */
function seenBy(figure: FigurePose, point: ScenePoint): { ahead: number; left: number; up: number } {
  const dx = point.x - (figure.x + 0.5);
  const dz = point.z - (figure.y + 0.5);
  const sin = Math.sin(figure.facing);
  const cos = Math.cos(figure.facing);
  return { ahead: dx * sin + dz * cos, left: dx * cos - dz * sin, up: point.y };
}

function expectPoint(point: ScenePoint, expected: ScenePoint): void {
  expect(point.x).toBeCloseTo(expected.x);
  expect(point.y).toBeCloseTo(expected.y);
  expect(point.z).toBeCloseTo(expected.z);
}

describe('CSIM2: Combatants on the Map view, figures', () => {
  it('turns a solid by its Facing: zero points south, and a quarter turn points east', () => {
    expect(facingTurn('south')).toBeCloseTo(0);
    expect(facingTurn('east')).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(facingTurn('north'))).toBeCloseTo(Math.PI);
    expect(facingTurn('west')).toBeCloseTo(-Math.PI / 2);
    expect(facingTurn('southEast')).toBeCloseTo(Math.PI / 4);
    // A point one metre ahead of a figure lies along its Facing.
    for (const facing of FACINGS) {
      const step = facingStep(facing);
      const figure = poseOf({ facing: facingTurn(facing) });
      const ahead = seenBy(figure, { x: figure.x + 0.5 + step.x, y: 0, z: figure.y + 0.5 + step.y });
      expect(ahead.ahead).toBeCloseTo(Math.hypot(step.x, step.y));
      expect(ahead.left).toBeCloseTo(0);
    }
  });

  it('Rotation: a figure turns the shorter way round from one Facing to the next', () => {
    expect(turnBetween(0, Math.PI / 2, 0.5)).toBeCloseTo(Math.PI / 4);
    // From north-east to north-west it passes north, and not south.
    const half = turnBetween(facingTurn('northEast'), facingTurn('northWest'), 0.5);
    expect(Math.sin(half)).toBeCloseTo(0);
    expect(Math.cos(half)).toBeCloseTo(-1);
    // It starts at the one and ends at the other.
    expect(turnBetween(facingTurn('northEast'), facingTurn('northWest'), 0)).toBeCloseTo(
      facingTurn('northEast'),
    );
    for (const share of [1, 4]) {
      const end = turnBetween(facingTurn('northEast'), facingTurn('northWest'), share);
      expect(Math.sin(end)).toBeCloseTo(Math.sin(facingTurn('northWest')));
      expect(Math.cos(end)).toBeCloseTo(Math.cos(facingTurn('northWest')));
    }
  });

  it('Fallen: a figure topples in a fixed number of Time Units, slowly at first', () => {
    expect(toppled(0)).toBe(0);
    expect(toppled(-3)).toBe(0);
    expect(toppled(TOPPLE_TIME)).toBe(1);
    expect(toppled(TOPPLE_TIME * 4)).toBe(1);
    expect(toppled(TOPPLE_TIME / 2)).toBeGreaterThan(0);
    expect(toppled(TOPPLE_TIME / 2)).toBeLessThan(0.5);
    const shares = Array.from({ length: 21 }, (_, step) => toppled((TOPPLE_TIME * step) / 20));
    expect(shares.toSorted((a, b) => a - b)).toEqual(shares);
  });

  it('Fallen: a figure darkens as it falls, and one that lies is still seen', () => {
    expect(figureShade(poseOf())).toBe(1);
    expect(figureShade(poseOf({ fallen: 1 }))).toBeCloseTo(FALLEN_SHADE, 9);
    expect(FALLEN_SHADE).toBeGreaterThan(0);
    expect(FALLEN_SHADE).toBeLessThan(0.5);
    const shades = [0, 0.25, 0.5, 0.75, 1].map((fallen) => figureShade(poseOf({ fallen })));
    expect(shades.toSorted((a, b) => b - a)).toEqual(shades);
    expect(new Set(shades).size).toBe(shades.length);
    // It is no darker than one that lies, and no lighter than one that stands.
    expect(figureShade(poseOf({ fallen: 3 }))).toBeCloseTo(FALLEN_SHADE, 9);
    expect(figureShade(poseOf({ fallen: -1 }))).toBe(1);
  });

  it('Aim: a line runs from the muzzle to the Aim point, and two beside it open by the Spread', () => {
    const target: ScenePoint = { x: 9.5, y: 1.32, z: 12.5 };
    expect(aimLine(poseOf())).toBeNull();
    const muzzle = muzzlePoint(poseOf());
    const wide = aimLine(poseOf({ aim: { target, spread: 12 } }))!;
    expectPoint(wide.from, muzzle);
    expectPoint(wide.to, target);
    // Each line beside it is as long over the floor as it, ends as high, and is turned by the Spread from it, one to
    // each side.
    const over = (point: ScenePoint) => ({ x: point.x - muzzle.x, z: point.z - muzzle.z });
    const reach = Math.hypot(over(target).x, over(target).z);
    const turns = wide.beside.map((end) => {
      const way = over(end);
      expect(Math.hypot(way.x, way.z)).toBeCloseTo(reach);
      expect(end.y).toBe(target.y);
      const cross = over(target).x * way.z - over(target).z * way.x;
      const dot = over(target).x * way.x + over(target).z * way.z;
      return (Math.atan2(cross, dot) * 180) / Math.PI;
    });
    expect(turns[0]).toBeCloseTo(-12);
    expect(turns[1]).toBeCloseTo(12);
    // They close as the Aim narrows the Spread, and lie on the line at no Spread.
    const narrow = aimLine(poseOf({ aim: { target, spread: 3 } }))!;
    expect(Math.hypot(narrow.beside[0].x - target.x, narrow.beside[0].z - target.z)).toBeLessThan(
      Math.hypot(wide.beside[0].x - target.x, wide.beside[0].z - target.z),
    );
    for (const end of aimLine(poseOf({ aim: { target, spread: 0 } }))!.beside) {
      expectPoint(end, target);
    }
    // The lines start at the muzzle wherever the weapon is, e.g. while it is kicked, and where the figure kneels.
    const kicked = poseOf({ kick: 1, aim: { target, spread: 5 } });
    expectPoint(aimLine(kicked)!.from, muzzlePoint(kicked));
    expect(muzzlePoint(kicked)).not.toEqual(muzzle);
    const kneeling = poseOf({ kneel: 0.6, aim: { target, spread: 5 } });
    expectPoint(aimLine(kneeling)!.from, muzzlePoint(kneeling));
    expect(muzzlePoint(kneeling).y).toBeCloseTo(muzzle.y - 0.6);
  });

  it('moves a figure over the floor and leaves the rest of it, e.g. for the shake of a hit', () => {
    const figure = poseOf({ selected: true, raised: 0.5 });
    expect(movedPose(figure, { x: 0.25, z: -0.5 })).toEqual({ ...figure, x: 3.25, y: 3.5 });
    expect(movedPose(figure, { x: 0, z: 0 })).toBe(figure);
  });
});

describe('CSIM2: Combatants on the Map view, Tile tints', () => {
  const COLOURS: Readonly<Record<TintColour, readonly [number, number, number]>> = {
    agents: [10, 20, 30],
    enemies: [40, 50, 60],
    positive: [70, 80, 90],
    danger: [100, 110, 120],
  };
  /** The four bytes of the Tile (x, y) of a Combat map `width` Tiles wide. */
  const texel = (texels: Uint8Array, width: number, x: number, y: number): number[] => [
    ...texels.slice((y * width + x) * 4, (y * width + x) * 4 + 4),
  ];
  const opacity = (strength: number): number => Math.round(tintOpacity(strength) * 255);

  it('a tint of no strength is not seen, and a tint is the more opaque the stronger it is', () => {
    expect(tintOpacity(0)).toBe(0);
    expect(tintOpacity(-1)).toBe(0);
    expect(TINT_OPACITY_MIN).toBeGreaterThan(0);
    expect(tintOpacity(1e-6)).toBeCloseTo(TINT_OPACITY_MIN);
    expect(tintOpacity(1)).toBeCloseTo(TINT_OPACITY_MAX);
    expect(tintOpacity(9)).toBeCloseTo(TINT_OPACITY_MAX);
    // E.g. the four numbers of Combatants that watch a Tile are four tints told apart.
    const steps = [0.25, 0.5, 0.75, 1].map(tintOpacity);
    expect(steps.toSorted((a, b) => a - b)).toEqual(steps);
    expect(new Set(steps.map(opacity)).size).toBe(steps.length);
  });

  it('writes one point for each Tile, row after row from the north, in the colour and the opacity of its tint', () => {
    const tints: TileTint[] = [
      { tile: at(1, 0), colour: 'agents', strength: 1 },
      { tile: at(2, 1), colour: 'danger', strength: 0.5 },
      { tile: at(0, 1), colour: 'positive', strength: 0 },
    ];
    const texels = tintTexels(3, 2, tints, COLOURS);
    expect(texels).toHaveLength(3 * 2 * 4);
    expect(texel(texels, 3, 1, 0)).toEqual([...COLOURS.agents, opacity(1)]);
    expect(texel(texels, 3, 2, 1)).toEqual([...COLOURS.danger, opacity(0.5)]);
    // A tint of no strength, and a Tile without a tint, are clear.
    expect(texel(texels, 3, 0, 1)[3]).toBe(0);
    for (const [x, y] of [
      [0, 0],
      [2, 0],
      [1, 1],
    ] as const) {
      expect(texel(texels, 3, x, y)).toEqual([0, 0, 0, 0]);
    }
  });

  it('leaves out a Tile that is not on the Combat map, and of two tints of one Tile draws the later one', () => {
    const on: TileTint = { tile: at(1, 1), colour: 'enemies', strength: 1 };
    const off = [at(3, 0), at(-1, 1), at(0, 2), at(0, -1), at(0.5, 1)].map((tile): TileTint => ({
      tile,
      colour: 'positive',
      strength: 1,
    }));
    expect(tintTexels(3, 2, [...off, on], COLOURS)).toEqual(tintTexels(3, 2, [on], COLOURS));
    const twice = tintTexels(3, 2, [on, { tile: at(1, 1), colour: 'danger', strength: 0.25 }], COLOURS);
    expect(texel(twice, 3, 1, 1)).toEqual([...COLOURS.danger, opacity(0.25)]);
    expect(tintTexels(3, 2, [], COLOURS)).toEqual(new Uint8Array(3 * 2 * 4));
  });

  /** The sides of a bar: how far west, east, north, and south it reaches. */
  const sidesOf = (bar: FloorBar) => ({
    west: bar.x - bar.sizeX / 2,
    east: bar.x + bar.sizeX / 2,
    north: bar.z - bar.sizeZ / 2,
    south: bar.z + bar.sizeZ / 2,
  });
  /** The sides of the least rectangle that holds some bars. */
  const reachOf = (bars: readonly FloorBar[]) => ({
    west: Math.min(...bars.map((bar) => sidesOf(bar).west)),
    east: Math.max(...bars.map((bar) => sidesOf(bar).east)),
    north: Math.min(...bars.map((bar) => sidesOf(bar).north)),
    south: Math.max(...bars.map((bar) => sidesOf(bar).south)),
  });

  it('Choice: the outline of a Tile is a bar along each of its sides, just inside the Tile', () => {
    const bars = tileOutline(at(4, 6));
    expect(bars).toHaveLength(4);
    const reach = reachOf(bars);
    expect(reach.west).toBeCloseTo(4 + OUTLINE_INSET);
    expect(reach.east).toBeCloseTo(5 - OUTLINE_INSET);
    expect(reach.north).toBeCloseTo(6 + OUTLINE_INSET);
    expect(reach.south).toBeCloseTo(7 - OUTLINE_INSET);
    // Two run from west to east, north and south of the middle, and two from north to south, west and east of it.
    const across = bars.filter((bar) => bar.sizeX > bar.sizeZ);
    const down = bars.filter((bar) => bar.sizeZ > bar.sizeX);
    expect(across.map((bar) => Math.sign(bar.z - 6.5)).toSorted()).toEqual([-1, 1]);
    expect(down.map((bar) => Math.sign(bar.x - 4.5)).toSorted()).toEqual([-1, 1]);
    for (const bar of [...across, ...down]) {
      expect(Math.max(bar.sizeX, bar.sizeZ)).toBeCloseTo(1 - OUTLINE_INSET * 2);
    }
  });

  it('Order: the mark of a Tile is a bracket in each of its corners, which leaves the middle of each side open', () => {
    const bars = destinationMark(at(4, 6));
    const reach = reachOf(bars);
    expect(reach.west).toBeCloseTo(4 + MARK_INSET);
    expect(reach.east).toBeCloseTo(5 - MARK_INSET);
    expect(reach.north).toBeCloseTo(6 + MARK_INSET);
    expect(reach.south).toBeCloseTo(7 - MARK_INSET);
    const corners = new Map<string, FloorBar[]>();
    for (const bar of bars) {
      const sides = sidesOf(bar);
      // Each lies in one quarter of the Tile, clear of the two lines through its middle.
      expect(sides.west > 4.5 || sides.east < 4.5).toBe(true);
      expect(sides.north > 6.5 || sides.south < 6.5).toBe(true);
      const corner = `${Math.sign(bar.x - 4.5)},${Math.sign(bar.z - 6.5)}`;
      corners.set(corner, [...(corners.get(corner) ?? []), bar]);
    }
    // Each corner has two arms, one along each of its sides, which meet in it.
    expect(corners.size).toBe(4);
    for (const arms of corners.values()) {
      expect(arms).toHaveLength(2);
      expect(arms.filter((bar) => bar.sizeX > bar.sizeZ)).toHaveLength(1);
      const [first, second] = arms.map(sidesOf);
      expect(first!.west < second!.east && second!.west < first!.east).toBe(true);
      expect(first!.north < second!.south && second!.north < first!.south).toBe(true);
    }
  });
});

describe('CSIM2: Combatants on the Map view, lines', () => {
  it('Path: a line from the centre of each Tile to the centre of the next', () => {
    // A Step east, a diagonal Step to the south-east, and a Step south.
    const lines = pathSegments(at(1, 1), [at(2, 1), at(3, 2), at(3, 3)]);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ x: 2, z: 1.5, length: 1 });
    expect(lines[0]!.turn).toBeCloseTo(Math.PI / 2);
    expect(lines[1]!.length).toBeCloseTo(Math.SQRT2);
    expect(lines[1]).toMatchObject({ x: 3, z: 2 });
    expect(lines[1]!.turn).toBeCloseTo(Math.PI / 4);
    expect(lines[2]).toMatchObject({ x: 3.5, z: 3, length: 1 });
    expect(lines[2]!.turn).toBeCloseTo(0);
    // During a Step it starts where the Combatant is, between two Tiles.
    expect(pathSegments(at(1.5, 1), [at(2, 1)])[0]).toMatchObject({ x: 2.25, z: 1.5, length: 0.5 });
    expect(pathSegments(at(1, 1), [])).toEqual([]);
  });

  it('Sight: the three looks of a Sight line are told apart: one is thick, one is thin, and one is thin and dashed', () => {
    const { each, watches, watched } = LINE_LOOKS;
    expect(each.width).toBeGreaterThan(watches.width);
    expect(each.width).toBeGreaterThan(watched.width);
    expect([each.dashed, watches.dashed, watched.dashed]).toEqual([false, false, true]);
  });

  it('draws a line whole, or as dashes that start where it starts and end where it ends', () => {
    const from = { x: 1, z: 2 };
    const to = { x: 1, z: 5 };
    const whole = segmentBetween(from, to);
    expect(whole).toMatchObject({ x: 1, z: 3.5, length: 3 });
    for (const look of ['each', 'watches'] as const) {
      expect(lineStretches({ from, to, look })).toEqual([whole]);
    }
    const dashes = lineStretches({ from, to, look: 'watched' });
    const period = DASH_LENGTH + DASH_GAP;
    expect(dashes).toHaveLength(Math.ceil(whole.length / period));
    dashes.forEach((dash, index) => {
      // Each starts a dash and a gap after the one before it, and lies along the line.
      const start = index * period;
      const length = Math.min(DASH_LENGTH, whole.length - start);
      expect(dash.length).toBeCloseTo(length);
      expect(dash.x).toBeCloseTo(1);
      expect(dash.z).toBeCloseTo(from.z + start + length / 2);
      expect(dash.turn).toBeCloseTo(whole.turn);
    });
    // The last one is cut where the line ends.
    expect(dashes.at(-1)!.length).toBeLessThan(DASH_LENGTH);
    expect(dashes.at(-1)!.z + dashes.at(-1)!.length / 2).toBeCloseTo(to.z);
    // The dashes stay where they are while the far end of the line moves.
    const longer = lineStretches({ from, to: { x: 1, z: 6 }, look: 'watched' });
    expect(longer.slice(0, dashes.length - 1)).toEqual(dashes.slice(0, -1));
    // A line from a point to itself is not drawn.
    expect(lineStretches({ from, to: from, look: 'each' })).toEqual([]);
    expect(lineStretches({ from, to: from, look: 'watched' })).toEqual([]);
  });

  it('Outlook: each side of the Tile on which a Piece stands that stops a shot is marked by a bar as high as the top of that Piece', () => {
    const side = (top: number) => ({ top, leanOut: false });
    // A Piece whose top is 13 Voxels to the north, one higher than a standing body to the east, and none to the
    // south and to the west.
    const bars = outlookBars(at(2, 5), {
      north: side(13),
      east: side(BODY_HEIGHT + 11),
      south: side(0),
      west: side(0),
    });
    expect(bars.map((bar) => bar.side)).toEqual(['north', 'east']);
    const [north, east] = bars;
    // As high as the top of its Piece, at the scale of the Map view, and no higher than a standing body.
    expect(north!.sizeY).toBeCloseTo((13 / BODY_HEIGHT) * COMBATANT_HEIGHT, 9);
    expect(east!.sizeY).toBe(COMBATANT_HEIGHT);
    expect(
      outlookBars(at(2, 5), { north: side(7), east: side(BODY_HEIGHT), south: side(0), west: side(0) }).map(
        (bar) => bar.sizeY,
      ),
    ).toEqual([heightOfVoxels(7), COMBATANT_HEIGHT]);
    // Each lies along its Edge, inside its Tile: the north one runs from west to east near z = 5.
    expect(north!.sizeX).toBeGreaterThan(north!.sizeZ);
    expect(north!.x).toBeCloseTo(2.5);
    expect(north!.z).toBeGreaterThan(5);
    expect(north!.z).toBeLessThan(5.25);
    expect(east!.sizeZ).toBeGreaterThan(east!.sizeX);
    expect(east!.z).toBeCloseTo(5.5);
    expect(east!.x).toBeLessThan(3);
    expect(east!.x).toBeGreaterThan(2.75);
    expect(outlookBars(at(2, 5), { north: side(0), east: side(0), south: side(0), west: side(0) })).toEqual(
      [],
    );
  });

  it('a point in Voxels is a point of the scene: 15 Voxels are a Tile, and those of a standing body the height of a figure', () => {
    // 8.5 Tiles east, 3.5 Tiles south, and as high as a standing body.
    expect(scenePointOfVoxels({ x: 127.5, y: 52.5, z: BODY_HEIGHT })).toEqual({
      x: 8.5,
      y: COMBATANT_HEIGHT,
      z: 3.5,
    });
    expect(scenePointOfVoxels({ x: 0, y: 15, z: 0 })).toEqual({ x: 0, y: 0, z: 1 });
  });
});
