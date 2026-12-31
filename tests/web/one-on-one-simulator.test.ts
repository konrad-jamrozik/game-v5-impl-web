/**
 * Tests of DUEL, as the One-on-one simulator fights and compares the two: that a Duel is played to its end and its Combat
 * outcome tells who won, and that the Compared Stats set each of the two against the other as that one is.
 */
import { describe, expect, it } from 'vite-plus/test';
import { allAt } from '../../src/engine/index.ts';
import {
  comparedStats,
  duelCombatantOf,
  foughtDuel,
  type DuelSetup,
} from '../../src/simulators/duels/duels.ts';
import { openArena } from '../../src/simulators/tactics/test-fights.ts';

/** A Field agent and a Soldier, each with the Weapon and the Armor of their Combatant archetype, 8 Tiles apart. */
async function opened(): Promise<{ arena: Awaited<ReturnType<typeof openArena>>; setup: DuelSetup }> {
  const arena = await openArena();
  return {
    arena,
    setup: {
      first: duelCombatantOf(arena.content, 'field_agent', 0),
      second: duelCombatantOf(arena.content, 'soldier', 0),
      distance: 8,
      mode: 'turnBased',
    },
  };
}

describe('DUEL, Duels', () => {
  it('fights a Duel to its end, and Won tells that the first won it', async () => {
    const { arena, setup } = await opened();
    const strong = { ...setup.first, attributes: allAt(1300) };
    const weak = { ...setup.second, attributes: { ...allAt(0), toughness: 10 } };

    const fought = foughtDuel(arena, { ...setup, first: strong, second: weak }, '1');

    expect(fought.winner).toBe('first');
  });

  it('works out a Stat that sets two against each other against the opponent, wounds and all', async () => {
    const { arena, setup } = await opened();
    const alike = { ...setup.first, attributes: allAt(500) };
    const hurt = { ...alike, health: 30 };

    const unhurt = comparedStats(arena, { ...setup, first: alike, second: alike });
    const wounded = comparedStats(arena, { ...setup, first: alike, second: hurt });

    expect(unhurt.first.stats.strikeChance).toBe(unhurt.second.stats.strikeChance);
    expect(wounded.first.stats.strikeChance).toBeGreaterThan(unhurt.first.stats.strikeChance);
    expect(wounded.second.stats.strikeChance).toBeLessThan(unhurt.second.stats.strikeChance);
  });
});
