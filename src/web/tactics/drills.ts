/**
 * TSIM, Drills: the situations the Tactics simulator sets up, each with the Combat map it builds, which is not content,
 * or the CombatMap of the Game build it names, and the Combatants of both sides with their Tiles, Facings, and Stances.
 * The Starting area of each side holds the Tiles of its Combatants and those around them that hold no Tile object.
 * Nothing here reads a browser.
 */
import {
  STARTING_AREA_LETTERS,
  combatantOfArchetype,
  edgeOf,
  emptyCombatMap,
  layoutOf,
  tileObjectAt,
  withEdgePiece,
  withTileObject,
  type CombatMap,
  type CombatantArchetypeGdr,
  type Direction,
  type Facing,
  type PieceKinds,
  type Side,
  type Stance,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalCombatantSetup,
  type TacticalInput,
  type TilePosition,
} from '../../engine/index.ts';
import type { SetupContent } from '../combat-v2/team-rows.ts';
import type { TacticsValues } from './values.ts';

/** TSIM, Drills: one Combatant of a Drill. */
export interface DrillCombatant {
  readonly weapon: string;
  /** The identifier of its Combatant archetype; that of `DRILL_ARCHETYPES` where the Drill names none. */
  readonly archetype?: string;
  /** Its current health as a share of its `health`, in hundredths; full where the Drill says nothing. */
  readonly health?: number;
  /** Its Tile and Facing; where the Drill names none, the seed places it in the Starting area of its side. */
  readonly tile?: TilePosition;
  readonly facing?: Facing;
  /** The Stance a Set Stance input of Begin gives it; none where the Drill sets none. */
  readonly stance?: Stance;
  readonly kneeling?: boolean;
}

/** TSIM, Drills: one Drill: its Combat map, by the kinds of Piece of the Game build, and its two sides. */
export interface Drill {
  readonly id: string;
  readonly name: string;
  /** TSIM, Tactics panel, Setup: the line of what the Drill shows. */
  readonly shows: string;
  /** Whether the Plain view checkbox opens checked, so that nothing hides the one behaviour that the Drill isolates. */
  readonly plainView?: boolean;
  /** The Combat map it builds, or the identifier of a CombatMap of the Game build. */
  readonly map: ((kinds: PieceKinds) => CombatMap) | { readonly content: string };
  readonly agents: readonly DrillCombatant[];
  readonly enemies: readonly DrillCombatant[];
  /** The sides the Tactical AI does not play; it plays both in every Drill so far. */
  readonly byHand?: readonly Side[];
}

const RIFLE = 'rifle';
const MACHINE_GUN = 'machine_gun';
const SHOTGUN = 'shotgun';
const COMBAT_PISTOL = 'combat_pistol';

/** The kinds of Piece of the Game build that the Drills build their ground of. */
const WALL = 'wall';
const HALF_WALL = 'half_wall';
const WALL_WITH_WINDOW = 'wall_with_window';
const DOOR = 'door';
const DOORWAY = 'doorway';
const SANDBAGS = 'sandbags';
const FENCE = 'fence';
const HEDGE = 'hedge';
const SEDAN = 'sedan';
const HATCHBACK = 'hatchback';
const VAN = 'van';
const CRATE = 'crate';

const at = (x: number, y: number): TilePosition => ({ x, y });

/** A Combat map being built: each step returns the next one. */
class Ground {
  private map: CombatMap;
  private readonly kinds: PieceKinds;

  constructor(map: CombatMap, kinds: PieceKinds) {
    this.map = map;
    this.kinds = kinds;
  }

  /** A Piece on the Edge on the `direction` side of each Tile from `from` to `to`, a column or a row of them. */
  edges(kind: string, from: TilePosition, to: TilePosition, direction: Direction): this {
    for (let y = Math.min(from.y, to.y); y <= Math.max(from.y, to.y); y += 1) {
      for (let x = Math.min(from.x, to.x); x <= Math.max(from.x, to.x); x += 1) {
        this.map = withEdgePiece(this.map, edgeOf(at(x, y), direction), { kind, variant: null });
      }
    }
    return this;
  }

  /** A Tile object on each Tile from `from` to `to`, or one that fills several Tiles from `from`. */
  objects(kind: string, from: TilePosition, to: TilePosition = from, turns: 0 | 1 | 2 | 3 = 0): this {
    for (let y = Math.min(from.y, to.y); y <= Math.max(from.y, to.y); y += 1) {
      for (let x = Math.min(from.x, to.x); x <= Math.max(from.x, to.x); x += 1) {
        this.map = withTileObject(this.map, this.kinds, at(x, y), { kind, turns });
      }
    }
    return this;
  }

  /**
   * A small house: Walls round the Tiles from `from` to `to`, with a Door on one side and a Wall with window on
   * each other side, in the middle of each.
   */
  house(from: TilePosition, to: TilePosition, door: Direction): this {
    const middleX = Math.floor((from.x + to.x) / 2);
    const middleY = Math.floor((from.y + to.y) / 2);
    const sides: readonly { direction: Direction; a: TilePosition; b: TilePosition; middle: TilePosition }[] =
      [
        { direction: 'north', a: at(from.x, from.y), b: at(to.x, from.y), middle: at(middleX, from.y) },
        { direction: 'south', a: at(from.x, to.y), b: at(to.x, to.y), middle: at(middleX, to.y) },
        { direction: 'west', a: at(from.x, from.y), b: at(from.x, to.y), middle: at(from.x, middleY) },
        { direction: 'east', a: at(to.x, from.y), b: at(to.x, to.y), middle: at(to.x, middleY) },
      ];
    for (const side of sides) {
      this.edges(WALL, side.a, side.b, side.direction);
      this.edges(side.direction === door ? DOOR : WALL_WITH_WINDOW, side.middle, side.middle, side.direction);
    }
    return this;
  }

  /** The Combat map with the Starting area of each side round the Tiles of its Combatants. */
  done(drill: Pick<Drill, 'agents' | 'enemies'>): CombatMap {
    return withAreasAround(this.map, this.kinds, drill);
  }
}

/** How many Tiles round the Tile of each Combatant of a Drill its Starting area holds. */
const AREA_MARGIN = 1;

/**
 * The Combat map with the Starting area of each side: the Tiles of its Combatants and those around them that hold no
 * Tile object, so that a Combatant may start right behind one.
 */
function withAreasAround(
  map: CombatMap,
  kinds: PieceKinds,
  drill: Pick<Drill, 'agents' | 'enemies'>,
): CombatMap {
  const layout = layoutOf(map, kinds);
  const rows = map.startingAreas.map((row) => row.split(''));
  const mark = (combatants: readonly DrillCombatant[], side: Side) => {
    for (const combatant of combatants) {
      if (combatant.tile === undefined) {
        continue;
      }
      for (let dy = -AREA_MARGIN; dy <= AREA_MARGIN; dy += 1) {
        for (let dx = -AREA_MARGIN; dx <= AREA_MARGIN; dx += 1) {
          const x = combatant.tile.x + dx;
          const y = combatant.tile.y + dy;
          const row = rows[y];
          if (row !== undefined && x >= 0 && x < row.length && tileObjectAt(layout, at(x, y)) === null) {
            row[x] = STARTING_AREA_LETTERS[side];
          }
        }
      }
    }
  };
  mark(drill.agents, 'agents');
  mark(drill.enemies, 'enemies');
  return { ...map, startingAreas: rows.map((row) => row.join('')) };
}

/** A Drill whose Combat map is bare floor of a size, on which `build` puts its Pieces. */
const built =
  (
    id: string,
    name: string,
    size: { readonly width: number; readonly height: number },
    sides: Pick<Drill, 'agents' | 'enemies'>,
    build: (ground: Ground) => Ground = (ground) => ground,
  ) =>
  (kinds: PieceKinds): CombatMap =>
    build(new Ground(emptyCombatMap(`drill_${id}`, name, size.width, size.height), kinds)).done(sides);

/** Combatants with one Weapon and Facing on some Tiles, each with what `more` adds. */
const squad = (
  weapon: string,
  facing: Facing,
  tiles: readonly TilePosition[],
  more: (index: number) => Partial<DrillCombatant> = () => ({}),
): DrillCombatant[] => tiles.map((tile, index) => ({ weapon, facing, tile, ...more(index) }));

/** Combatants that the seed places, each with one Weapon. */
const placedBySeed = (weapon: string, count: number, stance?: Stance): DrillCombatant[] =>
  Array.from({ length: count }, () => (stance === undefined ? { weapon } : { weapon, stance }));

// Open ground and the Drills that have its sides: 4 Agents to the south and 2 Enemies that Hold position 36 Tiles
// north of them.
const OPEN_SIZE = { width: 24, height: 46 };
const OPEN_SIDES: Pick<Drill, 'agents' | 'enemies'> = {
  agents: squad(RIFLE, 'north', [at(10, 41), at(13, 41), at(10, 43), at(13, 43)]),
  enemies: squad(RIFLE, 'south', [at(10, 5), at(13, 5)], () => ({ stance: 'holdPosition' })),
};

const FOUR_ROOMS_SIDES: Pick<Drill, 'agents' | 'enemies'> = {
  agents: squad(RIFLE, 'north', [at(13, 33), at(16, 33), at(13, 35), at(16, 35)]),
  enemies: squad(RIFLE, 'south', [at(12, 10), at(18, 11)], () => ({ stance: 'holdPosition' })),
};

const FLANK_SIDES: Pick<Drill, 'agents' | 'enemies'> = {
  // The Combatants of a side belong to its two Fire teams in turn, so every second Agent kneels in the eastern half of
  // the row of Sandbags, from where the way round is the shorter one.
  agents: squad(
    RIFLE,
    'north',
    [21, 11, 19, 8, 17, 5, 15, 2].map((x) => at(x, 35)),
    () => ({ kneeling: true }),
  ),
  // Enforcers hit little and take a lot, so that they are not down before one Fire team has got round them.
  enemies: squad(RIFLE, 'south', [at(4, 7), at(8, 7), at(12, 7), at(16, 7)], () => ({
    archetype: 'enforcer_archetype',
    stance: 'holdPosition',
    kneeling: true,
  })),
};

const FALL_BACK_SIDES: Pick<Drill, 'agents' | 'enemies'> = {
  // Each Agent starts so near `fall_back_health_fraction`, 0.35 of its `health`, that one hit mostly brings it below that
  // or down. The Stance of the last is set, so that it stays in the fight once it is hit.
  agents: squad(
    RIFLE,
    'north',
    [at(9, 41), at(12, 41), at(15, 41), at(9, 43), at(12, 43), at(15, 43)],
    (index) => ({ health: 75, ...(index === 5 ? { stance: 'advance' } : {}) }),
  ),
  enemies: squad(RIFLE, 'south', [at(8, 7), at(12, 7), at(16, 7)], () => ({ stance: 'holdPosition' })),
};

const COVERING_FIRE_SIDES: Pick<Drill, 'agents' | 'enemies'> = {
  agents: [
    ...squad(MACHINE_GUN, 'north', [at(8, 31), at(21, 31)], () => ({ stance: 'holdPosition' })),
    ...squad(RIFLE, 'north', [at(12, 33), at(14, 33), at(16, 33), at(18, 33)]),
  ],
  enemies: squad(RIFLE, 'south', [at(11, 8), at(15, 8), at(19, 8)], () => ({
    stance: 'holdPosition',
    kneeling: true,
  })),
};

const AMBUSH_SIDES: Pick<Drill, 'agents' | 'enemies'> = {
  agents: squad(RIFLE, 'north', [at(12, 41), at(14, 41), at(12, 43), at(14, 43)]),
  enemies: squad(SHOTGUN, 'west', [at(22, 15), at(22, 17), at(22, 19)], () => ({
    archetype: 'operative_archetype',
    stance: 'holdPosition',
    kneeling: true,
  })),
};

const SEARCH_SIDES: Pick<Drill, 'agents' | 'enemies'> = {
  agents: squad(RIFLE, 'north', [at(14, 36), at(17, 36), at(14, 38), at(17, 38)]),
  enemies: squad(RIFLE, 'south', [at(8, 11), at(24, 22)], () => ({ stance: 'holdPosition' })),
};

const NERVE_SIDES: Pick<Drill, 'agents' | 'enemies'> = {
  agents: squad(
    RIFLE,
    'north',
    [at(8, 32), at(11, 32), at(14, 32), at(17, 32), at(8, 34), at(11, 34), at(14, 34), at(17, 34)],
    () => ({ archetype: 'recruit_archetype' }),
  ),
  enemies: [
    ...squad(MACHINE_GUN, 'south', [at(12, 8)], () => ({
      archetype: 'cult_leader_archetype',
      stance: 'holdPosition',
      kneeling: true,
    })),
    ...squad(RIFLE, 'south', [at(8, 8), at(16, 8)], () => ({
      archetype: 'initiate_archetype',
      stance: 'holdPosition',
      kneeling: true,
    })),
  ],
};

const CLOSE_QUARTERS_SIDES: Pick<Drill, 'agents' | 'enemies'> = {
  agents: squad(RIFLE, 'north', [at(9, 38), at(11, 38), at(9, 40), at(11, 40)]),
  enemies: [
    { tile: at(9, 16), facing: 'east' as const },
    { tile: at(7, 11), facing: 'west' as const },
    { tile: at(13, 11), facing: 'east' as const },
  ].map((place) => ({
    ...place,
    weapon: COMBAT_PISTOL,
    archetype: 'enforcer_archetype',
    stance: 'holdPosition' as const,
  })),
};

const VILLAGE_SIDES: Pick<Drill, 'agents' | 'enemies'> = {
  agents: squad(RIFLE, 'north', [
    at(12, 35),
    at(15, 35),
    at(18, 35),
    at(21, 35),
    at(24, 35),
    at(27, 35),
    at(15, 37),
    at(24, 37),
  ]),
  enemies: squad(RIFLE, 'south', [
    at(12, 3),
    at(15, 3),
    at(18, 3),
    at(21, 3),
    at(24, 3),
    at(27, 3),
    at(15, 1),
    at(24, 1),
  ]),
};

/** TSIM, Drills: the Drills in the order of the select: those that isolate one behaviour first. */
export const DRILLS: readonly [Drill, ...Drill[]] = [
  {
    id: 'open_ground',
    name: 'Open ground',
    shows:
      'Advancing, the start of Bounding overwatch, Firing positions, Bounds with no cover, Fire teams, and Spacing.',
    plainView: true,
    map: built('open_ground', 'Open ground', OPEN_SIZE, OPEN_SIDES),
    ...OPEN_SIDES,
  },
  {
    id: 'cover_field',
    name: 'Cover field',
    shows: 'Bounds from Sheltered Tile to Sheltered Tile, and the body a Combatant takes behind cover.',
    plainView: true,
    map: built('cover_field', 'Cover field', OPEN_SIZE, OPEN_SIDES, (ground) =>
      ground
        .edges(HALF_WALL, at(8, 35), at(10, 35), 'north')
        .objects(SANDBAGS, at(15, 34), at(16, 34))
        .edges(WALL, at(4, 30), at(5, 30), 'north')
        .edges(HALF_WALL, at(14, 28), at(16, 28), 'north')
        .objects(SANDBAGS, at(6, 24), at(7, 24))
        .edges(WALL, at(17, 22), at(18, 22), 'north')
        .edges(HALF_WALL, at(9, 18), at(11, 18), 'north')
        .objects(SANDBAGS, at(14, 14), at(15, 14))
        .edges(HALF_WALL, at(5, 12), at(7, 12), 'north')
        .edges(WALL, at(19, 10), at(19, 11), 'west')
        .edges(HALF_WALL, at(9, 5), at(14, 5), 'south'),
    ),
    ...OPEN_SIDES,
  },
  {
    id: 'four_rooms',
    name: 'Four rooms',
    shows:
      'The way round Walls, a Lean past a corner, the Field of fire through a window, and going from room to room.',
    plainView: true,
    map: built('four_rooms', 'Four rooms', { width: 30, height: 40 }, FOUR_ROOMS_SIDES, (ground) =>
      ground
        // The outer Walls of the building, which stands on the Tiles from (9, 8) to (20, 19).
        .edges(WALL, at(9, 8), at(20, 8), 'north')
        .edges(WALL, at(9, 19), at(20, 19), 'south')
        .edges(WALL, at(9, 8), at(9, 19), 'west')
        .edges(WALL, at(20, 8), at(20, 19), 'east')
        // The inner Walls that split it into four rooms, each with a Doorway into the next room.
        .edges(WALL, at(15, 8), at(15, 19), 'west')
        .edges(WALL, at(9, 14), at(20, 14), 'north')
        .edges(DOORWAY, at(15, 10), at(15, 10), 'west')
        .edges(DOORWAY, at(15, 17), at(15, 17), 'west')
        .edges(DOORWAY, at(11, 14), at(11, 14), 'north')
        .edges(DOORWAY, at(18, 14), at(18, 14), 'north')
        // A Door and Walls with window on each outer side.
        .edges(DOOR, at(12, 19), at(12, 19), 'south')
        .edges(WALL_WITH_WINDOW, at(10, 19), at(10, 19), 'south')
        .edges(WALL_WITH_WINDOW, at(17, 19), at(18, 19), 'south')
        .edges(DOOR, at(17, 8), at(17, 8), 'north')
        .edges(WALL_WITH_WINDOW, at(11, 8), at(12, 8), 'north')
        .edges(DOOR, at(9, 16), at(9, 16), 'west')
        .edges(WALL_WITH_WINDOW, at(9, 10), at(9, 11), 'west')
        .edges(DOOR, at(20, 11), at(20, 11), 'east')
        .edges(WALL_WITH_WINDOW, at(20, 16), at(20, 17), 'east'),
    ),
    ...FOUR_ROOMS_SIDES,
  },
  {
    id: 'flank',
    name: 'Flank',
    shows:
      'A side that hits little from its cover: both Fire teams shoot from the Sandbags until one is Stalled. That one runs round the Wall to the Flank Tile and shoots from there, while the other keeps the opponents Under fire.',
    plainView: true,
    map: built('flank', 'Flank', { width: 36, height: 42 }, FLANK_SIDES, (ground) =>
      ground
        // The line of Half-walls behind which the Enemies kneel.
        .edges(HALF_WALL, at(3, 7), at(19, 7), 'south')
        // The one long row of Sandbags behind which all the Agents kneel, across open ground from the Enemies.
        .objects(SANDBAGS, at(1, 34), at(21, 34))
        // The Wall past the east end of the Sandbags, which runs north and screens the way round the end of the
        // Half-walls, to a few more of them.
        .edges(WALL, at(24, 10), at(24, 33), 'west')
        .edges(HALF_WALL, at(24, 3), at(24, 9), 'west')
        .objects(CRATE, at(30, 18)),
    ),
    ...FLANK_SIDES,
  },
  {
    id: 'doorway',
    name: 'Doorway',
    shows:
      'The way of the Pathfinder, Pull through one opening, the harm of a way across it, and Spacing at it.',
    plainView: true,
    map: built('doorway', 'Doorway', OPEN_SIZE, OPEN_SIDES, (ground) =>
      ground.edges(WALL, at(0, 23), at(23, 23), 'north').edges(DOORWAY, at(12, 23), at(12, 23), 'north'),
    ),
    ...OPEN_SIDES,
  },
  {
    id: 'fall_back',
    name: 'Fall back',
    shows:
      'Falling back to the Starting area, the Caution of the wounded, and a set Stance that keeps a wounded Combatant in the fight.',
    plainView: true,
    map: built('fall_back', 'Fall back', OPEN_SIZE, FALL_BACK_SIDES, (ground) =>
      ground
        // The Wall round whose ends the Agents go, so that they are far ahead when they are first shot at, and the
        // Half-walls past both ends.
        .edges(WALL, at(4, 28), at(19, 28), 'north')
        .edges(HALF_WALL, at(1, 24), at(3, 24), 'north')
        .edges(HALF_WALL, at(20, 24), at(22, 24), 'north'),
    ),
    ...FALL_BACK_SIDES,
  },
  {
    id: 'covering_fire',
    name: 'Covering fire',
    shows: 'Suppression: two Machine guns that hold the Enemies down while the Rifles come on.',
    map: built('covering_fire', 'Covering fire', { width: 30, height: 38 }, COVERING_FIRE_SIDES, (ground) =>
      ground
        // The Half-walls behind which the Enemies kneel, and those behind which the Machine guns stand.
        .edges(HALF_WALL, at(10, 8), at(20, 8), 'south')
        .edges(HALF_WALL, at(6, 30), at(9, 30), 'north')
        .edges(HALF_WALL, at(20, 30), at(23, 30), 'north')
        // What little cover there is on the way.
        .objects(SANDBAGS, at(13, 23), at(14, 23))
        .objects(SANDBAGS, at(17, 21), at(18, 21))
        .objects(SANDBAGS, at(12, 16), at(13, 16))
        .objects(SANDBAGS, at(17, 15), at(18, 15)),
    ),
    ...COVERING_FIRE_SIDES,
  },
  {
    id: 'ambush',
    name: 'Ambush',
    shows: 'What a side does not know: Enemies beside the way that no Agent has noticed before they shoot.',
    map: built('ambush', 'Ambush', { width: 28, height: 46 }, AMBUSH_SIDES, (ground) =>
      ground
        // The lane, with a gap in its eastern Wall across from the Enemies, who kneel behind Sandbags.
        .edges(WALL, at(10, 2), at(10, 38), 'west')
        .edges(WALL, at(16, 2), at(16, 14), 'east')
        .edges(WALL, at(16, 20), at(16, 38), 'east')
        .objects(SANDBAGS, at(20, 14), at(20, 20)),
    ),
    ...AMBUSH_SIDES,
  },
  {
    id: 'search',
    name: 'Search',
    shows:
      'A side with no Contact that goes from Search Tile to Search Tile, through four houses of which two are empty.',
    map: built('search', 'Search', { width: 32, height: 42 }, SEARCH_SIDES, (ground) =>
      ground
        .house(at(5, 8), at(11, 13), 'south')
        .house(at(20, 7), at(27, 12), 'west')
        .house(at(4, 22), at(10, 27), 'east')
        .house(at(21, 20), at(27, 25), 'north')
        .objects(HEDGE, at(15, 14), at(15, 18))
        .objects(VAN, at(14, 26))
        .objects(CRATE, at(18, 30)),
    ),
    ...SEARCH_SIDES,
  },
  {
    id: 'nerve',
    name: 'Nerve',
    shows: 'Morale and Nerve checks: recruits against an Enemy whose sight alone shakes them.',
    map: built('nerve', 'Nerve', { width: 26, height: 36 }, NERVE_SIDES, (ground) =>
      ground
        .edges(HALF_WALL, at(7, 8), at(17, 8), 'south')
        .edges(HALF_WALL, at(6, 29), at(9, 29), 'north')
        .edges(HALF_WALL, at(14, 29), at(17, 29), 'north')
        .objects(SANDBAGS, at(11, 25), at(12, 25))
        .edges(HALF_WALL, at(5, 22), at(7, 22), 'north')
        .edges(HALF_WALL, at(16, 22), at(18, 22), 'north')
        .objects(SANDBAGS, at(10, 18), at(13, 18))
        .objects(SANDBAGS, at(5, 15), at(6, 15))
        .objects(SANDBAGS, at(17, 15), at(18, 15)),
    ),
    ...NERVE_SIDES,
  },
  {
    id: 'close_quarters',
    name: 'Close quarters',
    shows: 'Blows: Enemies made for hand-to-hand fighting that wait round the corners of a house.',
    map: built(
      'close_quarters',
      'Close quarters',
      { width: 21, height: 44 },
      CLOSE_QUARTERS_SIDES,
      (ground) =>
        ground
          .edges(WALL, at(5, 5), at(15, 5), 'north')
          .edges(WALL, at(5, 16), at(15, 16), 'south')
          .edges(WALL, at(5, 5), at(5, 16), 'west')
          .edges(WALL, at(15, 5), at(15, 16), 'east')
          .edges(WALL, at(5, 8), at(15, 8), 'north')
          .edges(WALL, at(5, 12), at(15, 12), 'north')
          .edges(WALL, at(10, 8), at(10, 11), 'west')
          .edges(DOOR, at(10, 16), at(10, 16), 'south')
          .edges(DOOR, at(6, 12), at(6, 12), 'north')
          .edges(DOOR, at(14, 12), at(14, 12), 'north')
          .edges(DOOR, at(8, 8), at(8, 8), 'north')
          .edges(DOOR, at(12, 8), at(12, 8), 'north'),
    ),
    ...CLOSE_QUARTERS_SIDES,
  },
  {
    id: 'village',
    name: 'Village',
    shows: 'Two sides in Bounding overwatch against each other on mixed ground.',
    map: built('village', 'Village', { width: 40, height: 40 }, VILLAGE_SIDES, (ground) =>
      ground
        .house(at(5, 9), at(11, 13), 'south')
        .house(at(28, 9), at(34, 13), 'west')
        .house(at(5, 25), at(11, 29), 'east')
        .house(at(28, 25), at(34, 29), 'north')
        .edges(FENCE, at(1, 19), at(12, 19), 'north')
        .edges(FENCE, at(27, 21), at(38, 21), 'north')
        .objects(HEDGE, at(16, 16), at(16, 22))
        .objects(HEDGE, at(23, 18), at(23, 24))
        .objects(SEDAN, at(18, 11))
        .objects(HATCHBACK, at(17, 27))
        .objects(VAN, at(2, 33))
        .objects(CRATE, at(31, 5))
        .objects(CRATE, at(8, 33)),
    ),
    ...VILLAGE_SIDES,
  },
  {
    id: 'compound',
    name: 'Compound',
    shows: 'An assault on buildings that are held.',
    map: { content: 'compound' },
    agents: placedBySeed(RIFLE, 8),
    enemies: placedBySeed(RIFLE, 6, 'holdPosition'),
  },
  {
    id: 'town_block',
    name: 'Town block',
    shows: 'A larger fight among buildings.',
    map: { content: 'town_block' },
    agents: placedBySeed(RIFLE, 8),
    enemies: placedBySeed(RIFLE, 8),
  },
];

/** TSIM, Tactics panel, Setup: the Drill select opens at the first Drill. */
export const OPENING_DRILL = DRILLS[0].id;

/** The Drill of an identifier, or the first one where no Drill has it. */
export const drillOf = (id: string): Drill => DRILLS.find((drill) => drill.id === id) ?? DRILLS[0];

/** The Combat map of a Drill: the one it builds, or the CombatMap of the Game build it names; null where none has it. */
export function drillMap(drill: Drill, kinds: PieceKinds, builtIn: readonly CombatMap[]): CombatMap | null {
  return typeof drill.map === 'function'
    ? drill.map(kinds)
    : (builtIn.find((item) => item.id === (drill.map as { readonly content: string }).content) ?? null);
}

/** TSIM, Drills: the name of a Combatant of a Drill, e.g. "Agent 3" or "Enemy 1". */
export const drillName = (side: Side, index: number): string =>
  `${side === 'agents' ? 'Agent' : 'Enemy'} ${index + 1}`;

/** TSIM, Drills: the Combatant archetype of a Combatant of each side where the Drill names none: a trained soldier. */
const DRILL_ARCHETYPES: Readonly<Record<Side, string>> = {
  agents: 'regular_archetype',
  enemies: 'soldier_archetype',
};

/** TSIM, Drills: the Armor of a Combatant of each side, which gives none: nobody in a Drill wears any. */
const DRILL_CLOTHING: Readonly<Record<Side, string>> = {
  agents: 'standard_uniform',
  enemies: 'basic_clothing',
};

/** TSIM, Drills: the Combatant archetype of a Combatant of a Drill. */
function drillArchetype(content: SetupContent, side: Side, combatant: DrillCombatant): CombatantArchetypeGdr {
  const id = combatant.archetype ?? DRILL_ARCHETYPES[side];
  const archetype = content.archetypes.find((item) => item.id === id);
  if (archetype === undefined) {
    throw new Error(`The Game build has no Combatant archetype ${id}.`);
  }
  return archetype;
}

/** TSIM, Drills: the current health of a Combatant: all of its `health`, or the share of it that the Drill says. */
const drillHealth = (archetype: CombatantArchetypeGdr, combatant: DrillCombatant): number =>
  Math.max(1, Math.floor((archetype.attributes.health * (combatant.health ?? 100)) / 100));

/**
 * TSIM, Tactics panel, Setup: a line of a Combatant of a Drill, e.g. "Agent 2 · Recruit · Rifle · 28 / 28 · Hold
 * position".
 */
export interface DrillLine {
  readonly name: string;
  /** The `name` and the `description` of its Combatant archetype. */
  readonly archetype: string;
  readonly description: string;
  readonly weapon: string;
  readonly health: string;
  readonly stance: Stance | null;
}

export const drillLines = (content: SetupContent, drill: Drill, side: Side): DrillLine[] =>
  drill[side].map((combatant, index) => {
    const archetype = drillArchetype(content, side, combatant);
    return {
      name: drillName(side, index),
      archetype: archetype.name,
      description: archetype.description,
      weapon: content.weapons.find((item) => item.id === combatant.weapon)?.name ?? combatant.weapon,
      health: `${drillHealth(archetype, combatant)} / ${archetype.attributes.health}`,
      stance: combatant.stance ?? null,
    };
  });

/** TSIM, Tactics panel, Setup: what the setup sets of the Tactical combat of a Drill. */
export interface DrillFight {
  readonly seed: string;
  readonly plainView: boolean;
  readonly values: TacticsValues;
}

/**
 * TSIM, Tactics panel, Setup, Place: the setup of the Tactical combat of a Drill on its Combat map, with a Decision
 * trace and with the Tactics values, whose Combatant archetypes are those of `content`.
 */
export function drillSetup(
  content: SetupContent,
  drill: Drill,
  map: CombatMap,
  fight: DrillFight,
): TacticalCombatSetup {
  const side = (which: Side): readonly TacticalCombatantSetup[] =>
    drill[which].map((combatant, index) => {
      const archetype = drillArchetype(content, which, combatant);
      return {
        ...combatantOfArchetype(archetype, drillName(which, index)),
        weapon: combatant.weapon,
        armor: DRILL_CLOTHING[which],
        explosives: {},
        currentHealth: drillHealth(archetype, combatant),
      };
    });
  return {
    map,
    agents: side('agents'),
    enemies: side('enemies'),
    seed: fight.seed,
    plainView: fight.plainView,
    trace: true,
    aiParameters: fight.values.ai,
    detectionParameters: fight.values.detection,
    strainParameters: fight.values.strain,
  };
}

/**
 * TSIM, Tactics panel, Setup, Place: the Place inputs that put each Combatant on its Tile with its Facing. Start drew
 * the Tiles the Combatants stand on, so a Combatant may stand on the Tile of another: each is put down only once its
 * Tile is free, and where each of those left waits for another, one steps aside first to a Tile of the Starting area of
 * its side that no Combatant stands on and none is put down on.
 */
export function drillPlaceInputs(drill: Drill, state: TacticalCombatState): TacticalInput[] {
  type Place = Extract<TacticalInput, { kind: 'place' }>;
  const pending: { readonly side: Side; readonly input: Place }[] = [];
  for (const side of ['agents', 'enemies'] as const) {
    const ids = state.combatants.filter((item) => item.side === side).map((item) => item.id);
    drill[side].forEach((combatant, index) => {
      const id = ids[index];
      if (id !== undefined && combatant.tile !== undefined) {
        pending.push({
          side,
          input: {
            kind: 'place',
            combatant: id,
            tile: combatant.tile,
            facing: combatant.facing ?? 'north',
            ...(combatant.kneeling === true ? { kneeling: true } : {}),
          },
        });
      }
    });
  }
  const keyOf = (tile: TilePosition): string => `${tile.x},${tile.y}`;
  const standing = new Map(state.combatants.map((item) => [keyOf(item.tile), item.id]));
  const tileOf = new Map(state.combatants.map((item) => [item.id, keyOf(item.tile)]));
  const inputs: TacticalInput[] = [];
  const put = (input: Place): void => {
    standing.delete(tileOf.get(input.combatant) ?? '');
    standing.set(keyOf(input.tile), input.combatant);
    tileOf.set(input.combatant, keyOf(input.tile));
    inputs.push(input);
  };
  while (pending.length > 0) {
    const free = pending.findIndex(({ input }) => {
      const there = standing.get(keyOf(input.tile));
      return there === undefined || there === input.combatant;
    });
    const [placed] = free >= 0 ? pending.splice(free, 1) : [];
    if (placed !== undefined) {
      put(placed.input);
      continue;
    }
    // Each waits for another: one that stands on the Tile of another steps aside.
    const targets = new Set(pending.map(({ input }) => keyOf(input.tile)));
    const aside = pending.find(({ input }) => targets.has(tileOf.get(input.combatant) ?? ''));
    const { width, height, startingAreas } = state.map;
    let spare: TilePosition | undefined;
    for (let y = 0; y < height && spare === undefined && aside !== undefined; y += 1) {
      for (let x = 0; x < width && spare === undefined; x += 1) {
        const tile = { x, y };
        if (
          startingAreas[y]?.[x] === STARTING_AREA_LETTERS[aside.side] &&
          !standing.has(keyOf(tile)) &&
          !targets.has(keyOf(tile))
        ) {
          spare = tile;
        }
      }
    }
    if (aside === undefined || spare === undefined) {
      // No Tile to step aside to: the inputs left are made as they are, and the first of them is rejected.
      inputs.push(...pending.map(({ input }) => input));
      break;
    }
    put({ kind: 'place', combatant: aside.input.combatant, tile: spare, facing: aside.input.facing });
  }
  return inputs;
}

/**
 * TSIM, Tactics panel, Placement, Begin: the Set Stance input of each Combatant whose Stance the Drill sets, and the
 * Set Tactical AI input of each side the Tactical AI does not play.
 */
export function drillBeginInputs(drill: Drill, state: TacticalCombatState): TacticalInput[] {
  const inputs: TacticalInput[] = [];
  for (const side of ['agents', 'enemies'] as const) {
    const ids = state.combatants.filter((item) => item.side === side).map((item) => item.id);
    drill[side].forEach((combatant, index) => {
      const id = ids[index];
      if (id !== undefined && combatant.stance !== undefined) {
        inputs.push({ kind: 'setStance', combatant: id, stance: combatant.stance });
      }
    });
  }
  for (const side of drill.byHand ?? []) {
    inputs.push({ kind: 'setTacticalAi', side, on: false });
  }
  return inputs;
}
