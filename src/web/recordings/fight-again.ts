/**
 * TREC, Coming back to a fight: the Tactical combat of a Tactical recording, set up once more on the Combat simulator
 * V2: its Placement, in which everybody stands as they did, the Tactical inputs made right at Begin, and the rows of
 * the setup that make the same two teams, so that it can also be fought with other values. Nothing here reads a
 * browser.
 */
import {
  combatantOfArchetype,
  decodeTacticalSetupSeed,
  deepEqual,
  setupOfTacticalSetupSeed,
  type Engine,
  type Result,
  type Side,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalCombatantSetup,
  type TacticalInput,
} from '../../engine/index.ts';
import {
  keptTeams,
  rowsOfTeam,
  withRowExplosive,
  withRowValue,
  type CombatantRow,
  type SetupContent,
  type SideSetup,
  type TeamsSetup,
} from '../combat-v2/team-rows.ts';
import { kindOfName } from './recording.ts';

type Tools = Engine['session']['combatSimulator'];

/** A Tactical combat that is to be fought again. */
export interface FoughtAgain {
  readonly setup: TacticalCombatSetup;
  /** The Tactical combat in its Placement, with everybody where they stood at Begin. */
  readonly placed: TacticalCombatState;
  /** The Tactical inputs that were made after Begin before any time passed, e.g. the Stances that a Drill gives. */
  readonly atBegin: readonly TacticalInput[];
}

/** Sets up the Tactical combat of the text of a Tactical setup seed again, by the rules of the present Game build. */
export function setUpAgain(tools: Tools, text: string): Result<FoughtAgain> {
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
    ...fixed
  } = combatant;
  return fixed;
}

/** The row of a Combatant, or null where they are of no Combatant archetype of `content`. */
function rowOfCombatant(content: SetupContent, combatant: TacticalCombatantSetup): CombatantRow | null {
  const { name, weapon, armor, currentHealth, exhaustion, explosives = {} } = combatant;
  const kind = kindOfName(name);
  const archetype = [...content.archetypes]
    .sort((a, b) => Number(b.name === kind) - Number(a.name === kind))
    .find((each) => deepEqual(fixedPart(combatantOfArchetype(each, name)), fixedPart(combatant)));
  if (archetype === undefined) {
    return null;
  }
  let row: CombatantRow = { archetype: archetype.id };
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
 * The two teams of a setup as rows, so that the setup of the Combat simulator V2 can hold them; null where one of their
 * Combatants is of no Combatant archetype of `content`. `before` are the teams that the setup held.
 */
export function teamsOfSetup(
  content: SetupContent,
  setup: Pick<TacticalCombatSetup, Side>,
  before: TeamsSetup,
): TeamsSetup | null {
  const sideOf = (side: Side): SideSetup | null => {
    const rows = setup[side].map((combatant) => rowOfCombatant(content, combatant));
    if (rows.includes(null)) {
      return null;
    }
    const team = content.teams.find((each) => deepEqual(rowsOfTeam(content, each.id), rows));
    return { team: team?.id ?? before[side].team, rows: rows as CombatantRow[] };
  };
  const agents = sideOf('agents');
  const enemies = sideOf('enemies');
  return agents === null || enemies === null ? null : keptTeams(content, { agents, enemies });
}
