/**
 * TCOMBAT, Tactical setup seed: the text that is taken from a Tactical combat fights it again, with the same Combatants,
 * the same Placement, the same Tactical inputs, and so the same course. A text that is damaged or none is refused.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vite-plus/test';
import {
  COMBAT_MODES,
  combatantOfArchetype,
  decodeTacticalSetupSeed,
  encodeTacticalSetupSeed,
  fightAgain,
  tacticalSetupSeedOf,
  type CombatMode,
  type Engine,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalInput,
} from '../../src/engine/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';

type Tools = Engine['session']['combatSimulator'];

const toolsOf = async (): Promise<Tools> => (await startEngine()).engine.session.combatSimulator;

/** So many Combatants of a side, of one Combatant archetype after another. */
const team = (tools: Tools, count: number): TacticalCombatSetup['agents'] => {
  const archetypes = ok(tools.getCombatantArchetypes());
  return Array.from({ length: count }, (_, place) => {
    const archetype = archetypes[place % archetypes.length]!;
    return combatantOfArchetype(archetype, `${archetype.name} ${place + 1}`);
  });
};

const mapOf = (tools: Tools, id: string) => ok(tools.getCombatMaps()).find((map) => map.id === id)!;

/** The Tactical combat of the text taken from `state`, at the time of `state`. */
const foughtFromText = (state: TacticalCombatState): TacticalCombatState => {
  const text = encodeTacticalSetupSeed(ok(tacticalSetupSeedOf(state)));
  return ok(fightAgain(ok(decodeTacticalSetupSeed(text)), { until: state.time }));
};

describe('TCOMBAT: Tactical setup seed', () => {
  it.each(COMBAT_MODES)('fights a Tactical combat again to the last shot, %s', async (mode: CombatMode) => {
    const tools = await toolsOf();
    const [first, second, ...rest] = team(tools, 4);
    let state = ok(
      tools.startTacticalCombat({
        map: { ...mapOf(tools, 'compound'), id: 'my_map', name: 'Łąka' },
        // One is hurt and tired and hits harder than their Weapon does, and no two of the sides are alike.
        agents: [
          { ...first!, currentHealth: 7.25, exhaustion: 12, effectiveWeaponDamage: 31 },
          second!,
          ...rest,
        ],
        enemies: team(tools, 6).slice(4).concat(team(tools, 3)),
        seed: 'refight',
        mode,
        aiParameters: { ...ok(tools.getTacticalAiParameters()), lostContactTime: 420 },
        strainParameters: { ...ok(tools.getTacticalStrainParameters()), unnervedTime: 900 },
      }),
    );
    const act = (input: TacticalInput): void => {
      state = ok(tools.applyTacticalInput(state, input));
    };
    // The first two Agents change places, by way of a Tile on which nobody stands.
    const [one, other, third] = state.combatants;
    act({ kind: 'place', combatant: third!.id, tile: third!.tile, facing: 'west', kneeling: true });
    const spare = ok(tools.getSightTiles(state, { combatant: one!.id }))
      .map(({ tile }) => tile)
      .find(
        (tile) =>
          tools.applyTacticalInput(state, { kind: 'place', combatant: one!.id, tile, facing: 'north' }).ok,
      )!;
    act({ kind: 'place', combatant: one!.id, tile: spare, facing: 'north' });
    act({ kind: 'place', combatant: other!.id, tile: one!.tile, facing: 'east' });
    act({ kind: 'place', combatant: one!.id, tile: other!.tile, facing: 'east' });
    expect(foughtFromText(state).combatants).toEqual(state.combatants);
    act({ kind: 'begin' });
    act({ kind: 'setTacticalAi', side: 'agents', on: false });
    act({
      kind: 'order',
      combatant: other!.id,
      order: { kind: 'face', facing: 'south', kneeling: true, lean: null },
    });
    act({ kind: 'setTacticalAi', side: 'agents', on: true });
    state = ok(tools.advanceTacticalCombat(state, 300));
    act({ kind: 'setStance', side: 'agents', stance: 'advance' });
    state = ok(tools.advanceTacticalCombat(state, 900));
    expect(foughtFromText(state)).toEqual(state);
  });

  it('keeps every name and every seed through its text', async () => {
    const tools = await toolsOf();
    const [combatant] = team(tools, 1);
    const map = mapOf(tools, 'compound');
    const seeds = fc.string({ minLength: 1, maxLength: 40, unit: 'grapheme-ascii' });
    fc.assert(
      fc.property(fc.array(fc.string({ unit: 'grapheme' }), { maxLength: 60 }), seeds, (names, seed) => {
        const side = names.map((name) => ({ ...combatant!, name }));
        const held = {
          gameBuild: 'build',
          map,
          agents: side,
          enemies: side.toReversed(),
          seed,
          mode: 'turnBased' as const,
          plainView: true,
          values: {},
          inputs: [],
        };
        expect(ok(decodeTacticalSetupSeed(encodeTacticalSetupSeed(held)))).toEqual(held);
      }),
      { numRuns: 40 },
    );
  });

  it('fits into a link for 80 Combatants against 99, each placed by hand', async () => {
    const tools = await toolsOf();
    let state = ok(
      tools.startTacticalCombat({
        map: mapOf(tools, 'depot'),
        agents: team(tools, 80),
        enemies: team(tools, 99),
        seed: 'largest',
      }),
    );
    for (const { id, tile } of state.combatants) {
      state = ok(tools.applyTacticalInput(state, { kind: 'place', combatant: id, tile, facing: 'west' }));
    }
    const text = encodeTacticalSetupSeed(ok(tacticalSetupSeedOf(state)));
    expect(text).toMatch(/^ts1-[\w-]+$/);
    expect(text.length).toBeLessThan(4000);
    expect(foughtFromText(state).combatants).toEqual(state.combatants);
  });

  it('refuses a text that is damaged, is cut short, or is of another format, with a message', async () => {
    const tools = await toolsOf();
    const state = ok(
      tools.startTacticalCombat({
        map: mapOf(tools, 'compound'),
        agents: team(tools, 3),
        enemies: team(tools, 3),
        seed: 'damaged',
      }),
    );
    const text = encodeTacticalSetupSeed(ok(tacticalSetupSeedOf(state)));
    const changed = Array.from(text, (_, place) =>
      place < 4
        ? text.slice(0, place + 4)
        : `${text.slice(0, place)}${text[place] === 'A' ? 'B' : 'A'}${text.slice(place + 1)}`,
    );
    const wrong = ['', 'cs1-e30', 'ts9-AAAA', 'ts1-', 'ts1-?', `${text}!`, text.slice(0, -9), ...changed];
    for (const each of wrong) {
      const read = decodeTacticalSetupSeed(each);
      // The last character of a text holds bits that say nothing, so a change of those alone damages nothing.
      expect(read.ok ? encodeTacticalSetupSeed(read.value) : read.error.message.length > 0).toBe(
        read.ok ? text : true,
      );
    }
  });
});
