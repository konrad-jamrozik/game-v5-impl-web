/**
 * OSIM, Values: what the One-on-one simulator keeps for the next Session in the Global configuration setting of its own:
 * both setups, the Duel distance, the Combat mode, and how many Duels are fought. What a kept value holds that the Game
 * build no longer has opens as the screen opens. Nothing here reads a browser.
 */
import {
  ATTRIBUTES,
  COMBAT_MODES,
  EXPLOSIVES_CARRIED_MAX,
  LEVEL_MAX,
  type Attributes,
  type CombatMode,
} from '../../engine/index.ts';
import {
  DUEL_DISTANCE_LEAST,
  DUEL_DISTANCE_MOST,
  EXHAUSTION_MOST,
  duelCombatantOf,
  leastLevel,
  type DuelCombatant,
  type DuelSetup,
} from '../../simulators/duels/duels.ts';
import { MISSIONS_MOST, type SetupContent } from '../../simulators/team-rows.ts';

export const DUEL_OPTIONS_SETTING = 'oneOnOneSimulatorOptions';

/** OSIM, Duels: how many Duels the select offers to fight at once. */
export const DUEL_COUNTS = [20, 50, 100] as const;

export interface DuelOptions {
  readonly setup: DuelSetup;
  readonly count: number;
}

/** OSIM, Opening: the Duel distance with which the screen opens, in Tiles. */
const OPENING_DISTANCE = 12;

/** OSIM, Opening: the first AgentArchetype against the first EnemyArchetype. */
function openingSetup(content: SetupContent): DuelSetup {
  const first = content.archetypes.find((each) => each.side === 'agents') ?? content.archetypes[0];
  const second = content.archetypes.find((each) => each.side === 'enemies') ?? first;
  if (first === undefined || second === undefined) {
    throw new Error('The Game build has no Combatant archetype.');
  }
  return {
    first: duelCombatantOf(content, first.id, 0),
    second: duelCombatantOf(content, second.id, 0),
    distance: OPENING_DISTANCE,
    mode: 'simultaneous',
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isWhole = (value: unknown, least: number, most: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most;

const isIn = (offered: readonly { readonly id: string }[], id: unknown): id is string =>
  typeof id === 'string' && offered.some((each) => each.id === id);

/** The Combatant that a kept value holds; null where it holds none that the Game build can field. */
function combatantOf(content: SetupContent, value: unknown): DuelCombatant | null {
  if (!isRecord(value)) {
    return null;
  }
  const { archetype, missions, attributes, weapon, armor, explosives, exhaustion, health } = value;
  if (
    !isIn(content.archetypes, archetype) ||
    !isWhole(missions, 0, MISSIONS_MOST) ||
    !isRecord(attributes) ||
    !ATTRIBUTES.every((attribute) => isWhole(attributes[attribute], leastLevel(attribute), LEVEL_MAX)) ||
    !isIn(content.weapons, weapon) ||
    !isIn(content.armors, armor) ||
    !isRecord(explosives) ||
    !Object.entries(explosives).every(
      ([id, count]) => isIn(content.explosives, id) && isWhole(count, 0, EXPLOSIVES_CARRIED_MAX),
    ) ||
    !isWhole(exhaustion, 0, EXHAUSTION_MOST) ||
    !isWhole(health, 1, 100)
  ) {
    return null;
  }
  return {
    archetype,
    missions,
    attributes: attributes as Attributes,
    weapon,
    armor,
    explosives: explosives as Record<string, number>,
    exhaustion,
    health,
  };
}

/** What the text of the setting holds; null for empty text and for what is no JSON. */
function keptOf(stored: unknown): unknown {
  try {
    return typeof stored === 'string' && stored !== '' ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

/** OSIM, Values: what the setting holds, or as the screen opens for what it does not hold. */
export function duelOptionsOf(stored: unknown, content: SetupContent): DuelOptions {
  const opening = openingSetup(content);
  const kept = keptOf(stored);
  const held = isRecord(kept) ? kept : {};
  const setup = isRecord(held['setup']) ? held['setup'] : {};
  const mode = COMBAT_MODES.find((each) => each === setup['mode']);
  const count = DUEL_COUNTS.find((each) => each === held['count']);
  return {
    setup: {
      first: combatantOf(content, setup['first']) ?? opening.first,
      second: combatantOf(content, setup['second']) ?? opening.second,
      distance: isWhole(setup['distance'], DUEL_DISTANCE_LEAST, DUEL_DISTANCE_MOST)
        ? setup['distance']
        : opening.distance,
      mode: (mode ?? opening.mode) satisfies CombatMode,
    },
    count: count ?? DUEL_COUNTS[0],
  };
}
