/**
 * TREC, Cut-outs: a Drill made from one moment of a Tactical combat, e.g. the moment of a Flag: the ground round those it
 * is about, with everybody on it who is Able to fight, as they stand, are hurt, are tired, and are equipped at that
 * moment. It is a Tactical combat that begins there, so it holds nothing of what happened before: neither what the sides
 * know of each other, nor their Morale damage, their Composure damage, their Tactical orders, and what is on fire. The
 * Tactics simulator fights it, and `npm run ai:flag` writes it as code. Nothing here reads a browser.
 */
import {
  ATTRIBUTES,
  EMPTY_LETTER,
  LEVEL_DEFAULT,
  SIDES,
  allAt,
  combatMapProblems,
  combatantOfArchetype,
  deepEqual,
  otherSide,
  tacticalSetupSeedOf,
  tilesFilled,
  withEdgePiece,
  type Attributes,
  type CombatMap,
  type PieceCatalog,
  type Result,
  type Side,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalCombatantSetup,
  type TilePosition,
} from '../../engine/index.ts';
import { kindOfName } from '../../simulators/recordings/recording.ts';
import { withAreasAround, type Drill, type DrillCombatant } from '../../simulators/tactics/drill-ground.ts';
import type { SetupContent } from '../../simulators/team-rows.ts';
import type { CameraState } from '../tactical-combat/camera.ts';
import { ableToFight, timeUnitsText } from '../tactical-combat/combat-model.ts';

/** The identifier of the Drill that a Cut-out is, which no other Drill has. */
const CUT_OUT_ID = 'cut_out';

/** How many Tiles of ground a Cut-out has round those it is about, unless it is asked for more or fewer. */
const CUT_OUT_MARGIN = 6;

/** How many of the known opponents of each Combatant it is about it reaches to, the nearest first, and how far. */
const OPPONENTS = 3;
const REACH = 24;

/** What a Cut-out is about. */
interface CutOutAbout {
  /** Combatants by their identifiers, e.g. those selected at a Flag. */
  readonly combatants?: readonly string[];
  /** A Tile and a number of Tiles round it, e.g. what the Map view showed; read where no such Combatant is left. */
  readonly near?: { readonly x: number; readonly y: number; readonly tiles: number } | null;
  /** How many Tiles of ground it has round them. */
  readonly margin?: number;
}

export interface CutOut {
  readonly drill: Drill;
  readonly map: CombatMap;
  /** Where the Tile (0, 0) of its Combat map lies on that of the Tactical combat. */
  readonly from: TilePosition;
  /** Who of the Tactical combat is on it, in the order of its sides. */
  readonly taken: Readonly<Record<Side, readonly TacticalCombatant[]>>;
}

/** The Tile that a camera looks at, and how many Tiles round it are well in its view. */
export const lookedAt = (camera: CameraState | null): NonNullable<CutOutAbout['near']> | null =>
  camera === null
    ? null
    : {
        x: Math.floor(camera.targetX),
        y: Math.floor(camera.targetZ),
        tiles: Math.floor(camera.viewHeight / 2),
      };

const distance = (a: TilePosition, b: TilePosition): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Whom a Cut-out is about: those asked for who are Able to fight, or those near a Tile, unless that is most of them all,
 * as where the whole Combat map is in view, or those in the fight.
 */
function aboutWhom(
  able: readonly TacticalCombatant[],
  { combatants = [], near = null }: CutOutAbout,
): readonly TacticalCombatant[] {
  const inView = near === null ? [] : able.filter(({ tile }) => distance(tile, near) <= near.tiles);
  const choices = [
    able.filter(({ id }) => combatants.includes(id)),
    2 * inView.length > able.length ? [] : inView,
    able.filter(({ spotted }) => spotted),
  ];
  return choices.find((chosen) => chosen.length > 0) ?? able;
}

/** The opponents that matter to a Combatant: the nearest that their side knows of, or, without any, the nearest. */
function opponentsOf(
  { side, tile }: TacticalCombatant,
  able: readonly TacticalCombatant[],
): readonly TacticalCombatant[] {
  const others = able
    .filter((other) => other.side === otherSide(side))
    .sort((a, b) => distance(a.tile, tile) - distance(b.tile, tile));
  const known = others.filter((other) => other.spotted || other.contact !== null);
  const near = known.filter((other) => distance(other.tile, tile) <= REACH);
  return near.length > 0 ? near.slice(0, OPPONENTS) : (known.length > 0 ? known : others).slice(0, 1);
}

type CombatMapObject = CombatMap['objects'][number];

/** A rectangle of Tiles, by its first and its last column and row. */
interface Box {
  readonly west: number;
  readonly east: number;
  readonly north: number;
  readonly south: number;
}

const boxRound = (tiles: readonly TilePosition[], margin: number, { width, height }: CombatMap): Box => {
  const xs = tiles.map(({ x }) => x);
  const ys = tiles.map(({ y }) => y);
  return {
    west: Math.max(0, Math.min(...xs) - margin),
    east: Math.min(width - 1, Math.max(...xs) + margin),
    north: Math.max(0, Math.min(...ys) - margin),
    south: Math.min(height - 1, Math.max(...ys) + margin),
  };
};

export const isIn = ({ west, east, north, south }: Box, { x, y }: TilePosition): boolean =>
  x >= west && x <= east && y >= north && y <= south;

/** The Tiles that a Tile object of a Combat map fills. */
const filledBy = (object: CombatMapObject, pieces: PieceCatalog): readonly TilePosition[] => {
  const kind = pieces.kind(object.kind);
  return kind === null ? [{ x: object.x, y: object.y }] : tilesFilled(kind, object, object.turns);
};

/** The box grown until it cuts no Tile object in two. */
function wholeObjects(box: Box, map: CombatMap, pieces: PieceCatalog): Box {
  const objects = map.objects.map((object) => filledBy(object, pieces));
  let grown = box;
  for (;;) {
    const cut = objects.filter(
      (tiles) => tiles.some((tile) => isIn(grown, tile)) && !tiles.every((tile) => isIn(grown, tile)),
    );
    if (cut.length === 0) {
      return grown;
    }
    const all = boxRound(cut.flat(), 0, map);
    grown = {
      west: Math.min(grown.west, all.west),
      east: Math.max(grown.east, all.east),
      north: Math.min(grown.north, all.north),
      south: Math.max(grown.south, all.south),
    };
  }
}

/**
 * The Combat map as it stands in a state: with a Doorway or what else a Door opens as where a Door is open, and without
 * the Pieces that have fallen. A Piece of which only a part is broken stands whole, and so does a Tile object whose Tile
 * nobody could reach, e.g. a Crate among Crates, since a Combat map with such a Tile is not valid.
 */
function mapNow({ map, openDoors, broken }: TacticalCombatState, pieces: PieceCatalog): CombatMap {
  let now = map;
  const lettersOf = (edge: { line: 'north' | 'west'; x: number; y: number }) =>
    (edge.line === 'north' ? map.northEdges : map.westEdges)[edge.y]?.[edge.x];
  const kindOn = (edge: Parameters<typeof lettersOf>[0]): string | null =>
    map.edgePieces.find(({ letter }) => letter === lettersOf(edge))?.kind ?? null;
  for (const edge of openDoors) {
    const opened = pieces.kind(kindOn(edge) ?? '')?.opensAs ?? null;
    if (opened !== null) {
      now = withEdgePiece(now, edge, { kind: opened, variant: null });
    }
  }
  const isGone = (kind: string | null, columns: readonly number[]): boolean =>
    kind !== null && 2 * columns.length > pieces.form(kind).columns.length;
  const fallen: CombatMapObject[] = [];
  for (const piece of broken) {
    if ('edge' in piece) {
      if (isGone(kindOn(piece.edge), piece.columns)) {
        now = withEdgePiece(now, piece.edge, null);
      }
    } else {
      const { x, y } = piece.tile;
      const object = map.objects.find((each) => each.x === x && each.y === y);
      if (object !== undefined && isGone(object.kind, piece.columns)) {
        fallen.push(object);
      }
    }
  }
  const without = (gone: readonly CombatMapObject[]): CombatMap => ({
    ...now,
    objects: map.objects.filter((object) => !gone.includes(object)),
  });
  const closedIn = combatMapProblems(without(fallen), pieces).flatMap(({ kind, tiles }) =>
    kind === 'oneGround' ? tiles : [],
  );
  return without(
    fallen.filter(
      (object) =>
        !filledBy(object, pieces).some((tile) => closedIn.some(({ x, y }) => x === tile.x && y === tile.y)),
    ),
  );
}

/**
 * The piece of a Combat map in a box. Where the box does not reach the rim, one row or column of bare floor goes round
 * it, so that every Tile of it is still reached from every other, also where the way led over ground that is cut off.
 */
function pieceOf(map: CombatMap, box: Box, name: string): { map: CombatMap; from: TilePosition } {
  const { west, east, north, south } = box;
  const rim = {
    west: west > 0 ? 1 : 0,
    east: east < map.width - 1 ? 1 : 0,
    north: north > 0 ? 1 : 0,
    south: south < map.height - 1 ? 1 : 0,
  };
  const wide = east - west + 1;
  const high = south - north + 1;
  const width = rim.west + wide + rim.east;
  const height = rim.north + high + rim.south;
  const from = { x: west - rim.west, y: north - rim.north };
  const bare = (count: number): string => EMPTY_LETTER.repeat(count);
  /** Rows of characters for the Tiles, or, with `more` 1, for the Edges, of which there is one more than of Tiles. */
  const rows = (texts: readonly string[], moreRows: 0 | 1, moreColumns: 0 | 1): string[] =>
    Array.from({ length: height + moreRows }, (_, row) => {
      const inside = row >= rim.north && row < rim.north + high + moreRows;
      const text = inside ? texts[row + from.y]?.slice(west, east + 1 + moreColumns) : undefined;
      return `${bare(rim.west)}${text ?? bare(wide + moreColumns)}${bare(rim.east)}`;
    });
  const within = (x: number, y: number, w: number, d: number): boolean =>
    isIn(box, { x, y }) && isIn(box, { x: x + w - 1, y: y + d - 1 });
  return {
    from,
    map: {
      ...map,
      id: CUT_OUT_ID,
      name,
      width,
      height,
      northEdges: rows(map.northEdges, 1, 0),
      westEdges: rows(map.westEdges, 0, 1),
      ground: rows(map.ground, 0, 0),
      startingAreas: Array.from({ length: height }, () => bare(width)),
      // The box cuts no Tile object in two, so one whose north-west Tile is in it is in it whole.
      objects: map.objects
        .filter((object) => isIn(box, object))
        .map((object) => ({ ...object, x: object.x - from.x, y: object.y - from.y })),
      roofs: map.roofs
        .filter((roof) => within(roof.x, roof.y, roof.width, roof.depth))
        .map((roof) => ({ ...roof, x: roof.x - from.x, y: roof.y - from.y })),
    },
  };
}

/** The Combatant archetype that is named as a Combatant is, or, where none is, one that has their level. */
function archetypeOf(content: SetupContent, { name, attributes }: TacticalCombatantSetup) {
  const kind = kindOfName(name);
  return (
    content.archetypes.find((each) => each.name === kind) ??
    content.archetypes.find((each) => deepEqual(combatantOfArchetype(each, name).attributes, attributes))
  );
}

/** What a Drill says of the Attributes of a Combatant whose Combatant archetype gives them the level `given`. */
function levelsOf(attributes: Attributes, given: number): Pick<DrillCombatant, 'level' | 'attributes'> {
  const [first] = ATTRIBUTES;
  const isAlike = ATTRIBUTES.every((attribute) => attributes[attribute] === attributes[first]);
  const level = isAlike ? attributes[first] : given;
  const others = ATTRIBUTES.filter((attribute) => attributes[attribute] !== level);
  return {
    ...(level === given ? {} : { level }),
    ...(others.length === 0
      ? {}
      : { attributes: Object.fromEntries(others.map((attribute) => [attribute, attributes[attribute]])) }),
  };
}

/** One Combatant of a Cut-out: `began` is what they began the Tactical combat as. */
function cutCombatant(
  content: SetupContent,
  combatant: TacticalCombatant,
  began: TacticalCombatantSetup,
  { map, from }: Pick<CutOut, 'map' | 'from'>,
): DrillCombatant {
  const { tile, facing, kneeling, lean, stanceChoice, stanceGiven, currentArmor, effectiveArmor } = combatant;
  const moved = ({ x, y }: TilePosition): TilePosition => ({ x: x - from.x, y: y - from.y });
  const archetype = archetypeOf(content, began);
  const { weapon, attributes, terror, ...rest } = began;
  const stanceTile = stanceGiven === null || stanceGiven.tile === null ? null : moved(stanceGiven.tile);
  const onMap =
    stanceTile !== null &&
    isIn({ west: 0, east: map.width - 1, north: 0, south: map.height - 1 }, stanceTile);
  return {
    weapon,
    ...(archetype === undefined ? {} : { archetype: archetype.id }),
    ...levelsOf({ ...allAt(LEVEL_DEFAULT), ...attributes }, archetype?.level ?? LEVEL_DEFAULT),
    tile: moved(tile),
    facing,
    ...(kneeling ? { kneeling } : {}),
    ...(lean === null ? {} : { lean }),
    // A Stance that the Tactical AI chose is left to it.
    ...(stanceChoice === null ? {} : { stance: stanceChoice }),
    ...(onMap ? { stanceTile } : {}),
    own: {
      ...rest,
      ...(archetype?.terror === (terror ?? 0) ? {} : { terror: terror ?? 0 }),
      explosives: combatant.explosives,
      currentHealth: combatant.healthHundredths / 100,
      exhaustion: combatant.exhaustionHundredths / 100,
      ...(currentArmor < effectiveArmor ? { effectiveArmor: currentArmor } : {}),
    },
  };
}

const isAble = (combatant: TacticalCombatant): boolean => ableToFight(combatant) && !combatant.unconscious;

/** The ground of a moment: whom it is about, the Combat map as it then stands, and the piece of it round them. */
export interface GroundAbout {
  readonly whom: readonly TacticalCombatant[];
  readonly map: CombatMap;
  readonly box: Box;
}

/** The ground round those whom a Cut-out of the moment at which a Tactical combat stands is about. */
export function groundAbout(
  state: TacticalCombatState,
  about: CutOutAbout,
  pieces: PieceCatalog,
): GroundAbout {
  const able = state.combatants.filter(isAble);
  const whom = aboutWhom(able.length === 0 ? state.combatants : able, about);
  const round = [...whom, ...whom.flatMap((combatant) => opponentsOf(combatant, able))];
  const map = mapNow(state, pieces);
  const tiles = round.map(({ tile }) => tile);
  return { whom, map, box: wholeObjects(boxRound(tiles, about.margin ?? CUT_OUT_MARGIN, map), map, pieces) };
}

/** Makes the Cut-out of the moment at which a Tactical combat stands. */
export function cutOutOf(
  state: TacticalCombatState,
  about: CutOutAbout,
  { content, pieces }: { readonly content: SetupContent; readonly pieces: PieceCatalog },
): Result<CutOut> {
  const refused = (message: string): Result<CutOut> => ({
    ok: false,
    error: { code: 'rejected', message, reason: null },
  });
  const held = tacticalSetupSeedOf(state);
  if (!held.ok) {
    return held;
  }
  const able = state.combatants.filter(isAble);
  if (SIDES.some((side) => !able.some((combatant) => combatant.side === side))) {
    return refused('Only one side is still Able to fight at this moment.');
  }
  const { map: standing, box } = groundAbout(state, about, pieces);
  const name = `${state.map.name}, ${timeUnitsText(state.time)} TU`;
  const cut = pieceOf(standing, box, name);
  const onIt = able.filter(({ tile }) => isIn(box, tile));
  const sideOf = <T>(side: Side, read: (combatant: TacticalCombatant) => T): T[] =>
    onIt.filter((combatant) => combatant.side === side).map(read);
  const all = { agents: [] as TacticalCombatant[], enemies: [] as TacticalCombatant[] };
  for (const combatant of state.combatants) {
    all[combatant.side].push(combatant);
  }
  const combatantsOf = (side: Side): DrillCombatant[] =>
    sideOf(side, (combatant) => {
      const began = held.value[side][all[side].indexOf(combatant)];
      return began === undefined ? null : cutCombatant(content, combatant, began, cut);
    }).filter((combatant) => combatant !== null);
  const sides = { agents: combatantsOf('agents'), enemies: combatantsOf('enemies') };
  const map = withAreasAround(cut.map, pieces, sides);
  const { aiParameters } = held.value.values;
  const byHand = SIDES.filter((side) => !state.aiOn[side]);
  return {
    ok: true,
    autosaveFailures: [],
    value: {
      map,
      from: cut.from,
      taken: { agents: sideOf('agents', (each) => each), enemies: sideOf('enemies', (each) => each) },
      drill: {
        id: CUT_OUT_ID,
        name,
        shows: `The moment ${timeUnitsText(state.time)} TU of a Tactical combat on ${state.map.name}.`,
        plainView: state.plainView,
        map: () => map,
        ...sides,
        ...(byHand.length === 0 ? {} : { byHand }),
        ...(state.aiMayRetreat ? {} : { toTheEnd: true }),
        ...(aiParameters === undefined ? {} : { ai: aiParameters }),
      },
    },
  };
}
