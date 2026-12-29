/**
 * Tests of TAI, Tactical AI in the Session API: the TacticalAiParameters a setup gives, the Decision trace, and what the
 * Tactician of each side reads. Nothing of who wins is expected.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  layoutOf,
  startingAreaTiles,
  type CombatMap,
} from '../../src/engine/mechanics/tactical-combat/map.ts';
import { TICK } from '../../src/engine/mechanics/tactical-combat/shots.ts';
import {
  startTacticalCombat,
  type TacticalContent,
} from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import type {
  TacticalCombatState,
  TacticalCombatantSetup,
} from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import { isRejection } from '../../src/engine/result.ts';
import {
  AI_PARAMETERS,
  CONTENT,
  SEED,
  after,
  applied,
  begun,
  combatants,
  field,
  fixedShots,
} from '../helpers/tactical-combat.ts';

const MISSES = fixedShots(false);

/** A Tactical combat that the setup `extra` adds to, with each Combatant on a Tile of the Starting area of its side. */
function startedBy(
  map: CombatMap,
  agents: readonly TacticalCombatantSetup[],
  enemies: readonly TacticalCombatantSetup[],
  extra: Readonly<Record<string, unknown>>,
  content: TacticalContent = CONTENT,
): TacticalCombatState {
  const state = startTacticalCombat(content, {
    map,
    agents,
    enemies,
    seed: SEED,
    ...extra,
  });
  if (isRejection(state)) {
    throw new Error(state.message);
  }
  const places = { agents: 0, enemies: 0 };
  return {
    ...state,
    combatants: state.combatants.map((item) => {
      const tile = startingAreaTiles(layoutOf(map, content.pieces), item.side)[places[item.side]]!;
      places[item.side] += 1;
      return { ...item, tile };
    }),
  };
}

/** The state after `ticks` Ticks, in which no shot hits. */
function ticked(state: TacticalCombatState, ticks: number): TacticalCombatState {
  let next = state;
  for (let passed = 0; passed < ticks; passed += 1) {
    next = after(next, TICK, MISSES);
  }
  return next;
}

describe('TAI: TacticalAiParameters of a setup', () => {
  it('stand for the Tactical combat in place of those of the Game build', () => {
    const state = startedBy(field(32), combatants(2), combatants(2), {
      aiParameters: { ...AI_PARAMETERS, rethinkTime: 350 },
    });
    expect(state.ai.rethinkTime).toBe(350);
    expect(startedBy(field(32), combatants(2), combatants(2), {}).ai).toEqual(CONTENT.ai);
  });

  it('are refused when they are not TacticalAiParameters a Game build could hold', () => {
    const refused = startTacticalCombat(CONTENT, {
      map: field(32),
      agents: combatants(2),
      enemies: combatants(2),
      seed: SEED,
      aiParameters: { ...AI_PARAMETERS, rethinkTime: 'soon' },
    });
    expect(isRejection(refused)).toBe(true);
  });
});

describe('TAI: Decision trace', () => {
  /** 4 Agents and 2 Enemies 29 Tiles apart on an open field, the Enemies by hand. */
  const begin = (extra: Readonly<Record<string, unknown>>): TacticalCombatState =>
    applied(begun(startedBy(field(32), combatants(4), combatants(2), extra)), {
      kind: 'setTacticalAi',
      side: 'enemies',
      on: false,
    });

  it('is kept only when the setup asks for it', () => {
    expect(ticked(begin({}), 50).trace).toBeNull();
    expect(startedBy(field(32), combatants(4), combatants(2), { trace: true }).trace).toEqual([]);
  });

  it('holds which Plan the Tactician of a side made for a Fire team', () => {
    const { trace, combatants: all } = ticked(begin({ trace: true }), 50);
    const teams = new Set(all.filter((item) => item.side === 'agents').map((item) => item.fireTeam));
    expect(trace!.length).toBeGreaterThan(0);
    // The Enemies have a Plan from Begin alone, before they go by hand.
    for (const { time, side, fireTeam } of trace!) {
      expect(side === 'agents' ? teams.has(fireTeam) : time === 0).toBe(true);
    }
  });
});
