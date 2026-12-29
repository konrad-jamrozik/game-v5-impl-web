/**
 * Tests of VARIANT, Variants, as a file and the screens hold one, and of MENU, The Variant that is tried: what a file may
 * hold, how dice decide Missions, that a Campaign is played with a Variant, and which Variant is tried after each choice
 * and each change. How the rules read one is tested in `tests/engine/variants.test.ts`, and that every simulator offers
 * the same list in `e2e/variants.spec.ts`.
 */
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { AUTOPILOT_AIS, BASIC_AI_THRESHOLDS } from '../../src/ai/index.ts';
import {
  combatantOfArchetype,
  createCombatTools,
  type TacticalCombatantSetup,
} from '../../src/engine/index.ts';
import { resultByDice, usualLosses, type SidesData } from '../../src/simulators/runs/dice.ts';
import { NOTHING_PLAYED, playRun, withNews } from '../../src/simulators/runs/playing.ts';
import { readStatsData } from '../../src/simulators/runs/run-stats.ts';
import { groupsInGame, valueAt, withValue } from '../../src/simulators/variants/values.ts';
import { textOfVariant, variantInText } from '../../src/simulators/variants/variant-text.ts';
import {
  refusalOf,
  tuningOf,
  variantIn,
  type Changes,
  type MissionLosses,
  type MissionsByDice,
  type Variant,
} from '../../src/simulators/variants/variant.ts';
import {
  NOTHING_TRIED,
  changedTo,
  isKept,
  keptAs,
  settled,
  textOfTried,
  triedOf,
  trying,
} from '../../src/web/variants/tried-variant.ts';
import { ok } from '../helpers/engine.ts';

const LOSSES: MissionLosses = {
  wiped_of_lost: 25,
  won: {
    dead: 4,
    incapacitated: 9,
    hurt: 20,
    health_lost_incapacitated: 95,
    health_lost_hurt: 40,
    exhaustion: 6.5,
    rounds_used: 30,
    explosives_used: 50,
  },
  retreated: {
    dead: 12,
    incapacitated: 15,
    hurt: 30,
    health_lost_incapacitated: 96,
    health_lost_hurt: 45,
    exhaustion: 9,
    rounds_used: 55,
    explosives_used: 70,
  },
  wiped: {
    dead: 60,
    incapacitated: 40,
    hurt: 0,
    health_lost_incapacitated: 97,
    health_lost_hurt: 0,
    exhaustion: 10,
    rounds_used: 80,
    explosives_used: 90,
  },
};

describe('VARIANT: Variant file', () => {
  it('holds a Variant whole, with every value and every Cheat', () => {
    const variant: Variant = {
      name: 'v1.2-sure-shots',
      why: 'Whether aim: or numbers decide, e.g. "both"',
      values: {
        'weapons.basic_pistol': { price: 8 },
        'mission_site_archetypes.raid_safehouse': { enemies: { handler: null }, on_win: [{ money: 750 }] },
        basic_autopilot_ai: { combat_margin: 110 },
      },
      cheats: { always_hit: 'agents', missions_by_dice: { won: 70, enemies_left: 40, losses: LOSSES } },
    };
    expect(variantInText(textOfVariant(variant))).toEqual(variant);
    const { cheats, ...plain } = variant;
    expect(variantInText(textOfVariant(plain))).toEqual(plain);
    expect(variantInText(textOfVariant({ name: 'x', why: '', values: {}, cheats: cheats! }))).toEqual({
      name: 'x',
      why: '',
      values: {},
      cheats,
    });
  });

  it.each<readonly [string, Readonly<Record<string, unknown>>]>([
    ['a name with other letters', { name: 'Bolder teams' }],
    ['nothing that it changes', { values: undefined }],
    ['a property that is mistyped', { value: {} }],
    ['a value that belongs to no group', { values: { price: 8 } }],
    ['one group by two names', { values: { agent_archetypes: {}, 'agent_archetypes.field_agent': {} } }],
    ['a Tuning parameter that is mistyped', { values: { basic_autopilot_ai: { combat_margn: 110 } } }],
    [
      'a Tuning parameter that is no multiple of its step',
      { values: { basic_autopilot_ai: { combat_margin: 110.5 } } },
    ],
    ['a Tuning parameter below its least', { values: { basic_autopilot_ai: { enemies_per_agent: 0 } } }],
    ['a Cheat that there is not', { cheats: { always_win: 'agents' } }],
    ['a side that there is not', { cheats: { always_hit: 'everybody' } }],
    ['dice that win more than all Missions', { cheats: { missions_by_dice: { won: 101 } } }],
    [
      'losses that leave some out',
      { cheats: { missions_by_dice: { won: 50, losses: { won: LOSSES.won } } } },
    ],
    [
      'more dead and hurt than there are Agents',
      {
        cheats: {
          missions_by_dice: { won: 50, losses: { ...LOSSES, wiped: { ...LOSSES.wiped, hurt: 1 } } },
        },
      },
    ],
  ])('is refused with %s', (_what, wrong) => {
    const right = { name: 'right', why: '', values: {} };
    expect(variantIn(right)).toEqual(right);
    expect(() => variantIn({ ...right, ...wrong })).toThrow();
  });

  it('is refused by the game with what the game does not have', () => {
    const problemWith = (values: Variant['values']) => refusalOf(variantIn({ name: 'x', values }));
    expect(problemWith({ basic_autopilot_ay: { combat_margin: 110 } })).toContain('basic_autopilot_ay');
    expect(problemWith({ 'weapons.rifle': { prize: 1 } })).toContain('prize');
    expect(
      problemWith({ basic_autopilot_ai: { combat_margin: 110 }, 'weapons.rifle': { price: 1 } }),
    ).toBeNull();
  });
});

describe('VARIANT: What a Variant changes', () => {
  it('changes only the Tuning parameters that it names', () => {
    const { combatMarginPct } = BASIC_AI_THRESHOLDS;
    const tuningWith = (margin: number) =>
      tuningOf({ values: { basic_autopilot_ai: { combat_margin: margin } } });
    expect(tuningOf(undefined)).toEqual(BASIC_AI_THRESHOLDS);
    expect(tuningWith(combatMarginPct)).toEqual(BASIC_AI_THRESHOLDS);
    expect(tuningWith(combatMarginPct - 10)).toEqual({
      ...BASIC_AI_THRESHOLDS,
      combatMarginPct: combatMarginPct - 10,
    });
  });

  it('is what a Campaign and its Autopilot AI are played with', async () => {
    let body = NOTHING_PLAYED;
    const variant = variantIn({
      name: 'rich-and-bold',
      values: {
        basic_autopilot_ai: { combat_margin: 90 },
        'campaign_configurations.standard': { starting_money: 1234 },
      },
    });
    const { over } = playRun(
      'one-turn',
      { seed: 'variant', combats: 'quick', ai: AUTOPILOT_AIS[0]!.id, turns: 1, variant },
      {
        whole: false,
        fight: () => Promise.reject(new Error('Its Missions are Quick combats.')),
        hear: (news) => {
          body = withNews(body, news);
        },
        rest: () => Promise.resolve(),
      },
    );
    expect(await over).toMatchObject({ state: 'stopped', failure: null, turn: 2 });
    expect(body.game!.combatMarginPct).toBe(90);
    expect(body.turns[0]!.moneyAtStart).toBe(1234);
  });
});

describe('VARIANT: Dice in place of Combats', () => {
  let data: SidesData;
  let person: TacticalCombatantSetup;
  beforeAll(async () => {
    const { rules, game } = await readStatsData(undefined);
    data = { rules, armors: game.armors };
    const [archetype] = ok(ok(createCombatTools(null)).getCombatantArchetypes());
    person = {
      ...combatantOfArchetype(archetype!, 'Somebody'),
      rounds: 200,
      explosives: { frag_grenade: 2 },
    };
  });

  const thrown = (dice: MissionsByDice, missions: number) =>
    Array.from({ length: missions }, (_, mission) => {
      const held = {
        agents: Array.from({ length: 10 }, () => person),
        enemies: Array.from({ length: 6 }, () => person),
        seed: `mission-${mission}`,
      };
      return { held, result: resultByDice(held, dice, data) };
    });

  it('win the share of the Missions that the Variant says, and with a higher share the same ones and more', () => {
    const wonWith = (won: number) =>
      thrown({ won }, 400).flatMap(({ held, result }) => (result.outcome === 'Won' ? [held.seed] : []));
    expect(wonWith(0)).toEqual([]);
    expect(wonWith(100)).toHaveLength(400);
    const fewer = wonWith(40);
    expect(Math.abs(fewer.length - 160)).toBeLessThan(30);
    expect(wonWith(70)).toEqual(expect.arrayContaining(fewer));
  });

  it('let nothing happen to the Agents where the Variant has no losses', () => {
    const agents = thrown({ won: 50 }, 20).flatMap(({ result }) => result.agents);
    const [unhurt] = agents;
    expect(unhurt).toMatchObject({
      condition: 'ableToFight',
      damageTakenHundredths: 0,
      exhaustionHundredths: 0,
      rounds: 200,
      explosives: { frag_grenade: 2 },
    });
    expect(agents).toEqual(agents.map(() => unhurt));
  });

  it('let the Agents fare as the losses say, which are counted in Combats by the same measures', () => {
    const {
      counted,
      enemies_left: left,
      losses,
    } = usualLosses(thrown({ won: 60, enemies_left: 55, losses: LOSSES }, 1500), data);
    expect(counted.Won + counted.Retreated + counted.Wiped).toBe(1500);
    const apart = (a: object, b: object): number =>
      Math.max(
        ...Object.entries(a).map(([name, value]) => Math.abs(value - (b as Record<string, number>)[name]!)),
      );
    // Chance alone brings them so far apart.
    expect(Math.abs(losses.wiped_of_lost - LOSSES.wiped_of_lost)).toBeLessThan(6);
    expect(Math.abs(left - 55)).toBeLessThan(1);
    expect(apart(losses.won, LOSSES.won)).toBeLessThan(2);
    expect(apart(losses.retreated, LOSSES.retreated)).toBeLessThan(3);
    expect(apart(losses.wiped, LOSSES.wiped)).toBeLessThan(5);
  });
});

describe('MENU: The Variant that is tried', () => {
  const soldierAt = (level: number): Changes => ({ values: { 'enemy_archetypes.soldier': { level } } });
  const tougher: Variant = { name: 'tougher', why: 'Whether they are too weak', ...soldierAt(7) };

  it('is the game as it is until something is changed, and again once nothing is otherwise', () => {
    const place = { group: 'enemy_archetypes.soldier', path: ['level'] };
    const { values } = soldierAt(9);
    const back = withValue(values, place, valueAt(groupsInGame(), place)!);
    expect(back).toEqual({});
    const tried = changedTo(NOTHING_TRIED, { values }, []);
    expect(tried.chosen).toMatchObject({ values });
    expect(changedTo(tried, { values: back }, [])).toEqual(NOTHING_TRIED);
  });

  it('is changed itself while it is not kept, and leaves the one that is kept as it is', () => {
    const first = changedTo(NOTHING_TRIED, soldierAt(8), [tougher]);
    const second = changedTo(first, soldierAt(9), [tougher]);
    expect(second.unkept).toEqual([second.chosen]);

    const chosen = trying(second, tougher, [tougher]);
    expect(isKept(chosen)).toBe(true);
    const changed = changedTo(chosen, soldierAt(10), [tougher]);
    expect(isKept(changed)).toBe(false);
    expect(changed.chosen).toMatchObject({ why: tougher.why, ...soldierAt(10) });
    // Neither the one that is kept nor the one that was changed before is lost.
    expect(changed.unkept).toEqual([changed.chosen, second.chosen]);
    expect(new Set([...changed.unkept, tougher].map(({ name }) => name)).size).toBe(3);
    // The same values are the same Variant, whoever brings them.
    expect(trying(changed, { ...tougher, name: 'of-a-run' }, [tougher]).chosen).toBe(tougher);
  });

  it('stays in the list among the last five that were not kept, until it is kept', () => {
    const levels = [6, 7, 8, 9, 10, 11];
    const tried = levels.reduce(
      (held, level) => changedTo({ ...held, chosen: null }, soldierAt(level), []),
      NOTHING_TRIED,
    );
    expect(tried.unkept.map(({ values }) => values)).toEqual(
      levels
        .slice(1)
        .toReversed()
        .map((level) => soldierAt(level).values),
    );
    const { chosen } = tried;
    const named = { ...chosen!, name: 'strongest', why: 'Whether anybody can win' };
    const kept = keptAs(tried, chosen!, named);
    expect(kept.chosen).toEqual(named);
    expect(isKept(kept)).toBe(true);
    expect(kept.unkept).toHaveLength(4);
  });

  it('is what the folder holds under its name, and one that the folder no longer holds is not kept', () => {
    const tried = trying(NOTHING_TRIED, tougher, [tougher]);
    const written = { ...tougher, ...soldierAt(8) };
    expect(settled(tried, [written])).toEqual({ chosen: written, unkept: [] });
    const gone = settled(tried, []);
    expect(gone.chosen).toEqual(tougher);
    expect(isKept(gone)).toBe(false);
  });

  it('is still tried after a reload, unless this Game build cannot read it any more', () => {
    const tried = changedTo(trying(NOTHING_TRIED, tougher, [tougher]), soldierAt(9), [tougher]);
    expect(triedOf(textOfTried(tried))).toEqual(tried);
    const { chosen } = tried;
    const unreadable = { ...chosen, values: { basic_autopilot_ai: { gone: 1 } } };
    expect(triedOf(JSON.stringify({ chosen: unreadable, unkept: [unreadable, chosen] }))).toEqual({
      chosen: null,
      unkept: [chosen],
    });
    expect(triedOf('no JSON')).toEqual(NOTHING_TRIED);
  });
});
