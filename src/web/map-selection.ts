/**
 * CSIM2, Map selection: the Combat maps as the screen that selects one lists them, and what it tells of each. First come
 * those on which the Missions of the Campaign are fought, in the order in which the Game build has them, then those on
 * which no Mission is, and last the Custom Combat maps. Nothing here reads a browser or draws.
 */
import {
  layoutOf,
  mapScoreOf,
  startingAreaTiles,
  type CombatMap,
  type CombatSimulatorContent,
  type PieceCatalog,
  type Side,
  type TilePosition,
} from '../engine/index.ts';
import { levelText } from './attributes.ts';
import { groupDigits } from './format.ts';
import { NORMAL_MAPS } from './tactics/tactical-ai-tests.ts';

/** The Enemies of one EnemyArchetype on a Mission. */
export interface MissionEnemies {
  readonly archetype: string;
  readonly name: string;
  /** Their level in each of the twelve Attributes, e.g. "5.0". */
  readonly level: string;
  /** The place of the EnemyArchetype in the EnemyArchetype order, by which its figure looks. */
  readonly order: number;
  readonly count: number;
}

/** The Mission that is fought on a Combat map. */
export interface MapMission {
  readonly id: string;
  readonly name: string;
  /** The Faction operation level of a Response Mission; null for an Initiative Mission. */
  readonly operationLevel: number | null;
  readonly teamLimit: number;
  /** In the EnemyArchetype order. */
  readonly enemies: readonly MissionEnemies[];
  readonly enemyCount: number;
  readonly enemiesCombatRating: number;
}

/** One card of the screen: a Combat map, with the Mission that is fought on it, or null where none is. */
export interface MapEntry {
  /** The `id` of the MissionSiteArchetype, or of the Combat map where no Mission is fought on it. */
  readonly id: string;
  readonly map: CombatMap;
  readonly mission: MapMission | null;
}

export interface MapGroup {
  readonly id: 'initiative' | 'response' | 'none' | 'custom';
  readonly name: string;
  readonly entries: readonly MapEntry[];
}

type Site = CombatSimulatorContent['missionSiteArchetypes'][number];

function missionOf(site: Site, archetypes: CombatSimulatorContent['enemyArchetypes']): MapMission {
  const enemies = site.enemies
    .map(({ archetype, count }): MissionEnemies => {
      const order = archetypes.findIndex(({ id }) => id === archetype);
      const known = archetypes[order];
      return {
        archetype,
        name: known?.name ?? archetype,
        level: known === undefined ? '' : levelText(known.level),
        order,
        count,
      };
    })
    .toSorted((a, b) => a.order - b.order);
  return {
    id: site.id,
    name: site.name,
    operationLevel: site.operationLevel,
    teamLimit: site.teamLimit,
    enemies,
    enemyCount: enemies.reduce((sum, { count }) => sum + count, 0),
    enemiesCombatRating: site.enemiesCombatRating,
  };
}

/** The groups of the screen, each with its Combat maps; none that would be empty. */
export function mapGroupsOf(
  content: Pick<CombatSimulatorContent, 'missionSiteArchetypes' | 'enemyArchetypes'> | null,
  builtIn: readonly CombatMap[],
  customs: readonly CombatMap[],
): readonly MapGroup[] {
  const sites = content?.missionSiteArchetypes ?? [];
  const foughtIn = (kind: string): readonly MapEntry[] =>
    sites
      .filter((site) => site.kind === kind)
      .flatMap((site) => {
        const map = builtIn.find(({ id }) => id === site.combatMap);
        const mission = missionOf(site, content?.enemyArchetypes ?? []);
        return map === undefined ? [] : [{ id: site.id, map, mission }];
      });
  const without = (maps: readonly CombatMap[]): readonly MapEntry[] =>
    maps.map((map) => ({ id: map.id, map, mission: null }));
  const fought = new Set(sites.map(({ combatMap }) => combatMap));
  const groups: readonly MapGroup[] = [
    { id: 'initiative', name: 'Initiative Missions', entries: foughtIn('initiative') },
    {
      id: 'response',
      name: 'Response Missions',
      entries: foughtIn('response').toSorted(
        (a, b) => (a.mission?.operationLevel ?? 0) - (b.mission?.operationLevel ?? 0),
      ),
    },
    { id: 'none', name: 'No Mission', entries: without(builtIn.filter(({ id }) => !fought.has(id))) },
    { id: 'custom', name: 'Custom', entries: without(customs) },
  ];
  return groups.filter(({ entries }) => entries.length > 0);
}

/** The Missions that are fought on a Combat map, e.g. "Raid safehouse"; empty where none is. */
export const missionNamesOn = (
  content: Pick<CombatSimulatorContent, 'missionSiteArchetypes'> | null,
  map: string,
): string =>
  (content?.missionSiteArchetypes ?? [])
    .filter(({ combatMap }) => combatMap === map)
    .map(({ name }) => name)
    .join(', ');

const isNormalMap = ({ map }: MapEntry): boolean => NORMAL_MAPS.some((normal) => normal.map === map.id);

/** What a Combat map is for, e.g. "Raid safehouse", "Normal map", "Custom", or "No Mission". */
export function purposeOf(entry: MapEntry, isCustom: boolean): string {
  if (entry.mission !== null) {
    return entry.mission.name;
  }
  return isCustom ? 'Custom' : isNormalMap(entry) ? 'Normal map' : 'No Mission';
}

/** What that belongs to, e.g. "Response Mission, Faction operation level 3"; empty where there is nothing to tell. */
export function belongsTo(entry: MapEntry): string {
  const { mission } = entry;
  if (mission === null) {
    return isNormalMap(entry) ? 'Tactical AI test suite' : '';
  }
  return mission.operationLevel === null
    ? 'Initiative Mission'
    : `Response Mission, Faction operation level ${groupDigits(mission.operationLevel)}`;
}

/** One figure of a Combat map, e.g. "37" under "Enemies", with what it is told on hover. */
export interface MapFact {
  readonly name: string;
  readonly value: string;
  readonly title?: string;
}

/** The Tiles of the Starting area of a side. */
const tilesOf = (map: CombatMap, pieces: PieceCatalog, side: Side): readonly TilePosition[] =>
  startingAreaTiles(layoutOf(map, pieces), side);

/** In how many places the Tiles of an area lie: Tiles that share an Edge lie in one. */
function placesAmong(tiles: readonly TilePosition[]): number {
  const keyOf = (x: number, y: number): string => `${x},${y}`;
  const left = new Set(tiles.map(({ x, y }) => keyOf(x, y)));
  let places = 0;
  for (const first of tiles) {
    if (left.delete(keyOf(first.x, first.y))) {
      places += 1;
      const open: TilePosition[] = [first];
      for (let tile = open.pop(); tile !== undefined; tile = open.pop()) {
        const { x, y } = tile;
        for (const next of [
          { x: x - 1, y },
          { x: x + 1, y },
          { x, y: y - 1 },
          { x, y: y + 1 },
        ]) {
          if (left.delete(keyOf(next.x, next.y))) {
            open.push(next);
          }
        }
      }
    }
  }
  return places;
}

/** The Starting area of a side, e.g. "104 Tiles" or "62 Tiles in 17 places". */
export function areaText(map: CombatMap, pieces: PieceCatalog, side: Side): string {
  const tiles = tilesOf(map, pieces, side);
  const places = placesAmong(tiles);
  return `${groupDigits(tiles.length)} Tiles${places < 2 ? '' : ` in ${groupDigits(places)} places`}`;
}

const sizeFact = ({ width, height }: CombatMap): MapFact => ({
  name: 'Tiles',
  value: `${groupDigits(width)} × ${groupDigits(height)}`,
  title: 'From west to east, and from north to south',
});

const TEAM_LIMIT_TITLE = 'Team limit: the most Agents that can be deployed to this Mission site';
const ROOM_TITLE = 'As many as their Starting area has Tiles';

/**
 * What a card tells of its Combat map: its size, and how many of each side fight on it: the Enemies of its Mission and at
 * most the Team limit, or, where no Mission is fought on it, at most as many of each side as its Starting area has Tiles.
 */
export function cardFacts({ map, mission }: MapEntry, pieces: PieceCatalog): readonly MapFact[] {
  const most = (count: number): string => `max ${groupDigits(count)}`;
  return mission === null
    ? [
        sizeFact(map),
        { name: 'Enemies', value: most(tilesOf(map, pieces, 'enemies').length), title: ROOM_TITLE },
        { name: 'Agents', value: most(tilesOf(map, pieces, 'agents').length), title: ROOM_TITLE },
      ]
    : [
        sizeFact(map),
        { name: 'Enemies', value: groupDigits(mission.enemyCount) },
        { name: 'Agents', value: most(mission.teamLimit), title: TEAM_LIMIT_TITLE },
      ];
}

/** What the screen tells of the selected Combat map: the figures of its Mission, and the Map score. */
export function detailFacts({ map, mission }: MapEntry, pieces: PieceCatalog): readonly MapFact[] {
  const score = mapScoreOf(map, pieces);
  return [
    sizeFact(map),
    ...(mission === null
      ? []
      : [
          { name: 'Enemies', value: groupDigits(mission.enemyCount) },
          { name: 'Team limit', value: groupDigits(mission.teamLimit), title: TEAM_LIMIT_TITLE },
          {
            name: 'Combat rating',
            value: groupDigits(mission.enemiesCombatRating),
            title: 'The Combat rating of the Enemies together',
          },
        ]),
    {
      name: 'Separation',
      value: score.separation === null ? 'No way' : groupDigits(score.separation),
      title: 'The fewest Tiles of a way from one Starting area to the other',
    },
    {
      name: 'Lanes',
      value: groupDigits(score.lanes),
      title: 'How many ways lead from one Starting area to the other without sharing a Tile, counted up to 4',
    },
    {
      name: 'Sheltering share',
      value: `${groupDigits(score.shelteringShare)}%`,
      title: 'The share of the open Tiles beside a Piece that shelters',
    },
    {
      name: 'Evenness',
      value: `${groupDigits(score.evenness)}%`,
      title:
        'How alike the Sheltering shares of the two halves of the Combat map are, one half for each side',
    },
  ];
}
