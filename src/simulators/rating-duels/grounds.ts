/**
 * CREVAL, List of the Rating duels: each with its small Combat map, where the two begin, what each of them does by its Fixed
 * behaviour, and the way that they go. Only the Game designer changes the list, the distances, and the Fixed behaviours.
 * The drawings of the specification show the same maps. Nothing here reads a browser.
 */
import type { Facing, TilePosition } from '../../engine/index.ts';
import { HALF_WALL, WALL, at, type Ground } from '../tactics/drill-ground.ts';

/** CREVAL, Fixed behaviours. */
type FixedBehaviour =
  | 'standAndShoot'
  | 'kneelAndShoot'
  | 'throwThenShoot'
  | 'walkAndLook'
  | 'keepWatch'
  | 'creepUp'
  | 'comeRoundTheCorner'
  | 'strike'
  | 'runToCover';

/** CREVAL: the six groups of the list. */
export const DUEL_GROUPS = {
  inTheOpen: 'In the open',
  behindHalfWalls: 'Behind half-walls',
  withExplosives: 'With Explosives',
  unnoticed: 'Unnoticed',
  atCloseQuarters: 'At close quarters',
  tired: 'Tired and out of breath',
} as const;
export type DuelGroup = keyof typeof DUEL_GROUPS;

/** What one of the two does, and from where. */
export interface DuelPart {
  readonly tile: TilePosition;
  readonly facing: Facing;
  readonly does: FixedBehaviour;
  /** Whether they are Kneeling from the start. */
  readonly kneeling?: boolean;
  /** The Tiles to which they go one after another, by whichever way is the shortest. */
  readonly way?: readonly TilePosition[];
  /** Where they expect the other before they have noticed them; where the other begins, when absent. */
  readonly expects?: TilePosition;
}

export interface RatingDuel {
  readonly id: string;
  readonly name: string;
  readonly group: DuelGroup;
  readonly size: { readonly width: number; readonly height: number };
  readonly build: (ground: Ground) => Ground;
  /** The one who begins at the left, or at the bottom, and the other. */
  readonly parts: readonly [DuelPart, DuelPart];
  /** Whether the two do different things, so that it is fought again with the parts exchanged. */
  readonly isUneven?: true;
  /**
   * Whether the two may overlook each other. In every other one both are in Plain view: whoever stands still makes nobody
   * look again, so two who have overlooked each other at the start would wait for ever.
   */
  readonly canOverlook?: true;
  /** The exhaustion with which both begin, in points, in place of their own. */
  readonly exhaustion?: number;
}

const BARE = (ground: Ground): Ground => ground;

/** CREVAL, In the open and Behind half-walls: how many Tiles the two are apart. */
export const DISTANCES = [
  { id: 'near', name: 'Near', apart: 6 },
  { id: 'middle', name: 'Middle', apart: 12 },
  { id: 'far', name: 'Far', apart: 20 },
] as const;

/** Two who face each other along a row, with one Tile of floor behind each, and with a half-wall before each or without. */
function faceToFace(
  apart: number,
  does: FixedBehaviour,
  halfWalls: boolean,
): Pick<RatingDuel, 'size' | 'build' | 'parts'> {
  const [left, right] = [at(1, 2), at(1 + apart, 2)];
  const body = { does, ...(halfWalls ? { kneeling: true } : {}) };
  return {
    size: { width: apart + 3, height: 5 },
    build: halfWalls ? (ground) => ground.edge(HALF_WALL, left, 'east').edge(HALF_WALL, right, 'west') : BARE,
    parts: [
      { tile: left, facing: 'east', ...body },
      { tile: right, facing: 'west', ...body },
    ],
  };
}

export const RATING_DUELS: readonly RatingDuel[] = [
  ...DISTANCES.map(({ id, name, apart }): RatingDuel => ({
    id: `open-${id}`,
    name,
    group: 'inTheOpen',
    ...faceToFace(apart, 'standAndShoot', false),
  })),
  ...DISTANCES.map(({ id, name, apart }): RatingDuel => ({
    id: `walls-${id}`,
    name,
    group: 'behindHalfWalls',
    ...faceToFace(apart, 'kneelAndShoot', true),
  })),
  {
    id: 'throw-open',
    name: 'Throw in the open',
    group: 'withExplosives',
    ...faceToFace(12, 'throwThenShoot', false),
  },
  {
    id: 'throw-walls',
    name: 'Throw over half-walls',
    group: 'withExplosives',
    ...faceToFace(12, 'throwThenShoot', true),
  },
  {
    id: 'walking',
    name: 'Walking toward each other',
    group: 'unnoticed',
    size: { width: 33, height: 3 },
    build: BARE,
    parts: [
      { tile: at(1, 1), facing: 'east', does: 'walkAndLook', way: [at(30, 1)] },
      { tile: at(31, 1), facing: 'west', does: 'walkAndLook', way: [at(2, 1)] },
    ],
    canOverlook: true,
  },
  {
    id: 'creeping',
    name: 'Creeping up on a guard',
    group: 'unnoticed',
    size: { width: 27, height: 6 },
    build: (ground) =>
      ground
        .edge(HALF_WALL, at(9, 2), 'east')
        .edge(HALF_WALL, at(13, 3), 'east')
        .edge(HALF_WALL, at(17, 2), 'east'),
    parts: [
      {
        tile: at(1, 3),
        facing: 'east',
        does: 'creepUp',
        way: [at(8, 3), at(9, 2), at(9, 3), at(13, 3), at(13, 2), at(17, 2)],
      },
      { tile: at(25, 3), facing: 'west', does: 'keepWatch' },
    ],
    isUneven: true,
    canOverlook: true,
  },
  {
    id: 'corner',
    name: 'Round the corner',
    group: 'atCloseQuarters',
    size: { width: 14, height: 9 },
    build: (ground) =>
      ground.edges(WALL, at(0, 6), at(7, 6), 'south').edges(WALL, at(6, 1), at(13, 1), 'south'),
    parts: [
      { tile: at(1, 7), facing: 'east', does: 'comeRoundTheCorner', way: [at(8, 7)], expects: at(5, 1) },
      { tile: at(12, 1), facing: 'west', does: 'comeRoundTheCorner', way: [at(5, 1)], expects: at(8, 7) },
    ],
  },
  {
    id: 'hand-to-hand',
    name: 'Hand to hand',
    group: 'atCloseQuarters',
    size: { width: 7, height: 5 },
    build: BARE,
    parts: [
      { tile: at(2, 2), facing: 'east', does: 'strike' },
      { tile: at(4, 2), facing: 'west', does: 'strike' },
    ],
  },
  {
    id: 'race',
    name: 'Race to cover',
    group: 'tired',
    size: { width: 63, height: 15 },
    build: (ground) =>
      ground
        .edges(WALL, at(0, 7), at(56, 7), 'south')
        .edge(HALF_WALL, at(61, 13), 'north')
        .edge(HALF_WALL, at(61, 1), 'south'),
    parts: [
      { tile: at(1, 13), facing: 'east', does: 'runToCover', way: [at(61, 13)] },
      { tile: at(1, 1), facing: 'east', does: 'runToCover', way: [at(61, 1)] },
    ],
  },
  {
    id: 'shaken',
    name: 'Shaken',
    group: 'tired',
    ...faceToFace(12, 'standAndShoot', false),
    exhaustion: 80,
  },
];

export function ratingDuelOf(id: string): RatingDuel {
  const duel = RATING_DUELS.find((each) => each.id === id);
  if (duel === undefined) {
    throw new Error(`There is no Rating duel ${id}, only ${RATING_DUELS.map((each) => each.id).join(', ')}.`);
  }
  return duel;
}

/** Which of `DISTANCES` a Rating duel is there for, by its `id`; undefined for one that is there for something else. */
export const distanceOf = (duel: string): (typeof DISTANCES)[number] | undefined =>
  DISTANCES.find(({ id }) => duel.endsWith(`-${id}`));

/** The name of a Rating duel, with that of its group where there are two with this name, e.g. Near. */
export function duelText(id: string): string {
  const { name, group } = ratingDuelOf(id);
  return distanceOf(id) === undefined ? name : `${DUEL_GROUPS[group]}, ${name}`;
}

/** What stands between the two: nothing, a half-wall before each from the start, or cover that somebody has to reach. */
export type CoverOfDuel = 'none' | 'halfWalls' | 'onTheWay';
export function coverOf({ parts, build }: Pick<RatingDuel, 'parts' | 'build'>): CoverOfDuel {
  return parts.every(({ kneeling }) => kneeling === true)
    ? 'halfWalls'
    : build === BARE
      ? 'none'
      : 'onTheWay';
}

/** CREVAL, How to evaluate the Combat rating of equipment: the Rating duels in which a kind of Item is judged. */
export const DUELS_THAT_SHOOT = RATING_DUELS.filter(({ group }) =>
  ['inTheOpen', 'behindHalfWalls'].includes(group),
);
export const DUELS_THAT_THROW = RATING_DUELS.filter(({ group }) => group === 'withExplosives');
