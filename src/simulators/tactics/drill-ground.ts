/**
 * TSIM, Drills: what a Drill is, and the ground on which one is fought: a Combat map that a Drill builds of the kinds of
 * Piece of the Game build. The Starting area of each side holds the Tiles of its Combatants and those around them that
 * hold no Tile object. Nothing here reads a browser.
 */
import {
  EMPTY_LETTER,
  SIDES,
  STARTING_AREA_LETTERS,
  STARTING_AREA_MIN_TILES,
  edgeOf,
  emptyCombatMap,
  layoutOf,
  tileObjectAt,
  withEdgePiece,
  withTileObject,
  type CombatMap,
  type Attributes,
  type Direction,
  type Facing,
  type PieceKinds,
  type Side,
  type Stance,
  type TacticalAiRules,
  type TacticalCombatantSetup,
  type TilePosition,
} from '../../engine/index.ts';

/** TSIM, Drills: one Combatant of a Drill. */
export interface DrillCombatant {
  readonly weapon: string;
  /** The identifier of their Combatant archetype; where the Drill names none they are a trained soldier. */
  readonly archetype?: string;
  /**
   * Their level in every Attribute, in hundredths, where it is not that of their archetype, e.g. that of an Agent who
   * has survived Missions.
   */
  readonly level?: number;
  /** The Attributes in which their level is another than that, each in hundredths of a level. */
  readonly attributes?: Readonly<Partial<Attributes>>;
  /** Their current Health as a share of the most they can have, in hundredths; all of it where the Drill says nothing. */
  readonly health?: number;
  /** Its Tile and Facing; where the Drill names none, the seed places it in the Starting area of its side. */
  readonly tile?: TilePosition;
  readonly facing?: Facing;
  /** The Stance a Set Stance input of Begin gives it; none where the Drill sets none. */
  readonly stance?: Stance;
  /** The Tile that its Stance names, where it names one. */
  readonly stanceTile?: TilePosition;
  readonly kneeling?: boolean;
  readonly lean?: Direction;
  /**
   * What they have in place of what a Drill gives a Combatant of their Combatant archetype, e.g. an Armor, Explosives,
   * their exact current health, or their exhaustion.
   */
  readonly own?: Partial<Omit<TacticalCombatantSetup, 'weapon'>>;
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
  /** Whether the Agents' side fights to the end, so that the fight is not over once one of a few has fallen. */
  readonly toTheEnd?: boolean;
  /**
   * Whether each Combatant without Hold position starts on its Tile only on the seed "1", and on each other seed on it or
   * on one of the Tiles around it, so that every seed is another situation and not only another run of luck.
   */
  readonly strays?: boolean;
  /** The values of the TacticalAiParameters that differ in it, e.g. that a Holding Combatant does not leave its Tile. */
  readonly ai?: Partial<TacticalAiRules>;
}

export const RIFLE = 'rifle';
export const MACHINE_GUN = 'machine_gun';
export const SHOTGUN = 'shotgun';
export const COMBAT_PISTOL = 'combat_pistol';

/** The kinds of Piece of the Game build that the Drills build their ground of. */
export const WALL = 'wall';
export const HALF_WALL = 'half_wall';
export const WALL_WITH_WINDOW = 'wall_with_window';
export const DOOR = 'door';
export const DOORWAY = 'doorway';
export const SANDBAGS = 'sandbags';
export const FENCE = 'fence';
export const HEDGE = 'hedge';
export const SEDAN = 'sedan';
export const HATCHBACK = 'hatchback';
export const VAN = 'van';
export const CRATE = 'crate';

export const at = (x: number, y: number): TilePosition => ({ x, y });

/** A Combat map being built: each step returns the next one. */
export class Ground {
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

  /** A Piece on the `direction` side of one Tile, in place of what is there, e.g. a Door in a Wall. */
  edge(kind: string, tile: TilePosition, direction: Direction): this {
    return this.edges(kind, tile, tile, direction);
  }

  /** Walls all round the Tiles from `from` to `to`, with no opening. */
  room(from: TilePosition, to: TilePosition): this {
    return this.edges(WALL, from, at(to.x, from.y), 'north')
      .edges(WALL, at(from.x, to.y), to, 'south')
      .edges(WALL, from, at(from.x, to.y), 'west')
      .edges(WALL, at(to.x, from.y), to, 'east');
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
export const AREA_MARGIN = 1;

/** No Starting area reaches further from the Combatants of its side, however little room there is round them. */
const AREA_MARGIN_MAX = 12;

/**
 * The Combat map with the Starting area of each side: the Tiles of its Combatants and those around them that hold no
 * Tile object, so that a Combatant may start right behind one. A Tile on which a Combatant starts belongs to their side,
 * also right beside an opponent. Where a side has too few Tiles for a Starting area, it gets more of those of no side.
 */
export function withAreasAround(
  map: CombatMap,
  kinds: PieceKinds,
  drill: Pick<Drill, 'agents' | 'enemies'>,
): CombatMap {
  const layout = layoutOf(map, kinds);
  const rows = map.startingAreas.map((row) => row.split(''));
  /** Gives a side the Tiles up to so many Tiles from its Combatants: any, or only those that `of` says. */
  const mark = (side: Side, margin: number, of: (letter: string | undefined) => boolean = () => true) => {
    for (const { tile } of drill[side]) {
      for (let dy = -margin; tile !== undefined && dy <= margin; dy += 1) {
        for (let dx = -margin; dx <= margin; dx += 1) {
          const x = tile.x + dx;
          const y = tile.y + dy;
          const row = rows[y];
          if (
            row !== undefined &&
            x >= 0 &&
            x < row.length &&
            of(row[x]) &&
            tileObjectAt(layout, at(x, y)) === null
          ) {
            row[x] = STARTING_AREA_LETTERS[side];
          }
        }
      }
    }
  };
  for (const margin of [AREA_MARGIN, 0]) {
    for (const side of SIDES) {
      mark(side, margin);
    }
  }
  for (let margin = AREA_MARGIN + 1; margin <= AREA_MARGIN_MAX; margin += 1) {
    for (const side of SIDES) {
      if (
        rows.flat().filter((letter) => letter === STARTING_AREA_LETTERS[side]).length <
        STARTING_AREA_MIN_TILES
      ) {
        mark(side, margin, (letter) => letter === EMPTY_LETTER);
      }
    }
  }
  return { ...map, startingAreas: rows.map((row) => row.join('')) };
}

/** A Drill whose Combat map is bare floor of a size, on which `build` puts its Pieces. */
export const built =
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
export const squad = (
  weapon: string,
  facing: Facing,
  tiles: readonly TilePosition[],
  more: (index: number) => Partial<DrillCombatant> = () => ({}),
): DrillCombatant[] => tiles.map((tile, index) => ({ weapon, facing, tile, ...more(index) }));

/** Combatants that the seed places, each with one Weapon. */
export const placedBySeed = (weapon: string, count: number, stance?: Stance): DrillCombatant[] =>
  Array.from({ length: count }, () => (stance === undefined ? { weapon } : { weapon, stance }));
