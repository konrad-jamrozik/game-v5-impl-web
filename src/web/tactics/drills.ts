/**
 * TSIM, Drills: the situations the Tactics simulator sets up, each with the Combat map it builds, which is not content,
 * or the CombatMap of the Game build it names, and the Combatants of both sides with their Tiles, Facings, and Stances.
 * Nothing here reads a browser.
 */
import {
  ATTRIBUTES,
  ATTRIBUTE_NAMES,
  LEVEL_DEFAULT,
  STARTING_AREA_LETTERS,
  combatantOfArchetype,
  mostHealthOf,
  placeInputs,
  type Attributes,
  type CombatMap,
  type CombatMode,
  type CombatantArchetypeGdr,
  type PieceKinds,
  type PlaceInput,
  type Side,
  type Stance,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalCombatantSetup,
  type TacticalInput,
  type TilePosition,
} from '../../engine/index.ts';
import { hash } from '../combat-replay-shots.ts';
import { levelText } from '../combat-v2/archetypes.ts';
import type { SetupContent } from '../combat-v2/team-rows.ts';
import { TACTICAL_AI_TESTS } from './tactical-ai-tests.ts';
import {
  COMBAT_PISTOL,
  CRATE,
  DOOR,
  DOORWAY,
  FENCE,
  HALF_WALL,
  HATCHBACK,
  HEDGE,
  MACHINE_GUN,
  RIFLE,
  SANDBAGS,
  SEDAN,
  SHOTGUN,
  VAN,
  WALL,
  WALL_WITH_WINDOW,
  at,
  built,
  placedBySeed,
  squad,
  type Drill,
  type DrillCombatant,
} from './drill-ground.ts';
import type { TacticsValues } from './values.ts';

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
  // They hit little and take a lot, so that they are not down before one Fire team has got round them.
  enemies: squad(RIFLE, 'south', [at(4, 7), at(8, 7), at(12, 7), at(16, 7)], () => ({
    attributes: { toughness: 1000, shootingAccuracy: 200 },
    stance: 'holdPosition',
    kneeling: true,
  })),
};

const FALL_BACK_SIDES: Pick<Drill, 'agents' | 'enemies'> = {
  // Each Agent starts so wounded that one hit mostly has them fall back or puts them down. The Stance of the last is set,
  // so that they stay in the fight once they are hit.
  agents: squad(
    RIFLE,
    'north',
    [at(9, 41), at(12, 41), at(15, 41), at(9, 43), at(12, 43), at(15, 43)],
    (index) => ({ health: 50, ...(index === 5 ? { stance: 'advance' } : {}) }),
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
    () => ({ archetype: 'agent_archetype' }),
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
    attributes: { toughness: 1000, shootingAccuracy: 200 },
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
      'Advancing with no cover, Fire teams that spread out, and Combatants who keep their distance from one another.',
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
      'The way through one opening: who looks in first, who covers it, and that nobody stands in the way of another.',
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
    shows: 'Composure damage: two Machine guns that hold the Enemies down while the Rifles come on.',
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
    shows: 'What a side does not know: Enemies beside the way whom no Agent has noticed before they shoot.',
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
    shows: 'Morale damage and Nerve checks: Recruits against an Enemy whose sight alone shakes them.',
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
    shows: 'Blows: Enemies made for hand-to-hand fighting who wait round the corners of a house.',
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
    shows: 'Two sides that advance against each other on mixed ground.',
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

/** The Drill of an identifier, a Tactical AI test among them, or the first one where no Drill has it. */
export const drillOf = (id: string): Drill =>
  [...DRILLS, ...TACTICAL_AI_TESTS].find((drill) => drill.id === id) ?? DRILLS[0];

/** The Combat map of a Drill: the one it builds, or the CombatMap of the Game build it names; null where none has it. */
export function drillMap(drill: Drill, kinds: PieceKinds, builtIn: readonly CombatMap[]): CombatMap | null {
  return typeof drill.map === 'function'
    ? drill.map(kinds)
    : (builtIn.find((item) => item.id === (drill.map as { readonly content: string }).content) ?? null);
}

/** TSIM, Drills: the name of a Combatant of a Drill, e.g. "Agent 3" or "Enemy 1". */
export const drillName = (side: Side, index: number): string =>
  `${side === 'agents' ? 'Agent' : 'Enemy'} ${index + 1}`;

/**
 * TSIM, Drills: the Combatant archetype of a Combatant of each side where the Drill names none. It gives them only its
 * name: they have the level of a trained soldier in each Attribute, on whichever side they are.
 */
const DRILL_ARCHETYPES: Readonly<Record<Side, string>> = {
  agents: 'agent_archetype',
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

/** TSIM, Drills: the level that a Combatant has in each Attribute but those that the Drill names. */
const drillLevel = (archetype: CombatantArchetypeGdr, combatant: DrillCombatant): number =>
  combatant.level ?? (combatant.archetype === undefined ? LEVEL_DEFAULT : archetype.level);

/** TSIM, Drills: the most Health that a Combatant can have, and that with which they start, each as whole points. */
function drillHealth(
  content: SetupContent,
  archetype: CombatantArchetypeGdr,
  combatant: DrillCombatant,
): { readonly most: number; readonly current: number } {
  const toughness = combatant.attributes?.toughness ?? drillLevel(archetype, combatant);
  const most = Math.floor(mostHealthOf(content.rules, toughness) / 100);
  return { most, current: Math.max(1, Math.floor((most * (combatant.health ?? 100)) / 100)) };
}

/** The Attributes in which a Combatant differs from their level, e.g. ", Toughness 10.0". */
const attributesText = (attributes: Readonly<Partial<Attributes>>): string =>
  ATTRIBUTES.flatMap((attribute) => {
    const level = attributes[attribute];
    return level === undefined ? [] : [`, ${ATTRIBUTE_NAMES[attribute]} ${levelText(level)}`];
  }).join('');

/**
 * TSIM, Tactics panel, Setup: a line of a Combatant of a Drill, e.g. "Agent 2 · Agent · Level 5.0 · Rifle · 50 / 50 ·
 * Hold position".
 */
export interface DrillLine {
  readonly name: string;
  /** The `name` and the `description` of their Combatant archetype. */
  readonly archetype: string;
  readonly description: string;
  readonly level: string;
  readonly weapon: string;
  readonly health: string;
  readonly stance: Stance | null;
}

export const drillLines = (content: SetupContent, drill: Drill, side: Side): DrillLine[] =>
  drill[side].map((combatant, index) => {
    const archetype = drillArchetype(content, side, combatant);
    const { name, currentHealth } = combatant.own ?? {};
    const { most, current } = drillHealth(content, archetype, combatant);
    return {
      name: name ?? drillName(side, index),
      archetype: archetype.name,
      description: archetype.description,
      level: `Level ${levelText(drillLevel(archetype, combatant))}${attributesText(combatant.attributes ?? {})}`,
      weapon: content.weapons.find((item) => item.id === combatant.weapon)?.name ?? combatant.weapon,
      health: `${Math.floor(currentHealth ?? current)} / ${most}`,
      stance: combatant.stance ?? null,
    };
  });

/** TSIM, Tactics panel, Setup: what the setup sets of the Tactical combat of a Drill. */
export interface DrillFight {
  /** The Combat mode; Simultaneous where none is named. */
  readonly mode?: CombatMode;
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
      const { attributes, ...values } = combatantOfArchetype(
        archetype,
        drillName(which, index),
        drillLevel(archetype, combatant),
      );
      return {
        ...values,
        attributes: { ...attributes, ...combatant.attributes },
        weapon: combatant.weapon,
        armor: DRILL_CLOTHING[which],
        explosives: {},
        ...(combatant.health === undefined
          ? {}
          : { currentHealth: drillHealth(content, archetype, combatant).current }),
        ...combatant.own,
      };
    });
  return {
    map,
    agents: side('agents'),
    enemies: side('enemies'),
    seed: fight.seed,
    plainView: fight.plainView,
    trace: true,
    mode: fight.mode ?? 'simultaneous',
    aiParameters: { ...fight.values.ai, ...drill.ai },
    detectionParameters: fight.values.detection,
    strainParameters: fight.values.strain,
  };
}

/**
 * TAITEST: where the Combatants of a side start: each on its Tile, and in a Drill that `strays`, one that may go where it
 * wants on that Tile or on one of its Starting area beside it, by the seed.
 */
function drillTiles(
  drill: Drill,
  side: Side,
  state: TacticalCombatState,
): readonly (TilePosition | undefined)[] {
  const combatants = drill[side];
  const seed = Number(state.seed);
  if (drill.strays !== true || state.seed === '1') {
    return combatants.map((combatant) => combatant.tile);
  }
  const keyOf = ({ x, y }: TilePosition): string => `${x},${y}`;
  const taken = new Set(combatants.flatMap(({ tile }) => (tile === undefined ? [] : [keyOf(tile)])));
  return combatants.map(({ tile, stance }, index) => {
    if (tile === undefined || stance === 'holdPosition') {
      return tile;
    }
    const beside = [-1, 0, 1]
      .flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: tile.x + dx, y: tile.y + dy })))
      .filter(
        (other) =>
          keyOf(other) === keyOf(tile) ||
          (state.map.startingAreas[other.y]?.[other.x] === STARTING_AREA_LETTERS[side] &&
            !taken.has(keyOf(other))),
      );
    const chosen =
      beside[Math.floor(hash(Number.isFinite(seed) ? seed : 0, index + 1) * beside.length)] ?? tile;
    taken.delete(keyOf(tile));
    taken.add(keyOf(chosen));
    return chosen;
  });
}

/** TSIM, Tactics panel, Setup, Place: the Place inputs that put each Combatant on its Tile with its Facing. */
export function drillPlaceInputs(drill: Drill, state: TacticalCombatState): TacticalInput[] {
  const places: PlaceInput[] = [];
  for (const side of ['agents', 'enemies'] as const) {
    const ids = state.combatants.filter((item) => item.side === side).map((item) => item.id);
    const tiles = drillTiles(drill, side, state);
    drill[side].forEach((combatant, index) => {
      const id = ids[index];
      const tile = tiles[index];
      if (id !== undefined && tile !== undefined) {
        // A Lean goes out past an Edge of their own Tile, so whoever starts on the one beside it has none.
        const isOwn = tile.x === combatant.tile?.x && tile.y === combatant.tile.y;
        places.push({
          kind: 'place',
          combatant: id,
          tile,
          facing: combatant.facing ?? 'north',
          ...(combatant.kneeling === true ? { kneeling: true } : {}),
          ...(combatant.lean === undefined || !isOwn ? {} : { lean: combatant.lean }),
        });
      }
    });
  }
  return placeInputs(places, state);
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
        const { stance, stanceTile: tile } = combatant;
        inputs.push({ kind: 'setStance', combatant: id, stance, ...(tile === undefined ? {} : { tile }) });
      }
    });
  }
  if (drill.toTheEnd === true) {
    // After a Cancel retreat input the Tactical AI starts no retreat.
    inputs.push({ kind: 'startRetreat' }, { kind: 'cancelRetreat' });
  }
  for (const side of drill.byHand ?? []) {
    inputs.push({ kind: 'setTacticalAi', side, on: false });
  }
  return inputs;
}
