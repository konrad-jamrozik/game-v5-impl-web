/** QSIM: the teams, the Combat map, and the Seed field of the Quick combat simulator, and what its Fight fights. */
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import {
  decodeTacticalSetupSeed,
  encodeTacticalSetupSeed,
  type Engine,
  type QuickSetup,
} from '../../src/engine/index.ts';
import { rowsOfTeam, withRowValue, type SideSetup } from '../../src/web/tactical-combat/team-rows.ts';
import { OPENING_VIEW_OPTIONS } from '../../src/web/tactical-combat/view-options.ts';
import {
  firstSetup,
  foughtOf,
  heldBySeed,
  holdsSetupSeed,
  optionsOfSetup,
  setupOfOptions,
  simulatorContentOf,
  withNewSeed,
  withSeed,
  withSide,
  type SimulatorContent,
  type SimulatorSetup,
} from '../../src/web/quick-combat/simulator.ts';
import { ok, startEngine } from '../helpers/engine.ts';

let tools: Engine['session']['combatSimulator'];
let content: SimulatorContent;
let first: SimulatorSetup;

beforeAll(async () => {
  ({
    engine: {
      session: { combatSimulator: tools },
    },
  } = await startEngine());
  const got = simulatorContentOf(tools);
  if (got === null) {
    throw new Error('The Game build gives the Quick combat simulator nothing.');
  }
  content = got;
  first = firstSetup(content);
});

const teamOf = (team: string): SideSetup => ({ team, rows: rowsOfTeam(content.setup, team) });
/** The setup of the Enemies of a Mission, against the first team of the Agents. */
const against = (team: string): SimulatorSetup => withSide(content, first, 'enemies', teamOf(team));
/** The Tactical setup seed of what Fight fights. */
const setupSeedOf = (setup: SimulatorSetup): string =>
  ok(tools.fightQuickCombat(foughtOf(content, setup))).setupSeed;

/** A Tactical setup seed whose first Agent has better aim than their other Attributes, as no row makes anybody. */
function seedOfTrained(setup: SimulatorSetup): string {
  const held = ok(decodeTacticalSetupSeed(setupSeedOf(setup)));
  const [agent, ...others] = held.agents;
  const attributes = { ...agent!.attributes, shootingAccuracy: 777 };
  return encodeTacticalSetupSeed({ ...held, agents: [{ ...agent!, attributes }, ...others] });
}

describe('QSIM: Teams', () => {
  it('opens with the first team of Agents against the Enemies of the first Mission, on its Combat map', () => {
    const [mission] = ok(tools.getContent()).missionSiteArchetypes;
    expect(first.teams.agents).toEqual(teamOf(content.setup.teams.find(({ side }) => side === 'agents')!.id));
    expect(first.teams.enemies.team).toBe(mission!.id);
    expect(first.teams.enemies.rows.map(({ archetype }) => archetype)).toEqual(
      mission!.enemies.flatMap(({ archetype, count }) => Array.from({ length: count }, () => archetype)),
    );
    expect(first.map).toBe(mission!.combatMap);
    expect(setupOfOptions(content, OPENING_VIEW_OPTIONS)).toEqual(first);
  });

  it('brings the Combat map of a Mission along with its Enemies, and otherwise keeps the one chosen', () => {
    const outpost = against('raid_outpost');
    expect(outpost.map).toBe('forest_outpost');
    const elsewhere = { ...outpost, map: 'motel' };
    const fewer = { ...elsewhere.teams.enemies, rows: elsewhere.teams.enemies.rows.slice(1) };
    expect(withSide(content, elsewhere, 'enemies', fewer).map).toBe('motel');
    const agents = content.setup.teams.filter(({ side }) => side === 'agents').at(-1)!;
    expect(withSide(content, elsewhere, 'agents', teamOf(agents.id)).map).toBe('motel');
  });

  it('CSIM, Both kinds of Combat: has the teams, the Combat map, and the seed of the Combat simulator', () => {
    const [agent, ...others] = first.teams.agents.rows;
    const changed = withRowValue(content.setup, agent!, 'weapon', 'laser_rifle');
    const agents = { ...first.teams.agents, rows: [changed, ...others] };
    const left = { ...withSide(content, against('raid_outpost'), 'agents', agents), seed: '4711' };
    const options = { ...OPENING_VIEW_OPTIONS, ...optionsOfSetup(first, left) };
    expect(options).toMatchObject({ mapId: left.map, teams: left.teams, seed: left.seed });
    expect(setupOfOptions(content, options)).toEqual(left);

    // Teams that name what the Game build no longer has give way to those at which it opens first.
    const gone = withRowValue(content.setup, agent!, 'weapon', 'no_such_weapon');
    const teams = { ...left.teams, agents: { ...first.teams.agents, rows: [gone] } };
    expect(setupOfOptions(content, { ...options, teams }).teams).toEqual(first.teams);
  });

  it('takes the Combat map of a Mission where the Tactical combats are on that of none, and leaves them theirs', () => {
    const { teams } = against('raid_outpost');
    const options = { ...OPENING_VIEW_OPTIONS, mapId: 'compound', teams };
    const setup = setupOfOptions(content, options);
    expect(setup.map).toBe('forest_outpost');
    expect(setupOfOptions(content, { ...options, teams: null }).map).toBe(first.map);
    // Another seed leaves the Tactical combats their Combat map; another Combat map is then the one of both.
    expect(optionsOfSetup(setup, { ...setup, seed: '2' }).mapId).toBeUndefined();
    expect(optionsOfSetup(setup, { ...setup, map: 'motel' }).mapId).toBe('motel');
  });
});

describe('QSIM: Seed', () => {
  it('fills the teams, the Combat map, and the seed from a Tactical setup seed', () => {
    const outpost = { ...against('raid_outpost'), seed: '4711' };
    const filled = withSeed(content, first, ` ${setupSeedOf(outpost)}\n`, null);
    expect(foughtOf(content, filled)).toEqual(foughtOf(content, outpost));
    expect(filled.seed).toBe('4711');
    expect(holdsSetupSeed(filled)).toBe(false);
  });

  it('keeps a Tactical setup seed that no rows can hold, and Fight fights it as it is', () => {
    const text = seedOfTrained(against('raid_outpost'));
    const held = withSeed(content, first, text, null);
    expect(held).toEqual({ ...first, seed: text });
    expect(holdsSetupSeed(held)).toBe(true);
    // The Tactical combats keep their seed, since the text is none.
    const kept = { ...OPENING_VIEW_OPTIONS, ...optionsOfSetup(first, held) };
    expect(kept.seed).toBe(first.seed);
    expect(setupOfOptions(content, kept)).toEqual(held);
    expect(heldBySeed(held.seed)).toEqual({
      agents: first.teams.agents.rows.length,
      enemies: against('raid_outpost').teams.enemies.rows.length,
      map: 'forest_outpost',
      variant: null,
    });
    expect(foughtOf(content, held)).toBe(text);
    expect(setupSeedOf(held)).toBe(text);
    // One that is damaged stays in the field as well, where it can be seen, and holds nobody.
    const damaged = withSeed(content, first, text.slice(0, -20), null);
    expect(holdsSetupSeed(damaged)).toBe(true);
    expect(heldBySeed(damaged.seed)).toBeNull();
    expect(tools.fightQuickCombat(foughtOf(content, damaged)).ok).toBe(false);
  });

  it('keeps a Tactical setup seed that was fought with another Variant than the one tried, and fights with its own', () => {
    const held = ok(decodeTacticalSetupSeed(setupSeedOf(first)));
    const variant = { name: 'sharp-knives', values: { 'weapons.knife': { base_weapon_damage: 90 } } };
    const text = encodeTacticalSetupSeed({ ...held, variant });
    const kept = withSeed(content, first, text, null);
    expect(kept.seed).toBe(text);
    expect(heldBySeed(kept.seed)?.variant).toEqual(variant);
    // Under any other name it is the same Variant.
    const filled = withSeed(content, first, text, { ...variant, name: 'sharper' });
    expect(holdsSetupSeed(filled)).toBe(false);
    expect(foughtOf(content, filled)).toEqual(foughtOf(content, { ...first, seed: held.seed }));
  });

  it('draws a new seed for the same teams, within a Tactical setup seed as well', () => {
    const drawn = withNewSeed(first, 0.5);
    expect(drawn).toEqual({ ...first, seed: drawn.seed });
    expect(drawn.seed).toMatch(/^\d+$/);
    expect(drawn.seed).not.toBe(first.seed);

    const text = seedOfTrained(first);
    const again = withNewSeed({ ...first, seed: text }, 0.5);
    const before = ok(decodeTacticalSetupSeed(text));
    const after = ok(decodeTacticalSetupSeed(again.seed));
    expect(after.seed).not.toBe(before.seed);
    expect(after).toEqual({ ...before, seed: after.seed });
  });
});

describe('QSIM: Fighting', () => {
  it('fights the teams on the Combat map with the seed, and rejects a field that holds no number', () => {
    const fought = foughtOf(content, first) as QuickSetup;
    expect(fought).toMatchObject({ map: first.map, seed: first.seed });
    const report = ok(tools.fightQuickCombat(fought));
    expect(report.map).toBe(first.map);
    expect(report.combatants.map(({ side }) => side)).toEqual([
      ...first.teams.agents.rows.map(() => 'agents'),
      ...first.teams.enemies.rows.map(() => 'enemies'),
    ]);
    const [agent, ...others] = first.teams.agents.rows;
    const blank = withRowValue(content.setup, agent!, 'exhaustion', '');
    const unset = withSide(content, first, 'agents', { ...first.teams.agents, rows: [blank, ...others] });
    expect(tools.fightQuickCombat(foughtOf(content, unset)).ok).toBe(false);
  });
});
