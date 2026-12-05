/**
 * CSIM2, Combat panel: what the Combat panel and the Map view decide of a Tactical combat without drawing: the rows of
 * the setup, what the lines and the buttons read, and what the Map view draws over the Combat map, in metres, so that
 * it is decided and tested without a browser. Nothing here holds a rule of a Tactical combat: what a Combatant can do
 * and what holds for a Tile come from the operations of `session.combatSimulator`.
 *
 * East is +x, south is +z, and up is +y, as in `map-model.ts`.
 */
import {
  FACING_NAMES,
  SHOOTING_ACCURACY_MAX,
  SHOT_TYPE_NAMES,
  SIDES,
  SIDE_NAMES,
  TACTICAL_HEALTH_MAX,
  TACTICAL_SPEED_MAX,
  facingNearest,
  facingStep,
  rotatedFacing,
  tacticalCondition,
  timeUnitsText,
  type CombatMap,
  type Cover,
  type Direction,
  type Facing,
  type ShotType,
  type Side,
  type TacticalAction,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalLogEntry,
  type TacticalMoveOption,
  type TacticalOptions,
  type TacticalOutlook,
  type TacticalShotOption,
  type TacticalSighting,
  type TacticalWeapon,
  type TilePosition,
} from '../../engine/index.ts';

// ---------------------------------------------------------------------------------------------------------------
// Layout

/** CSIM2, Layout, Combat: the key that presses the button. */
export const COMBAT_KEY = 'C';

/** CSIM2, Layout, Combat: what the button reads, which is what pressing it does. */
export function combatButtonLabel(open: boolean): string {
  return open ? 'Close combat' : 'Set up combat';
}

/** CSIM2, Tactical rounds, End phase: the key that presses the button. */
export const END_PHASE_KEY = 'N';

/** CSIM2, Shot rows: the keys that make the Standard shot and the Aimed shot at the picked target. */
export const SHOT_KEYS: Readonly<Record<ShotType, string>> = { standard: 'S', aimed: 'A' };

// ---------------------------------------------------------------------------------------------------------------
// Setup

/** The numbers of a Combatant that a row of the setup holds a field for. */
export type SetupNumber = 'maxHealth' | 'armor' | 'speed' | 'accuracy';

/**
 * One row of the setup: a Combatant as its fields hold it. Each number is held as typed, which the operation that
 * starts a Tactical combat checks.
 */
export interface SetupRow extends Readonly<Record<SetupNumber, string>> {
  readonly name: string;
  /** The identifier of the Tactical weapon the select shows. */
  readonly weapon: string;
}

export type SetupRows = Readonly<Record<Side, readonly SetupRow[]>>;

/**
 * CSIM2, Setup: the field of each number of a Combatant, in the order of a row: what heads it, its term in full,
 * which the tooltip of a short head gives, and the values the rules permit.
 */
export const SETUP_FIELDS: readonly {
  readonly key: SetupNumber;
  readonly head: string;
  readonly term: string;
  readonly min: number;
  readonly max: number;
}[] = [
  { key: 'maxHealth', head: 'Max', term: 'Effective max health', min: 1, max: TACTICAL_HEALTH_MAX },
  { key: 'armor', head: 'Armor', term: 'Effective armor', min: 0, max: TACTICAL_HEALTH_MAX },
  { key: 'speed', head: 'Tactical speed', term: 'Tactical speed', min: 0, max: TACTICAL_SPEED_MAX },
  {
    key: 'accuracy',
    head: 'Shooting accuracy',
    term: 'Shooting accuracy',
    min: 0,
    max: SHOOTING_ACCURACY_MAX,
  },
];

/**
 * CSIM2, Setup: the setup opens with 4 Combatants on each side, each with an effective max health of 30, an effective
 * armor of 0, a Tactical speed of 60, a Shooting accuracy of 60, and the first Tactical weapon.
 */
export const OPENING_COMBATANTS = 4;
export const OPENING_NUMBERS: Readonly<Record<SetupNumber, number>> = {
  maxHealth: 30,
  armor: 0,
  speed: 60,
  accuracy: 60,
};

/** CSIM2, Setup: the Seed field opens holding "1". */
export const OPENING_SEED = '1';

const ROW_NOUNS: Readonly<Record<Side, string>> = { agents: 'Agent', enemies: 'Enemy' };

/** CSIM2, Setup: a row is named after its side and its place, e.g. "Agent 5". */
export function rowName(side: Side, place: number): string {
  return `${ROW_NOUNS[side]} ${place}`;
}

/** A row with the values the setup opens with; `weapons` are the Tactical weapons the select lists. */
function openingRow(side: Side, place: number, weapons: readonly TacticalWeapon[]): SetupRow {
  return {
    name: rowName(side, place),
    maxHealth: String(OPENING_NUMBERS.maxHealth),
    armor: String(OPENING_NUMBERS.armor),
    speed: String(OPENING_NUMBERS.speed),
    accuracy: String(OPENING_NUMBERS.accuracy),
    weapon: weapons[0]?.id ?? '',
  };
}

export function openingSetup(weapons: readonly TacticalWeapon[]): SetupRows {
  const rows = (side: Side): SetupRow[] =>
    Array.from({ length: OPENING_COMBATANTS }, (_, index) => openingRow(side, index + 1, weapons));
  return { agents: rows('agents'), enemies: rows('enemies') };
}

/** CSIM2, Setup, Add: appends a row named after its side and its place, with the values of the row above it. */
export function rowAdded(rows: SetupRows, side: Side, weapons: readonly TacticalWeapon[]): SetupRows {
  const own = rows[side];
  const place = own.length + 1;
  const above = own.at(-1);
  return {
    ...rows,
    [side]: [
      ...own,
      above === undefined ? openingRow(side, place, weapons) : { ...above, name: rowName(side, place) },
    ],
  };
}

/** CSIM2, Setup, Remove: removes a row; the only row of a side stays. */
export function rowRemoved(rows: SetupRows, side: Side, index: number): SetupRows {
  const own = rows[side];
  return own.length <= 1 ? rows : { ...rows, [side]: own.filter((_, at) => at !== index) };
}

export function rowChanged(rows: SetupRows, side: Side, index: number, change: Partial<SetupRow>): SetupRows {
  return { ...rows, [side]: rows[side].map((row, at) => (at === index ? { ...row, ...change } : row)) };
}

/** What the field of a number holds, as a number: a text that is no whole number is no number. */
const numberOf = (text: string): number => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);

/**
 * CSIM2, Setup, Place: the setup the operation starts a Tactical combat of: the rows, on the Combat map shown, with
 * the seed the Seed field holds.
 */
export function setupOf(map: CombatMap, rows: SetupRows, seed: string): TacticalCombatSetup {
  const side = (which: Side) =>
    rows[which].map((row) => ({
      name: row.name.trim(),
      speed: numberOf(row.speed),
      maxHealth: numberOf(row.maxHealth),
      armor: numberOf(row.armor),
      accuracy: numberOf(row.accuracy),
      weapon: row.weapon,
    }));
  return { map, agents: side('agents'), enemies: side('enemies'), seed };
}

/** CSIM2, Setup: the line above Place while the Combat map shown is not a valid Combat map. */
export const INVALID_MAP_LINE = 'This Combat map is not valid, so no Tactical combat is fought on it.';

// ---------------------------------------------------------------------------------------------------------------
// Lines and labels

const phaseText = (round: number, side: Side): string => `Tactical round ${round} · ${SIDE_NAMES[side]}`;

/** CSIM2, Tactical rounds, Phase line: the Tactical round and the side, e.g. "Tactical round 2 · Agents' side". */
export function phaseLine(state: TacticalCombatState): string {
  return state.phase === null ? 'Placement' : phaseText(state.round, state.phase);
}

/** CSIM2, Tactical rounds, Combatants: current health over effective max health, e.g. "24 / 30". */
export function healthLine(combatant: TacticalCombatant): string {
  return `${combatant.health} / ${combatant.maxHealth}`;
}

/** CSIM2, Tactical rounds, Combatants: the current armor while the Combatant has any, e.g. "+5". */
export function armorLine(combatant: TacticalCombatant): string | null {
  return combatant.currentArmor > 0 ? `+${combatant.currentArmor}` : null;
}

/**
 * CSIM2, Tactical rounds, Combatants: what a Combatant that is not Able to fight reads in place of its Time Units;
 * null for one that is.
 */
export function conditionLine(combatant: TacticalCombatant): string | null {
  const condition = tacticalCondition(combatant);
  return condition === 'dead' ? 'Dead' : condition === 'incapacitated' ? 'Incapacitated' : null;
}

export const ableToFight = (combatant: TacticalCombatant): boolean =>
  tacticalCondition(combatant) === 'ableToFight';

/** CSIM2, Tactical rounds, Combatants: Time Units over Maximum Time Units, e.g. "41.3 / 55.0 TU". */
export function timeUnitsLine(combatant: TacticalCombatant): string {
  return `${timeUnitsText(combatant.timeUnits)} / ${timeUnitsText(combatant.maxTimeUnits)} TU`;
}

export function facingLine(facing: Facing): string {
  return `Facing ${FACING_NAMES[facing]}`;
}

export type RotateSide = 'left' | 'right';

/** CSIM2, Placement and Tactical rounds: the Facing 45° to the left or to the right of another, seen from above. */
export function facingToThe(side: RotateSide, facing: Facing): Facing {
  return rotatedFacing(facing, side === 'left' ? -1 : 1);
}

/**
 * CSIM2: what a Rotate button reads. In the Tactical rounds it reads the cost of its Rotation, in hundredths of a
 * Time Unit, e.g. "Rotate left (1.0 TU)"; in Placement, where it costs nothing, `cost` is null.
 */
export function rotateLabel(side: RotateSide, cost: number | null): string {
  return cost === null ? `Rotate ${side}` : `Rotate ${side} (${timeUnitsText(cost)} TU)`;
}

/** CSIM2, Tactical rounds, Path: the cost of the Move and what it leaves, e.g. "Move: 13.7 TU, 41.3 TU left". */
export function moveLine(move: TacticalMoveOption): string {
  return `Move: ${timeUnitsText(move.cost)} TU, ${timeUnitsText(move.timeUnitsLeft)} TU left`;
}

const COVER_TEXT: Readonly<Record<Cover, string>> = {
  none: 'no cover',
  half: 'Half cover',
  full: 'Full cover',
};

/** A share of 1000 as a percentage with one decimal place, e.g. 266 as "26.6%". */
export function thousandthsText(thousandths: number): string {
  return `${Math.trunc(thousandths / 10)}.${thousandths % 10}%`;
}

/** The first word of the name of a Shot type, as a button and a readout name it: "Standard" or "Aimed". */
const shotWord = (shotType: ShotType): string => SHOT_TYPE_NAMES[shotType].replace(' shot', '');

const nameOf = (state: TacticalCombatState, id: string): string =>
  state.combatants.find((combatant) => combatant.id === id)?.name ?? id;

/**
 * CSIM2, Tactical rounds, Outlook: a Combatant of the other side in Line of sight, with the cover the Tile has against
 * it, where the Tile lies outside its Cone, and the Hit chance of each shot the selected Combatant would have at it
 * from the Tile, e.g. "Enemy 2: Half cover, outside its Cone · Standard 26.6% · Aimed 41.0%".
 */
export function sightingLine(
  name: string,
  sighting: TacticalSighting,
  shots: readonly TacticalShotOption[],
): string {
  const chances = shots
    .filter((shot) => shot.target === sighting.combatant)
    .map((shot) => ` · ${shotWord(shot.shotType)} ${thousandthsText(shot.hitChance)}`);
  return `${name}: ${COVER_TEXT[sighting.cover]}${sighting.inItsCone ? '' : ', outside its Cone'}${chances.join('')}`;
}

/**
 * The lines of the outlook of a Tile: one for each Combatant of the other side in Line of sight. `shots` are those
 * the selected Combatant would have from the Tile.
 */
export function outlookLines(
  state: TacticalCombatState,
  outlook: TacticalOutlook,
  shots: readonly TacticalShotOption[],
): string[] {
  return outlook.sighted.map((sighting) => sightingLine(nameOf(state, sighting.combatant), sighting, shots));
}

// ---------------------------------------------------------------------------------------------------------------
// Shots

const tilesText = (count: number): string => `${count} ${count === 1 ? 'Tile' : 'Tiles'}`;

/** CSIM2, Shot rows: one target of the selected Combatant, with its shots. */
export interface ShotRow {
  readonly target: string;
  /** The Target line, e.g. "Enemy 2 · 14 Tiles · Half cover · unseen". */
  readonly line: string;
  readonly shots: readonly TacticalShotOption[];
}

/**
 * CSIM2, Shot rows: each Combatant the shots name, in the order of the other side, which is the order of the shots.
 * The Target line gives the name of the target, the distance, the cover the target has against the selected
 * Combatant, and "unseen" where the selected Combatant is an Unseen attacker.
 */
export function shotRows(state: TacticalCombatState, shots: readonly TacticalShotOption[]): ShotRow[] {
  const rows: ShotRow[] = [];
  for (const shot of shots) {
    const row = rows.find((item) => item.target === shot.target);
    if (row !== undefined) {
      rows[rows.indexOf(row)] = { ...row, shots: [...row.shots, shot] };
      continue;
    }
    rows.push({
      target: shot.target,
      line: `${nameOf(state, shot.target)} · ${tilesText(shot.distance)} · ${COVER_TEXT[shot.cover]}${shot.unseenAttacker ? ' · unseen' : ''}`,
      shots: [shot],
    });
  }
  return rows;
}

/** CSIM2, Shot rows: what a Shot button reads, e.g. "Standard 26.6% · 13.8 TU". */
export function shotLabel(shot: TacticalShotOption): string {
  return `${shotWord(shot.shotType)} ${thousandthsText(shot.hitChance)} · ${timeUnitsText(shot.cost)} TU`;
}

/**
 * CSIM2, Shot rows: the target that is picked: the one picked by hand while the shots still name it, and otherwise
 * the only target while there is exactly one.
 */
export function pickedTarget(rows: readonly ShotRow[], picked: string | null): string | null {
  if (picked !== null && rows.some((row) => row.target === picked)) {
    return picked;
  }
  return rows.length === 1 ? (rows[0]?.target ?? null) : null;
}

// ---------------------------------------------------------------------------------------------------------------
// The Tactical log

/** CSIM2, Log lines: the margin of a shot: the difference between the Hit chance and the Hit roll, e.g. "9.0%". */
const marginText = (hitChance: number, hitRoll: number): string =>
  thousandthsText(Math.abs(hitChance - hitRoll));

/** CSIM2, Log lines: the line of one entry of the Tactical log. */
export function logLine(state: TacticalCombatState, entry: TacticalLogEntry): string {
  const { action, shot } = entry;
  const cost = `(${timeUnitsText(entry.cost)} TU)`;
  switch (action.kind) {
    case 'place':
      return `${nameOf(state, action.combatant)} is placed`;
    case 'begin':
      return phaseText(1, 'agents');
    case 'endPhase':
      // The Tactical phase that starts: that of the Enemies' side, or that of the Agents' side of the next round.
      return entry.phase === 'agents'
        ? phaseText(entry.round, 'enemies')
        : phaseText(entry.round + 1, 'agents');
    case 'move':
      return `${nameOf(state, action.combatant)} moves ${tilesText(action.path.length)} ${cost}`;
    case 'rotate':
      return `${nameOf(state, action.combatant)} faces ${FACING_NAMES[action.facing]} ${cost}`;
    case 'retreat':
      return 'The Agents retreat.';
    case 'shoot': {
      const target = nameOf(state, action.target);
      const head = `${nameOf(state, action.combatant)} → ${target}: ${SHOT_TYPE_NAMES[action.shotType]} ${cost}`;
      if (shot === null) {
        return head;
      }
      const margin = marginText(shot.hitChance, shot.hitRoll);
      if (!shot.hit) {
        return `${head}, ${thousandthsText(shot.hitChance)}, Miss (by ${margin})`;
      }
      const armor = shot.armorRemoved > 0 ? `armor −${shot.armorRemoved}, ` : '';
      const left =
        shot.left === 'dead'
          ? `, ${target} is dead`
          : shot.left === 'incapacitated'
            ? `, ${target} is Incapacitated`
            : '';
      return `${head}, ${thousandthsText(shot.hitChance)}, Hit (by ${margin}): ${armor}health −${shot.healthRemoved}${left}`;
    }
  }
}

/** One line of the Tactical log part, with the number of its Tactical action in the Tactical log, from 1. */
export interface LogLine {
  readonly number: number;
  readonly text: string;
}

/**
 * CSIM2, Log lines: the lines of the Tactical log, the latest last. In the Tactical rounds they start at the Begin
 * action; at the end they are all of them, the Place actions among them.
 */
export function logLines(state: TacticalCombatState, from: 'begin' | 'start'): LogLine[] {
  const first = from === 'start' ? 0 : state.log.findIndex((entry) => entry.action.kind === 'begin');
  return first < 0
    ? []
    : state.log.slice(first).map((entry, index) => ({
        number: first + index + 1,
        text: logLine(state, entry),
      }));
}

// ---------------------------------------------------------------------------------------------------------------
// End and replay

/** CSIM2, End and replay, Outcome line: the Combat outcome and the Tactical round in which it came. */
export function outcomeLine(state: TacticalCombatState): string {
  return `${state.outcome ?? ''} in Tactical round ${state.round}`;
}

const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** CSIM2, End and replay, Outcome line: the shots a side made and those that hit, e.g. "Agents' side: 14 shots, 6 hits". */
export function sideShotsLine(state: TacticalCombatState, side: Side): string {
  const shots = state.log.flatMap((entry) =>
    entry.phase === side && entry.shot !== null ? [entry.shot] : [],
  );
  return `${SIDE_NAMES[side]}: ${counted(shots.length, 'shot')}, ${counted(shots.filter((shot) => shot.hit).length, 'hit')}`;
}

/**
 * CSIM2, End and replay, Replay: which state the replay shows: `position` Tactical actions of `total` have been
 * made in it, e.g. "Tactical action 41 of 57", and "Start" before the first.
 */
export function replayPositionLine(position: number, total: number): string {
  return position === 0 ? 'Start' : `Tactical action ${position} of ${total}`;
}

export type ReplayStep = 'first' | 'back' | 'forward' | 'last';

/** CSIM2, End and replay, Replay: the buttons, in their order, with what each reads. */
export const REPLAY_STEPS: readonly { readonly step: ReplayStep; readonly label: string }[] = [
  { step: 'first', label: 'First' },
  { step: 'back', label: 'Back' },
  { step: 'forward', label: 'Forward' },
  { step: 'last', label: 'Last' },
];

/** The position a button of the replay moves it to; the same position where it cannot move. */
export function replayMoved(position: number, total: number, step: ReplayStep): number {
  switch (step) {
    case 'first':
      return 0;
    case 'back':
      return Math.max(0, position - 1);
    case 'forward':
      return Math.min(total, position + 1);
    case 'last':
      return total;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The pointer

export const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

/**
 * CSIM2, Combatants on the Map view: the Tile under the pointer is the one whose floor the pointer is over, for the
 * point of the floor under it in metres east and south of the north-west corner; none off the Combat map.
 */
export function tileUnder(
  map: { readonly width: number; readonly height: number },
  point: { readonly x: number; readonly z: number } | null,
): TilePosition | null {
  if (point === null || point.x < 0 || point.z < 0 || point.x >= map.width || point.z >= map.height) {
    return null;
  }
  return { x: Math.floor(point.x), y: Math.floor(point.z) };
}

/** The Combatant Able to fight that stands on a Tile; a Combatant that is not holds its Tile no longer. */
export function combatantOn(state: TacticalCombatState, tile: TilePosition | null): TacticalCombatant | null {
  return tile === null
    ? null
    : (state.combatants.find((combatant) => ableToFight(combatant) && sameTile(combatant.tile, tile)) ??
        null);
}

/** The Move of the options that ends on a Tile, if one does. */
export function moveTo(
  options: TacticalOptions | null,
  tile: TilePosition | null,
): TacticalMoveOption | null {
  return tile === null ? null : (options?.moves.find((move) => sameTile(move.tile, tile)) ?? null);
}

/** What a click of the primary mouse button on the Map view does during the Tactical rounds. */
export type PrimaryClick =
  | { readonly kind: 'select'; readonly combatant: string }
  | { readonly kind: 'pick'; readonly target: string }
  | { readonly kind: 'act'; readonly action: TacticalAction };

/**
 * CSIM2, Tactical rounds: a click of the primary mouse button on a Tile selects the Combatant on it when it is of the
 * side whose Tactical phase it is, picks it when a shot of the selected Combatant names it (Shot rows), and makes the
 * Move of the selected Combatant that ends on the Tile (Path). `actor` is the selected Combatant and `options` what it
 * can do. Null where the click does nothing, as it does during Placement, where a press drags.
 */
export function primaryClick(
  state: TacticalCombatState,
  actor: TacticalCombatant | null,
  options: TacticalOptions | null,
  tile: TilePosition | null,
): PrimaryClick | null {
  if (state.stage !== 'rounds') {
    return null;
  }
  const on = combatantOn(state, tile);
  if (on !== null) {
    if (on.side === state.phase) {
      return { kind: 'select', combatant: on.id };
    }
    return actor !== null && options?.shots.some((shot) => shot.target === on.id) === true
      ? { kind: 'pick', target: on.id }
      : null;
  }
  const move = actor === null ? null : moveTo(options, tile);
  return actor === null || move === null
    ? null
    : { kind: 'act', action: { kind: 'move', combatant: actor.id, path: move.path } };
}

/**
 * CSIM2, Placement, Face, and Aiming by click: the Tactical action a click of the secondary mouse button on a Tile
 * makes for the selected Combatant, `actor`. On the Tile of a Combatant of the other side that is Able to fight it is
 * the Standard shot at that Combatant, or the Aimed shot while the Shift key is held; on any other Tile but its own it
 * turns the Combatant to the Facing nearest to the direction from its Tile to that Tile, by a Rotation, or during
 * Placement by the Place action where it stands. Null where the click does nothing: without a selected Combatant, off
 * the Combat map, on its own Tile, and toward the Facing it has. Whether the rules allow the Tactical action is for
 * the engine to say.
 */
export function secondaryClick(
  state: TacticalCombatState,
  actor: TacticalCombatant | null,
  tile: TilePosition | null,
  shift: boolean,
): TacticalAction | null {
  if (actor === null || tile === null || sameTile(actor.tile, tile) || state.stage === 'ended') {
    return null;
  }
  if (state.stage === 'rounds') {
    const on = combatantOn(state, tile);
    if (on !== null && on.side !== actor.side) {
      return { kind: 'shoot', combatant: actor.id, target: on.id, shotType: shift ? 'aimed' : 'standard' };
    }
  }
  const facing = facingNearest(tile.x - actor.tile.x, tile.y - actor.tile.y);
  if (facing === actor.facing) {
    return null;
  }
  return state.stage === 'placement'
    ? { kind: 'place', combatant: actor.id, tile: actor.tile, facing }
    : { kind: 'rotate', combatant: actor.id, facing };
}

/** CSIM2, Placement: the help line of the part. */
export const PLACEMENT_HELP_LINE =
  'Drag a Combatant to a Tile of the Starting area of its side. Right-click a Tile to face it.';

/** CSIM2, Aiming by click: the help line of the readouts. */
export const AIMING_HELP_LINE =
  'Right-click a Tile to face it, or a Combatant of the other side for a Standard shot; hold Shift for an Aimed shot.';

// ---------------------------------------------------------------------------------------------------------------
// What the Map view draws

/** A point of the floor, in metres. */
export interface FloorPoint {
  readonly x: number;
  readonly z: number;
}

const centreOf = (tile: TilePosition): FloorPoint => ({ x: tile.x + 0.5, z: tile.y + 0.5 });

/**
 * The angle of a Facing around the upright axis: a solid whose length lies along +z, turned by it, points along the
 * Facing. Zero points south, and a quarter turn points east.
 */
export function facingTurn(facing: Facing): number {
  const step = facingStep(facing);
  return Math.atan2(step.x, step.y);
}

/** CSIM2, Combatants on the Map view: a figure is a body, a head, and a bar that points along its Facing. */
export const FIGURE = {
  body: { width: 0.46, height: 1.4, depth: 0.3 },
  head: { size: 0.3 },
  /** The bar starts at the front of the body, at the height of the shoulders, and ends inside its Tile. */
  bar: { length: 0.3, thickness: 0.1, height: 1.25 },
  /** Aiming: the Combatant holds its bar out this many times as long. */
  aimingBarFactor: 2,
  /** Fallen: the body lies along the Facing, this much shorter than it stood, so that it stays on its Tile. */
  fallenLength: 0.62,
} as const;

/** One solid of a figure: a box by its centre and its size, turned around the upright axis. */
export interface FigurePart {
  readonly part: 'body' | 'head' | 'bar';
  readonly side: Side;
  /** Fallen: the figure of a Combatant that is not Able to fight, which is drawn darkened. */
  readonly fallen: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  readonly turn: number;
}

/**
 * CSIM2, Combatants on the Map view: the solids of the figure of a Combatant. `aiming` is whether it made the last
 * Tactical action and that was a shot, so that it holds its bar out twice as long. A Combatant that is not Able to
 * fight lies on the floor of its Tile, without a bar.
 */
export function figureParts(combatant: TacticalCombatant, aiming = false): FigurePart[] {
  const centre = centreOf(combatant.tile);
  const turn = facingTurn(combatant.facing);
  const { body, head } = FIGURE;
  const { side } = combatant;
  if (!ableToFight(combatant)) {
    // The body lies along the Facing with its middle on the centre of the Tile, and the head ahead of it.
    const along = FIGURE.fallenLength / 2 + head.size / 2;
    return [
      {
        part: 'body',
        side,
        fallen: true,
        x: centre.x,
        y: body.depth / 2,
        z: centre.z,
        sizeX: body.width,
        sizeY: body.depth,
        sizeZ: FIGURE.fallenLength,
        turn,
      },
      {
        part: 'head',
        side,
        fallen: true,
        x: centre.x + Math.sin(turn) * along,
        y: head.size / 2,
        z: centre.z + Math.cos(turn) * along,
        sizeX: head.size,
        sizeY: head.size,
        sizeZ: head.size,
        turn,
      },
    ];
  }
  const bar = { ...FIGURE.bar, length: FIGURE.bar.length * (aiming ? FIGURE.aimingBarFactor : 1) };
  const ahead = body.depth / 2 + bar.length / 2;
  return [
    {
      part: 'body',
      side,
      fallen: false,
      x: centre.x,
      y: body.height / 2,
      z: centre.z,
      sizeX: body.width,
      sizeY: body.height,
      sizeZ: body.depth,
      turn,
    },
    {
      part: 'head',
      side,
      fallen: false,
      x: centre.x,
      y: body.height + head.size / 2,
      z: centre.z,
      sizeX: head.size,
      sizeY: head.size,
      sizeZ: head.size,
      turn,
    },
    {
      part: 'bar',
      side,
      fallen: false,
      x: centre.x + Math.sin(turn) * ahead,
      y: bar.height,
      z: centre.z + Math.cos(turn) * ahead,
      sizeX: bar.thickness,
      sizeY: bar.thickness,
      sizeZ: bar.length,
      turn,
    },
  ];
}

/** CSIM2, Tactical rounds, Reach: the tint has this many strengths. */
export const REACH_LEVELS = 4;

/** A Tile on which a Move can end, with the strength of its tint: 0 is the faintest. */
export interface ReachTint {
  readonly tile: TilePosition;
  readonly level: number;
}

/**
 * CSIM2, Tactical rounds, Reach: each Tile on which a Move can end is tinted, the stronger the more Time Units the
 * Move leaves, of the Time Units the Combatant has.
 */
export function reachTints(moves: readonly TacticalMoveOption[], timeUnits: number): ReachTint[] {
  return moves.map((move) => ({
    tile: move.tile,
    level:
      timeUnits <= 0
        ? 0
        : Math.min(REACH_LEVELS - 1, Math.floor((move.timeUnitsLeft * REACH_LEVELS) / timeUnits)),
  }));
}

/** A straight stretch of a line on the Map view: its middle, its length, and its angle around the upright axis. */
export interface Segment {
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly turn: number;
}

export function segmentBetween(from: FloorPoint, to: FloorPoint): Segment {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return {
    x: (from.x + to.x) / 2,
    z: (from.z + to.z) / 2,
    length: Math.hypot(dx, dz),
    turn: Math.atan2(dx, dz),
  };
}

/** CSIM2, Tactical rounds, Path: the Path as a line from the centre of each Tile to the centre of the next. */
export function pathSegments(from: TilePosition, path: readonly TilePosition[]): Segment[] {
  const points = [from, ...path].map(centreOf);
  return points.slice(1).map((point, index) => segmentBetween(points[index] ?? point, point));
}

/** CSIM2, Tactical rounds, Cone: the wedge is 120° wide and 8 Tiles long. */
export const CONE_LENGTH = 8;
export const CONE_HALF_ANGLE = Math.PI / 3;
/** The arc of the wedge is drawn as this many straight stretches. */
export const CONE_ARC_STEPS = 16;

/**
 * CSIM2, Tactical rounds, Cone: the wedge of a Combatant on the floor: the centre of its Tile, then the points of its
 * arc from one side of the Facing to the other.
 */
export function coneWedge(tile: TilePosition, facing: Facing): FloorPoint[] {
  const centre = centreOf(tile);
  const turn = facingTurn(facing);
  const arc = Array.from({ length: CONE_ARC_STEPS + 1 }, (_, index) => {
    const angle = turn - CONE_HALF_ANGLE + (2 * CONE_HALF_ANGLE * index) / CONE_ARC_STEPS;
    return { x: centre.x + Math.sin(angle) * CONE_LENGTH, z: centre.z + Math.cos(angle) * CONE_LENGTH };
  });
  return [centre, ...arc];
}

/** CSIM2, Tactical rounds, Outlook: a bar is low for Half cover and high for Full cover; None has no bar. */
export const COVER_BAR_HEIGHTS: Readonly<Record<Exclude<Cover, 'none'>, number>> = { half: 0.5, full: 1.4 };
/** A bar lies along its Edge, this far inside its Tile, so that it stands clear of the Edge piece. */
export const COVER_BAR_INSET = 0.12;
export const COVER_BAR_LENGTH = 0.84;
export const COVER_BAR_THICKNESS = 0.06;

/** One bar of the outlook: a box that stands on the floor, by the middle of its foot and its size. */
export interface CoverBar {
  readonly side: Direction;
  readonly cover: Exclude<Cover, 'none'>;
  readonly x: number;
  readonly z: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
}

const BAR_PLACES: Readonly<Record<Direction, { dx: number; dz: number; alongX: boolean }>> = {
  north: { dx: 0, dz: -1, alongX: true },
  east: { dx: 1, dz: 0, alongX: false },
  south: { dx: 0, dz: 1, alongX: true },
  west: { dx: -1, dz: 0, alongX: false },
};

/** CSIM2, Tactical rounds, Outlook: each side of the Tile that has cover is marked by a bar along its Edge. */
export function coverBars(tile: TilePosition, cover: Readonly<Record<Direction, Cover>>): CoverBar[] {
  const centre = centreOf(tile);
  const bars: CoverBar[] = [];
  for (const side of ['north', 'east', 'south', 'west'] as const) {
    const has = cover[side];
    if (has === 'none') {
      continue;
    }
    const place = BAR_PLACES[side];
    const out = 0.5 - COVER_BAR_INSET;
    bars.push({
      side,
      cover: has,
      x: centre.x + place.dx * out,
      z: centre.z + place.dz * out,
      sizeX: place.alongX ? COVER_BAR_LENGTH : COVER_BAR_THICKNESS,
      sizeY: COVER_BAR_HEIGHTS[has],
      sizeZ: place.alongX ? COVER_BAR_THICKNESS : COVER_BAR_LENGTH,
    });
  }
  return bars;
}

/** CSIM2, Combatants on the Map view, Aiming: the line of a shot, at the height of the shoulders. */
export interface ShotLine extends Segment {
  readonly height: number;
  /** In Accent for a hit, and thin and pale for a miss. */
  readonly hit: boolean;
}

/**
 * CSIM2, Combatants on the Map view, Aiming: the shot the last Tactical action of a state was, with the Combatant
 * that made it and its line to the target; null when the last Tactical action was no shot.
 */
export function lastShot(
  state: TacticalCombatState,
): { readonly shooter: string; readonly line: ShotLine } | null {
  const entry = state.log.at(-1);
  if (entry === undefined || entry.action.kind !== 'shoot' || entry.shot === null) {
    return null;
  }
  const { combatant, target } = entry.action;
  const from = state.combatants.find((item) => item.id === combatant);
  const to = state.combatants.find((item) => item.id === target);
  if (from === undefined || to === undefined) {
    return null;
  }
  return {
    shooter: from.id,
    line: {
      ...segmentBetween(centreOf(from.tile), centreOf(to.tile)),
      height: FIGURE.bar.height,
      hit: entry.shot.hit,
    },
  };
}

/** What the Map view draws of a Tactical combat, over the Combat map. */
export interface CombatOverlay {
  readonly figures: readonly FigurePart[];
  /** Aiming: the line of the shot the last Tactical action was, or null. */
  readonly shot: ShotLine | null;
  /** The centre of the Tile of the selected Combatant, which stands in a ring. */
  readonly ring: FloorPoint | null;
  readonly reach: readonly ReachTint[];
  readonly path: readonly Segment[];
  /** The lines from the Tile of the outlook to each Combatant of the other side in Line of sight. */
  readonly sight: readonly Segment[];
  readonly cone: readonly FloorPoint[] | null;
  readonly cover: readonly CoverBar[];
}

/**
 * CSIM2, Combatants on the Map view and Tactical rounds: what the Map view draws for a Tactical combat as it stands.
 *
 * - `options` are those of the selected Combatant, and null where it has none to show, e.g. during Placement.
 * - `hover` is the Tile under the pointer.
 * - `outlook` is the outlook of `outlookTile`: the Tile under the pointer while a Move of the selected Combatant can
 *   end there, and otherwise the Tile it stands on.
 */
export function combatOverlay(input: {
  readonly state: TacticalCombatState;
  readonly selected: string | null;
  readonly options: TacticalOptions | null;
  readonly hover: TilePosition | null;
  readonly outlookTile: TilePosition | null;
  readonly outlook: TacticalOutlook | null;
}): CombatOverlay {
  const { state, options, hover, outlookTile, outlook } = input;
  const selected = state.combatants.find((combatant) => combatant.id === input.selected) ?? null;
  const fighting = state.stage === 'rounds';
  const move = selected === null ? null : moveTo(options, hover);
  // Cone: that of the selected Combatant, or of another Combatant while the pointer is over its Tile.
  const hovered = combatantOn(state, hover);
  const looking = fighting ? (hovered !== null && hovered.id !== selected?.id ? hovered : selected) : null;
  const shot = lastShot(state);
  return {
    // The figures of the fallen come first, so that a Combatant that stands on the Tile of one is drawn over it.
    figures: [...state.combatants]
      .sort((a, b) => Number(ableToFight(a)) - Number(ableToFight(b)))
      .flatMap((combatant) => figureParts(combatant, combatant.id === shot?.shooter)),
    shot: shot?.line ?? null,
    ring: selected === null ? null : centreOf(selected.tile),
    reach: selected === null || options === null ? [] : reachTints(options.moves, selected.timeUnits),
    path: selected === null || move === null ? [] : pathSegments(selected.tile, move.path),
    sight:
      outlook === null || outlookTile === null
        ? []
        : outlook.sighted.flatMap((sighting) => {
            const other = state.combatants.find((combatant) => combatant.id === sighting.combatant);
            return other === undefined ? [] : [segmentBetween(centreOf(outlookTile), centreOf(other.tile))];
          }),
    cone: looking === null ? null : coneWedge(looking.tile, looking.facing),
    cover: outlook === null || outlookTile === null ? [] : coverBars(outlookTile, outlook.cover),
  };
}

/** The Combatants of a Tactical combat as the Combat panel lists them: the Agents' side first. */
export function combatantsBySide(
  state: TacticalCombatState,
): { readonly side: Side; readonly combatants: readonly TacticalCombatant[] }[] {
  return SIDES.map((side) => ({
    side,
    combatants: state.combatants.filter((combatant) => combatant.side === side),
  }));
}
