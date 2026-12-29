/**
 * QSIM: what the Quick combat simulator is filled from and what its Fight fights: the two teams, the Combat map on whose
 * ground they fight, and the seed, which are those of the Combat simulator, whose view options keep them. Nothing here
 * reads a browser, draws, or fights.
 */
import {
  decodeTacticalSetupSeed,
  encodeTacticalSetupSeed,
  isTacticalSetupSeedText,
  type Engine,
  type QuickSetup,
  type RulesVariant,
  type Side,
} from '../../engine/index.ts';
import type { RateSetup } from '../../simulators/quick-rate.ts';
import {
  combatantsOfTeams,
  keptTeams,
  missionTeams,
  rowsOfTeam,
  setupContentOf,
  type SetupContent,
  type SideSetup,
} from '../../simulators/team-rows.ts';
import { isPlayedAlike } from '../../simulators/variants/variant.ts';
import { newSeed } from '../tactical-combat/combat-model.ts';
import { OPENING_VIEW_OPTIONS, type ViewOptions } from '../tactical-combat/view-options.ts';
import { teamsOfSetup } from '../recordings/fight-again.ts';

type Tools = Engine['session']['combatSimulator'];

/** QSIM: what the Game build gives the Quick combat simulator. */
export interface SimulatorContent {
  /** What the rows are filled from; the Enemies of each Mission lead the teams of the Enemies' side. */
  readonly setup: SetupContent;
  /** QSIM, Teams, Combat map: those on which Missions are fought, in the order of their MissionSiteArchetypes. */
  readonly maps: readonly { readonly id: string; readonly name: string }[];
  /** The Combat map of each Mission whose Enemies are a team, by the `id` of that team. */
  readonly mapOfTeam: ReadonlyMap<string, string>;
}

/** QSIM, Teams: what the Quick combat simulator fights with. */
export interface SimulatorSetup {
  /** The `id` of the Combat map. */
  readonly map: string;
  readonly teams: Readonly<Record<Side, SideSetup>>;
  /**
   * QSIM, Seed: what the Seed field holds: a seed, or the text of a Tactical setup seed whose teams the rows cannot hold,
   * which Fight then fights as it is.
   */
  readonly seed: string;
}

/** CSIM, Both kinds of Combat: what of the view options holds the setup. */
type SetupOptions = Pick<ViewOptions, 'mapId' | 'teams' | 'seed' | 'quickSetupSeed'>;

/** QSIM: what the Game build gives the Quick combat simulator; null where an operation that returns it is rejected. */
export function simulatorContentOf(tools: Tools): SimulatorContent | null {
  const setup = setupContentOf(tools);
  const content = tools.getContent();
  const maps = tools.getCombatMaps();
  if (setup === null || !content.ok || !maps.ok) {
    return null;
  }
  const missions = content.value.missionSiteArchetypes;
  const used = [...new Set(missions.map(({ combatMap }) => combatMap))];
  return {
    setup: { ...setup, teams: [...missionTeams(missions), ...setup.teams] },
    maps: used.map((id) => ({ id, name: maps.value.find((map) => map.id === id)?.name ?? id })),
    mapOfTeam: new Map(missions.map(({ id, combatMap }) => [id, combatMap])),
  };
}

/** QSIM, Teams: the setup at which it opens first: the first team of the Agents and the Enemies of the first Mission. */
export function firstSetup({ setup, maps, mapOfTeam }: SimulatorContent): SimulatorSetup {
  const first = (side: Side): SideSetup => {
    const team = setup.teams.find((each) => each.side === side)?.id ?? '';
    return { team, rows: rowsOfTeam(setup, team) };
  };
  const enemies = first('enemies');
  return {
    map: mapOfTeam.get(enemies.team) ?? maps[0]?.id ?? '',
    teams: { agents: first('agents'), enemies },
    seed: OPENING_VIEW_OPTIONS.seed,
  };
}

/** QSIM, Teams: the setup once a side holds other rows. The Enemies of a Mission bring its Combat map with them. */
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

/** QSIM, Seed: whether the Seed field holds a Tactical setup seed, whose teams fight in place of those of the rows. */
export const holdsSetupSeed = ({ seed }: SimulatorSetup): boolean => isTacticalSetupSeedText(seed);

/** QSIM, Seed: what a Tactical setup seed holds. */
export interface HeldBySeed extends Readonly<Record<Side, number>> {
  /** The `id` of its Combat map. */
  readonly map: string;
  /** VARIANT: the one with which it is fought; null for the game as it is. */
  readonly variant: RulesVariant | null;
}

/** QSIM, Seed: how many of each side a Tactical setup seed holds, and with what; null for one that is damaged. */
export function heldBySeed(seed: string): HeldBySeed | null {
  const held = decodeTacticalSetupSeed(seed);
  if (!held.ok) {
    return null;
  }
  const { agents, enemies, map, variant = null } = held.value;
  return {
    agents: agents.length,
    enemies: enemies.length,
    map: typeof map === 'string' ? map : map.id,
    variant,
  };
}

/**
 * QSIM, Seed: the setup once the Seed field holds another text. A Tactical setup seed fills the rows, the Combat map, and
 * the seed; where no row makes one of its Combatants, e.g. an Agent who has trained, or where it is fought with other
 * values than those that are tried, the field keeps the text.
 */
export function withSeed(
  content: SimulatorContent,
  setup: SimulatorSetup,
  text: string,
  tried: RulesVariant | null,
): SimulatorSetup {
  const trimmed = text.trim();
  if (!isTacticalSetupSeedText(trimmed)) {
    return { ...setup, seed: text };
  }
  const held = decodeTacticalSetupSeed(trimmed);
  const teams =
    held.ok && isPlayedAlike(held.value.variant ?? null, tried)
      ? teamsOfSetup(content.setup, held.value, setup.teams)
      : null;
  if (!held.ok || teams === null) {
    return { ...setup, seed: trimmed };
  }
  const { map, seed } = held.value;
  const id = typeof map === 'string' ? map : map.id;
  return content.maps.some((each) => each.id === id) ? { map: id, teams, seed } : { ...setup, seed: trimmed };
}

/** QSIM, Seed: the same setup with another seed: in a Tactical setup seed that the Seed field holds, its own. */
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

/**
 * QSIM, Seed: what Fight fights: the teams of the rows, with the values of whoever is asked to, or the Tactical setup
 * seed that the Seed field holds, with its own.
 */
export function foughtOf(content: SimulatorContent, setup: SimulatorSetup): string | QuickSetup {
  return holdsSetupSeed(setup)
    ? setup.seed
    : { ...combatantsOfTeams(content.setup, setup.teams), map: setup.map, seed: setup.seed };
}

/** QSIM, Odds of the teams: who fights, whatever the seed; null where a Tactical setup seed is damaged. */
export function rateSetupOf(fought: string | QuickSetup): RateSetup | null {
  const held = typeof fought === 'string' ? decodeTacticalSetupSeed(fought) : null;
  if (held !== null && !held.ok) {
    return null;
  }
  const { agents, enemies, map, variant } = held?.value ?? (fought as QuickSetup);
  // A Tactical setup seed says with which values it is fought, and the teams of the rows with those that are tried.
  return { agents, enemies, map, ...(held === null ? {} : { variant: variant ?? null }) };
}

/**
 * CSIM, Both kinds of Combat: the setup that the view options hold. Where the Tactical combats are on a Combat map of no
 * Mission, whose ground has no numbers for a Quick combat, it is that of the Mission whose Enemies were chosen, or of the
 * first. Teams that name what the Game build no longer has give way to those at which it opens first.
 */
export function setupOfOptions(content: SimulatorContent, held: SetupOptions): SimulatorSetup {
  const first = firstSetup(content);
  const teams = keptTeams(content.setup, held.teams) ?? first.teams;
  return {
    map: content.maps.some(({ id }) => id === held.mapId)
      ? held.mapId
      : (content.mapOfTeam.get(teams.enemies.team) ?? first.map),
    teams,
    seed: held.quickSetupSeed === '' ? held.seed : held.quickSetupSeed,
  };
}

/** What the view options hold from then on, once the setup is another one. */
export function optionsOfSetup(was: SimulatorSetup, next: SimulatorSetup): Partial<SetupOptions> {
  return {
    teams: next.teams,
    // A Combat map of no Mission stays that of the Tactical combats until another is chosen here.
    ...(next.map === was.map ? {} : { mapId: next.map }),
    ...(holdsSetupSeed(next) ? { quickSetupSeed: next.seed } : { quickSetupSeed: '', seed: next.seed }),
  };
}
