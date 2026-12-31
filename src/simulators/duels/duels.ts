/**
 * DUEL: what a Duel is: the two Combatants, the bare ground on which they begin the Duel distance apart, how one is
 * fought to its end, and what is counted of many; and DUEL, Compared Stats: the Stats of the two as the first Duel
 * begins. A Duel is begun as a Drill is, so the Tactical AI plays it as it plays every other fight. Nothing here reads a
 * browser.
 */
import {
  aimTime,
  allAt,
  comparedStatsOf,
  levelAfterMissions,
  levelWounded,
  recordTacticalFight,
  type Attribute,
  type AttributeStats,
  type Attributes,
  type CombatMap,
  type CombatMode,
  type CombatOutcome,
  type CombatantArchetype,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalStrain,
} from '../../engine/index.ts';
import type { SetupContent } from '../team-rows.ts';
import { at, built, type Drill, type DrillCombatant } from '../tactics/drill-ground.ts';
import { drillMap, drillPlaceInputs, drillSetup } from '../tactics/drills.ts';
import { answered, type Arena } from '../tactics/test-fights.ts';

/** DUEL, The two Combatants: one of them, as the Game designer set them up. */
export interface DuelCombatant {
  readonly archetype: string;
  /** For an AgentArchetype: how many Missions they have survived, which gave them the levels that it opens with. */
  readonly missions: number;
  /** Their level in each Attribute, in hundredths. */
  readonly attributes: Attributes;
  readonly weapon: string;
  readonly armor: string;
  /** How many of each Explosive they carry, by its identifier. */
  readonly explosives: Readonly<Record<string, number>>;
  /** Their exhaustion, in whole points. */
  readonly exhaustion: number;
  /** The Health that they have left, in hundredths of the most that they can have. */
  readonly health: number;
}

/** DUEL: the two Combatants, the first of whom fights for the Agents' side, and how their Duels are fought. */
export interface DuelSetup {
  readonly first: DuelCombatant;
  readonly second: DuelCombatant;
  /** DUEL, Duel distance: in Tiles. */
  readonly distance: number;
  readonly mode: CombatMode;
}

export type DuelSide = 'first' | 'second';

/** DUEL, Duel distance: the least and the most. Beyond the most, nobody sees the other at the start. */
export const DUEL_DISTANCE_LEAST = 1;
export const DUEL_DISTANCE_MOST = 40;
/** The most exhaustion that a field takes, in points. */
export const EXHAUSTION_MOST = 999;

/**
 * The least level of an Attribute that a Combatant of a Duel may have, in hundredths: 0, but for Toughness, without which
 * nobody has any Health. That of Toughness is a tenth, so that the level shown is never 0.0.
 */
export const leastLevel = (attribute: Attribute): number => (attribute === 'toughness' ? 10 : 0);

/** DUEL, Ground: how many Tiles of bare floor lie beside the two and behind each of them. */
const ROOM = 8;

/** DUEL, Fighting many Duels: after so many Combat rounds a Duel is stopped, and neither of the two won it. */
const DUEL_ROUNDS = 40;

/** The Combatant archetype of an identifier, which the Game build has in every setup that is fought. */
export function archetypeOf(content: SetupContent, id: string): CombatantArchetype {
  const archetype = content.archetypes.find((each) => each.id === id);
  if (archetype === undefined) {
    throw new Error(`The Game build has no Combatant archetype ${id}.`);
  }
  return archetype;
}

/**
 * DUEL, The two Combatants: a Combatant as their Combatant archetype gives them, an Agent with what `missions` Missions
 * made of their levels, unhurt and rested.
 */
export function duelCombatantOf(content: SetupContent, archetype: string, missions: number): DuelCombatant {
  const of = archetypeOf(content, archetype);
  const isAgent = of.side === 'agents';
  return {
    archetype,
    missions: isAgent ? missions : 0,
    attributes: allAt(isAgent ? levelAfterMissions(content.attributes, of.level, missions) : of.level),
    weapon: of.weapon,
    armor: of.armor,
    explosives: of.explosives,
    exhaustion: 0,
    health: 100,
  };
}

/** DUEL: the names of the two, after their Combatant archetypes, the second with a number where both have the same. */
function namesOf(content: SetupContent, setup: DuelSetup): readonly [string, string] {
  const first = archetypeOf(content, setup.first.archetype).name;
  const second = archetypeOf(content, setup.second.archetype).name;
  return [first, second === first ? `${second} 2` : second];
}

/** DUEL, Ground: a Duel as a Drill on bare floor, the first to the south facing north, the second facing them. */
function duelDrill(content: SetupContent, setup: DuelSetup): Drill {
  const [firstName, secondName] = namesOf(content, setup);
  const one = (combatant: DuelCombatant, name: string, y: number, north: boolean): DrillCombatant => ({
    weapon: combatant.weapon,
    archetype: combatant.archetype,
    attributes: combatant.attributes,
    health: combatant.health,
    tile: at(ROOM, y),
    facing: north ? 'north' : 'south',
    own: { name, armor: combatant.armor, explosives: combatant.explosives, exhaustion: combatant.exhaustion },
  });
  const sides = {
    agents: [one(setup.first, firstName, ROOM + setup.distance, true)],
    enemies: [one(setup.second, secondName, ROOM, false)],
  };
  const size = { width: 2 * ROOM + 1, height: setup.distance + 2 * ROOM + 1 };
  return { id: 'duel', name: 'Duel', shows: 'A Duel', map: built('duel', 'Duel', size, sides), ...sides };
}

/** What Duels are begun and fought with: the operations of the game or of a Variant, and what they give of it. */
type DuelArena = Pick<Arena, 'tools' | 'content' | 'pieces'>;

/** DUEL, Ground: the Tactical combat of a Duel in its Placement, with the two on their Tiles. */
function placedDuel(arena: DuelArena, setup: DuelSetup, seed: string): TacticalCombatState {
  const { tools, content, pieces } = arena;
  const drill = duelDrill(content, setup);
  const map = drillMap(drill, pieces, []) as CombatMap;
  // The Decision trace tells only what each side settled, which nobody reads of a Duel.
  const fight = { mode: setup.mode, seed, plainView: false };
  let state = answered(
    tools.startTacticalCombat({ ...drillSetup(content, drill, map, fight), trace: false }),
  );
  for (const input of drillPlaceInputs(drill, state)) {
    state = answered(tools.applyTacticalInput(state, input));
  }
  return state;
}

/** DUEL, Ground: the Tactical combat of a Duel right after Begin, before anybody has done anything. */
const begunDuel = (arena: DuelArena, setup: DuelSetup, seed: string): TacticalCombatState =>
  answered(arena.tools.applyTacticalInput(placedDuel(arena, setup, seed), { kind: 'begin' }));

/** DUEL, Fighting many Duels: the seed of each Duel, 1, 2, 3, and on. */
export const duelSeeds = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, index) => String(index + 1));

/** DUEL, Fighting many Duels: what came of one Duel. */
export interface DuelFought {
  readonly seed: string;
  /** Who won it; null where neither did. */
  readonly winner: DuelSide | null;
  /** The Combat round in which it ended or was stopped. */
  readonly rounds: number;
}

/** DUEL, Fighting many Duels: who won by the Combat outcome: the first for Won, the second for Wiped. */
const winnerOf = (outcome: CombatOutcome | null): DuelSide | null =>
  outcome === 'Won' ? 'first' : outcome === 'Wiped' ? 'second' : null;

/** DUEL, Fighting many Duels: fights a Duel to its end. */
export function foughtDuel(arena: DuelArena, setup: DuelSetup, seed: string): DuelFought {
  const begun = begunDuel(arena, setup, seed);
  const { record } = answered(recordTacticalFight(arena.tools, begun, { rounds: DUEL_ROUNDS }));
  return { seed, winner: winnerOf(record.outcome), rounds: record.rounds };
}

/** DUEL, Fighting many Duels: what is counted of the Duels of one setup. */
interface DuelCounts {
  readonly fought: number;
  readonly first: number;
  readonly second: number;
  readonly neither: number;
  /** How many Combat rounds a Duel that one of the two won took on average; null where none was won. */
  readonly wonRounds: number | null;
}

export function countsOf(fought: readonly DuelFought[]): DuelCounts {
  const won = fought.filter((each) => each.winner !== null);
  return {
    fought: fought.length,
    first: won.filter((each) => each.winner === 'first').length,
    second: won.filter((each) => each.winner === 'second').length,
    neither: fought.length - won.length,
    wonRounds: won.length === 0 ? null : won.reduce((sum, each) => sum + each.rounds, 0) / won.length,
  };
}

/** DUEL, Compared Stats: those of one of the two. */
export interface ComparedOf {
  readonly stats: AttributeStats;
  readonly strain: TacticalStrain;
  /**
   * The Hit chance of a Snap shot at the other at the Duel distance, in thousandths; null where their Weapon has no Snap
   * shot or they see nothing of the other.
   */
  readonly hitChance: number | null;
}

export type ComparedStats = Readonly<Record<DuelSide, ComparedOf>>;

/** The Firing cone of the widest shot that `getShotPicture` is asked about, in degrees. */
const SPREAD_MOST = 90;

/**
 * DUEL, Compared Stats: the Hit chance of a Snap shot of `shooter` at `target`, as the shooter of `getAimSpreads` makes
 * it, who has the level of Shooting accuracy that their wounds leave, and as the Tactical combat works out where it ends.
 */
function snapHitChance(
  arena: DuelArena,
  state: TacticalCombatState,
  shooter: TacticalCombatant,
  target: TacticalCombatant,
): number | null {
  const { handling, attributes, healthHundredths, mostHealthHundredths } = shooter;
  if (!handling.shotTypes.includes('snapShot')) {
    return null;
  }
  const { rules } = arena.content;
  const ticks = aimTime(rules, handling, 'snapShot');
  const level = levelWounded(rules, attributes.shootingAccuracy, healthHundredths, mostHealthHundredths);
  const aimer = {
    shootingAccuracy: Math.round(level),
    reflexes: Math.round(attributes.reflexes),
    kneeling: false,
    lastStepType: null,
    targetSteps: null,
  };
  const aimed = answered(arena.tools.getAimSpreads(handling, rules, aimer, ticks));
  const spread = aimed.spreads[ticks];
  const trained = aimed.trained[ticks];
  if (spread === undefined || trained === undefined) {
    return null;
  }
  const within = (cone: number): number => Math.min(SPREAD_MOST, Math.max(0, cone));
  const picture = answered(
    arena.tools.getShotPicture(state, shooter.id, target.id, [within(spread)], null, false, [
      within(trained),
    ]),
  );
  return picture.ends[0]?.hitChance ?? null;
}

/**
 * DUEL, Compared Stats: those of the two, from the Tactical combat of the first Duel at its start. In its Placement each
 * side knows where the other stands, so a shot at the other is worked out as from the first moment of the fight.
 */
export function comparedStats(arena: DuelArena, setup: DuelSetup): ComparedStats {
  const state = placedDuel(arena, setup, duelSeeds(1)[0] as string);
  const strains = answered(arena.tools.getTacticalStrain(state));
  const first = state.combatants.find((each) => each.side === 'agents');
  const second = state.combatants.find((each) => each.side === 'enemies');
  if (first === undefined || second === undefined) {
    throw new Error('A Duel began without both of its Combatants.');
  }
  const of = (one: TacticalCombatant, other: TacticalCombatant): ComparedOf => {
    const strain = strains.find((each) => each.combatant === one.id);
    if (strain === undefined) {
      throw new Error(`The rules told nothing of the strain of ${one.name}.`);
    }
    return {
      stats: answered(comparedStatsOf(state, one.id, other.id)),
      strain,
      hitChance: snapHitChance(arena, state, one, other),
    };
  };
  return { first: of(first, second), second: of(second, first) };
}
