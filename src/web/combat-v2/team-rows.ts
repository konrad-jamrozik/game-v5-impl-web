/**
 * CSIM2, Setup, Teams: the two teams of the setup. Each row is one Combatant of a Combatant archetype, and holds only
 * what its TacticalCombatTeam or the Game designer set in place of what that gives, so that the rest follows the
 * Combatant archetype, e.g. once the Combatant archetypes tab gives it another level. Nothing here reads a browser or
 * draws.
 */
import {
  EXPLOSIVES_CARRIED_MAX,
  SIDES,
  combatantOfArchetype,
  levelAfterMissions,
  mostHealthOf,
  startingAreaTiles,
  type AttributeParametersGdr,
  type CombatMap,
  type CombatMode,
  type CombatSimulatorContent,
  type CombatantArchetype,
  type CombatantSide,
  type Engine,
  type Explosive,
  type Layout,
  type Side,
  type TacticalCombatSetup,
  type TacticalCombatTeamGdr,
  type TacticalCombatTeamRowGdr,
  type TacticalCombatantSetup,
  type TacticalRules,
} from '../../engine/index.ts';
import { valueText } from '../shooting/values.ts';
import { archetypesWith, type ArchetypeEdits } from './archetypes.ts';

/** A Weapon or an Armor as a select offers it. */
interface Offered {
  readonly id: string;
  readonly name: string;
}

/** CSIM2, Setup: what the rows are filled from and what their selects offer. */
export interface SetupContent {
  readonly archetypes: readonly CombatantArchetype[];
  readonly teams: readonly TacticalCombatTeamGdr[];
  /** Every Weapon that a WeaponHandling names. */
  readonly weapons: readonly Offered[];
  readonly armors: readonly Offered[];
  readonly explosives: readonly Explosive[];
  /** What Missions bring an Agent, and what a level of Toughness comes to. */
  readonly attributes: AttributeParametersGdr;
  readonly rules: TacticalRules;
}

/** CSIM2, Setup: what the Game build gives the setup; null where an operation that returns it is rejected. */
export function setupContentOf(
  tools: Pick<
    Engine['session']['combatSimulator'],
    | 'getContent'
    | 'getWeaponHandlings'
    | 'getExplosives'
    | 'getCombatantArchetypes'
    | 'getTacticalCombatTeams'
    | 'getAttributeParameters'
    | 'getTacticalCombatParameters'
  >,
): SetupContent | null {
  const content = tools.getContent();
  const handlings = tools.getWeaponHandlings();
  const explosives = tools.getExplosives();
  const archetypes = tools.getCombatantArchetypes();
  const teams = tools.getTacticalCombatTeams();
  const attributes = tools.getAttributeParameters();
  const rules = tools.getTacticalCombatParameters();
  if (
    !content.ok ||
    !handlings.ok ||
    !explosives.ok ||
    !archetypes.ok ||
    !teams.ok ||
    !attributes.ok ||
    !rules.ok
  ) {
    return null;
  }
  const handled = new Set(handlings.value.map((handling) => handling.weapon));
  return {
    archetypes: archetypes.value,
    teams: teams.value,
    weapons: content.value.weapons.filter((weapon) => handled.has(weapon.id)),
    armors: content.value.armors,
    explosives: explosives.value,
    attributes: attributes.value,
    rules: rules.value,
  };
}

/**
 * CSIM, Teams, and CSIM2, Map selection: the Enemies of each Mission as a team of the Enemies' side, which has the
 * identifier and the name of its MissionSiteArchetype.
 */
export const missionTeams = (
  missions: CombatSimulatorContent['missionSiteArchetypes'],
): readonly TacticalCombatTeamGdr[] =>
  missions.map(({ id, name, enemies }) => ({
    type: 'TacticalCombatTeam',
    id,
    name,
    side: 'enemies',
    combatants: enemies.map(({ archetype, count }) => ({
      archetype,
      count,
      missions: 0,
      weapon: null,
      armor: null,
      explosives: null,
    })),
  }));

/** CSIM2, Combatant archetypes: what the setup is filled from, with each value changed in place of the Game build's. */
export const setupContentWith = (content: SetupContent, edits: ArchetypeEdits): SetupContent => ({
  ...content,
  archetypes: archetypesWith(content.archetypes, edits),
});

/** CSIM2, Combatant archetypes: what a Combatant archetype carries, e.g. "Rifle, Padded jacket, 1 Frag grenade". */
export function carriedLine(content: SetupContent, archetype: CombatantArchetype): string {
  const nameIn = (offered: readonly Offered[], id: string): string =>
    offered.find((item) => item.id === id)?.name ?? id;
  return [
    nameIn(content.weapons, archetype.weapon),
    nameIn(content.armors, archetype.armor),
    ...Object.entries(archetype.explosives).map(
      ([explosive, count]) => `${count} ${nameIn(content.explosives, explosive)}`,
    ),
  ].join(', ');
}

/** CSIM2, Setup, Teams: the selects and the fields of a row besides its Combatant archetype and its Explosives. */
export type RowField = 'missions' | 'weapon' | 'armor' | 'currentHealth' | 'exhaustion';

/** CSIM2, Setup, Teams: what the line of a TacticalCombatTeam names for its Combatants besides their archetype. */
export type RowGiven = Readonly<Partial<Pick<TacticalCombatTeamRowGdr, 'missions'>>> & {
  readonly weapon?: string;
  readonly armor?: string;
  readonly explosives?: Readonly<Record<string, number>>;
};

/**
 * CSIM2, Setup, Teams: one row: its Combatant archetype, what its TacticalCombatTeam gave it in place of what that
 * gives, and what was set in place of both: a Weapon and an Armor by its identifier, the Missions, the current Health,
 * and the exhaustion as the text of its field, and how many of an Explosive by the identifier of that.
 */
export interface CombatantRow extends Readonly<Partial<Record<RowField, string>>> {
  readonly archetype: string;
  readonly given?: RowGiven;
  readonly explosives?: Readonly<Record<string, number>>;
}

/** CSIM2, Setup, Teams: a side: the TacticalCombatTeam its select holds, and its rows. */
export interface SideSetup {
  readonly team: string;
  readonly rows: readonly CombatantRow[];
}

export type TeamsSetup = Readonly<Record<Side, SideSetup>>;

/** The Combatant archetype of a row, which is one of the Game build in every team that `keptTeams` lets through. */
export function archetypeOfRow(content: SetupContent, row: CombatantRow): CombatantArchetype {
  const archetype = content.archetypes.find((item) => item.id === row.archetype);
  if (archetype === undefined) {
    throw new Error(`The Game build has no Combatant archetype ${row.archetype}.`);
  }
  return archetype;
}

/** CSIM2, Setup, Teams: whether a row has Missions, by which its Combatant is better: an Agent has. */
export const hasMissions = (content: SetupContent, row: CombatantRow): boolean =>
  archetypeOfRow(content, row).side === 'agents';

/** The most Missions that a row takes. */
export const MISSIONS_MOST = 999;

/**
 * CSIM2, Setup, Teams: the level of the Combatant of a row in each Attribute, in hundredths: that of their Combatant
 * archetype, and for an Agent what the Missions they have survived made of it. NaN, which the engine rejects, where the
 * field of the Missions holds no whole number.
 */
export function levelOfRow(content: SetupContent, row: CombatantRow): number {
  const { level } = archetypeOfRow(content, row);
  if (!hasMissions(content, row)) {
    return level;
  }
  const missions = numberOf(rowValue(content, row, 'missions'));
  return Number.isInteger(missions) && missions >= 0 && missions <= MISSIONS_MOST
    ? levelAfterMissions(content.attributes, level, missions)
    : Number.NaN;
}

/**
 * CSIM2, Setup, Teams: the fewest Missions after which an Agent of a Combatant archetype has a level, in hundredths, or
 * null where no number of Missions brings them to just that level.
 */
export function missionsToLevel(
  content: SetupContent,
  archetype: CombatantArchetype,
  level: number,
): number | null {
  for (let missions = 0; missions <= MISSIONS_MOST; missions += 1) {
    const reached = levelAfterMissions(content.attributes, archetype.level, missions);
    if (reached >= level) {
      return reached === level ? missions : null;
    }
  }
  return null;
}

/** CSIM2, Setup, Teams: the most Health that the Combatant of a row has, e.g. "52.7"; empty text without a level. */
export function mostHealthText(content: SetupContent, row: CombatantRow): string {
  const level = levelOfRow(content, row);
  return Number.isNaN(level) ? '' : valueText(mostHealthOf(content.rules, level), 'hundredths');
}

/** What a row opens with in a select or a field: a Combatant starts unhurt and rested. */
const givenBy = (content: SetupContent, row: CombatantRow, field: RowField): string => {
  const archetype = archetypeOfRow(content, row);
  switch (field) {
    case 'missions':
      return String(row.given?.missions ?? 0);
    case 'weapon':
      return row.given?.weapon ?? archetype.weapon;
    case 'armor':
      return row.given?.armor ?? archetype.armor;
    case 'currentHealth':
      return mostHealthText(content, row);
    case 'exhaustion':
      return '0';
  }
};

/** CSIM2, Setup, Teams: what a select or a field of a row holds. */
export const rowValue = (content: SetupContent, row: CombatantRow, field: RowField): string =>
  row[field] ?? givenBy(content, row, field);

/** CSIM2, Setup, Teams: whether a select or a field holds another value than it opened with. */
export const isRowValueSet = (content: SetupContent, row: CombatantRow, field: RowField): boolean =>
  rowValue(content, row, field) !== givenBy(content, row, field);

/** CSIM2, Setup, Teams: the row once a select or a field holds a value; the one it opened with sets nothing. */
export function withRowValue(
  content: SetupContent,
  row: CombatantRow,
  field: RowField,
  value: string,
): CombatantRow {
  const { [field]: _had, ...rest } = row;
  return value === givenBy(content, row, field) ? rest : { ...rest, [field]: value };
}

/** How many of an Explosive a row opens with. */
const explosiveGiven = (content: SetupContent, row: CombatantRow, explosive: string): number =>
  (row.given?.explosives ?? archetypeOfRow(content, row).explosives)[explosive] ?? 0;

/** CSIM2, Setup, Explosives: how many of an Explosive the Combatant of a row carries. */
export const rowExplosive = (content: SetupContent, row: CombatantRow, explosive: string): number =>
  row.explosives?.[explosive] ?? explosiveGiven(content, row, explosive);

/** CSIM2, Setup, Explosives: whether the Combatant of a row carries another number than the row opened with. */
export const isRowExplosiveSet = (content: SetupContent, row: CombatantRow, explosive: string): boolean =>
  rowExplosive(content, row, explosive) !== explosiveGiven(content, row, explosive);

/** CSIM2, Setup, Explosives: the row once its Combatant carries so many of an Explosive. */
export function withRowExplosive(
  content: SetupContent,
  row: CombatantRow,
  explosive: string,
  count: number,
): CombatantRow {
  const { explosives = {}, ...rest } = row;
  const { [explosive]: _had, ...others } = explosives;
  const set = count === explosiveGiven(content, row, explosive) ? others : { ...others, [explosive]: count };
  return Object.keys(set).length === 0 ? rest : { ...rest, explosives: set };
}

/** CSIM2, Setup, Teams: whether two rows make the same Combatant, whichever of it their TacticalCombatTeams gave. */
export const isSameRow = (content: SetupContent, a: CombatantRow, b: CombatantRow): boolean =>
  a.archetype === b.archetype &&
  ROW_FIELDS.every((field) => rowValue(content, a, field) === rowValue(content, b, field)) &&
  content.explosives.every(({ id }) => rowExplosive(content, a, id) === rowExplosive(content, b, id));

/**
 * CSIM2, Setup, Explosives: the whole number from 0 to 9 that a field holds once its text is `text`: its last digit,
 * so that a digit typed after the one the field held takes its place, and 0 for a text without a digit.
 */
export function explosiveCountOfText(text: string): number {
  const digit = text.replace(/\D/g, '').slice(-1);
  return digit === '' ? 0 : Number(digit);
}

/** CSIM2, Setup, Teams: the Combatant archetypes that the select of a row of a side offers: its own first. */
export const offeredArchetypes = (
  content: SetupContent,
  side: CombatantSide,
): readonly { readonly side: CombatantSide; readonly archetypes: readonly CombatantArchetype[] }[] =>
  [side, ...SIDES.filter((other) => other !== side)].map((group) => ({
    side: group,
    archetypes: content.archetypes.filter((archetype) => archetype.side === group),
  }));

/** What a line of a TacticalCombatTeam gives each of its rows; none where it names nothing but its archetype. */
function givenOfLine(line: TacticalCombatTeamRowGdr): RowGiven | undefined {
  const { missions, weapon, armor, explosives } = line;
  const given: RowGiven = {
    ...(missions === 0 ? {} : { missions }),
    ...(weapon === null ? {} : { weapon }),
    ...(armor === null ? {} : { armor }),
    ...(explosives === null ? {} : { explosives }),
  };
  return Object.keys(given).length === 0 ? undefined : given;
}

/** CSIM2, Setup, Teams: the rows of a TacticalCombatTeam, one for each of its Combatants. */
export const rowsOfTeam = (content: SetupContent, team: string): readonly CombatantRow[] =>
  (content.teams.find((item) => item.id === team)?.combatants ?? []).flatMap((line) => {
    const { archetype, count } = line;
    const given = givenOfLine(line);
    const row: CombatantRow = given === undefined ? { archetype } : { archetype, given };
    return Array.from({ length: count }, () => row);
  });

/**
 * CSIM2, Setup, Teams, Add: the rows of a side with one more: a copy of the last, or, on an empty side, a row of the
 * first Combatant archetype made for it.
 */
export function withAddedRow(
  content: SetupContent,
  side: Side,
  rows: readonly CombatantRow[],
): readonly CombatantRow[] {
  const archetype = content.archetypes.find((item) => item.side === side) ?? content.archetypes[0];
  const added = rows.at(-1) ?? (archetype === undefined ? null : { archetype: archetype.id });
  return added === null ? rows : [...rows, added];
}

const teamsOfSide = (content: SetupContent, side: Side): readonly TacticalCombatTeamGdr[] =>
  content.teams.filter((team) => team.side === side);

/**
 * CSIM2, Setup, Opening: the first TacticalCombatTeam of each side whose Combatants number at most the Tiles of the
 * Starting area of that side on the Combat map shown; the first of the side when none does.
 */
export function openingTeams(content: SetupContent, map: Layout | null): TeamsSetup {
  const opening = (side: Side): SideSetup => {
    const teams = teamsOfSide(content, side);
    const room = map === null ? 0 : startingAreaTiles(map, side).length;
    const fits = teams.find((item) => rowsOfTeam(content, item.id).length <= room);
    const team = (fits ?? teams[0])?.id ?? '';
    return { team, rows: rowsOfTeam(content, team) };
  };
  return { agents: opening('agents'), enemies: opening('enemies') };
}

/**
 * CSIM2, View options: the teams that the view options hold, or null where they hold none or a row names a Combatant
 * archetype, a Weapon, an Armor, or an Explosive that the Game build no longer has, so that the setup opens with its
 * opening teams.
 */
export function keptTeams(content: SetupContent, teams: TeamsSetup | null): TeamsSetup | null {
  if (teams === null) {
    return null;
  }
  const has = (offered: readonly { readonly id: string }[], id: string | undefined): boolean =>
    id === undefined || offered.some((item) => item.id === id);
  const areEquipped = (item: {
    readonly weapon?: string;
    readonly armor?: string;
    readonly explosives?: Readonly<Record<string, number>>;
  }): boolean =>
    has(content.weapons, item.weapon) &&
    has(content.armors, item.armor) &&
    Object.keys(item.explosives ?? {}).every((explosive) => has(content.explosives, explosive));
  const isKept = (row: CombatantRow): boolean =>
    has(content.archetypes, row.archetype) && areEquipped(row) && areEquipped(row.given ?? {});
  return SIDES.every((side) => teams[side].rows.every(isKept)) ? teams : null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isCarried = (count: unknown): count is number =>
  typeof count === 'number' && Number.isInteger(count) && count >= 0 && count <= EXPLOSIVES_CARRIED_MAX;

const ROW_FIELDS: readonly RowField[] = ['missions', 'weapon', 'armor', 'currentHealth', 'exhaustion'];

/** How many of each Explosive a kept value holds. */
const carriedOf = (value: unknown): Readonly<Record<string, number>> =>
  Object.fromEntries(
    Object.entries(isRecord(value) ? value : {}).filter((entry): entry is [string, number] =>
      isCarried(entry[1]),
    ),
  );

/** CSIM2, View options: what a kept value holds of what a TacticalCombatTeam gave a row. */
function givenOf(value: unknown): RowGiven | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { missions, weapon, armor, explosives } = value;
  return {
    ...(typeof missions === 'number' && Number.isInteger(missions) && missions >= 0 ? { missions } : {}),
    ...(typeof weapon === 'string' ? { weapon } : {}),
    ...(typeof armor === 'string' ? { armor } : {}),
    ...(isRecord(explosives) ? { explosives: carriedOf(explosives) } : {}),
  };
}

/** CSIM2, View options: the row that a kept value holds; null where it names no Combatant archetype. */
function rowOf(value: unknown): CombatantRow | null {
  if (!isRecord(value) || typeof value['archetype'] !== 'string') {
    return null;
  }
  const set = ROW_FIELDS.flatMap((field): [RowField, string][] => {
    const text = value[field];
    return typeof text === 'string' ? [[field, text]] : [];
  });
  const given = givenOf(value['given']);
  const carried = carriedOf(value['explosives']);
  return {
    archetype: value['archetype'],
    ...(given === undefined ? {} : { given }),
    ...Object.fromEntries(set),
    ...(Object.keys(carried).length === 0 ? {} : { explosives: carried }),
  };
}

/** CSIM2, View options: the two teams that a kept value holds; null where it does not hold two teams whole. */
export function teamsOf(value: unknown): TeamsSetup | null {
  const sideOf = (held: unknown): SideSetup | null => {
    if (!isRecord(held) || typeof held['team'] !== 'string' || !Array.isArray(held['rows'])) {
      return null;
    }
    const rows = held['rows'].map(rowOf);
    return rows.includes(null) ? null : { team: held['team'], rows: rows as CombatantRow[] };
  };
  const agents = isRecord(value) ? sideOf(value['agents']) : null;
  const enemies = isRecord(value) ? sideOf(value['enemies']) : null;
  return agents === null || enemies === null ? null : { agents, enemies };
}

/**
 * CSIM2, Setup, Names: a Combatant is named after its Combatant archetype and its place among all of that Combatant
 * archetype, those of the Agents' side first, e.g. "Soldier 2".
 */
export function combatantNames(
  content: SetupContent,
  teams: TeamsSetup,
): Readonly<Record<Side, readonly string[]>> {
  const counted = new Map<string, number>();
  const namesOf = (side: Side): readonly string[] =>
    teams[side].rows.map((row) => {
      const place = (counted.get(row.archetype) ?? 0) + 1;
      counted.set(row.archetype, place);
      return `${archetypeOfRow(content, row).name} ${place}`;
    });
  const agents = namesOf('agents');
  return { agents, enemies: namesOf('enemies') };
}

/** The number a field holds; NaN, which the engine rejects, where it holds none. */
const numberOf = (text: string): number => (text.trim() === '' ? Number.NaN : Number(text));

/**
 * CSIM2, Setup, Teams: the Combatants of both sides as the rows give them, each with what their Combatant archetype gives
 * and what their row sets in place of that.
 */
export function combatantsOfTeams(
  content: SetupContent,
  teams: TeamsSetup,
): Readonly<Record<Side, readonly TacticalCombatantSetup[]>> {
  const names = combatantNames(content, teams);
  const combatantsOf = (side: Side): readonly TacticalCombatantSetup[] =>
    teams[side].rows.map((row, index) => ({
      ...combatantOfArchetype(
        archetypeOfRow(content, row),
        names[side][index] ?? '',
        levelOfRow(content, row),
      ),
      weapon: rowValue(content, row, 'weapon'),
      armor: rowValue(content, row, 'armor'),
      currentHealth: numberOf(rowValue(content, row, 'currentHealth')),
      exhaustion: numberOf(rowValue(content, row, 'exhaustion')),
      explosives: Object.fromEntries(
        content.explosives
          .map(({ id }): [string, number] => [id, rowExplosive(content, row, id)])
          .filter(([, count]) => count > 0),
      ),
    }));
  return { agents: combatantsOf('agents'), enemies: combatantsOf('enemies') };
}

/**
 * CSIM2, Setup, Place: the setup that `startTacticalCombat` starts a Tactical combat of: the rows on a Combat map. The
 * Combatant archetypes of `content` are those that the Combatant archetypes tab holds, i.e. with every value changed
 * there.
 */
export const tacticalSetupOf = (
  content: SetupContent,
  map: CombatMap,
  teams: TeamsSetup,
  fight: {
    readonly seed: string;
    readonly plainView?: boolean;
    readonly mode?: CombatMode;
  },
): TacticalCombatSetup => ({
  map,
  ...combatantsOfTeams(content, teams),
  seed: fight.seed,
  ...(fight.plainView === true ? { plainView: true } : {}),
  ...(fight.mode === undefined ? {} : { mode: fight.mode }),
});
