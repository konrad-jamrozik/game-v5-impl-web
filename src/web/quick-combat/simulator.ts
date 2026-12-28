/**
 * CSIM: what the Quick combat simulator is filled from and what its Fight fights: the two teams as the rows of the setup
 * of the Combat simulator V2, the Combat map on whose ground they fight, and the seed. Nothing here reads a browser,
 * draws, or fights.
 */
import {
  SIDES,
  decodeTacticalSetupSeed,
  encodeTacticalSetupSeed,
  isTacticalSetupSeedText,
  type Engine,
  type QuickSetup,
  type Side,
  type TacticalCombatTeamGdr,
} from '../../engine/index.ts';
import { newSeed } from '../combat-v2/combat-model.ts';
import {
  combatantsOfTeams,
  keptTeams,
  rowsOfTeam,
  setupContentOf,
  teamsOf,
  type SetupContent,
  type SideSetup,
} from '../combat-v2/team-rows.ts';
import { teamsOfSetup } from '../recordings/fight-again.ts';

type Tools = Engine['session']['combatSimulator'];

/** CSIM: what the Game build gives the Quick combat simulator. */
export interface SimulatorContent {
  /** What the rows are filled from; the Enemies of each Mission lead the teams of the Enemies' side. */
  readonly setup: SetupContent;
  /** CSIM, Teams, Combat map: those on which Missions are fought, in the order of their MissionSiteArchetypes. */
  readonly maps: readonly { readonly id: string; readonly name: string }[];
  /** The Combat map of each Mission whose Enemies are a team, by the `id` of that team. */
  readonly mapOfTeam: ReadonlyMap<string, string>;
}

/** CSIM: what the Quick combat simulator holds, and keeps across Sessions. */
export interface SimulatorSetup {
  /** The `id` of the Combat map. */
  readonly map: string;
  readonly teams: Readonly<Record<Side, SideSetup>>;
  /**
   * CSIM, Seed: what the Seed field holds: a seed, or the text of a Tactical setup seed whose teams the rows cannot hold,
   * which Fight then fights as it is.
   */
  readonly seed: string;
}

/** CSIM, Teams: the seed of the setup at which the Quick combat simulator opens first. */
export const FIRST_SEED = '1';

/** CSIM: what the Game build gives the Quick combat simulator; null where an operation that returns it is rejected. */
export function simulatorContentOf(tools: Tools): SimulatorContent | null {
  const setup = setupContentOf(tools);
  const content = tools.getContent();
  const maps = tools.getCombatMaps();
  if (setup === null || !content.ok || !maps.ok) {
    return null;
  }
  const missions = content.value.missionSiteArchetypes;
  const teams = missions.map(({ id, name, enemies }): TacticalCombatTeamGdr => ({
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
  const used = [...new Set(missions.map(({ combatMap }) => combatMap))];
  return {
    setup: { ...setup, teams: [...teams, ...setup.teams] },
    maps: used.map((id) => ({ id, name: maps.value.find((map) => map.id === id)?.name ?? id })),
    mapOfTeam: new Map(missions.map(({ id, combatMap }) => [id, combatMap])),
  };
}

/** CSIM, Teams: the setup at which it opens first: the first team of the Agents and the Enemies of the first Mission. */
export function firstSetup({ setup, maps, mapOfTeam }: SimulatorContent): SimulatorSetup {
  const first = (side: Side): SideSetup => {
    const team = setup.teams.find((each) => each.side === side)?.id ?? '';
    return { team, rows: rowsOfTeam(setup, team) };
  };
  const enemies = first('enemies');
  return {
    map: mapOfTeam.get(enemies.team) ?? maps[0]?.id ?? '',
    teams: { agents: first('agents'), enemies },
    seed: FIRST_SEED,
  };
}

/** CSIM, Teams: the setup once a side holds other rows. The Enemies of a Mission bring its Combat map with them. */
export function withSide(
  { mapOfTeam }: SimulatorContent,
  setup: SimulatorSetup,
  side: Side,
  next: SideSetup,
): SimulatorSetup {
  const chosen = next.team !== setup.teams[side].team;
  return {
    ...setup,
    map: (chosen ? mapOfTeam.get(next.team) : undefined) ?? setup.map,
    teams: { ...setup.teams, [side]: next },
  };
}

/** CSIM, Seed: whether the Seed field holds a Tactical setup seed, whose teams fight in place of those of the rows. */
export const holdsSetupSeed = ({ seed }: SimulatorSetup): boolean => isTacticalSetupSeedText(seed);

/** CSIM, Seed: how many of each side a Tactical setup seed holds, and its Combat map; null for one that is damaged. */
export function heldBySeed(seed: string): (Readonly<Record<Side, number>> & { readonly map: string }) | null {
  const held = decodeTacticalSetupSeed(seed);
  if (!held.ok) {
    return null;
  }
  const { agents, enemies, map } = held.value;
  return { agents: agents.length, enemies: enemies.length, map: typeof map === 'string' ? map : map.id };
}

/**
 * CSIM, Seed: the setup once the Seed field holds another text. A Tactical setup seed fills the rows, the Combat map, and
 * the seed; where no row makes one of its Combatants, e.g. an Agent who has trained, the field keeps the text.
 */
export function withSeed(content: SimulatorContent, setup: SimulatorSetup, text: string): SimulatorSetup {
  const trimmed = text.trim();
  if (!isTacticalSetupSeedText(trimmed)) {
    return { ...setup, seed: text };
  }
  const held = decodeTacticalSetupSeed(trimmed);
  const teams = held.ok ? teamsOfSetup(content.setup, held.value, setup.teams) : null;
  if (!held.ok || teams === null) {
    return { ...setup, seed: trimmed };
  }
  const { map, seed } = held.value;
  const id = typeof map === 'string' ? map : map.id;
  return content.maps.some((each) => each.id === id) ? { map: id, teams, seed } : { ...setup, seed: trimmed };
}

/** CSIM, New seed: the same setup with another seed: in a Tactical setup seed that the Seed field holds, its own. */
export function withNewSeed(setup: SimulatorSetup, random: number): SimulatorSetup {
  if (!holdsSetupSeed(setup)) {
    return { ...setup, seed: newSeed(random, setup.seed) };
  }
  const held = decodeTacticalSetupSeed(setup.seed);
  return held.ok
    ? {
        ...setup,
        seed: encodeTacticalSetupSeed({ ...held.value, seed: newSeed(random, held.value.seed) }),
      }
    : setup;
}

/** CSIM, Seed: what Fight fights: the teams of the rows, or the Tactical setup seed that the Seed field holds. */
export function foughtOf(content: SimulatorContent, setup: SimulatorSetup): string | QuickSetup {
  return holdsSetupSeed(setup)
    ? setup.seed
    : { ...combatantsOfTeams(content.setup, setup.teams), map: setup.map, seed: setup.seed };
}

export const encodeSetup = (setup: SimulatorSetup): string => JSON.stringify(setup);

/**
 * CSIM, Teams: the setup kept as the Global configuration setting, or the first one when nothing is kept or it no longer
 * holds, e.g. it names a Weapon that the Game build no longer has.
 */
export function keptSetup(content: SimulatorContent, kept: unknown): SimulatorSetup {
  const first = firstSetup(content);
  if (typeof kept !== 'string' || kept === '') {
    return first;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(kept);
  } catch {
    return first;
  }
  const { map, seed, teams: held } = (parsed ?? {}) as Record<string, unknown>;
  const teams = keptTeams(content.setup, teamsOf(held));
  if (teams === null || typeof seed !== 'string' || !content.maps.some(({ id }) => id === map)) {
    return first;
  }
  // A team that the Game build no longer has leaves its rows, and the select shows the first of the side.
  const sideOf = (side: Side): SideSetup => {
    const { team, rows } = teams[side];
    const known = content.setup.teams.some((each) => each.side === side && each.id === team);
    return { team: known ? team : first.teams[side].team, rows };
  };
  const [agents, enemies] = SIDES.map(sideOf) as [SideSetup, SideSetup];
  return { map: map as string, teams: { agents, enemies }, seed };
}
