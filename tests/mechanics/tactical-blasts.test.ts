/**
 * Tests of TCOMBAT, Blasts: the Explosives a Combatant carries, the Release and the Use explosive, the Blast with its three
 * steps, i.e. the Voxel columns it breaks, the harm it does, and the flames it leaves, Burning Tiles, what the Tactical
 * log and the state hold of them, `getTacticalBlast`, and the Explosive GDRs.
 *
 * Every value of an Explosive is a Retunable value, so the tests set them as Fixture values, those of the worked
 * examples of the specification, and derive each expected value from the rule. The scenes turn the Tactical AI of both
 * sides off, so that each Combatant does only what an Order input has it do.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  TILE_VOXELS,
  bodyOf,
  bodyVoxels,
  figureIndex,
  weaponPoint,
  type VoxelPoint,
} from '../../src/engine/mechanics/tactical-combat/bodies.ts';
import {
  breakingOf,
  landingOf,
  voxelsOf,
  voxelsReached,
} from '../../src/engine/mechanics/tactical-combat/blast.ts';
import {
  standingLayout,
  type BrokenPiece,
  type Explosive,
} from '../../src/engine/mechanics/tactical-combat/explosives.ts';
import { traceShot } from '../../src/engine/mechanics/tactical-combat/fire.ts';
import { shotsThrough, type PiercingShotAsked } from '../../src/engine/mechanics/tactical-combat/piercing.ts';
import { groundOf } from '../../src/engine/mechanics/tactical-combat/ground.ts';
import {
  edgeOf,
  edgePieceOn,
  tileObjectAt,
  type CombatMap,
  type Direction,
  type EdgePosition,
  type Layout,
  type TilePosition,
} from '../../src/engine/mechanics/tactical-combat/map.ts';
import { TICK, aimTime } from '../../src/engine/mechanics/tactical-combat/shots.ts';
import {
  advanceTacticalCombat,
  pieceBreaking,
  piercingShots,
  startTacticalCombat,
  tacticalBlast,
  tacticalContentOf,
  tacticalPath,
  tacticalStateAt,
  type TacticalBlast,
  type TacticalContent,
} from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import type {
  TacticalCombatState,
  TacticalLogEntry,
  TacticalOrderRequest,
} from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import { isRejection } from '../../src/engine/result.ts';
import { rawGdrFiles, buildGdrCatalog } from '../../src/gdr/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import {
  GROUND_RULES,
  CONTENT,
  RULES,
  SEED,
  SIGHT_RANGE,
  TEST_CHARGE,
  TEST_FRAG,
  TEST_INCENDIARY,
  TEST_RIFLE,
  TEST_ROCKET,
  after,
  archetypesOf,
  at,
  begun,
  begunByHand,
  boxPart,
  combatant,
  combatants,
  field,
  firesOf,
  fixedShots,
  goTo,
  open,
  ordered,
  piecesWith,
  reasonOf,
  rejected,
  scene,
  shootAt,
  standing,
  startedWith,
  withPiece,
  withValues,
  type Placed,
  layout,
  withObject,
  PIECES,
  HALF_WALL_TOP,
  SANDBAGS_TOP,
  STEPS,
  wouldHaveInSight,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const E1 = 'enemies-1';
const E2 = 'enemies-2';

/** A Use explosive with an Explosive at a Tile. */
const useExplosive = (explosive: Explosive, tile: TilePosition): TacticalOrderRequest => ({
  kind: 'bomb',
  explosive: explosive.id,
  tile,
});

/** A Combatant of a scene that faces east and carries one of each of some Explosives. */
const carrier = (tile: TilePosition, ...explosives: readonly Explosive[]): Placed => ({
  tile,
  setup: { explosives: Object.fromEntries(explosives.map((explosive) => [explosive.id, 1])) },
  values: { facing: 'east' },
});

/** An Enemy that stands in the north-east corner of a field, where nothing of a scene reaches it. */
const AWAY: Placed = { tile: at(11, 0) };

/** The middle of a Tile, on the ground, in Voxels. */
const middleOf = (tile: TilePosition): VoxelPoint => ({
  x: tile.x * TILE_VOXELS + TILE_VOXELS / 2,
  y: tile.y * TILE_VOXELS + TILE_VOXELS / 2,
  z: 0,
});

/**
 * How many Voxel columns an Edge piece has along its Edge, where its parts reach a Voxel past either end of the Edge,
 * as those of every Fixture kind of Edge piece do. It is 2 Voxels thick, so it has twice as many Voxel columns.
 */
const EDGE_LENGTH = TILE_VOXELS + 2;

/** Every Voxel column of such an Edge piece: the row on the far side of its Edge from the Tile, then the near one. */
const WHOLE_EDGE = Array.from({ length: 2 * EDGE_LENGTH }, (_, column) => column);

/**
 * The two Voxel columns of an Edge piece that stand `along` whole Voxels from the start of its Edge, one in each of its
 * two rows; −1 for those a Voxel before the Edge starts.
 */
const acrossAt = (along: number): readonly [number, number] => [along + 1, EDGE_LENGTH + along + 1];

/** The middle of a Voxel column of an Edge piece, as seen from above, in Voxels. */
function columnMiddle(edge: EdgePosition, column: number): { readonly x: number; readonly y: number } {
  const along = (column % EDGE_LENGTH) - 1 + 0.5;
  const across = Math.floor(column / EDGE_LENGTH) - 1 + 0.5;
  return edge.line === 'north'
    ? { x: edge.x * TILE_VOXELS + along, y: edge.y * TILE_VOXELS + across }
    : { x: edge.x * TILE_VOXELS + across, y: edge.y * TILE_VOXELS + along };
}

/** TCOMBAT, Blast, Breaking: the Voxel columns of such an Edge piece whose middles lie at most a radius, in Tiles, from a point. */
const columnsWithin = (edge: EdgePosition, point: VoxelPoint, radius: number): number[] =>
  WHOLE_EDGE.filter((column) => {
    const middle = columnMiddle(edge, column);
    return Math.hypot(middle.x - point.x, middle.y - point.y) <= radius * TILE_VOXELS;
  });

type Triple = readonly [number, number, number];

/**
 * Where the straight line from one point to another enters a box: how far along the line, from 0 at its start to 1 at
 * its end; null where the line stays outside the box.
 */
function entersBox(start: Triple, end: Triple, from: Triple, to: Triple): number | null {
  let enters = 0;
  let leaves = 1;
  for (const axis of [0, 1, 2] as const) {
    const way = end[axis] - start[axis];
    if (way === 0) {
      if (start[axis] <= from[axis] || start[axis] >= to[axis]) {
        return null;
      }
      continue;
    }
    const one = (from[axis] - start[axis]) / way;
    const other = (to[axis] - start[axis]) / way;
    enters = Math.max(enters, Math.min(one, other));
    leaves = Math.min(leaves, Math.max(one, other));
  }
  return enters < leaves ? enters : null;
}

type Entry<Kind extends TacticalLogEntry['kind']> = Extract<TacticalLogEntry, { kind: Kind }>;

/** The entries of one kind of the Tactical log, in order. */
const entriesOf = <Kind extends TacticalLogEntry['kind']>(
  state: TacticalCombatState,
  kind: Kind,
): Entry<Kind>[] => state.log.filter((entry): entry is Entry<Kind> => entry.kind === kind);

/** What `getTacticalBlast` returns. */
function blastOf(
  state: TacticalCombatState,
  id: string,
  explosive: Explosive,
  tile: TilePosition,
): TacticalBlast {
  const blast = tacticalBlast(CONTENT, state, id, explosive.id, tile);
  if (isRejection(blast)) {
    throw new Error(blast.message);
  }
  return blast;
}

/** What `getTacticalBlast` returns for a Use explosive whose Release the rules would let start. */
function foreseen(state: TacticalCombatState, id: string, explosive: Explosive, tile: TilePosition) {
  const blast = blastOf(state, id, explosive, tile);
  if (!blast.allowed) {
    throw new Error(blast.message);
  }
  return blast;
}

/** Why the rules would not let the Release of a Use explosive start. */
function refusal(
  state: TacticalCombatState,
  id: string,
  explosive: Explosive,
  tile: TilePosition,
): string | null {
  const blast = blastOf(state, id, explosive, tile);
  return blast.allowed ? null : blast.reason;
}

/** The time at which the Explosive of a Use explosive given at the time 0 bursts, for a Combatant that need not turn. */
const burstsAt = (explosive: Explosive, tilesFlown: number): number =>
  explosive.releaseTime + Math.floor((explosive.flightTime ?? 0) * tilesFlown) + explosive.fuse;

/** What stands where on the Combat map of a state. */
const standingOf = (state: TacticalCombatState): Layout =>
  standingLayout(layout(state.map), state.openDoors, state.broken, PIECES);

/** The broken Voxel columns a state holds of the Edge piece on an Edge of a Tile; null where it holds none. */
function brokenOn(state: TacticalCombatState, tile: TilePosition, side: Direction): readonly number[] | null {
  const edge = edgeOf(tile, side);
  const entry = state.broken.find(
    (piece) =>
      'edge' in piece && piece.edge.line === edge.line && piece.edge.x === edge.x && piece.edge.y === edge.y,
  );
  return entry === undefined ? null : entry.columns;
}

describe('TCOMBAT: Combatants carry Explosives', () => {
  it('a setup names how many of each Explosive a Combatant carries, and it carries none of one that is not named', () => {
    const state = startedWith(
      field(),
      combatants(2, { explosives: { [TEST_FRAG.id]: 2, [TEST_ROCKET.id]: 0, [TEST_CHARGE.id]: 9 } }),
      combatants(1),
    );
    expect(combatant(state, A1).explosives).toEqual({ [TEST_FRAG.id]: 2, [TEST_CHARGE.id]: 9 });
    expect(combatant(state, A2).explosives).toEqual({ [TEST_FRAG.id]: 2, [TEST_CHARGE.id]: 9 });
    expect(combatant(state, E1).explosives).toEqual({});
    // The state holds the Explosives of the Game build, so that it is read without the Game build.
    expect(state.explosives).toEqual(CONTENT.explosives);
    expect(state).toMatchObject({ broken: [], burning: [], underWay: [] });
  });

  it('a setup with more than 9 of an Explosive, a part of one, or an Explosive the Game build has not, is rejected', () => {
    for (const explosives of [
      { [TEST_FRAG.id]: 10 },
      { [TEST_FRAG.id]: -1 },
      { [TEST_FRAG.id]: 1.5 },
      { [TEST_FRAG.id]: '1' },
      { no_such_explosive: 1 },
      [TEST_FRAG.id],
    ]) {
      const result = startTacticalCombat(CONTENT, {
        map: field(),
        agents: combatants(1, { explosives: explosives as never }),
        enemies: combatants(1),
        seed: SEED,
      });
      expect(reasonOf(result)).toBe('value_out_of_range');
    }
  });

  it('a state names only Explosives it has, each from 1 to 9 times', () => {
    const state = begunByHand(scene(field(), [carrier(at(2, 5), TEST_FRAG)], [AWAY]));
    const refused = (values: object): string =>
      reasonOf(advanceTacticalCombat(CONTENT, withValues(state, A1, values as never), 1));
    expect(isRejection(advanceTacticalCombat(CONTENT, state, 1))).toBe(false);
    expect(refused({ explosives: { [TEST_FRAG.id]: 0 } })).toBe('malformed_input');
    expect(refused({ explosives: { [TEST_FRAG.id]: 10 } })).toBe('malformed_input');
    expect(refused({ explosives: { no_such_explosive: 1 } })).toBe('malformed_input');
    expect(refused({ explosives: undefined })).toBe('malformed_input');
  });
});

describe('TCOMBAT: Release', () => {
  const from = at(2, 5);
  const target = at(7, 5);
  const state = begunByHand(scene(field(), [carrier(from, TEST_FRAG)], [AWAY]));
  const given = ordered(state, A1, useExplosive(TEST_FRAG, target));
  const weapon = weaponPoint(from, { kneeling: false, lean: null }, 'east', false);
  // The worked example: a flight_time of 8 and a fuse of 60, thrown at the Tile 5 columns east of its own.
  const flight = 40;
  const releasedAt = TEST_FRAG.releaseTime;
  const bursts = releasedAt + flight + TEST_FRAG.fuse;

  it('the worked example: thrown 5 columns east, it lands 40 Ticks after the Release took effect and bursts 100 Ticks after it', () => {
    expect(TEST_FRAG).toMatchObject({ flightTime: 8, fuse: 60 });
    expect(burstsAt(TEST_FRAG, 5)).toBe(bursts);
    expect(foreseen(state, A1, TEST_FRAG, target)).toMatchObject({ blastPoint: middleOf(target), time: 100 });
  });

  it('a Release lasts the release_time, and when it takes effect the Combatant carries one fewer and the Explosive is under way', () => {
    const releasing = after(given, TICK);
    expect(combatant(releasing, A1).action).toMatchObject({
      kind: 'release',
      explosive: TEST_FRAG.id,
      tile: target,
      started: 0,
      ends: releasedAt,
    });
    const before = after(given, releasedAt - TICK);
    expect(combatant(before, A1).explosives).toEqual({ [TEST_FRAG.id]: 1 });
    expect(before.underWay).toEqual([]);
    expect(entriesOf(before, 'release')).toEqual([]);

    const released = after(before, TICK);
    // The Use explosive ends when the Release has taken effect.
    expect(combatant(released, A1)).toMatchObject({
      explosives: {},
      order: null,
      action: null,
      carry: 'lowered',
    });
    expect(released.underWay).toEqual([
      {
        explosive: TEST_FRAG.id,
        by: A1,
        tile: target,
        from: weapon,
        point: middleOf(target),
        over: target,
        released: releasedAt,
        bursts,
      },
    ]);
    // Tactical log, Releases: its Combatant, its Explosive, the Tile the Explosive was sent to, and the Tile on which
    // it comes down.
    expect(entriesOf(released, 'release')).toEqual([
      {
        time: releasedAt,
        kind: 'release',
        combatant: A1,
        explosive: TEST_FRAG.id,
        tile: target,
        landing: target,
        from: weapon,
        point: middleOf(target),
        bursts,
      },
    ]);
  });

  it('nothing moves an Explosive under way, stops it, or sets it off sooner, whatever becomes of the Combatant that sent it', () => {
    const released = after(given, releasedAt);
    // The Combatant goes away while the Explosive is under way.
    const leaving = ordered(released, A1, goTo(at(2, 1)));
    const waiting = after(leaving, flight + TEST_FRAG.fuse - TICK);
    expect(combatant(waiting, A1).tile).not.toEqual(from);
    expect(entriesOf(waiting, 'blast')).toEqual([]);
    expect(waiting.underWay).toEqual(released.underWay);

    const burst = after(waiting, TICK);
    expect(burst.underWay).toEqual([]);
    expect(entriesOf(burst, 'blast')).toEqual([
      {
        time: bursts,
        kind: 'blast',
        explosive: TEST_FRAG.id,
        by: A1,
        point: middleOf(target),
        tile: target,
        pieces: [],
        harmed: [],
        tilesSetBurning: 0,
      },
    ]);
  });

  it('a Use explosive turns the Combatant the shorter way round until the Tile lies in front of it, lowers its weapon, and then releases', () => {
    const turnedAway = begunByHand(
      scene(field(), [{ ...carrier(from, TEST_FRAG), values: { facing: 'west', carry: 'raised' } }], [AWAY]),
    );
    const turning = ordered(turnedAway, A1, useExplosive(TEST_FRAG, target));
    // What lies in front reaches 60° to each side of the Facing, so a Tile due east lies in front from the Facing
    // north-east on: three Rotations of 45° from west.
    const turned = after(turning, 3 * RULES.rotationTime);
    expect(combatant(turned, A1)).toMatchObject({ facing: 'northEast', carry: 'raised' });
    const lowered = after(turned, TEST_RIFLE.lower);
    expect(combatant(lowered, A1)).toMatchObject({ facing: 'northEast', carry: 'lowered' });
    expect(entriesOf(lowered, 'release')).toEqual([]);
    const released = after(lowered, TEST_FRAG.releaseTime);
    expect(entriesOf(released, 'release').map((entry) => entry.time)).toEqual([
      3 * RULES.rotationTime + TEST_RIFLE.lower + TEST_FRAG.releaseTime,
    ]);
    // Its body stays as it is.
    expect(combatant(released, A1)).toMatchObject({ facing: 'northEast', kneeling: false, lean: null });
  });

  it('a Kneeling Combatant releases as it kneels: a Use explosive leaves its body as it is', () => {
    const kneeling = begunByHand(
      scene(field(), [{ ...carrier(from, TEST_FRAG), values: { facing: 'east', kneeling: true } }], [AWAY]),
    );
    const released = after(ordered(kneeling, A1, useExplosive(TEST_FRAG, target)), releasedAt);
    expect(combatant(released, A1)).toMatchObject({ kneeling: true, explosives: {} });
    // It leaves the middle of the Weapon voxel, which a Kneeling body has lower.
    expect(released.underWay[0]!.from).toEqual(
      weaponPoint(from, { kneeling: true, lean: null }, 'east', false),
    );
    expect(released.underWay[0]!.from.z).toBeLessThan(weapon.z);
  });

  describe('the Tile is as the delivery asks', () => {
    // A field 14 Tiles wide. On the east side of column 4 stand a Wall in row 2, a Half-wall in row 3, and a Wall with
    // window in row 4, and Sandbags lie on a Tile of row 7.
    let map = field(14);
    map = withPiece(map, at(4, 2), 'east', 'wall');
    map = withPiece(map, at(4, 3), 'east', 'half_wall');
    map = withPiece(map, at(4, 4), 'east', 'wall_with_window');
    map = withObject(map, at(5, 7));
    const placed = begunByHand(
      scene(
        map,
        [carrier(at(1, 2), TEST_FRAG, TEST_ROCKET, TEST_CHARGE), { tile: at(0, 0) }],
        [{ tile: at(13, 0) }],
      ),
    );
    /** The scene with the first Agent on another Tile, facing east. */
    const on = (tile: TilePosition): TacticalCombatState => standing(placed, A1, tile);

    it('thrown: a Tile that holds no Tile object', () => {
      expect(refusal(on(at(1, 7)), A1, TEST_FRAG, at(5, 7))).toBe('tileObject');
      expect(refusal(on(at(1, 7)), A1, TEST_FRAG, at(6, 7))).toBeNull();
    });

    it('thrown: at a distance of at most its range, the distance of two Tiles rounded down', () => {
      expect(TEST_FRAG.range).toBe(10);
      const thrower = on(at(1, 6));
      expect(refusal(thrower, A1, TEST_FRAG, at(11, 6))).toBeNull();
      expect(refusal(thrower, A1, TEST_FRAG, at(12, 6))).toBe('outOfRange');
      // 10 columns east and 4 rows south is a distance of 10.77, which is 10 rounded down.
      expect(wouldHaveInSight(map, at(1, 3), at(11, 7))).toBe(true);
      expect(refusal(on(at(1, 3)), A1, TEST_FRAG, at(11, 7))).toBeNull();
    });

    it('thrown: in an arc over every Piece, so over a Wall to a Tile not in sight', () => {
      expect(wouldHaveInSight(map, at(1, 2), at(6, 2))).toBe(false);
      expect(refusal(on(at(1, 2)), A1, TEST_FRAG, at(6, 2))).toBeNull();
    });

    it('thrown: it leaves the middle of the Weapon voxel of the body the Combatant has, e.g. with a Lean', () => {
      // A line of Walls on the north side of row 3 ends at the east side of the Tile of the Combatant, which stands
      // south of it. The Tile it throws at lies north of the line, a column farther east.
      let cornered = field();
      for (let x = 0; x <= 4; x += 1) {
        cornered = withPiece(cornered, at(x, 3), 'north', 'wall');
      }
      const [corner, target] = [at(4, 3), at(5, 0)];
      const state = begunByHand(
        scene(cornered, [{ ...carrier(corner, TEST_FRAG), values: { facing: 'north' } }], [AWAY]),
      );
      const body = { kneeling: true, lean: 'east' } as const;
      const leaning = withValues(state, A1, body);
      expect(refusal(leaning, A1, TEST_FRAG, target)).toBeNull();
      // The Explosive leaves the middle of the Weapon voxel of the body it has.
      const released = after(ordered(leaning, A1, useExplosive(TEST_FRAG, target)), TEST_FRAG.releaseTime);
      expect(released.underWay).toMatchObject([
        { tile: target, from: weaponPoint(corner, body, 'north', false), point: middleOf(target) },
      ]);
      expect(combatant(released, A1)).toMatchObject(body);
    });

    it('launched: another Tile, whatever stands on it and whatever lies between', () => {
      expect(refusal(placed, A1, TEST_ROCKET, at(1, 2))).toBe('ownTile');
      expect(refusal(placed, A1, TEST_ROCKET, at(6, 2))).toBeNull();
      expect(refusal(on(at(1, 7)), A1, TEST_ROCKET, at(5, 7))).toBeNull();
    });

    it('launched: at a distance of at most its range', () => {
      expect(TEST_ROCKET.range).toBe(30);
      const wide = begunByHand(scene(field(32), [carrier(at(0, 2), TEST_ROCKET)], [{ tile: at(31, 0) }]));
      expect(refusal(wide, A1, TEST_ROCKET, at(30, 2))).toBeNull();
      expect(refusal(wide, A1, TEST_ROCKET, at(31, 2))).toBe('outOfRange');
    });

    it('set: the Tile the Combatant stands on, where it bursts a fuse after the Release', () => {
      expect(refusal(placed, A1, TEST_CHARGE, at(2, 2))).toBe('anotherTile');
      expect(foreseen(placed, A1, TEST_CHARGE, at(1, 2))).toMatchObject({
        blastPoint: middleOf(at(1, 2)),
        time: TEST_CHARGE.fuse,
      });
    });

    it('only a Combatant that carries the Explosive releases it', () => {
      expect(refusal(placed, A2, TEST_FRAG, at(3, 0))).toBe('notCarried');
      expect(
        rejected(placed, { kind: 'order', combatant: A2, order: useExplosive(TEST_FRAG, at(3, 0)) }),
      ).toBe('explosive_not_carried');
      expect(
        rejected(placed, {
          kind: 'order',
          combatant: A1,
          order: { kind: 'bomb', explosive: 'no_such', tile: at(3, 2) },
        }),
      ).toBe('unknown_explosive');
      for (const order of [
        { kind: 'bomb', explosive: TEST_FRAG.id },
        { kind: 'bomb', tile: at(3, 2) },
        { kind: 'bomb', explosive: TEST_FRAG.id, tile: at(14, 2) },
      ]) {
        expect(rejected(placed, { kind: 'order', combatant: A1, order })).toBe('malformed_input');
      }
    });

    it('a Use explosive fails when the Release cannot start, and the Combatant keeps its Explosive', () => {
      // The Tile lies farther than the range of the Explosive.
      const failed = after(ordered(on(at(1, 6)), A1, useExplosive(TEST_FRAG, at(12, 6))), TICK);
      expect(combatant(failed, A1)).toMatchObject({ order: null, action: null, facing: 'east' });
      expect(combatant(failed, A1).explosives[TEST_FRAG.id]).toBe(1);
      const later = after(failed, 4 * TEST_FRAG.releaseTime);
      expect(entriesOf(later, 'release')).toEqual([]);
    });

    it('getTacticalBlast is asked for a Combatant Able to fight, an Explosive, and a Tile of the Tactical combat', () => {
      expect(reasonOf(tacticalBlast(CONTENT, placed, 'nobody', TEST_FRAG.id, at(3, 2)))).toBe(
        'unknown_combatant',
      );
      expect(reasonOf(tacticalBlast(CONTENT, placed, A1, 'no_such', at(3, 2)))).toBe('unknown_explosive');
      expect(reasonOf(tacticalBlast(CONTENT, placed, A1, TEST_FRAG.id, at(14, 2)))).toBe('malformed_input');
      expect(reasonOf(tacticalBlast(CONTENT, { ...placed, format: 7 }, A1, TEST_FRAG.id, at(3, 2)))).toBe(
        'malformed_input',
      );
    });
  });
});

describe('TCOMBAT: Release, Throw scatter', () => {
  // The worked example: a throw_scatter of 0.1, and a throw of 10 Tiles.
  const scattering = { parameters: { ...RULES, throwScatter: 10 } };
  const target = at(11, 4);
  const thrower = carrier(at(1, 4), TEST_FRAG);
  /** Where an Explosive that the second Enemy of a scene is far from comes down, by the seed of the Tactical combat. */
  const landingWith = (seed: string, by: Placed = thrower, map = field(20, 10)): TilePosition => {
    const state = begunByHand(scene(map, [by], [{ tile: at(19, 9) }], seed, CONTENT, scattering));
    const released = after(ordered(state, A1, useExplosive(TEST_FRAG, target)), TEST_FRAG.releaseTime);
    const [entry] = entriesOf(released, 'release');
    expect(entry).toMatchObject({ tile: target, point: middleOf(entry!.landing!) });
    expect(released.underWay).toMatchObject([{ over: entry!.landing, point: middleOf(entry!.landing!) }]);
    return entry!.landing!;
  };
  const seeds = Array.from({ length: 200 }, (_, place) => `throw-${place}`);
  const isTarget = (tile: TilePosition): boolean => tile.x === target.x && tile.y === target.y;

  it('thrown 10 Tiles with a Throwing accuracy of 5, it comes down on the Tile it is thrown at or on one beside it', () => {
    const landings = seeds.map((seed) => landingWith(seed));
    for (const tile of landings) {
      expect(Math.max(Math.abs(tile.x - target.x), Math.abs(tile.y - target.y))).toBeLessThanOrEqual(1);
    }
    // Every point of the disc with a radius of 1 is as likely as any other, so a share of 1 / π of them lies on the
    // Tile.
    const share = landings.filter(isTarget).length / landings.length;
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.45);
  });

  it('its reach is times the Level factor of the Throwing accuracy, half at a level of 10', () => {
    const skilled = { ...thrower, setup: { ...thrower.setup, attributes: { throwingAccuracy: 1000 } } };
    expect(seeds.every((seed) => isTarget(landingWith(seed, skilled)))).toBe(true);
  });

  it('where the Tile over which the point lies holds a Tile object, is none of the Combat map, or is out of sight, it comes down on the Tile it is thrown at', () => {
    const tile = at(5, 3);
    const landing = (map: CombatMap, turn: number, thrownAt = tile): TilePosition =>
      landingOf(groundOf(map, [], GROUND_RULES, [], PIECES), SIGHT_RANGE, thrownAt, 1, turn, 1);
    // A quarter of a turn points south, and none points east.
    expect(landing(field(), 0)).toEqual(at(6, 3));
    expect(landing(field(), 0.25)).toEqual(at(5, 4));
    expect(landing(withObject(field(), at(6, 3)), 0)).toEqual(tile);
    expect(landing(withPiece(field(), tile, 'east', 'wall'), 0)).toEqual(tile);
    expect(landing(withPiece(field(), tile, 'east', 'half_wall'), 0)).toEqual(at(6, 3));
    expect(landing(field(), 0, at(11, 3))).toEqual(at(11, 3));
  });

  it('it is thrown as many times as far as its range as the Throw range of a Combatant is that of a Strength of 5', () => {
    // A Strength of 8 throws 18 Tiles far, and one of 5 throws 15.
    const strong = { ...thrower, setup: { ...thrower.setup, attributes: { strength: 800 } } };
    const state = begunByHand(scene(field(20, 10), [strong], [{ tile: at(19, 9) }]));
    expect(refusal(state, A1, TEST_FRAG, at(13, 4))).toBeNull();
    expect(refusal(state, A1, TEST_FRAG, at(14, 4))).not.toBeNull();
    const other = begunByHand(scene(field(20, 10), [thrower], [{ tile: at(19, 9) }]));
    expect(refusal(other, A1, TEST_FRAG, at(11, 4))).toBeNull();
    expect(refusal(other, A1, TEST_FRAG, at(12, 4))).not.toBeNull();
  });
});

describe('TCOMBAT: Blast, Breaking', () => {
  // The worked example: an Explosive with a breach_radius of 1.15 bursts in the middle of the Tile in column 6 of
  // row 5. An Edge piece stands on each of the four Edges of that Tile: a Half-wall on three of them, over one of
  // which the Explosive is thrown, and a Door on the east one, through which a Path leads onto the Tile. From its
  // north-west corner a Wall runs west and a Wall runs north, and from its north-east corner a Wall with window runs
  // east. One more Wall stands a Tile farther west.
  const tile = at(6, 5);
  let map = field();
  for (const side of ['north', 'south', 'west'] as const) {
    map = withPiece(map, tile, side, 'half_wall');
  }
  map = withPiece(map, tile, 'east', 'door');
  map = withPiece(map, at(5, 5), 'north', 'wall');
  map = withPiece(map, at(6, 4), 'west', 'wall');
  map = withPiece(map, at(7, 5), 'north', 'wall_with_window');
  map = withPiece(map, at(4, 5), 'north', 'wall');
  const state = begunByHand(scene(map, [carrier(at(2, 5), TEST_FRAG)], [AWAY]));
  const burst = after(ordered(state, A1, useExplosive(TEST_FRAG, tile)), burstsAt(TEST_FRAG, 4));
  /** The Pieces that fall, in the order of the Tactical log: those on west Edges, then those on north Edges. */
  const fallen: readonly (readonly [EdgePosition, string])[] = [
    [edgeOf(at(6, 4), 'west'), 'wall'],
    [edgeOf(tile, 'west'), 'half_wall'],
    [edgeOf(tile, 'east'), 'door'],
    [edgeOf(at(5, 5), 'north'), 'wall'],
    [edgeOf(tile, 'north'), 'half_wall'],
    [edgeOf(at(7, 5), 'north'), 'wall_with_window'],
    [edgeOf(tile, 'south'), 'half_wall'],
  ];

  it('the worked example: it breaks every Voxel column of the four Edge pieces of its Tile, and more than half of those of each that runs out from a corner, which falls', () => {
    expect(TEST_FRAG.breachRadius).toBe(115);
    const ground = groundOf(map, [], GROUND_RULES, [], PIECES);
    // Every Fixture kind of Edge piece has a Voxel column at each place of its two rows.
    for (const [, kind] of fallen) {
      expect(PIECES.form(kind).columns).toEqual(WHOLE_EDGE);
    }
    // The first step alone, without the falling: the Voxel columns whose middles lie at most 1.15 Tiles away.
    const within = (edge: EdgePosition): number[] => columnsWithin(edge, middleOf(tile), 1.15);
    for (const side of ['north', 'east', 'south', 'west'] as const) {
      expect(within(edgeOf(tile, side))).toEqual(WHOLE_EDGE);
    }
    // The farthest Voxel column of an Edge piece of the Tile, the outer one a Voxel past a corner, is at most 0.76
    // Tiles away.
    const half = TILE_VOXELS / 2;
    expect(Math.hypot(half + 0.5, half + 0.5) / TILE_VOXELS).toBeLessThanOrEqual(0.76);
    // Of each Edge piece that runs out from a corner, more than half of the Voxel columns lie that near.
    for (const edge of [edgeOf(at(5, 5), 'north'), edgeOf(at(6, 4), 'west'), edgeOf(at(7, 5), 'north')]) {
      expect(within(edge).length).toBeGreaterThan(WHOLE_EDGE.length / 2);
      expect(within(edge).length).toBeLessThan(WHOLE_EDGE.length);
    }
    expect(within(edgeOf(at(4, 5), 'north'))).toEqual([]);

    const breaking = breakingOf(ground, [], middleOf(tile), TEST_FRAG.breachRadius);
    expect(breaking.pieces).toEqual(
      fallen.map(([edge, piece]) => ({ edge, tile: null, piece, columns: WHOLE_EDGE, fell: true })),
    );
    expect(breaking.broken).toEqual(fallen.map(([edge]) => ({ edge, columns: WHOLE_EDGE })));
  });

  it('a Piece of which no Voxel column stands is on the Combat map no more, and the Tactical log holds each Piece with whether it fell', () => {
    expect(entriesOf(burst, 'blast')).toEqual([
      {
        time: burstsAt(TEST_FRAG, 4),
        kind: 'blast',
        explosive: TEST_FRAG.id,
        by: A1,
        point: middleOf(tile),
        tile,
        pieces: fallen.map(([edge, piece]) => ({ edge, tile: null, piece, columns: WHOLE_EDGE, fell: true })),
        harmed: [],
        tilesSetBurning: 0,
      },
    ]);
    expect(burst.broken).toEqual(fallen.map(([edge]) => ({ edge, columns: WHOLE_EDGE })));
    const stands = standingOf(burst);
    for (const [edge] of fallen) {
      expect(edgePieceOn(layout(state.map), edge)).not.toBeNull();
      expect(edgePieceOn(stands, edge)).toBeNull();
    }
    // The Wall a Tile farther west stands whole.
    expect(edgePieceOn(stands, edgeOf(at(4, 5), 'north'))?.kind.id).toBe('wall');
    // The state holds the Combat map as it was at the start.
    expect(burst.map).toEqual(state.map);
  });

  it('what a Blast would break is what it breaks: getTacticalBlast names each Piece, its Voxel columns, and whether it would fall', () => {
    expect(foreseen(state, A1, TEST_FRAG, tile).pieces).toEqual(
      fallen.map(([edge, piece]) => ({ edge, tile: null, piece, columns: WHOLE_EDGE, falls: true })),
    );
  });

  it('a Step crosses the Edge of an Edge piece that fell', () => {
    const pathOf = (from: TacticalCombatState) => {
      const path = tacticalPath(CONTENT, from, A1, tile, 'standard');
      if (path === null || isRejection(path)) {
        throw new Error('No Path leads onto the Tile.');
      }
      return path;
    };
    // Before the Blast the Half-walls close the Tile on three sides, so the Path leads round them to its Door.
    expect(pathOf(state).tiles.length).toBeGreaterThan(4);
    expect(pathOf(state).tiles.at(-2)).toEqual(at(7, 5));
    // After it the Path leads straight east, over the Edge on which the Half-wall stood.
    expect(pathOf(burst)).toMatchObject({
      tiles: [at(3, 5), at(4, 5), at(5, 5), tile],
      time: 4 * STEPS.standard.straight,
    });
  });

  describe('a Piece that keeps Voxel columns', () => {
    // A Wall on the west Edge of the Tile in column 5 of row 2, and Sandbags on the Tile east of it.
    const edge = edgeOf(at(5, 2), 'west');
    const wallMap = withObject(withPiece(field(), at(5, 2), 'west', 'wall'), at(6, 2));
    const ground = groundOf(wallMap, [], GROUND_RULES, [], PIECES);
    /** A point on the ground on the Edge of the Wall, `along` Voxels south of its north end. */
    const onEdge = (along: number): VoxelPoint => ({
      x: edge.x * TILE_VOXELS,
      y: edge.y * TILE_VOXELS + along,
      z: 0,
    });
    // A radius of 0.06 Tiles, i.e. 0.9 Voxels, reaches from such a point the Voxel columns whose middles lie within
    // 0.74 Voxels of it along the Wall: from the middle of a Voxel, the one of either row beside it.
    const SMALL = 6;
    // A radius of 0.2 Tiles, i.e. 3 Voxels, reaches those within 2.95 Voxels of it along the Wall: 5 of either row.
    const MIDDLING = 20;
    /** The Voxel columns of both rows of the Wall, from one place along it to another. */
    const acrossFrom = (first: number, last: number): number[] => {
      const columns: number[] = [];
      for (let along = first; along <= last; along += 1) {
        columns.push(...acrossAt(along));
      }
      return columns.sort((a, b) => a - b);
    };
    const standsAfter = (broken: readonly BrokenPiece[]): Layout =>
      standingLayout(layout(wallMap), [], broken, PIECES);

    it('breaks only the Voxel columns within the breach_radius, and stands while at most half of them are broken', () => {
      expect(columnsWithin(edge, onEdge(3.5), SMALL / 100)).toEqual(acrossFrom(3, 3));
      expect(columnsWithin(edge, onEdge(10.5), MIDDLING / 100)).toEqual(acrossFrom(8, 12));
      const first = breakingOf(ground, [], onEdge(3.5), SMALL);
      expect(first.pieces).toEqual([
        { edge, tile: null, piece: 'wall', columns: acrossFrom(3, 3), fell: false },
      ]);
      expect(first.broken).toEqual([{ edge, columns: acrossFrom(3, 3) }]);
      // Earlier Blasts count: with ten more it has 12 of 34 broken, and stands.
      const second = breakingOf(
        groundOf(wallMap, [], GROUND_RULES, first.broken, PIECES),
        first.broken,
        onEdge(10.5),
        MIDDLING,
      );
      expect(second.pieces).toEqual([
        { edge, tile: null, piece: 'wall', columns: acrossFrom(8, 12), fell: false },
      ]);
      const twelve = [...acrossFrom(3, 3), ...acrossFrom(8, 12)].sort((a, b) => a - b);
      expect(second.broken).toEqual([{ edge, columns: twelve }]);
      expect(2 * twelve.length).toBeLessThanOrEqual(WHOLE_EDGE.length);
      expect(edgePieceOn(standsAfter(second.broken), edge)?.kind.id).toBe('wall');
      // A Blast that reaches only broken Voxel columns breaks nothing.
      const again = breakingOf(
        groundOf(wallMap, [], GROUND_RULES, second.broken, PIECES),
        second.broken,
        onEdge(10.5),
        MIDDLING,
      );
      expect(again).toEqual({ broken: second.broken, pieces: [], changes: [] });
      // With eight more it has more than half broken, and falls: its other Voxel columns break too.
      expect(columnsWithin(edge, onEdge(5.5), MIDDLING / 100)).toEqual(acrossFrom(3, 7));
      expect(2 * (twelve.length + acrossFrom(4, 7).length)).toBeGreaterThan(WHOLE_EDGE.length);
      const third = breakingOf(
        groundOf(wallMap, [], GROUND_RULES, second.broken, PIECES),
        second.broken,
        onEdge(5.5),
        MIDDLING,
      );
      expect(third.pieces).toEqual([
        {
          edge,
          tile: null,
          piece: 'wall',
          columns: WHOLE_EDGE.filter((column) => !twelve.includes(column)),
          fell: true,
        },
      ]);
      expect(third.broken).toEqual([{ edge, columns: WHOLE_EDGE }]);
      expect(edgePieceOn(standsAfter(third.broken), edge)).toBeNull();
    });

    it('a gap in a Wall lets a line through, and nothing else', () => {
      const gap: readonly BrokenPiece[] = [{ edge, columns: acrossFrom(3, 3) }];
      const holed = groundOf(wallMap, [], GROUND_RULES, gap, PIECES);
      const weapon: VoxelPoint = { x: edge.x * TILE_VOXELS - 10, y: 0, z: SANDBAGS_TOP + 2 };
      /** What stops a level line toward the east, `along` Voxels south of the north end of the Wall. */
      const stopOf = (along: number): string =>
        traceShot(holed.fire, { ...weapon, y: edge.y * TILE_VOXELS + along }, { dx: 1, dy: 0, dz: 0 }, [])
          .stop.kind;
      expect(stopOf(2.5)).toBe('edge');
      expect(stopOf(4.5)).toBe('edge');
      // Through the gap the line goes on, and is stopped by nothing before the rim: it passes over the Sandbags.
      expect(stopOf(3.5)).toBe('rim');
      expect(
        traceShot(ground.fire, { ...weapon, y: edge.y * TILE_VOXELS + 3.5 }, { dx: 1, dy: 0, dz: 0 }, []).stop
          .kind,
      ).toBe('edge');
      // A Wall of which one of its two rows is broken there lets no line through.
      const thinned = groundOf(wallMap, [], GROUND_RULES, [{ edge, columns: [acrossAt(3)[0]] }], PIECES);
      expect(
        traceShot(thinned.fire, { ...weapon, y: edge.y * TILE_VOXELS + 3.5 }, { dx: 1, dy: 0, dz: 0 }, [])
          .stop.kind,
      ).toBe('edge');
      // The Wall keeps the Movement and the Sight of its kind.
      expect(edgePieceOn(standsAfter(gap), edge)).toEqual(edgePieceOn(layout(wallMap), edge));
      expect(wouldHaveInSight(wallMap, at(4, 2), at(5, 2), { broken: gap })).toBe(false);
    });

    it('a Tile object has a Voxel column over each Voxel of the ground it stands on, and stops a line only where they stand', () => {
      const sandbags = at(6, 2);
      const all = PIECES.form('sandbags').columns;
      expect(all).toHaveLength(TILE_VOXELS * TILE_VOXELS);
      // A Blast on the middle of the west Edge of the Tile of the Sandbags, with a radius of 0.09 Tiles, i.e. 1.35
      // Voxels, reaches the middles of the three Voxel columns of its west row nearest to that point, at 0.5 and at
      // 1.12 Voxels, and none of the next row, the nearest of which is 1.5 Voxels away.
      const half = TILE_VOXELS / 2;
      const point: VoxelPoint = { x: sandbags.x * TILE_VOXELS, y: sandbags.y * TILE_VOXELS + half, z: 0 };
      const broke = breakingOf(ground, [], point, 9);
      // The Voxel columns of a Tile object are numbered row by row from the north, each row from the west.
      const columns = [-1, 0, 1].map((row) => (Math.floor(half) + row) * TILE_VOXELS);
      expect(broke.pieces).toEqual([{ edge: null, tile: sandbags, piece: 'sandbags', columns, fell: false }]);
      expect(tileObjectAt(standsAfter(broke.broken), sandbags)?.kind.id).toBe('sandbags');
      // A line low over the ground from the west is stopped a Voxel farther east where the Voxel column is broken.
      const holed = groundOf(wallMap, [], GROUND_RULES, broke.broken, PIECES);
      const low = (fire: typeof holed.fire, along: number): number =>
        traceShot(
          fire,
          { x: sandbags.x * TILE_VOXELS - 2, y: sandbags.y * TILE_VOXELS + along, z: 1 },
          { dx: 1, dy: 0, dz: 0 },
          [],
        ).at.x;
      expect(low(ground.fire, half)).toBe(sandbags.x * TILE_VOXELS);
      expect(low(holed.fire, half)).toBe(sandbags.x * TILE_VOXELS + 1);
      expect(low(holed.fire, 0.5)).toBe(sandbags.x * TILE_VOXELS);
      // More than half of them broken: it falls, and its Tile holds no Tile object.
      const whole = breakingOf(ground, [], middleOf(sandbags), 40);
      expect(whole.pieces).toMatchObject([{ tile: sandbags, fell: true }]);
      expect(whole.pieces[0]!.columns).toEqual(all);
      expect(tileObjectAt(standsAfter(whole.broken), sandbags)).toBeNull();
    });
  });
});

describe('TCOMBAT: Blast, Harm', () => {
  // The worked example: an Explosive with a damage of 40 and a blast_radius of 3.5 bursts in the middle of the Tile
  // in column 5 of row 2.
  const blast = at(5, 2);
  const thrower = carrier(at(1, 2), TEST_FRAG);
  const burstTime = burstsAt(TEST_FRAG, 4);
  /** The scene after the Blast, with what `getTacticalBlast` said of it before. */
  const played = (map: CombatMap, enemies: readonly Placed[], agents: readonly Placed[] = []) => {
    const state = begunByHand(scene(map, [thrower, ...agents], enemies));
    return {
      before: foreseen(state, A1, TEST_FRAG, blast),
      burst: after(ordered(state, A1, useExplosive(TEST_FRAG, blast)), burstTime),
    };
  };
  const harmedOf = (state: TacticalCombatState) => entriesOf(state, 'blast').flatMap((entry) => entry.harmed);

  it('the worked example: a Combatant that stands 2 Tiles to the east in the open takes 17', () => {
    expect(TEST_FRAG).toMatchObject({ damage: 40, blastRadius: 350 });
    expect(Math.floor(40 * (1 - 2 / 3.5))).toBe(17);
    const { before, burst } = played(field(), [{ tile: at(7, 2) }, AWAY]);
    expect(before.harmed).toEqual([{ combatant: E1, damage: 17, stun: 0 }]);
    // Tactical log, Blasts: each Combatant it harmed, with what a Fire has for a Combatant that its shot hit.
    expect(harmedOf(burst)).toEqual([
      {
        combatant: E1,
        damage: 17,
        stun: 0,
        armorRemoved: 0,
        healthRemovedHundredths: 1700,
        left: 'ableToFight',
        fell: false,
      },
    ]);
    expect(combatant(burst, E1).healthHundredths).toBe(
      combatant(begun(scene(field(), [thrower], [AWAY])), E1).healthHundredths - 1700,
    );
  });

  it('the worked example: behind a Half-wall on the west Edge of its Tile it takes Round down(17.14… × Voxels reached / Voxels of its body)', () => {
    const map = withPiece(field(), at(7, 2), 'west', 'half_wall');
    const ground = groundOf(map, [], GROUND_RULES, [], PIECES);
    const { before, burst } = played(map, [{ tile: at(7, 2) }, AWAY]);
    // In plain clothes, with its long weapon lowered.
    const figure = figureIndex({ build: 'uniform', hold: 'longWeapon', carry: 'lowered' });
    const body = bodyOf(
      at(7, 2),
      { kneeling: false, lean: null, figure },
      combatant(burst, E1).facing,
      false,
    );
    // The Half-wall fills a box: 2 Voxels thick astride its Edge, from a Voxel before the Edge to a Voxel past it,
    // and from the ground to its top. A Voxel of the body is reached when the straight line from the Blast point to
    // its middle passes outside that box.
    const boxFrom: Triple = [7 * TILE_VOXELS - 1, 2 * TILE_VOXELS - 1, 0];
    const boxTo: Triple = [7 * TILE_VOXELS + 1, 3 * TILE_VOXELS + 1, HALF_WALL_TOP];
    const point = middleOf(blast);
    const start: Triple = [point.x, point.y, point.z];
    const middles = bodyVoxels(body);
    const all = middles.length / 3;
    let reached = 0;
    for (let voxel = 0; voxel < all; voxel += 1) {
      const middle: Triple = [middles[3 * voxel]!, middles[3 * voxel + 1]!, middles[3 * voxel + 2]!];
      if (entersBox(start, middle, boxFrom, boxTo) === null) {
        reached += 1;
      }
    }
    expect(voxelsOf(body)).toBe(all);
    // The Blast point lies low, so the Half-wall hides the lower part of the body and not its upper part.
    expect(reached).toBeGreaterThan(0);
    expect(reached).toBeLessThan(all);
    const thrownFrom = weaponPoint(thrower.tile, { kneeling: false, lean: null }, 'east', false);
    expect(voxelsReached(ground.fire, point, thrownFrom, body)).toBe(reached);
    const damage = Math.floor((40 * (1 - 2 / 3.5) * reached) / all);
    expect(damage).toBeGreaterThan(0);
    expect(damage).toBeLessThan(17);
    expect(before.harmed).toEqual([{ combatant: E1, damage, stun: 0 }]);
    expect(harmedOf(burst)).toMatchObject([{ combatant: E1, damage, healthRemovedHundredths: 100 * damage }]);
    // The Half-wall is farther than the breach_radius, and stands.
    expect(burst.broken).toEqual([]);
  });

  it('harms the Combatants of either side, the more the nearer, and none at the blast_radius or farther', () => {
    // An Enemy 1 Tile east and one 2 Tiles east, the second Agent 3 Tiles south, and the thrower 4 Tiles west.
    const { before, burst } = played(field(), [{ tile: at(6, 2) }, { tile: at(7, 2) }], [{ tile: at(5, 5) }]);
    const expected = [
      { combatant: A2, damage: Math.floor(40 * (1 - 3 / 3.5)), stun: 0 },
      { combatant: E1, damage: Math.floor(40 * (1 - 1 / 3.5)), stun: 0 },
      // No body stops the line of a Blast: the Enemy behind the other takes what it takes in the open.
      { combatant: E2, damage: 17, stun: 0 },
    ];
    expect(expected.map((harm) => harm.damage)).toEqual([5, 28, 17]);
    expect(before.harmed).toEqual(expected);
    expect(harmedOf(burst)).toMatchObject(expected);
    expect(combatant(burst, A1).healthHundredths).toBe(combatant(burst, A1).mostHealthHundredths);
  });

  it('a Blast point inside a body reaches all of it, and armor absorbs what it can', () => {
    // The Explosive is thrown at the Tile of an Enemy with an effective armor of 5.
    const { before, burst } = played(field(), [{ tile: blast, setup: { effectiveArmor: 5 } }, AWAY]);
    expect(before.harmed).toEqual([{ combatant: E1, damage: TEST_FRAG.damage, stun: 0 }]);
    // 40 against a current armor of 5 and a current health of 30: the armor absorbs 5, and the health takes its 30.
    expect(harmedOf(burst)).toEqual([
      {
        combatant: E1,
        damage: 40,
        stun: 0,
        armorRemoved: 5,
        healthRemovedHundredths: 3000,
        left: combatant(burst, E1).condition,
        fell: true,
      },
    ]);
    expect(combatant(burst, E1)).toMatchObject({
      currentArmor: 0,
      healthHundredths: 0,
      action: null,
      order: null,
    });
    expect(combatant(burst, E1).condition).not.toBe('ableToFight');
  });

  it('a Combatant that is not Able to fight is not harmed', () => {
    const { burst } = played(
      field(),
      [{ tile: blast }, AWAY],
      [{ tile: at(1, 3), setup: { explosives: { [TEST_FRAG.id]: 1 } } }],
    );
    expect(combatant(burst, E1).condition).not.toBe('ableToFight');
    // The second Agent throws its own at the same Tile.
    const again = after(
      ordered(withValues(burst, A2, { facing: 'east' }), A2, useExplosive(TEST_FRAG, blast)),
      TEST_FRAG.releaseTime + 200,
    );
    expect(entriesOf(again, 'blast')).toHaveLength(2);
    expect(entriesOf(again, 'blast')[1]!.harmed).toEqual([]);
  });

  it('takes effect after the Fires of its Tick: a Combatant that it fells in that Tick has made its Fire', () => {
    // The Enemy on the Tile of the Blast is told to shoot so late that its first Fire falls into the Tick of the Blast.
    const state = begunByHand(scene(field(), [thrower], [{ tile: blast, values: { facing: 'west' } }, AWAY]));
    const firstFire = TEST_RIFLE.raise + aimTime(RULES, TEST_RIFLE, 'snapShot') + TICK;
    expect(firstFire).toBeLessThan(burstTime);
    const thrown = after(ordered(state, A1, useExplosive(TEST_FRAG, blast)), burstTime - firstFire);
    const burst = after(ordered(thrown, E1, shootAt(A1)), firstFire, fixedShots(false));
    expect(burst.log.filter((entry) => entry.time === burstTime).map((entry) => entry.kind)).toEqual([
      'fire',
      'blast',
    ]);
    expect(firesOf(burst)).toMatchObject([{ time: burstTime, shooter: E1, target: A1 }]);
    expect(harmedOf(burst)).toMatchObject([{ combatant: E1, damage: TEST_FRAG.damage, fell: true }]);
    expect(combatant(burst, E1).condition).not.toBe('ableToFight');
  });

  describe('several Explosives that burst in one Tick', () => {
    // An Enemy stands 2 Tiles east of the first Blast, behind a Half-wall on the west Edge of its Tile. The second
    // Explosive bursts on the Tile south-west of the Enemy: the Half-wall runs out from a corner of that Tile, so
    // this Blast makes it fall.
    const map = withPiece(field(), at(7, 2), 'west', 'half_wall');
    const second = at(6, 3);
    const two = (enemy: Placed) => {
      const state = begunByHand(scene(map, [thrower, { ...carrier(at(2, 3), TEST_FRAG) }], [enemy, AWAY]));
      return after(
        ordered(ordered(state, A1, useExplosive(TEST_FRAG, blast)), A2, useExplosive(TEST_FRAG, second)),
        burstTime,
      );
    };

    it('each step is made for all of them before the next: the first harms by the Pieces as the second left them', () => {
      const burst = two({ tile: at(7, 2), setup: { attributes: { toughness: 900 } } });
      const blasts = entriesOf(burst, 'blast');
      expect(blasts.map((entry) => [entry.by, entry.time, entry.tile])).toEqual([
        [A1, burstTime, blast],
        [A2, burstTime, second],
      ]);
      expect(blasts[1]!.pieces).toEqual([
        { edge: edgeOf(at(7, 2), 'west'), tile: null, piece: 'half_wall', columns: WHOLE_EDGE, fell: true },
      ]);
      // Without the Half-wall the first Blast harms the Enemy as in the open: 17, and not 5.
      expect(blasts[0]!.pieces).toEqual([]);
      expect(blasts[0]!.harmed.find((harm) => harm.combatant === E1)?.damage).toBe(17);
      // The second bursts √2 Tiles from the Enemy.
      expect(blasts[1]!.harmed.find((harm) => harm.combatant === E1)?.damage).toBe(
        Math.floor(40 * (1 - Math.SQRT2 / 3.5)),
      );
    });

    it('a Combatant that an earlier one of them left not Able to fight is harmed by no later one', () => {
      const burst = two({ tile: at(7, 2), setup: { currentHealth: 10 } });
      const blasts = entriesOf(burst, 'blast');
      expect(blasts[0]!.harmed.find((harm) => harm.combatant === E1)).toMatchObject({
        damage: 17,
        healthRemovedHundredths: 1000,
        fell: true,
      });
      expect(blasts[1]!.harmed.find((harm) => harm.combatant === E1)).toBeUndefined();
    });
  });
});

describe('TCOMBAT: Release, launched', () => {
  const from = at(1, 2);
  const target = at(8, 2);
  const weapon = weaponPoint(from, { kneeling: false, lean: null }, 'east', false);
  /** A line of Walls from north to south on the east side of column 4, with a Doorway in its last row. */
  const walls = (): CombatMap => {
    let map = field();
    for (let y = 0; y < map.height; y += 1) {
      map = withPiece(map, at(4, y), 'east', y === map.height - 1 ? 'doorway' : 'wall');
    }
    return map;
  };
  const launcherOn = (map: CombatMap, enemies: readonly Placed[]) =>
    begunByHand(scene(map, [carrier(from, TEST_ROCKET)], enemies));

  it('bursts on the ground at the middle of the Tile where nothing stops its line, after flight_time for each Tile', () => {
    const state = launcherOn(field(), [AWAY]);
    expect(foreseen(state, A1, TEST_ROCKET, target)).toMatchObject({
      blastPoint: middleOf(target),
      time: Math.floor(TEST_ROCKET.flightTime! * 7) + TEST_ROCKET.fuse,
    });
  });

  it('bursts where a Voxel column stops its line, breaks the Wall, and harms the Combatant behind it', () => {
    const map = walls();
    // An Enemy stands behind the Wall, a Tile and a half from where the Explosive meets it.
    const state = launcherOn(map, [{ tile: at(6, 2) }, AWAY]);
    // The line from the middle of the Weapon voxel to the middle of the Tile on the ground meets the west side of
    // the Wall, which stands a Voxel west of its Edge.
    const wallX = 5 * TILE_VOXELS - 1;
    const share = (wallX - weapon.x) / (middleOf(target).x - weapon.x);
    const point = { x: wallX, y: weapon.y, z: weapon.z * (1 - share) };
    const flown = (wallX - weapon.x) / TILE_VOXELS;
    const before = foreseen(state, A1, TEST_ROCKET, target);
    expect(before.blastPoint.x).toBeCloseTo(point.x, 9);
    expect(before.blastPoint.y).toBeCloseTo(point.y, 9);
    expect(before.blastPoint.z).toBeCloseTo(point.z, 9);
    expect(before.time).toBe(Math.floor(TEST_ROCKET.flightTime! * flown) + TEST_ROCKET.fuse);

    // A breach_radius of 1.9 Tiles from that point: the Walls of which it breaks more than half of the Voxel columns
    // fall, e.g. the one it met, and the others stand with the gap it broke.
    expect(TEST_ROCKET.breachRadius).toBe(190);
    const pieces = [0, 1, 2, 3, 4, 5, 6].flatMap((row) => {
      const edge = edgeOf(at(5, row), 'west');
      const within = columnsWithin(edge, point, 1.9);
      const falls = 2 * within.length > WHOLE_EDGE.length;
      return within.length === 0
        ? []
        : [{ edge, tile: null, piece: 'wall', columns: falls ? WHOLE_EDGE : within, falls }];
    });
    const standing = pieces.filter((piece) => !piece.falls);
    expect(pieces.filter((piece) => piece.falls).map((piece) => piece.edge)).toContainEqual(
      edgeOf(at(5, 2), 'west'),
    );
    expect(standing.length).toBeGreaterThan(0);
    expect(before.pieces).toEqual(pieces);
    // The Blast takes the shield away before it harms: it reaches the whole body behind the Wall that fell, and
    // that of the Combatant that launched it, which stands just within the blast_radius.
    const harmOn = (tile: TilePosition): number =>
      Math.floor(
        TEST_ROCKET.damage *
          (1 - Math.abs(middleOf(tile).x - point.x) / TILE_VOXELS / (TEST_ROCKET.blastRadius / 100)),
      );
    expect(harmOn(at(6, 2))).toBeGreaterThan(harmOn(from));
    expect(before.harmed).toEqual(
      [
        { combatant: A1, damage: harmOn(from), stun: 0 },
        { combatant: E1, damage: harmOn(at(6, 2)), stun: 0 },
      ].filter((harm) => harm.damage > 0),
    );

    const burst = after(
      ordered(state, A1, useExplosive(TEST_ROCKET, target)),
      TEST_ROCKET.releaseTime + before.time,
    );
    const [entry] = entriesOf(burst, 'blast');
    expect(entry).toMatchObject({ time: TEST_ROCKET.releaseTime + before.time, by: A1, tile: at(4, 2) });
    expect(entry!.point).toEqual(before.blastPoint);
    expect(entry!.pieces).toEqual(before.pieces.map(({ falls, ...piece }) => ({ ...piece, fell: falls })));
    expect(entry!.harmed.map(({ combatant: id, damage, stun }) => ({ combatant: id, damage, stun }))).toEqual(
      before.harmed,
    );
    // The Walls that stand have a gap, and keep their Movement and their Sight.
    for (const { edge, columns } of standing) {
      const beside = at(edge.x, edge.y);
      expect(brokenOn(burst, beside, 'west')).toEqual(columns);
      expect(edgePieceOn(standingOf(burst), edge)?.kind.id).toBe('wall');
      expect(wouldHaveInSight(burst.map, at(beside.x - 1, beside.y), beside, burst)).toBe(false);
    }
    expect(edgePieceOn(standingOf(burst), edgeOf(at(5, 2), 'west'))).toBeNull();
    expect(wouldHaveInSight(burst.map, from, at(6, 2), burst)).toBe(true);
  });

  it('bursts on the body of another Combatant that stops its line, and reaches all of that body', () => {
    // An Enemy stands in the open in the way, 3 Tiles east of the Combatant.
    const state = launcherOn(field(), [{ tile: at(4, 2) }, AWAY]);
    const before = foreseen(state, A1, TEST_ROCKET, target);
    // The line from the middle of the Weapon voxel to the middle of the Tile on the ground meets the first Voxel of
    // that body that it passes through.
    const body = bodyOf(at(4, 2), { kneeling: false, lean: null }, combatant(state, E1).facing, false);
    const start: Triple = [weapon.x, weapon.y, weapon.z];
    const end: Triple = [middleOf(target).x, middleOf(target).y, 0];
    const middles = bodyVoxels(body);
    let share = Infinity;
    for (let voxel = 0; voxel < middles.length / 3; voxel += 1) {
      const [x, y, z] = [middles[3 * voxel]!, middles[3 * voxel + 1]!, middles[3 * voxel + 2]!];
      const enters = entersBox(start, end, [x - 0.5, y - 0.5, z - 0.5], [x + 0.5, y + 0.5, z + 0.5]);
      share = Math.min(share, enters ?? Infinity);
    }
    expect(share).toBeLessThan(1);
    const metX = weapon.x + share * (end[0] - weapon.x);
    expect(Math.abs(metX - middleOf(at(4, 2)).x)).toBeLessThan(TILE_VOXELS / 2 + 1);
    expect(before.blastPoint.x).toBeCloseTo(metX, 9);
    expect(before.blastPoint.z).toBeCloseTo(weapon.z * (1 - share), 9);
    expect(before.time).toBe(Math.floor((TEST_ROCKET.flightTime! * (metX - weapon.x)) / TILE_VOXELS));
    // The distance of each from the Blast point is that of the middle of its Tile.
    const harmOn = (tile: TilePosition): number =>
      Math.floor(
        TEST_ROCKET.damage *
          (1 - Math.abs(middleOf(tile).x - metX) / TILE_VOXELS / (TEST_ROCKET.blastRadius / 100)),
      );
    expect(before.harmed).toEqual([
      { combatant: A1, damage: harmOn(from), stun: 0 },
      { combatant: E1, damage: harmOn(at(4, 2)), stun: 0 },
    ]);
    const burst = after(
      ordered(state, A1, useExplosive(TEST_ROCKET, target)),
      TEST_ROCKET.releaseTime + before.time,
    );
    expect(entriesOf(burst, 'blast')[0]!.harmed.map((harm) => [harm.combatant, harm.damage])).toEqual(
      before.harmed.map((harm) => [harm.combatant, harm.damage]),
    );
  });

  it('its Blast point is settled by the state that the Tick of its Release found', () => {
    // The Enemy in the way walks off while the Explosive is released: the last Tick of the Release finds it gone.
    const state = launcherOn(field(), [{ tile: at(4, 2) }, AWAY]);
    const leaving = ordered(ordered(state, A1, useExplosive(TEST_ROCKET, target)), E1, goTo(at(4, 6)));
    const released = after(leaving, TEST_ROCKET.releaseTime);
    expect(combatant(released, E1).tile).not.toEqual(at(4, 2));
    expect(released.underWay[0]!.point).toEqual(middleOf(target));
  });
});

describe('TCOMBAT: Burning Tiles', () => {
  const blast = at(5, 5);
  const thrower = carrier(at(1, 5), TEST_INCENDIARY);
  const burstTime = burstsAt(TEST_INCENDIARY, 4);
  const until = burstTime + TEST_INCENDIARY.burnTime!;
  /** The Tiles whose centres lie at most the burn_radius from the centre of the Tile of the Blast, row by row. */
  const inRadius = (): TilePosition[] => {
    const tiles: TilePosition[] = [];
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 12; x += 1) {
        if (Math.hypot(x - blast.x, y - blast.y) * 100 <= TEST_INCENDIARY.burnRadius!) {
          tiles.push(at(x, y));
        }
      }
    }
    return tiles;
  };
  const without = (tiles: readonly TilePosition[], ...gone: readonly TilePosition[]): TilePosition[] =>
    tiles.filter((tile) => !gone.some((other) => other.x === tile.x && other.y === tile.y));
  const burningOf = (state: TacticalCombatState): TilePosition[] =>
    state.burning.map((entry) => entry.tile).sort((a, b) => a.y - b.y || a.x - b.x);
  const throwAt = (state: TacticalCombatState): TacticalCombatState =>
    after(ordered(state, A1, useExplosive(TEST_INCENDIARY, blast)), burstTime);

  it('in the open, every Tile whose centre lies at most the burn_radius from the Blast point burns, from that Tick until burn_time later', () => {
    expect(TEST_INCENDIARY).toMatchObject({ burnRadius: 240, burnTime: 700, fuse: 0 });
    expect(inRadius()).toHaveLength(21);
    const state = begunByHand(scene(field(), [thrower], [AWAY]));
    expect(foreseen(state, A1, TEST_INCENDIARY, blast).burning).toEqual(inRadius());
    const burst = throwAt(state);
    expect(burningOf(burst)).toEqual(inRadius());
    expect(burst.burning.every((entry) => entry.since === burstTime && entry.until === until)).toBe(true);
    expect(entriesOf(burst, 'blast')).toMatchObject([{ time: burstTime, tilesSetBurning: 21, harmed: [] }]);
    // It burns until just before that time.
    expect(burningOf(after(burst, TEST_INCENDIARY.burnTime! - TICK))).toEqual(inRadius());
    expect(after(burst, TEST_INCENDIARY.burnTime!).burning).toEqual([]);
  });

  it('the flames stop where a wall would: they cross only an Edge without an Edge piece or with one whose Sight is Open, and enter no Tile with a Tile object', () => {
    // A line of Walls on the east side of column 6, with a Wall with window in the row of the Blast: the flames go
    // through the window onto the Tile behind it, and on to the Tile south of that one. A Wall keeps them from the
    // Tile north of it. A Tile 2 Tiles north of the Blast is walled on its three sides within the radius, and
    // Sandbags lie on a Tile south-east of the Blast.
    let map = field();
    for (let y = 3; y < map.height; y += 1) {
      map = withPiece(map, at(6, y), 'east', y === blast.y ? 'wall_with_window' : 'wall');
    }
    map = withPiece(map, at(7, 5), 'north', 'wall');
    for (const side of ['west', 'east', 'south'] as const) {
      map = withPiece(map, at(5, 3), side, 'wall');
    }
    map = withObject(map, at(6, 6));
    const state = begunByHand(scene(map, [thrower], [AWAY]));
    const expected = without(inRadius(), at(7, 4), at(5, 3), at(6, 6));
    expect(expected).toHaveLength(18);
    expect(expected).toContainEqual(at(7, 5));
    expect(expected).toContainEqual(at(7, 6));
    expect(foreseen(state, A1, TEST_INCENDIARY, blast).burning).toEqual(expected);
    const burst = throwAt(state);
    expect(burningOf(burst)).toEqual(expected);
    expect(entriesOf(burst, 'blast')[0]).toMatchObject({ tilesSetBurning: 18, pieces: [] });
  });

  it('the flames go by the Pieces as the first step of the Blast left them', () => {
    // A Wall on the east Edge of the Tile of the Blast, with Walls north and south of it: the Blast breaks more than
    // half of the Voxel columns of the first, which so falls, and a few of the Walls beside it, which stand, and its
    // flames go on through the gap.
    let map = field();
    for (let y = 3; y < map.height; y += 1) {
      map = withPiece(map, at(5, y), 'east', 'wall');
    }
    const state = begunByHand(scene(map, [thrower], [AWAY]));
    const burst = throwAt(state);
    const pieces = [3, 4, 5, 6, 7].flatMap((row) => {
      const edge = edgeOf(at(5, row), 'east');
      const within = columnsWithin(edge, middleOf(blast), TEST_INCENDIARY.breachRadius / 100);
      const fell = 2 * within.length > WHOLE_EDGE.length;
      return within.length === 0
        ? []
        : [{ edge, tile: null, piece: 'wall', columns: fell ? WHOLE_EDGE : within, fell }];
    });
    expect(pieces.filter((piece) => piece.fell).map((piece) => piece.edge)).toEqual([edgeOf(blast, 'east')]);
    expect(entriesOf(burst, 'blast')[0]!.pieces).toEqual(pieces);
    expect(burningOf(burst)).toEqual(inRadius());
    expect(foreseen(state, A1, TEST_INCENDIARY, blast).burning).toEqual(inRadius());
  });

  it('the flames start on the Tile over which the Explosive came to a Blast point on an Edge or on a Tile object', () => {
    // A launched Explosive that leaves flames within 1.5 Tiles, with a breach_radius so small that what stops it
    // stands.
    const FLARE: Explosive = {
      ...TEST_ROCKET,
      id: 'test_flare',
      name: 'Test flare',
      breachRadius: 10,
      burnRadius: 150,
      burnTime: 300,
    };
    const content: TacticalContent = { ...CONTENT, explosives: [...CONTENT.explosives, FLARE] };
    const launcher: Placed = {
      tile: at(1, 2),
      setup: { explosives: { [FLARE.id]: 1 } },
      values: { facing: 'east' },
    };
    const launched = (map: CombatMap, tile: TilePosition) => {
      const state = begunByHand(scene(map, [launcher], [AWAY], SEED, content));
      const before = foreseen(state, A1, FLARE, tile);
      const burst = after(ordered(state, A1, useExplosive(FLARE, tile)), FLARE.releaseTime + before.time);
      expect(burningOf(burst)).toEqual(before.burning);
      return { before, entry: entriesOf(burst, 'blast')[0]!, stands: standingOf(burst) };
    };

    // A line of Walls on the east side of column 4 stops it on the west side of the Wall on the east Edge of the Tile
    // in column 4 of row 2, a Voxel west of that Edge.
    let walls = field();
    for (let y = 0; y < walls.height; y += 1) {
      walls = withPiece(walls, at(4, y), 'east', y === walls.height - 1 ? 'doorway' : 'wall');
    }
    const onEdge = launched(walls, at(8, 2));
    expect(onEdge.entry.tile).toEqual(at(4, 2));
    expect(onEdge.before.blastPoint.x).toBeCloseTo(5 * TILE_VOXELS - 1, 9);
    expect(edgePieceOn(onEdge.stands, edgeOf(at(4, 2), 'east'))?.kind.id).toBe('wall');
    // The Tiles west of the Wall whose centres lie at most 1.5 Tiles from the Blast point, and none east of it.
    expect(onEdge.before.burning).toEqual([at(4, 1), at(3, 2), at(4, 2), at(4, 3)]);
    expect(onEdge.entry.tilesSetBurning).toBe(4);

    // Sandbags on the Tile it is launched at stop it on their west side: it came to them over the Tile west of them.
    const onObject = launched(withObject(field(), at(6, 2)), at(6, 2));
    expect(onObject.entry.tile).toEqual(at(5, 2));
    expect(onObject.before.blastPoint.x).toBeCloseTo(6 * TILE_VOXELS, 9);
    expect(tileObjectAt(onObject.stands, at(6, 2))?.kind.id).toBe('sandbags');
    // The flames enter no Tile that holds a Tile object, and go round it to the Tiles north and south of it.
    expect(onObject.before.burning).not.toContainEqual(at(6, 2));
    expect(onObject.before.burning).toEqual([at(5, 1), at(6, 1), at(4, 2), at(5, 2), at(5, 3), at(6, 3)]);
  });

  it('a Tile that burns already burns until the later of its two ends, and still since it started to burn', () => {
    const state = begunByHand(
      scene(field(), [{ ...thrower, setup: { explosives: { [TEST_INCENDIARY.id]: 2 } } }], [AWAY]),
    );
    const first = throwAt(state);
    // The second is thrown a column farther east, as soon as the first has burst.
    const second = after(
      ordered(first, A1, useExplosive(TEST_INCENDIARY, at(6, 5))),
      burstsAt(TEST_INCENDIARY, 5),
    );
    const secondTime = burstTime + burstsAt(TEST_INCENDIARY, 5);
    expect(entriesOf(second, 'blast').map((entry) => [entry.time, entry.tilesSetBurning])).toEqual([
      [burstTime, 21],
      [secondTime, 21],
    ]);
    const entryOf = (tile: TilePosition) =>
      second.burning.find((entry) => entry.tile.x === tile.x && entry.tile.y === tile.y);
    // A Tile of both, one of the first alone, and one of the second alone.
    expect(entryOf(at(5, 5))).toEqual({ tile: at(5, 5), since: burstTime, until: secondTime + 700 });
    expect(entryOf(at(3, 5))).toEqual({ tile: at(3, 5), since: burstTime, until });
    expect(entryOf(at(8, 5))).toEqual({ tile: at(8, 5), since: secondTime, until: secondTime + 700 });
  });

  describe('Burns', () => {
    // An Enemy stands on the Tile of the Blast. The Use explosive is given so late that the Explosive bursts in a Tick whose
    // time is a multiple of the burn_interval.
    const wait = 2 * RULES.burnInterval - burstTime;
    const state = begunByHand(scene(field(), [thrower], [{ tile: blast }, AWAY]));
    const burst = after(ordered(after(state, wait), A1, useExplosive(TEST_INCENDIARY, blast)), burstTime);
    const health = combatant(state, E1).healthHundredths;

    it('in each Tick whose time is a multiple of burn_interval, after the Blasts of that Tick, a Combatant on a Burning Tile takes burn_damage', () => {
      expect(wait).toBeGreaterThan(0);
      expect(burst.time).toBe(2 * RULES.burnInterval);
      // The Blast of that Tick comes first, and the burn after it.
      expect(burst.log.slice(-2).map((entry) => [entry.kind, entry.time])).toEqual([
        ['blast', burst.time],
        ['burn', burst.time],
      ]);
      expect(entriesOf(burst, 'burn')).toEqual([
        {
          time: burst.time,
          kind: 'burn',
          combatant: E1,
          damage: RULES.burnDamage,
          stun: 0,
          armorRemoved: 0,
          healthRemovedHundredths: RULES.burnDamage * 100,
          left: 'ableToFight',
          fell: false,
        },
      ]);
      expect(combatant(burst, E1).healthHundredths).toBe(
        health - (TEST_INCENDIARY.damage + RULES.burnDamage) * 100,
      );
      // No burn in a Tick between two such times, and the next at the next.
      expect(entriesOf(after(burst, RULES.burnInterval - TICK), 'burn')).toHaveLength(1);
      expect(entriesOf(after(burst, RULES.burnInterval), 'burn').map((entry) => entry.time)).toEqual([
        2 * RULES.burnInterval,
        3 * RULES.burnInterval,
      ]);
    });

    it('burns it until it is not Able to fight, and no longer', () => {
      const end = after(burst, 10 * RULES.burnInterval);
      const burns = entriesOf(end, 'burn');
      // Each burn but the last leaves it Able to fight, and the last is the one that leaves it not Able to fight.
      expect(burns.length).toBeGreaterThan(1);
      expect(burns.map((entry) => entry.fell)).toEqual([...burns.slice(1).map(() => false), true]);
      expect(burns.map((entry) => entry.time)).toEqual(
        burns.map((_, place) => burst.time + place * RULES.burnInterval),
      );
      expect(burns.at(-1)).toMatchObject({ fell: true, left: combatant(end, E1).condition });
      expect(combatant(end, E1).condition).not.toBe('ableToFight');
      // Its Tile burns on, through more such Ticks, and it burns no more.
      expect(end.burning.some((entry) => entry.tile.x === blast.x && entry.tile.y === blast.y)).toBe(true);
      expect(burns.at(-1)!.time).toBeLessThan(end.time - RULES.burnInterval);
    });

    it('burns no Combatant that stands on a Tile that does not burn', () => {
      expect(
        entriesOf(after(burst, 10 * RULES.burnInterval), 'burn').every((entry) => entry.combatant === E1),
      ).toBe(true);
    });
  });

  describe('Steps', () => {
    const state = begunByHand(scene(field(), [thrower], [{ tile: blast }, AWAY]));
    const burst = throwAt(state);
    const isBurning = (tile: TilePosition): boolean =>
      burst.burning.some((entry) => entry.tile.x === tile.x && entry.tile.y === tile.y);
    const pathOf = (from: TacticalCombatState, id: string, tile: TilePosition) => {
      const path = tacticalPath(CONTENT, from, id, tile, 'standard');
      if (isRejection(path)) {
        throw new Error(path.message);
      }
      return path;
    };

    it('a Step goes to a Burning Tile only from a Burning Tile: none walks in, and a Path goes round the flames', () => {
      // The thrower stands 4 Tiles west of the Blast, 2 Tiles from the nearest Burning Tile.
      expect(pathOf(state, A1, at(9, 5))?.tiles.some(isBurning)).toBe(true);
      const round = pathOf(burst, A1, at(9, 5));
      expect(round).not.toBeNull();
      expect(round!.tiles.some(isBurning)).toBe(false);
      expect(round!.time).toBeGreaterThan(pathOf(state, A1, at(9, 5))!.time);
      // No Path leads onto a Burning Tile from outside the flames.
      expect(pathOf(burst, A1, blast)).toBeNull();
      expect(pathOf(burst, A1, at(3, 5))).toBeNull();
      const failed = after(ordered(burst, A1, goTo(at(3, 5))), TICK);
      expect(combatant(failed, A1)).toMatchObject({ order: null, action: null, tile: at(1, 5) });
    });

    it('a Combatant caught in flames gets out through them', () => {
      const out = pathOf(burst, E1, at(9, 5));
      expect(out).not.toBeNull();
      // Straight east: over the two Burning Tiles east of its own, and on.
      expect(out!.tiles.slice(0, 3)).toEqual([at(6, 5), at(7, 5), at(8, 5)]);
      expect(out!.time).toBe(4 * STEPS.standard.straight);
      const left = after(ordered(burst, E1, goTo(at(9, 5))), out!.time);
      expect(combatant(left, E1).tile).toEqual(at(9, 5));
      // Once out, it does not walk back in.
      expect(pathOf(left, E1, blast)).toBeNull();
    });
  });

  describe('Doors', () => {
    // A Door on the west Edge of the Tile west of the Blast: farther than the breach_radius, on an Edge of a Tile
    // that burns.
    const door = edgeOf(at(4, 5), 'west');
    const map = withPiece(field(), at(4, 5), 'west', 'door');
    // The Combatant throws from the north, where the Door is not in its Line of sight.
    const state = begunByHand(
      scene(map, [{ ...carrier(at(5, 1), TEST_INCENDIARY), values: { facing: 'south' } }], [AWAY]),
    );
    const burstAt = TEST_INCENDIARY.releaseTime + foreseen(state, A1, TEST_INCENDIARY, blast).time;
    const burst = after(ordered(state, A1, useExplosive(TEST_INCENDIARY, blast)), burstAt);

    it('a Door on an Edge of a Tile that has burned for door_burn_time burns through: all its Voxel columns break', () => {
      expect(burst.burning.some((entry) => entry.tile.x === 4 && entry.tile.y === 5)).toBe(true);
      expect(burst.broken).toEqual([]);
      const before = after(burst, RULES.doorBurnTime - TICK);
      expect(before.broken).toEqual([]);
      expect(edgePieceOn(standingOf(before), door)?.kind.id).toBe('door');
      const through = after(before, TICK);
      expect(through.time).toBe(burstAt + RULES.doorBurnTime);
      expect(through.broken).toEqual([{ edge: door, columns: WHOLE_EDGE }]);
      expect(edgePieceOn(standingOf(through), door)).toBeNull();
      // Its Edge holds no Edge piece, so a Path crosses it without opening anything.
      expect(wouldHaveInSight(through.map, at(3, 5), at(4, 5), through)).toBe(true);
    });

    it('an Open Door does not burn through', () => {
      const open = { ...burst, openDoors: [door] };
      const later = after(open, RULES.doorBurnTime + TICK);
      expect(later.broken).toEqual([]);
      expect(edgePieceOn(standingOf(later), door)?.kind.id).toBe('doorway');
    });
  });
});

describe('TCOMBAT: Blasts in the state and in the Tactical log', () => {
  // A fight by hand. The first Agent throws an Explosive that leaves flames at the Tile of an Enemy, and then one
  // that harms at the Tile west of it. The second launches one at a Wall far from them, which falls. A Door stands
  // on an Edge of a Tile that burns, out of the reach of every Blast.
  const wall = edgeOf(at(8, 7), 'east');
  const door = edgeOf(at(6, 4), 'north');
  let map = withPiece(field(), at(8, 7), 'east', 'wall');
  map = withPiece(map, at(6, 4), 'north', 'door');
  const state = begunByHand(
    scene(
      map,
      [carrier(at(1, 5), TEST_INCENDIARY, TEST_FRAG), carrier(at(1, 7), TEST_ROCKET)],
      [{ tile: at(5, 5) }, AWAY],
    ),
  );
  const first = ordered(
    ordered(state, A1, useExplosive(TEST_INCENDIARY, at(5, 5))),
    A2,
    useExplosive(TEST_ROCKET, at(10, 7)),
  );
  /** The time at which the first Agent, whose first Release has taken effect, is given its second Use explosive. */
  const SECOND = 60;
  const thrown = after(first, SECOND);
  const second = ordered(thrown, A1, useExplosive(TEST_FRAG, at(4, 5)));
  const end = after(second, 400);

  it('holds every Release, Blast, and burn, each with its time', () => {
    expect(entriesOf(end, 'release').map((entry) => [entry.time, entry.combatant, entry.explosive])).toEqual([
      [TEST_INCENDIARY.releaseTime, A1, TEST_INCENDIARY.id],
      [TEST_ROCKET.releaseTime, A2, TEST_ROCKET.id],
      [SECOND + TEST_FRAG.releaseTime, A1, TEST_FRAG.id],
    ]);
    expect(entriesOf(end, 'blast').map((entry) => [entry.time, entry.explosive])).toEqual([
      [burstsAt(TEST_INCENDIARY, 4), TEST_INCENDIARY.id],
      // The Wall stops it a Voxel before its Edge, which lies 7.5 Tiles from the middle of the Weapon voxel.
      [burstsAt(TEST_ROCKET, 7.5 - 1 / TILE_VOXELS), TEST_ROCKET.id],
      [SECOND + burstsAt(TEST_FRAG, 3), TEST_FRAG.id],
    ]);
    // The Enemy burns in each Tick whose time is a multiple of burn_interval until the second Blast fells it.
    expect(entriesOf(end, 'burn').map((entry) => [entry.time, entry.combatant])).toEqual([
      [100, E1],
      [150, E1],
    ]);
    expect(entriesOf(end, 'blast')[2]!.harmed.map((harm) => [harm.combatant, harm.fell])).toEqual([
      [A1, false],
      [E1, true],
    ]);
    // The Wall fell to the Blast, and the Door burned through door_burn_time after its Tile started to burn.
    expect(after(second, burstsAt(TEST_INCENDIARY, 4) + RULES.doorBurnTime - SECOND - TICK).broken).toEqual([
      { edge: wall, columns: WHOLE_EDGE },
    ]);
    expect(end.broken).toEqual([
      { edge: wall, columns: WHOLE_EDGE },
      { edge: door, columns: WHOLE_EDGE },
    ]);
    expect(end.burning.length).toBeGreaterThan(0);
    expect(end.underWay).toEqual([]);
    // The Tactical log is in the order of time.
    expect(end.log.map((entry) => entry.time)).toEqual(
      [...end.log.map((entry) => entry.time)].sort((a, b) => a - b),
    );
  });

  it('getTacticalStateAt returns the state as it stood at a time, with its Pieces, its flames, and its Explosives under way', () => {
    /** The fight played to a time, each Tactical input made at its time. */
    const playedTo = (time: number): TacticalCombatState => {
      if (time < SECOND) {
        return time === 0 ? first : after(first, time);
      }
      return time === SECOND ? second : after(second, time - SECOND);
    };
    for (const time of [0, 40, SECOND, 75, 82, 95, 100, 150, 194, 250, 302, 399, 460]) {
      const stood = tacticalStateAt(CONTENT, end, time);
      expect(isRejection(stood)).toBe(false);
      expect(stood).toEqual(playedTo(time));
    }
    // Between them these times have an Explosive under way, Burning Tiles, and broken Voxel columns.
    expect(playedTo(75).underWay).toHaveLength(1);
    expect(playedTo(100)).toMatchObject({ underWay: [], broken: [{ edge: wall, columns: WHOLE_EDGE }] });
    expect(playedTo(100).burning.length).toBeGreaterThan(0);
  });

  it('a state with broken Voxel columns, Burning Tiles, or Explosives under way that cannot be, is no state of a Tactical combat', () => {
    expect(isRejection(advanceTacticalCombat(CONTENT, thrown, 1))).toBe(false);
    const refused = (values: object): string =>
      reasonOf(advanceTacticalCombat(CONTENT, { ...thrown, ...values }, 1));
    const edge = wall;
    expect(
      isRejection(advanceTacticalCombat(CONTENT, { ...thrown, broken: [{ edge, columns: [1, 2] }] }, 1)),
    ).toBe(false);
    for (const broken of [
      'none',
      // A Voxel column that the kind of the Piece has not.
      [{ edge, columns: [WHOLE_EDGE.length] }],
      [{ edge, columns: [2, 1] }],
      [{ edge, columns: [1, 1] }],
      [
        { edge, columns: [1] },
        { edge, columns: [2] },
      ],
      [{ edge: { line: 'north', x: 0, y: 9 }, columns: [0] }],
      [{ tile: at(0, 0), columns: [49] }],
      [{ edge, tile: at(0, 0), columns: [0] }],
      [{ columns: [0] }],
    ]) {
      expect(refused({ broken })).toBe('malformed_input');
    }
    for (const burning of [
      'none',
      [{ tile: at(12, 0), since: 0, until: 10 }],
      [{ tile: at(0, 0), since: 10, until: 10 }],
      [
        { tile: at(0, 0), since: 0, until: 10 },
        { tile: at(0, 0), since: 0, until: 20 },
      ],
    ]) {
      expect(refused({ burning })).toBe('malformed_input');
    }
    const [underWay] = thrown.underWay;
    expect(underWay).toBeDefined();
    for (const change of [
      { explosive: 'no_such' },
      { bursts: underWay!.released - 1 },
      { tile: at(12, 0) },
      { point: null },
    ]) {
      expect(refused({ underWay: [{ ...underWay, ...change }] })).toBe('malformed_input');
    }
    expect(refused({ explosives: [] })).toBe('malformed_input');
    expect(refused({ explosives: [TEST_FRAG, TEST_FRAG] })).toBe('malformed_input');
  });
});

describe('TCOMBAT: Explosives in the Session API', () => {
  it('getExplosives returns the Explosives of the Game build, in their order, and getTacticalBlast says what a Use explosive would bring', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const explosives = ok(tools.getExplosives());
    expect(explosives).toEqual(tacticalContentOf(gdrs).explosives);
    expect(explosives.map((explosive) => explosive.id)).toEqual(
      gdrs.explosives.map((explosive) => explosive.id),
    );
    const thrown = explosives.find((explosive) => explosive.delivery === 'thrown')!;
    const map = ok(tools.getCombatMaps())[0]!;
    const placing = ok(
      tools.startTacticalCombat({
        map,
        agents: [{ ...archetypesOf('agents', 1)[0]!, explosives: { [thrown.id]: 1 } }],
        enemies: archetypesOf('enemies', 1),
        seed: SEED,
      }),
    );
    const [agent, enemy] = placing.combatants;
    expect(agent!.explosives).toEqual({ [thrown.id]: 1 });
    // The Tile it stands on holds no Tile object, lies at no distance, and is looked at from itself.
    const blast = ok(tools.getTacticalBlast(placing, agent!.id, thrown.id, agent!.tile));
    expect(blast).toMatchObject({ allowed: true, blastPoint: middleOf(agent!.tile), time: thrown.fuse });
    expect(blast.allowed && blast.harmed.map((harm) => harm.combatant)).toContain(agent!.id);
    expect(ok(tools.getTacticalBlast(placing, enemy!.id, thrown.id, enemy!.tile))).toMatchObject({
      allowed: false,
      reason: 'notCarried',
    });
    expect(tools.getTacticalBlast(placing, agent!.id, 'no_such', agent!.tile).ok).toBe(false);
  });

  it('getPieceBreaking breaks the Pieces of a Combat map that is handed in, by the first step of a Blast, where no Tactical combat runs', async () => {
    // A Combat map with a Wall on the west Edge of a Tile and no Starting area, so that no Tactical combat starts on it.
    const edge = edgeOf(at(5, 2), 'west');
    const map = withPiece(open(12, 8), at(5, 2), 'west', 'wall');
    expect(
      isRejection(
        startTacticalCombat(CONTENT, { map, agents: combatants(1), enemies: combatants(1), seed: SEED }),
      ),
    ).toBe(true);
    /** A point on the ground on the Edge of the Wall, `along` Voxels south of its north end. */
    const onEdge = (along: number): VoxelPoint => ({
      x: edge.x * TILE_VOXELS,
      y: edge.y * TILE_VOXELS + along,
      z: 0,
    });
    // A radius of 0.2 Tiles, i.e. 3 Voxels, reaches fewer than half of the Voxel columns of the Wall, so it stands.
    const radius = 20;
    const reached = columnsWithin(edge, onEdge(10.5), radius / 100);
    expect(reached.length).toBeGreaterThan(0);
    expect(2 * reached.length).toBeLessThanOrEqual(WHOLE_EDGE.length);
    expect(pieceBreaking(CONTENT, map, [], onEdge(10.5), radius)).toEqual([
      { edge, tile: null, piece: 'wall', columns: reached, falls: false },
    ]);
    // The Voxel columns that are broken already break no more, and count toward the fall of their Piece.
    const broken: readonly BrokenPiece[] = [{ edge, columns: reached }];
    expect(pieceBreaking(CONTENT, map, broken, onEdge(10.5), radius)).toEqual([]);
    expect(columnsWithin(edge, onEdge(7.5), 2)).toEqual(WHOLE_EDGE);
    expect(pieceBreaking(CONTENT, map, broken, onEdge(7.5), 200)).toEqual([
      {
        edge,
        tile: null,
        piece: 'wall',
        columns: WHOLE_EDGE.filter((column) => !reached.includes(column)),
        falls: true,
      },
    ]);
    // What is no Combat map, a Piece the Combat map does not hold, a point far off it, and a radius that no Explosive
    // may have are rejected.
    for (const refused of [
      pieceBreaking(CONTENT, { ...map, width: 0 }, [], onEdge(7.5), radius),
      pieceBreaking(CONTENT, map, [{ edge: edgeOf(at(1, 1), 'west'), columns: [0] }], onEdge(7.5), radius),
      pieceBreaking(CONTENT, map, [], { x: -100, y: 0, z: 0 }, radius),
      pieceBreaking(CONTENT, map, [], onEdge(7.5), 2001),
      pieceBreaking(CONTENT, map, [], onEdge(7.5), 0.5),
    ]) {
      expect(isRejection(refused)).toBe(true);
    }

    // The Session API offers it for the kinds of Piece of the Game build: a Blast of the greatest radius at the middle
    // of a CombatMap breaks Pieces of it, and breaks nothing more once those Voxel columns are handed back as broken.
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const game = ok(tools.getCombatMaps())[0]!;
    const middle: VoxelPoint = {
      x: (game.width * TILE_VOXELS) / 2,
      y: (game.height * TILE_VOXELS) / 2,
      z: 0,
    };
    const kinds = ok(tools.getPieceKinds()).map((kind) => kind.id);
    const breaks = ok(tools.getPieceBreaking(game, [], middle, 2000));
    expect(breaks.length).toBeGreaterThan(0);
    for (const piece of breaks) {
      expect(kinds).toContain(piece.piece);
      expect(piece.columns.length).toBeGreaterThan(0);
    }
    const handedBack = breaks.map((piece): BrokenPiece =>
      piece.edge !== null
        ? { edge: piece.edge, columns: piece.columns }
        : { tile: piece.tile!, columns: piece.columns },
    );
    expect(ok(tools.getPieceBreaking(game, handedBack, middle, 2000))).toEqual([]);
    expect(tools.getPieceBreaking({} as CombatMap, [], middle, 20).ok).toBe(false);
  });
});

describe('CSIM: Rail weapons of the Demolition simulator', () => {
  /** A shot without a stray at the middle of a Tile, by whoever looks at it from straight above. */
  const shotAt = (tile: TilePosition, radius: number): PiercingShotAsked => ({
    at: middleOf(tile),
    lean: { x: 0, y: 0 },
    radius,
    aside: 0,
    upward: 0,
  });

  it('getPiercingShots breaks the Voxel columns on the way of each shot through every Piece that is as high as the weapon', () => {
    const near = edgeOf(at(5, 2), 'west');
    const far = edgeOf(at(8, 2), 'west');
    let map = withObject(field(), at(3, 2));
    for (const [tile, kind] of [
      [at(5, 2), 'wall'],
      [at(6, 2), 'half_wall'],
      [at(8, 2), 'wall'],
    ] as const) {
      map = withPiece(map, tile, 'west', kind);
    }
    const state = begunByHand(scene(map, [carrier(at(1, 2), TEST_FRAG)], [AWAY]));
    const shots = (...asked: readonly PiercingShotAsked[]) => {
      const answer = piercingShots(CONTENT, state, A1, asked);
      if (isRejection(answer)) {
        throw new Error(answer.message);
      }
      return answer;
    };
    // The line runs from west to east through the middle of row 2, so it breaks what lies within 0.2 Tiles of that.
    const reached = WHOLE_EDGE.filter(
      (column) => Math.abs(columnMiddle(near, column).y - middleOf(at(5, 2)).y) <= 0.2 * TILE_VOXELS,
    );
    const one = shots(shotAt(at(10, 2), 20));
    expect(one.shots[0]).toMatchObject({ to: { x: map.width * TILE_VOXELS, y: middleOf(at(5, 2)).y } });
    expect(one.shots[0]!.pieces).toMatchObject([
      { edge: near, piece: 'wall', columns: reached, fell: false },
      { edge: far, piece: 'wall', columns: reached, fell: false },
    ]);
    expect(one.broken).toEqual([
      { edge: near, columns: reached },
      { edge: far, columns: reached },
    ]);
    // The next shot finds what the one before left, and a Piece of which more than half is broken falls.
    const two = shots(shotAt(at(10, 2), 20), shotAt(at(10, 2), 50));
    expect(two.shots[1]!.pieces).toMatchObject([
      { edge: near, columns: WHOLE_EDGE.filter((column) => !reached.includes(column)), fell: true },
      { edge: far, fell: true },
    ]);
    // Only what is pointed at brings a shot down to something lower than the weapon, and the ground ends it there.
    const low = shots(shotAt(at(3, 2), 20)).shots[0]!;
    expect(low.pieces).toMatchObject([{ tile: at(3, 2), piece: 'sandbags' }]);
    expect(low.to.z).toBe(0);
    expect(low.to.x).toBeLessThan(near.x * TILE_VOXELS);
    expect(shots(shotAt(at(10, 2), 0)).broken).toEqual([]);
    expect(isRejection(piercingShots(CONTENT, state, A1, [{ ...shotAt(at(10, 2), 20), radius: -1 }]))).toBe(
      true,
    );
  });

  it('a Piece falls once none of its Voxel columns that stand on the ground is left, e.g. a tree by its trunk', () => {
    const pieces = piecesWith([
      {
        id: 'tree',
        name: 'Tree',
        standsOn: 'tiles',
        size: [1, 1],
        movement: null,
        sight: 'open',
        shelters: true,
        opensAs: null,
        parts: [boxPart([6, 0, 6], [9, 30, 9], 'test_stone'), boxPart([0, 30, 0], [15, 40, 15], 'test_leaf')],
        variants: [],
      },
    ]);
    const map = withObject(open(12, 8), at(5, 2), 'tree', 0, pieces);
    const { fire } = groundOf(map, [], GROUND_RULES, [], pieces);
    const from = { ...middleOf(at(1, 2)), z: 20 };
    const fellBy = (radius: number) =>
      shotsThrough(fire, [], from, [shotAt(at(5, 2), radius)]).shots[0]!.pieces;
    expect(fellBy(5)).toMatchObject([{ piece: 'tree', fell: false }]);
    expect(fellBy(20)).toMatchObject([{ piece: 'tree', fell: true }]);
  });
});

describe('TCOMBAT: Explosive and the TacticalCombatParameters of Burning Tiles', () => {
  /** Builds the Game build with some properties of its first GDR of a Type set to other values. */
  const buildWith = (type: string, values: Record<string, unknown>) => () => {
    // Only the file that holds the GDR is copied: a build reads its files and changes none.
    const files = (rawGdrFiles() as readonly { path: string; gdrs: Record<string, unknown>[] }[]).map(
      (file) => (file.gdrs.some((item) => item['type'] === type) ? structuredClone(file) : file),
    );
    const gdr = files.flatMap((file) => file.gdrs).find((item) => item['type'] === type)!;
    for (const [property, value] of Object.entries(values)) {
      if (value === undefined) {
        delete gdr[property];
      } else {
        gdr[property] = value;
      }
    }
    return buildGdrCatalog(files);
  };
  /** The first Explosive of the Game build, which is thrown and leaves no flames, with other values. */
  const explosiveWith = (values: Record<string, unknown>) => buildWith('Explosive', values);
  const parametersWith = (values: Record<string, unknown>) => buildWith('TacticalCombatParameters', values);
  /** A number that is no whole number, as a GDR file holds it. */
  const decimal = (text: string) => ({ $decimal: text });

  it('the Game build has Explosives, each read with its times in Ticks and its radii in hundredths of a Tile', () => {
    expect(gdrs.explosives.length).toBeGreaterThan(0);
    const [first] = gdrs.explosives;
    expect(first).toMatchObject({ type: 'Explosive', delivery: 'thrown', burnRadius: null, burnTime: null });
    expect(Number.isInteger(first!.breachRadius) && Number.isInteger(first!.blastRadius)).toBe(true);
    for (const explosive of gdrs.explosives) {
      expect(['thrown', 'launched', 'set']).toContain(explosive.delivery);
      expect(explosive.range !== null).toBe(explosive.delivery !== 'set');
      expect(explosive.flightTime !== null).toBe(explosive.delivery !== 'set');
      expect(explosive.burnTime !== null).toBe(explosive.burnRadius !== null);
    }
  });

  it('range and flight_time are present exactly when delivery is not set', () => {
    expect(explosiveWith({ range: undefined })).toThrow(
      /range must be present exactly when delivery is not set/,
    );
    expect(explosiveWith({ flight_time: undefined })).toThrow(
      /flight_time must be present exactly when delivery is not set/,
    );
    expect(explosiveWith({ delivery: 'set' })).toThrow(
      /range must be present exactly when delivery is not set/,
    );
    expect(explosiveWith({ delivery: 'set', range: undefined })).toThrow(
      /flight_time must be present exactly when delivery is not set/,
    );
    expect(explosiveWith({ delivery: 'set', range: undefined, flight_time: undefined })).not.toThrow();
    expect(explosiveWith({ delivery: 'launched' })).not.toThrow();
    expect(explosiveWith({ delivery: 'dropped' })).toThrow(/defective/);
  });

  it('burn_time is present exactly when burn_radius is', () => {
    expect(explosiveWith({ burn_radius: decimal('2.4') })).toThrow(
      /burn_time must be present exactly when burn_radius is/,
    );
    expect(explosiveWith({ burn_time: 700 })).toThrow(
      /burn_time must be present exactly when burn_radius is/,
    );
    expect(explosiveWith({ burn_radius: decimal('2.4'), burn_time: 700 })).not.toThrow();
    expect(explosiveWith({ burn_radius: 0, burn_time: 700 })).toThrow(/defective/);
    expect(explosiveWith({ burn_radius: 20, burn_time: 700 })).not.toThrow();
    expect(explosiveWith({ burn_radius: decimal('20.01'), burn_time: 700 })).toThrow(
      /burn_radius must be more than 0 and at most 20/,
    );
    expect(explosiveWith({ burn_radius: 1, burn_time: 0 })).toThrow(/defective/);
  });

  it('range is a whole number from 1 to 100, and damage one from 0 to 1,000', () => {
    expect(explosiveWith({ range: 1 })).not.toThrow();
    expect(explosiveWith({ range: 100 })).not.toThrow();
    for (const range of [0, 101, decimal('2.5')]) {
      expect(explosiveWith({ range })).toThrow(/defective/);
    }
    expect(explosiveWith({ damage: 0 })).not.toThrow();
    expect(explosiveWith({ damage: 1000 })).not.toThrow();
    for (const damage of [-1, 1001, decimal('2.5')]) {
      expect(explosiveWith({ damage })).toThrow(/defective/);
    }
  });

  it('each time is a whole number of Ticks from 0 to 10,000, and a Release lasts at least 1', () => {
    expect(explosiveWith({ release_time: 10_000, flight_time: 10_000, fuse: 10_000 })).not.toThrow();
    expect(explosiveWith({ flight_time: 0, fuse: 0 })).not.toThrow();
    expect(explosiveWith({ release_time: 0 })).toThrow(/defective/);
    for (const property of ['release_time', 'flight_time', 'fuse']) {
      expect(explosiveWith({ [property]: 10_001 })).toThrow(
        new RegExp(`Explosive \\w+: ${property} must be at most 10000`),
      );
      expect(explosiveWith({ [property]: -1 })).toThrow(/defective/);
      expect(explosiveWith({ [property]: decimal('1.5') })).toThrow(/defective/);
    }
    expect(explosiveWith({ burn_radius: 1, burn_time: 10_001 })).toThrow(/burn_time must be at most 10000/);
  });

  it('breach_radius is from 0 to 20 Tiles, blast_radius more than 0 and at most 20, each with at most two digits after the decimal point', () => {
    expect(explosiveWith({ breach_radius: 0, blast_radius: decimal('0.01') })).not.toThrow();
    expect(explosiveWith({ breach_radius: 20, blast_radius: 20 })).not.toThrow();
    expect(explosiveWith({ breach_radius: decimal('20.01') })).toThrow(/breach_radius must be from 0 to 20/);
    expect(explosiveWith({ blast_radius: decimal('20.01') })).toThrow(
      /blast_radius must be more than 0 and at most 20/,
    );
    expect(explosiveWith({ blast_radius: 0 })).toThrow(/defective/);
    expect(explosiveWith({ breach_radius: -1 })).toThrow(/defective/);
    expect(explosiveWith({ breach_radius: decimal('1.155') })).toThrow(/defective/);
  });

  it('stun is a whole number from 1 to 1,000 or absent, and weight is at least 0', () => {
    for (const stun of [undefined, 1, 1000]) {
      expect(explosiveWith({ stun })).not.toThrow();
    }
    for (const stun of [0, 1001, decimal('2.5')]) {
      expect(explosiveWith({ stun })).toThrow(/defective/);
    }
    expect(explosiveWith({ weight: 0 })).not.toThrow();
    expect(explosiveWith({ weight: decimal('0.45') })).not.toThrow();
    for (const weight of [undefined, -1, decimal('0.455')]) {
      expect(explosiveWith({ weight })).toThrow(/defective/);
    }
  });

  it('name is non-empty text, blast is one of five, and an Explosive has no other property', () => {
    expect(explosiveWith({ name: '' })).toThrow(/defective/);
    expect(explosiveWith({ blast: 'smoke' })).toThrow(/defective/);
    for (const blast of ['frag', 'incendiary', 'rocket', 'charge', 'flash']) {
      expect(explosiveWith({ blast })).not.toThrow();
    }
    expect(explosiveWith({ rounds: 1 })).toThrow(/defective/);
  });

  it('price is a whole number of at least 1, and only an Explosive with a price has Leads that Unlock it', () => {
    const { leads } = gdrs;
    const unlocked_by = [leads[0]!.id];
    expect(explosiveWith({ price: 1, unlocked_by })).not.toThrow();
    expect(explosiveWith({ price: undefined, unlocked_by: undefined })).not.toThrow();
    for (const price of [0, -1, decimal('1.5'), undefined]) {
      expect(explosiveWith({ price, unlocked_by })).toThrow(/defective/);
    }
    expect(explosiveWith({ price: 1, unlocked_by: ['nothing_of_that_name'] })).toThrow(/unlocked_by/);
  });

  it('burn_interval and door_burn_time are at least 1 Tick and at most 10,000, and burn_damage is a whole number of at least 0', () => {
    expect(parametersWith({ burn_interval: 1, door_burn_time: 1, burn_damage: 0 })).not.toThrow();
    expect(parametersWith({ burn_interval: 10_000, door_burn_time: 10_000 })).not.toThrow();
    for (const property of ['burn_interval', 'door_burn_time']) {
      expect(parametersWith({ [property]: 0 })).toThrow(/defective/);
      expect(parametersWith({ [property]: undefined })).toThrow(/defective/);
      expect(parametersWith({ [property]: 10_001 })).toThrow(
        new RegExp(`TacticalCombatParameters: ${property} must be at most 10000`),
      );
    }
    for (const damage of [-1, decimal('1.5'), undefined]) {
      expect(parametersWith({ burn_damage: damage })).toThrow(/defective/);
    }
  });
});
