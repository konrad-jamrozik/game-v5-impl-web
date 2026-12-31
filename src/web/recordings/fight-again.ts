/**
 * TREC, Coming back to a fight: the Tactical combat of a Tactical recording, set up once more on the Combat simulator: its Placement, in which everybody stands as they did, the Tactical inputs made right at Begin, and the rows of
 * the setup that make the same two teams, so that it can also be fought with other values. Nothing here reads a
 * browser.
 */
import {
  LEVEL_DEFAULT,
  allAt,
  combatantOfArchetype,
  decodeTacticalSetupSeed,
  deepEqual,
  setupOfTacticalSetupSeed,
  type Result,
  type Side,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalCombatantSetup,
  type TacticalInput,
} from '../../engine/index.ts';
import { kindOfName } from '../../simulators/recordings/recording.ts';
import {
  hasMissions,
  isSameRow,
  keptTeams,
  missionsToLevel,
  rowsOfTeam,
  withRowExplosive,
  withRowValue,
  type CombatantRow,
  type SetupContent,
  type SideSetup,
  type TeamsSetup,
} from '../../simulators/team-rows.ts';
import { fightContentOf } from '../tactical-combat/fight-content.ts';

/** A Tactical combat that is to be fought again. */
export interface FoughtAgain {
  readonly setup: TacticalCombatSetup;
  /** The Tactical combat in its Placement, with everybody where they stood at Begin. */
  readonly placed: TacticalCombatState;
  /** The Tactical inputs that were made after Begin before any time passed, e.g. the Stances that a Drill gives. */
  readonly atBegin: readonly TacticalInput[];
}

/**
 * Sets up the Tactical combat of the text of a Tactical setup seed again, by the rules of the present Game build and, as
 * VARIANT says, with the Variant that it was fought with.
 */
export function setUpAgain(text: string): Result<FoughtAgain> {
  const { tools } = fightContentOf(null);
  const held = decodeTacticalSetupSeed(text);
  const setup = held.ok ? setupOfTacticalSetupSeed(held.value) : held;
  if (!held.ok || !setup.ok) {
    return setup.ok ? (held as Extract<Result<never>, { readonly ok: false }>) : setup;
  }
  let placed = tools.startTacticalCombat(setup.value);
  const atBegin: TacticalInput[] = [];
  for (const { time, input } of held.value.inputs) {
    if (input.kind === 'place') {
      placed = placed.ok ? tools.applyTacticalInput(placed.value, input) : placed;
    } else if (time === 0 && input.kind !== 'begin') {
      atBegin.push(input);
    }
  }
  return placed.ok
    ? { ok: true, autosaveFailures: [], value: { setup: setup.value, placed: placed.value, atBegin } }
    : placed;
}

/** What of a Combatant no row of the setup can change. */
function fixedPart(combatant: TacticalCombatantSetup): object {
  const {
    name: _name,
    weapon: _weapon,
    armor: _armor,
    explosives: _explosives,
    currentHealth: _currentHealth,
    exhaustion: _exhaustion,
    attributes: _attributes,
    ...fixed
  } = combatant;
  return fixed;
}

/**
 * The row of whoever has the Attributes of a Combatant: of a Combatant archetype with their level, of an average new Agent
 * whom some Missions bring to it, or else of one to whom their Attributes are given. Null where there is none.
 */
function rowOfAttributes(content: SetupContent, combatant: TacticalCombatantSetup): CombatantRow | null {
  const attributes = { ...allAt(LEVEL_DEFAULT), ...combatant.attributes };
  const level = attributes.toughness;
  const isAlike = deepEqual(attributes, allAt(level));
  const kind = kindOfName(combatant.name);
  const fitting = [...content.archetypes]
    .sort((a, b) => Number(b.name === kind) - Number(a.name === kind))
    .filter((each) => deepEqual(fixedPart(combatantOfArchetype(each, combatant.name)), fixedPart(combatant)));
  for (const archetype of isAlike ? fitting : []) {
    const row: CombatantRow = { archetype: archetype.id };
    if (archetype.level === level) {
      return row;
    }
    const missions = hasMissions(content, row) ? missionsToLevel(content, archetype, level) : null;
    if (missions !== null) {
      return withRowValue(content, row, 'missions', String(missions));
    }
  }
  const [first] = fitting;
  return first === undefined ? null : { archetype: first.id, given: { attributes } };
}

/** The row of a Combatant, or null where no row makes them. */
function rowOfCombatant(content: SetupContent, combatant: TacticalCombatantSetup): CombatantRow | null {
  const { weapon, armor, currentHealth, exhaustion, explosives = {} } = combatant;
  let row = rowOfAttributes(content, combatant);
  if (row === null) {
    return null;
  }
  row = withRowValue(content, row, 'weapon', weapon);
  row = withRowValue(content, row, 'armor', armor);
  if (currentHealth !== undefined) {
    row = withRowValue(content, row, 'currentHealth', String(currentHealth));
  }
  if (exhaustion !== undefined) {
    row = withRowValue(content, row, 'exhaustion', String(exhaustion));
  }
  for (const { id } of content.explosives) {
    row = withRowExplosive(content, row, id, explosives[id] ?? 0);
  }
  return row;
}

/**
 * The two teams of a setup as rows, so that the setup of the Combat simulator can hold them; null where no row makes
 * one of their Combatants. `before` are the teams that the setup held.
 */
export function teamsOfSetup(
  content: SetupContent,
  setup: Pick<TacticalCombatSetup, Side>,
  before: TeamsSetup,
): TeamsSetup | null {
  const sideOf = (side: Side): SideSetup | null => {
    const rows: CombatantRow[] = [];
    for (const combatant of setup[side]) {
      const row = rowOfCombatant(content, combatant);
      if (row === null) {
        return null;
      }
      rows.push(row);
    }
    for (const { id } of content.teams) {
      const ofTeam = rowsOfTeam(content, id);
      const isTeam =
        ofTeam.length === rows.length &&
        ofTeam.every((row, place) => isSameRow(content, row, rows[place] ?? row));
      if (isTeam) {
        return { team: id, rows: ofTeam };
      }
    }
    return { team: before[side].team, rows };
  };
  const agents = sideOf('agents');
  const enemies = sideOf('enemies');
  return agents === null || enemies === null ? null : keptTeams(content, { agents, enemies });
}
