/**
 * Tests of CSIM2, Combatants on the Map view: what the Map view draws of a Tactical combat as plain values: the solids
 * of a figure in its pose, its muzzle and its aim line, the picture of the Tile tints, the outline and the mark of a
 * Tile, and the stretches of a line, on the module that decides them without a browser.
 */
import { describe, expect, it } from 'vite-plus/test';
import { FACINGS, facingStep, type TilePosition } from '../../src/engine/index.ts';
import type { ShotKind } from '../../src/web/combat-replay.ts';
import {
  COVER_BAR_HEIGHTS,
  DASH_GAP,
  DASH_LENGTH,
  FIGURE,
  LINE_LOOKS,
  MARK_INSET,
  OUTLINE_INSET,
  TINT_OPACITY_MAX,
  TINT_OPACITY_MIN,
  TOPPLE_TIME,
  WEAPON_LENGTHS,
  aimLine,
  chestPoint,
  coverBars,
  destinationMark,
  facingTurn,
  figureSolids,
  lineStretches,
  movedPose,
  muzzlePoint,
  pathSegments,
  segmentBetween,
  tileOutline,
  tintOpacity,
  tintTexels,
  toppled,
  turnBetween,
  weaponLength,
  type FigurePose,
  type FigureSolid,
  type FloorBar,
  type ScenePoint,
  type TileTint,
  type TintColour,
} from '../../src/web/combat-v2/combat-view.ts';
import { EDGE_THICKNESS } from '../../src/web/combat-v2/map-model.ts';

const at = (x: number, y: number): TilePosition => ({ x, y });

const SHOTS = Object.keys(WEAPON_LENGTHS) as ShotKind[];
const LENGTH = weaponLength('rifle');

/** A fixture figure: it stands on the Tile (3, 4), faces south, and holds a rifle level. */
const poseOf = (values: Partial<FigurePose> = {}): FigurePose => ({
  id: 'figure',
  side: 'agents',
  x: 3,
  y: 4,
  facing: 0,
  selected: false,
  raised: 1,
  kick: 0,
  fallen: 0,
  weaponLength: LENGTH,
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

const partOf = (figure: FigurePose, part: FigureSolid['part']): FigureSolid | undefined =>
  figureSolids(figure).find((solid) => solid.part === part);

/** The hinge of the weapon of a standing figure, as the figure has it. */
const HINGE = { ahead: FIGURE.weapon.ahead, up: FIGURE.weapon.shoulder };

/** The end of a weapon at the shoulder, as the figure has it: half its length back along itself from its middle. */
function weaponStart(figure: FigurePose): { ahead: number; up: number } {
  const weapon = partOf(figure, 'weapon')!;
  const middle = seenBy(figure, weapon);
  return {
    ahead: middle.ahead - (Math.cos(weapon.pitch) * weapon.sizeZ) / 2,
    up: middle.up + (Math.sin(weapon.pitch) * weapon.sizeZ) / 2,
  };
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

  it('a figure stands on the middle of its place, whichever its Facing, with its weapon at its right shoulder', () => {
    for (const facing of FACINGS) {
      // A place between two Tiles, as during a Step.
      const figure = poseOf({ x: 2.5, y: 7, facing: facingTurn(facing), side: 'enemies' });
      const solids = figureSolids(figure);
      expect(solids.map((solid) => solid.part)).toEqual(['body', 'head', 'weapon']);
      for (const solid of solids) {
        expect(solid).toMatchObject({ side: 'enemies', shade: 0, turn: figure.facing });
      }
      const [body, head, weapon] = solids.map((solid) => seenBy(figure, solid));
      // The body stands on the floor, and the head on the body.
      expect(body!.ahead).toBeCloseTo(0);
      expect(body!.left).toBeCloseTo(0);
      expect(body!.up).toBeCloseTo(FIGURE.body.height / 2);
      expect(head!.ahead).toBeCloseTo(0);
      expect(head!.up).toBeCloseTo(FIGURE.body.height + FIGURE.head.size / 2);
      // The weapon is level at the shoulder of its right side, and points along the Facing.
      expect(weapon!.left).toBeCloseTo(-FIGURE.weapon.side);
      expect(weapon!.up).toBeCloseTo(FIGURE.weapon.shoulder);
      expect(weapon!.ahead).toBeCloseTo(FIGURE.weapon.ahead + LENGTH / 2);
      expect(solids[2]!.sizeZ).toBeCloseTo(LENGTH);
    }
    // A figure that faces south has its right side to the west.
    expect(partOf(poseOf(), 'weapon')!.x).toBeLessThan(partOf(poseOf(), 'body')!.x);
  });

  it('Weapon: the weapon swings around its hinge at the shoulder, from hanging low to level', () => {
    const heights: number[] = [];
    for (const raised of [0, 0.25, 0.5, 0.75, 1]) {
      const figure = poseOf({ raised, facing: facingTurn('northEast') });
      const muzzle = seenBy(figure, muzzlePoint(figure));
      // Its muzzle stays one length of the weapon from the hinge, and its other end at the hinge.
      expect(Math.hypot(muzzle.ahead - HINGE.ahead, muzzle.up - HINGE.up)).toBeCloseTo(LENGTH);
      expect(muzzle.left).toBeCloseTo(-FIGURE.weapon.side);
      const start = weaponStart(figure);
      expect(start.ahead).toBeCloseTo(HINGE.ahead);
      expect(start.up).toBeCloseTo(HINGE.up);
      heights.push(muzzle.up);
    }
    // The muzzle rises as the weapon is raised: from below the shoulder to level with it.
    expect(heights.toSorted((a, b) => a - b)).toEqual(heights);
    expect(new Set(heights).size).toBe(heights.length);
    expect(heights[0]).toBeCloseTo(HINGE.up - Math.sin(FIGURE.weapon.loweredPitch) * LENGTH);
    expect(heights.at(-1)).toBeCloseTo(HINGE.up);
    // A weapon is no more than raised, and no less than lowered.
    expect(figureSolids(poseOf({ raised: 3 }))).toEqual(figureSolids(poseOf({ raised: 1 })));
    expect(figureSolids(poseOf({ raised: -1 }))).toEqual(figureSolids(poseOf({ raised: 0 })));
  });

  it('Weapon: a pistol is shorter than a rifle, and no raised weapon reaches through the Edge piece ahead', () => {
    expect(weaponLength('light_pistol')).toBeLessThan(weaponLength('rifle'));
    expect(weaponLength('laser_pistol')).toBeLessThan(weaponLength('laser_rifle'));
    const lengths = SHOTS.map(weaponLength);
    for (const shot of SHOTS) {
      const figure = poseOf({ weaponLength: weaponLength(shot) });
      // The far side of an Edge piece on the Edge ahead is half its thickness beyond the Edge.
      expect(seenBy(figure, muzzlePoint(figure)).ahead).toBeLessThan(0.5 + EDGE_THICKNESS / 2);
    }
    // A weapon whose shot is not known is as long as some weapon.
    expect(weaponLength(null)).toBeGreaterThanOrEqual(Math.min(...lengths));
    expect(weaponLength(null)).toBeLessThanOrEqual(Math.max(...lengths));
  });

  it('Recover: a kicked weapon is back along itself with its muzzle up, the more the harder the kick', () => {
    const muzzles = [0, 0.5, 1].map((kick) => {
      const figure = poseOf({ kick });
      // It keeps its length.
      expect(partOf(figure, 'weapon')!.sizeZ).toBeCloseTo(LENGTH);
      return seenBy(figure, muzzlePoint(figure));
    });
    expect(muzzles.map((muzzle) => muzzle.up).toSorted((a, b) => a - b)).toEqual(
      muzzles.map((muzzle) => muzzle.up),
    );
    expect(muzzles.map((muzzle) => muzzle.ahead).toSorted((a, b) => b - a)).toEqual(
      muzzles.map((muzzle) => muzzle.ahead),
    );
    expect(muzzles[2]!.up).toBeGreaterThan(muzzles[0]!.up);
    expect(muzzles[2]!.ahead).toBeLessThan(muzzles[0]!.ahead);
    // At the Fire its end at the shoulder is the whole kick behind the hinge, and its muzzle the whole angle up.
    const fired = poseOf({ kick: 1 });
    const start = weaponStart(fired);
    expect(Math.hypot(start.ahead - HINGE.ahead, start.up - HINGE.up)).toBeCloseTo(FIGURE.weapon.kickBack);
    expect(start.ahead).toBeLessThan(HINGE.ahead);
    expect(partOf(fired, 'weapon')!.pitch).toBeCloseTo(-FIGURE.weapon.kickPitch);
    // A weapon that is not kicked points where it is aimed.
    expect(partOf(poseOf(), 'weapon')!.pitch).toBeCloseTo(0);
  });

  it('Fallen: a figure topples forward until it lies along its Facing on its Tile, darkened and without a weapon', () => {
    for (const facing of FACINGS) {
      const lying = poseOf({ fallen: 1, facing: facingTurn(facing) });
      const solids = figureSolids(lying);
      expect(solids.map((solid) => solid.part)).toEqual(['body', 'head']);
      for (const solid of solids) {
        expect(solid.shade).toBe(1);
        expect(solid.pitch).toBeCloseTo(Math.PI / 2);
        // What was its height lies along its Facing, within half a Tile of the middle of its Tile, on the floor.
        const middle = seenBy(lying, solid);
        expect(middle.ahead + solid.sizeY / 2).toBeLessThanOrEqual(0.5);
        expect(middle.ahead - solid.sizeY / 2).toBeGreaterThanOrEqual(-0.5);
        expect(middle.left).toBeCloseTo(0);
        expect(middle.up - solid.sizeZ / 2).toBeCloseTo(0);
      }
      // Its head lies ahead of its body, against it.
      const [body, head] = solids.map((solid) => ({ solid, middle: seenBy(lying, solid) }));
      expect(head!.middle.ahead - head!.solid.sizeY / 2).toBeCloseTo(
        body!.middle.ahead + body!.solid.sizeY / 2,
      );
    }
    // On its way down its body keeps a corner on the floor, it darkens, and its weapon shortens.
    const pitches: number[] = [];
    for (const fallen of [0.25, 0.5, 0.75]) {
      const figure = poseOf({ fallen });
      const body = partOf(figure, 'body')!;
      const lowest =
        body.y - ((body.sizeY / 2) * Math.cos(body.pitch) + (body.sizeZ / 2) * Math.sin(body.pitch));
      expect(lowest).toBeCloseTo(0);
      expect(body.shade).toBe(fallen);
      expect(partOf(figure, 'weapon')!.sizeZ).toBeCloseTo(LENGTH * (1 - fallen));
      pitches.push(body.pitch);
    }
    expect(pitches.toSorted((a, b) => a - b)).toEqual(pitches);
    expect(pitches[0]).toBeGreaterThan(0);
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

  it('Fire: a shot at a figure lands on its chest, and on its body where it lies', () => {
    const standing = poseOf({ facing: facingTurn('west') });
    expect(seenBy(standing, chestPoint(standing))).toMatchObject({ up: FIGURE.chest });
    expect(seenBy(standing, chestPoint(standing)).ahead).toBeCloseTo(0);
    expect(seenBy(standing, chestPoint(standing)).left).toBeCloseTo(0);
    expect(FIGURE.chest).toBeLessThan(FIGURE.body.height);
    const lying = poseOf({ fallen: 1 });
    const body = partOf(lying, 'body')!;
    const chest = seenBy(lying, chestPoint(lying));
    expect(chest.up).toBeCloseTo(body.y);
    expect(Math.abs(chest.ahead - seenBy(lying, body).ahead)).toBeLessThan(body.sizeY / 2);
  });

  it('Aim: the aim line runs from the muzzle toward the target, as far as the Aim has come', () => {
    const target: ScenePoint = { x: 9.5, y: FIGURE.chest, z: 12.5 };
    expect(aimLine(poseOf())).toBeNull();
    expect(aimLine(poseOf({ aim: { target, strength: 0 } }))).toBeNull();
    const muzzle = muzzlePoint(poseOf());
    const whole = aimLine(poseOf({ aim: { target, strength: 1 } }))!;
    expect(whole.from).toEqual(muzzle);
    expectPoint(whole.to, target);
    const half = aimLine(poseOf({ aim: { target, strength: 0.5 } }))!;
    expect(half.from).toEqual(muzzle);
    expectPoint(half.to, {
      x: (muzzle.x + target.x) / 2,
      y: (muzzle.y + target.y) / 2,
      z: (muzzle.z + target.z) / 2,
    });
    // It never reaches past its target.
    expectPoint(aimLine(poseOf({ aim: { target, strength: 7 } }))!.to, target);
    // It starts at the muzzle wherever the weapon is, e.g. while it is kicked.
    const kicked = poseOf({ kick: 1, aim: { target, strength: 1 } });
    expect(aimLine(kicked)!.from).toEqual(muzzlePoint(kicked));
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
    reach: [130, 140, 150],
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
      colour: 'reach',
      strength: 1,
    }));
    expect(tintTexels(3, 2, [...off, on], COLOURS)).toEqual(tintTexels(3, 2, [on], COLOURS));
    const twice = tintTexels(3, 2, [on, { tile: at(1, 1), colour: 'reach', strength: 0.25 }], COLOURS);
    expect(texel(twice, 3, 1, 1)).toEqual([...COLOURS.reach, opacity(0.25)]);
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

  it('Outlook: each side of the Tile that has cover is marked by a bar, low for Half cover and high for Full cover', () => {
    const bars = coverBars(at(2, 5), { north: 'half', east: 'full', south: 'none', west: 'none' });
    expect(bars.map((bar) => bar.side)).toEqual(['north', 'east']);
    const [north, east] = bars;
    expect(north!.sizeY).toBe(COVER_BAR_HEIGHTS.half);
    expect(east!.sizeY).toBe(COVER_BAR_HEIGHTS.full);
    expect(COVER_BAR_HEIGHTS.half).toBeLessThan(COVER_BAR_HEIGHTS.full);
    // Each lies along its Edge, inside its Tile: the north one runs from west to east near z = 5.
    expect(north!.sizeX).toBeGreaterThan(north!.sizeZ);
    expect(north!.x).toBeCloseTo(2.5);
    expect(north!.z).toBeGreaterThan(5);
    expect(north!.z).toBeLessThan(5.25);
    expect(east!.sizeZ).toBeGreaterThan(east!.sizeX);
    expect(east!.z).toBeCloseTo(5.5);
    expect(east!.x).toBeLessThan(3);
    expect(east!.x).toBeGreaterThan(2.75);
    expect(coverBars(at(2, 5), { north: 'none', east: 'none', south: 'none', west: 'none' })).toEqual([]);
  });
});
