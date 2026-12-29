/**
 * Tests of VARIANT, Variants, as the rules of the game read one: a Variant that changes nothing is the game, whatever was
 * fought with one is fought again with it, the game beside it stays as it is, and nobody plays the game and takes it for a
 * Variant. How a Variant is written, chosen, and kept, and that a Campaign is played with it, is tested in
 * `tests/web/variants.test.ts`.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  COMBAT_MODES,
  combatantOfArchetype,
  createCombatTools,
  decodeTacticalSetupSeed,
  encodeTacticalSetupSeed,
  fightAgain,
  fightQuickCombat,
  groupsOfTheGame,
  problemOfVariant,
  tacticalSetupSeedOf,
  type CombatMode,
  type RulesVariant,
  type TacticalCombatState,
  type ValueGroups,
} from '../../src/engine/index.ts';
import { bootstrapGdrCatalog, gdrCatalogWith } from '../../src/gdr/index.ts';
import { ok } from '../helpers/engine.ts';

const game = ok(createCombatTools(null));

/** A Tactical combat right after Begin, of three Agents against three Enemies, who all have Rifles. */
function begun(mode: CombatMode, variant?: RulesVariant): TacticalCombatState {
  const soldier = ok(game.getCombatantArchetypes()).find(({ id }) => id === 'soldier')!;
  const team = ['1', '2', '3'].map((name) => combatantOfArchetype(soldier, name));
  const state = ok(
    game.startTacticalCombat({
      map: ok(game.getCombatMaps()).find(({ id }) => id === 'suburban_house')!,
      agents: team,
      enemies: team,
      seed: 'variant',
      mode,
      ...(variant === undefined ? {} : { variant }),
    }),
  );
  return ok(game.applyTacticalInput(state, { kind: 'begin' }));
}

const foughtOut = (mode: CombatMode, variant?: RulesVariant): TacticalCombatState =>
  ok(game.advanceTacticalCombat(begun(mode, variant), 100_000));

/** The Quick combat of the same two sides, by the text of their Tactical combat. */
const quickOf = (variant?: RulesVariant) =>
  ok(fightQuickCombat(encodeTacticalSetupSeed(ok(tacticalSetupSeedOf(begun('turnBased', variant))))));

/** A Variant in which a Rifle does less damage and hits less often, and in which the Tactical AI decides otherwise. */
const OTHERWISE: RulesVariant = {
  name: 'weak-rifles',
  values: {
    'weapons.rifle': { base_weapon_damage: 6 },
    'weapon_handlings.rifle_handling': { start_spread: 12, best_spread: 6 },
    'tactical_ai.weigh': { to_post: 0 },
  },
};

describe('VARIANT: a Variant that changes nothing', () => {
  /** The same groups, with every value as the game has it. */
  const nothing: RulesVariant = {
    name: 'nothing',
    values: Object.fromEntries(
      Object.keys(OTHERWISE.values).map((group) => [group, groupsOfTheGame()[group]!]),
    ),
  };

  it('has the GDRs of the game when it gives every value of them', () => {
    const ofGdrs = Object.entries(groupsOfTheGame()).filter(([name]) => !name.startsWith('tactical_ai.'));
    expect(gdrCatalogWith(Object.fromEntries(ofGdrs))).toEqual(bootstrapGdrCatalog());
  });

  it.each(COMBAT_MODES)('is fought as the game is, %s', (mode) => {
    expect(foughtOut(mode, nothing)).toEqual({ ...foughtOut(mode), variant: nothing });
  });

  it('is fought as the game is in a Quick combat', () => {
    const { setupSeed: _with, ...same } = quickOf(nothing);
    const { setupSeed: _without, ...own } = quickOf();
    expect(same).toEqual(own);
  });
});

describe('VARIANT: the same Variant for everybody', () => {
  it.each(COMBAT_MODES)('is fought again with its own values, and leaves the game as it is, %s', (mode) => {
    const before = foughtOut(mode);
    const fought = foughtOut(mode, OTHERWISE);
    expect(fought.log).not.toEqual(before.log);
    const text = encodeTacticalSetupSeed(ok(tacticalSetupSeedOf(fought)));
    expect(ok(fightAgain(ok(decodeTacticalSetupSeed(text))))).toEqual(fought);
    expect(foughtOut(mode)).toEqual(before);
  });

  it('is fought again with its own values as a Quick combat, and leaves the game as it is', () => {
    const before = quickOf();
    const fought = quickOf(OTHERWISE);
    expect(fought.record).not.toEqual(before.record);
    expect(ok(fightQuickCombat(fought.setupSeed))).toEqual(fought);
    expect(quickOf()).toEqual(before);
  });

  it('gives its values to whoever is of a kind of Combatant', () => {
    const values = { 'enemy_archetypes.soldier': { level: 9, weapon: 'knife' } };
    const soldierOf = (tools: typeof game) =>
      ok(tools.getCombatantArchetypes()).find(({ id }) => id === 'soldier')!;
    const own = soldierOf(game);
    expect(soldierOf(ok(createCombatTools({ name: 'x', values })))).toEqual({
      ...own,
      level: 900,
      weapon: 'knife',
    });
    expect(soldierOf(game)).toEqual(own);
  });
});

describe('VARIANT: Groups of values', () => {
  it('changes only what a group names of a value that holds others, and takes out what it gives as null', () => {
    const site = 'mission_site_archetypes.raid_safehouse';
    const { enemies } = groupsOfTheGame()[site] as { readonly enemies: Readonly<Record<string, number>> };
    const { handler, ...others } = enemies;
    expect(handler).toBeGreaterThan(0);
    const { missionSiteArchetypes, weapons } = gdrCatalogWith({
      [site]: { enemies: { operative: 9, handler: null } },
      'weapons.rifle': { unlocked_by: null },
    });
    const own = bootstrapGdrCatalog();
    expect(
      Object.fromEntries(missionSiteArchetypes.find(({ id }) => id === 'raid_safehouse')!.enemies),
    ).toEqual({
      ...others,
      operative: 9,
    });
    expect(own.weapons.get('rifle')!.unlockedBy).not.toBeNull();
    expect(weapons.get('rifle')).toEqual({ ...own.weapons.get('rifle')!, unlockedBy: null });
  });

  it.each<readonly [string, ValueGroups]>([
    ['weapon.rifle', { 'weapon.rifle': { price: 1 } }],
    ['weapons.riffle', { 'weapons.riffle': { price: 1 } }],
    ['prize', { 'weapons.rifle': { prize: 1 } }],
    ['price', { 'weapons.rifle': { price: 'cheap' } }],
    ['id', { 'weapons.rifle': { id: 'gun' } }],
    ['riffle_ammo', { 'weapons.rifle': { ammo_type: 'riffle_ammo' } }],
    ['to_past', { 'tactical_ai.weigh': { to_past: 1 } }],
    ['to_post', { 'tactical_ai.weigh': { to_post: 'x' } }],
  ])('refuses what the game does not have, and names it: %s', (wrong, values) => {
    expect(problemOfVariant({ name: 'wrong', values })).toContain(wrong);
    expect(createCombatTools({ name: 'wrong', values }).ok).toBe(false);
  });
});

describe('VARIANT: Always hitting', () => {
  it.each(COMBAT_MODES)('makes each shot of the side hit whoever it can hit at all, %s', (mode) => {
    const shotsOf = (state: TacticalCombatState, side: string) =>
      state.log.flatMap((entry) =>
        entry.kind === 'fire' &&
        (entry.hitChance ?? 0) > 0 &&
        state.combatants.find(({ id }) => id === entry.shooter)!.side === side
          ? entry.shots.map(({ combatant }) => ({ hits: combatant === entry.target, spread: entry.spread }))
          : [],
      );
    const sure = shotsOf(foughtOut(mode, { name: 'sure', values: {}, alwaysHit: 'agents' }), 'agents');
    expect(sure.length).toBeGreaterThan(0);
    expect(sure).toEqual(sure.map(() => ({ hits: true, spread: 0 })));
    const others = foughtOut(mode, { name: 'sure', values: {}, alwaysHit: 'enemies' });
    expect(shotsOf(others, 'agents').filter(({ spread }) => spread === 0)).toEqual([]);
  });

  it('makes each shot of the side hit in a Quick combat too, also behind cover', () => {
    const { combatants, record } = quickOf({ name: 'sure', values: {}, alwaysHit: 'enemies' });
    const chancesOf = (side: string) =>
      record.attacks.flatMap(({ by, kind, chance }) =>
        kind === 'shots' && combatants[by]!.side === side ? [chance] : [],
      );
    expect(new Set(chancesOf('enemies'))).toEqual(new Set([1]));
    expect(chancesOf('agents').some((chance) => chance < 1)).toBe(true);
  });
});
