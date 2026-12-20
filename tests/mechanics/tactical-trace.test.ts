/**
 * Tests of TAI, Tactical AI in the Session API: the TacticalAiParameters a setup gives, the Decision trace, and what the
 * Tactician of each side reads. Nothing of who wins is expected.
 */
import { describe, expect, it } from 'vite-plus/test';
import { layoutOf, startingAreaTiles, type CombatMap } from '../../src/engine/mechanics/combat-v2/map.ts';
import { TICK } from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  startTacticalCombat,
  tacticians,
  type TacticalContent,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import type {
  TacticalCombatState,
  TacticalCombatantSetup,
  TracedDecision,
  TracedTactician,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { isRejection } from '../../src/engine/result.ts';
import {
  AI_PARAMETERS,
  CONTENT,
  SEED,
  after,
  applied,
  begun,
  bothHave,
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
    aiVersions: bothHave('tileScores'),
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
      return { ...item, tile, taskTile: tile };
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

const decisionsOf = (state: TacticalCombatState): TracedDecision[] =>
  (state.trace ?? []).filter((entry): entry is TracedDecision => entry.kind === 'decision');

const tacticianEntriesOf = (state: TacticalCombatState): TracedTactician[] =>
  (state.trace ?? []).filter((entry): entry is TracedTactician => entry.kind !== 'decision');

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

describe('TAI: Decision trace of the version Tile scores', () => {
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

  const state = ticked(begin({ trace: true }), 1500);
  const decisions = decisionsOf(state);

  it('holds every decision, with why it fell due and the Tile it settled', () => {
    expect(decisions.length).toBeGreaterThan(4);
    // The first decision of each Agent fell due at Begin.
    for (const id of ['agents-1', 'agents-2', 'agents-3', 'agents-4']) {
      expect(decisions.find((item) => item.combatant === id)?.due).toBe('begin');
    }
    for (const item of decisions) {
      expect(item.side).toBe('agents');
      // The best Tiles in order of Tile score, at most five, the settled Tile among the Candidate Tiles weighed.
      expect(item.best.length).toBeLessThanOrEqual(5);
      expect(item.best.length).toBeLessThanOrEqual(item.candidates);
      for (let place = 1; place < item.best.length; place += 1) {
        expect(item.best[place]!.score).toBeLessThanOrEqual(item.best[place - 1]!.score);
      }
      const kept = item.settled.x === item.present.x && item.settled.y === item.present.y;
      expect(item.settledBy === 'kept').toBe(kept);
    }
  });

  it('holds what the Tactician did: Bounding overwatch and each Bound', () => {
    const entries = tacticianEntriesOf(state);
    expect(state.tacticians.agents.bounding).not.toBeNull();
    expect(entries.filter((item) => item.kind === 'boundingOverwatch')).toHaveLength(1);
    const bounds = entries.filter((item) => item.kind === 'bound');
    expect(bounds.length).toBeGreaterThan(1);
    expect(entries.some((item) => item.kind === 'pathfinder')).toBe(true);
    // A decision falls due at the start of each Bound, for that Bound.
    expect(decisions.some((item) => item.due === 'bound')).toBe(true);
  });

  it('the Tactician of each side reads its Fire teams and the Tile its side is drawn toward', () => {
    const read = tacticians(CONTENT, state);
    if (isRejection(read)) {
      throw new Error(read.message);
    }
    const agents = read.find((item) => item.side === 'agents')!;
    expect(agents.fireTeams.flatMap((team) => team.combatants).sort()).toEqual(
      state.combatants
        .filter((item) => item.side === 'agents')
        .map((item) => item.id)
        .sort(),
    );
    expect(agents.nearest).not.toBeNull();
  });
});
