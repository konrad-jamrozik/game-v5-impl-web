/**
 * Tests of CSIM2: what the Combat panel and the Map view decide of a Tactical combat that runs in real time, on the
 * module that decides it without a browser: how its time passes, its Setup, what a click makes of a Tile, the select
 * of the Sight part, and the replay.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  STEP_TYPES,
  TICK,
  TIME_UNIT,
  layoutOf,
  startingAreaTiles,
  type TacticalCombatState,
} from '../../src/engine/index.ts';
import {
  KEYFRAME_SPACING,
  OPENING_SEED,
  OPENING_SHOT_TYPE,
  OPENING_STEP_TYPE,
  TIME_UNITS_A_SECOND,
  combatantOn,
  pointedTile,
  tileUnder,
  nextWatchedChoice,
  offeredEnemyArchetypes,
  offeredWeapons,
  openingTeams,
  PLAY_ON_TIME,
  SPEEDS,
  speedOfKey,
  primaryClick,
  replayedState,
  secondaryClick,
  tacticalSetupOf,
  ticksOver,
  watchedOf,
  withKeyframe,
  type WatchedChoice,
} from '../../src/web/combat-v2/combat-model.ts';
import { pieceCatalogOfTools } from '../../src/web/combat-v2/map-model.ts';
import { numbersOf } from '../../src/web/combat-simulator.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import {
  at,
  begunByHand,
  combatant,
  field,
  layout,
  open,
  scene,
  withValues,
} from '../helpers/tactical-combat.ts';

/**
 * A fight by hand on a field: Agent 1 on (3, 3) with the Facing east, Agent 2 and Agent 3 behind it, and Soldier 1 and
 * Soldier 2 to the east, Soldier 2 a Tile south of the row of Agent 1, so that it is not straight along its Facing.
 */
function fight(): TacticalCombatState {
  return begunByHand(
    scene(
      field(),
      [
        { tile: at(2, 2), setup: { name: 'Agent 1' }, values: { facing: 'east' } },
        { tile: at(0, 5), setup: { name: 'Agent 2' }, values: { facing: 'east' } },
        { tile: at(0, 7), setup: { name: 'Agent 3' }, values: { facing: 'east' } },
      ],
      [
        { tile: at(10, 6), setup: { name: 'Soldier 1' }, values: { facing: 'west' } },
        { tile: at(8, 3), setup: { name: 'Soldier 2' }, values: { facing: 'west' } },
      ],
    ),
  );
}

describe('CSIM2: Fight', () => {
  it('lets 10 Time Units pass in a second at the Speed 1×, and in proportion at another Speed', () => {
    const ticksASecond = (TIME_UNITS_A_SECOND * TIME_UNIT) / TICK;
    expect(ticksOver(0, 1000, 1)).toEqual({ ticks: ticksASecond, leftover: 0 });
    expect(ticksOver(0, 1000, 4).ticks).toBe(4 * ticksASecond);
    expect(ticksOver(0, 1000, 0.25).ticks).toBe(ticksASecond / 4);
  });

  it('Run controls: the Speed select offers 0.1× to 4×, and the Map view plays on for 10 Time Units past the end', () => {
    expect(SPEEDS).toEqual([0.1, 0.25, 0.5, 1, 2, 4]);
    expect(PLAY_ON_TIME).toBe(10 * TIME_UNIT);
  });

  it('Run controls: the keys 1 to 6 select the Speeds in their order, and no other key selects one', () => {
    expect(['1', '2', '3', '4', '5', '6'].map(speedOfKey)).toEqual([0.1, 0.25, 0.5, 1, 2, 4]);
    expect(speedOfKey('7')).toBeNull();
    expect(speedOfKey('0')).toBeNull();
    expect(speedOfKey('p')).toBeNull();
  });
});

describe('CSIM2: Setup', () => {
  it('opens with the first DetachedCombatTeam and the first MissionSiteArchetype whose Enemies have room', async () => {
    const { engine } = await startEngine();
    const content = ok(engine.session.combatSimulator.getContent());
    const base = content.missionSiteArchetypes[0]!;
    const sized = (id: string, enemies: number) => ({
      ...base,
      id,
      enemies: Array.from({ length: enemies }, () => base.enemies[0]!),
    });
    const map = field();
    const room = startingAreaTiles(layout(map), 'enemies').length;
    const fixture = {
      ...content,
      missionSiteArchetypes: [sized('crowded', room + 1), sized('full', room), sized('small', 1)],
    };
    const teams = openingTeams(fixture, layout(map));
    expect(teams.team).toBe(content.teams[0]!.id);
    expect(teams.site).toBe('full');
    expect(teams.enemies).toHaveLength(room);
    // A Combat map with no Starting area has room for none, and the first of all is taken.
    expect(openingTeams(fixture, layout(open(4, 4))).site).toBe('crowded');
    expect(openingTeams(fixture, null).site).toBe('crowded');
  });

  it('starts a Tactical combat of the rows on every Combat map of the Game build, each Enemy with the Weapon of its EnemyArchetype', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const content = ok(tools.getContent());
    for (const map of ok(tools.getCombatMaps())) {
      const teams = openingTeams(content, layoutOf(map, pieceCatalogOfTools(tools)));
      const setup = tacticalSetupOf(content, map, teams, OPENING_SEED);
      expect(setup.seed).toBe(OPENING_SEED);
      expect(setup.agents.map((agent) => agent.weapon)).toEqual(teams.agents.map((row) => row.weapon));
      setup.agents.forEach((agent, index) => {
        expect(agent).toMatchObject(numbersOf(teams.agents[index]!.values));
      });
      setup.enemies.forEach((enemy, index) => {
        const archetype = content.enemyArchetypes.find((item) => item.id === teams.enemies[index]!.archetype);
        expect(enemy.weapon).toBe(archetype!.weapon);
      });
      const placing = ok(tools.startTacticalCombat(setup));
      expect(placing.stage).toBe('placement');
      expect(placing.combatants).toHaveLength(teams.agents.length + teams.enemies.length);
    }
  });

  it('offers only the Weapons that a WeaponHandling names, and the EnemyArchetypes that carry one of them', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const content = ok(tools.getContent());
    const handlings = ok(tools.getWeaponHandlings());
    // With the WeaponHandling of one Weapon taken away, that Weapon and the EnemyArchetypes with it are not offered.
    const taken = handlings[0]!.weapon;
    const others = handlings.filter((handling) => handling.weapon !== taken);
    const offered = offeredWeapons(content, others).map((weapon) => weapon.id);
    expect(offered).not.toContain(taken);
    expect(offered).toEqual(
      content.weapons
        .map((weapon) => weapon.id)
        .filter((weapon) => others.some((item) => item.weapon === weapon)),
    );
    for (const archetype of offeredEnemyArchetypes(content, others)) {
      expect(offered).toContain(archetype.weapon);
    }
    expect(offeredEnemyArchetypes(content, handlings).length).toBeGreaterThanOrEqual(
      offeredEnemyArchetypes(content, others).length,
    );
  });
});

describe('CSIM2: Combatants on the Map view', () => {
  it('takes the pointer over the figure of a Combatant to be on the Tile of that Combatant', () => {
    const state = fight();
    const tile = combatant(state, 'agents-1').tile;
    const feet = { x: tile.x + 0.5, z: tile.y + 0.5 };
    // The way the camera looks, among the four ways, in which no other Combatant stands behind this one.
    const leans = [
      { x: 0, z: -1.2 },
      { x: 0, z: 1.2 },
      { x: -1.2, z: 0 },
      { x: 1.2, z: 0 },
    ];
    const lean = leans.find((way) =>
      [1, 2, 3].every(
        (steps) =>
          combatantOn(state, at(tile.x + Math.sign(way.x) * steps, tile.y + Math.sign(way.z) * steps)) ===
          null,
      ),
    );
    if (lean === undefined) {
      throw new Error('No free way.');
    }
    // On the floor under the feet, and over the body 1 metre up, which is seen on the Tile behind.
    expect(pointedTile(state, feet, lean)).toEqual(tile);
    const body = { x: feet.x + lean.x, z: feet.z + lean.z };
    expect(tileUnder(state.map, body)).not.toEqual(tile);
    expect(pointedTile(state, body, lean)).toEqual(tile);
    // Beside the figure, and over its head, the pointer is on the floor.
    const beside = { x: body.x + Math.sign(lean.z) * 0.45, z: body.z + Math.sign(lean.x) * 0.45 };
    expect(pointedTile(state, beside, lean)).toEqual(tileUnder(state.map, beside));
    const over = { x: feet.x + lean.x * 2.4, z: feet.z + lean.z * 2.4 };
    expect(pointedTile(state, over, lean)).toEqual(tileUnder(state.map, over));
    expect(pointedTile(state, null, lean)).toBeNull();
  });
});

describe('CSIM2: Orders by pointer', () => {
  it('Select and Go to: a click on a figure selects it, and on any other Tile sends the selected Combatant there', () => {
    const state = fight();
    expect(primaryClick(state, null, at(2, 2), OPENING_STEP_TYPE)).toEqual({
      kind: 'select',
      combatant: 'agents-1',
    });
    expect(primaryClick(state, 'agents-1', at(8, 3), OPENING_STEP_TYPE)).toEqual({
      kind: 'select',
      combatant: 'enemies-2',
    });
    // The Go to names the Step type in force, which is the Standard step when the screen opens.
    expect(OPENING_STEP_TYPE).toBe('standard');
    for (const stepType of STEP_TYPES) {
      expect(primaryClick(state, 'agents-1', at(5, 5), stepType)).toEqual({
        kind: 'input',
        input: { kind: 'order', combatant: 'agents-1', order: { kind: 'goTo', tile: at(5, 5), stepType } },
      });
    }
    // With no Combatant selected, or off the Combat map, a click does nothing.
    expect(primaryClick(state, null, at(5, 5), OPENING_STEP_TYPE)).toBeNull();
    expect(primaryClick(state, 'agents-1', null, OPENING_STEP_TYPE)).toBeNull();
    // A Combatant that is not Able to fight holds its Tile no longer.
    const fallen = withValues(state, 'enemies-2', { condition: 'dead' });
    expect(primaryClick(fallen, 'agents-1', at(8, 3), OPENING_STEP_TYPE)).toMatchObject({ kind: 'input' });
  });

  it('Shoot and Face: a click of the secondary mouse button shoots at an opponent, and faces any other Tile', () => {
    const state = fight();
    const actor = combatant(state, 'agents-1');
    // A Shoot by pointer names the Shot type in force, which is the Snap shot when the screen opens.
    expect(OPENING_SHOT_TYPE).toBe('snapShot');
    expect(secondaryClick(state, actor, at(8, 3), OPENING_SHOT_TYPE)).toEqual({
      kind: 'order',
      combatant: 'agents-1',
      order: { kind: 'shoot', target: 'enemies-2', shotType: 'snapShot' },
    });
    expect(secondaryClick(state, actor, at(8, 3), 'aimedShot')).toMatchObject({
      order: { kind: 'shoot', target: 'enemies-2', shotType: 'aimedShot' },
    });
    // Agent 2 is of its side, so its Tile is faced: it stands 2 Tiles west and 3 south, which is nearest south-west.
    expect(secondaryClick(state, actor, at(0, 5), OPENING_SHOT_TYPE)).toEqual({
      kind: 'order',
      combatant: 'agents-1',
      order: { kind: 'face', facing: 'southWest', kneeling: false, lean: null },
    });
    expect(secondaryClick(state, actor, at(2, 0), OPENING_SHOT_TYPE)).toMatchObject({
      order: { kind: 'face', facing: 'north' },
    });
    // The Face leaves the body of the Combatant as it is.
    const leaning = withValues(state, 'agents-1', { kneeling: true, lean: 'east' });
    expect(
      secondaryClick(leaning, combatant(leaning, 'agents-1'), at(2, 0), OPENING_SHOT_TYPE),
    ).toMatchObject({
      order: { kind: 'face', facing: 'north', kneeling: true, lean: 'east' },
    });
    // An opponent that is not Able to fight is no target: its Tile is faced.
    const fallen = withValues(state, 'enemies-2', { condition: 'incapacitated' });
    expect(secondaryClick(fallen, actor, at(8, 2), OPENING_SHOT_TYPE)).toMatchObject({
      order: { kind: 'face', facing: 'east' },
    });
    expect(secondaryClick(fallen, actor, at(8, 3), OPENING_SHOT_TYPE)).toMatchObject({
      order: { kind: 'face' },
    });
    // Its own Tile, no Tile, and no selected Combatant give nothing.
    expect(secondaryClick(state, actor, at(2, 2), OPENING_SHOT_TYPE)).toBeNull();
    expect(secondaryClick(state, actor, null, OPENING_SHOT_TYPE)).toBeNull();
    expect(secondaryClick(state, null, at(8, 3), OPENING_SHOT_TYPE)).toBeNull();
  });

  it('acts by the stage of the Tactical combat: Placement turns a Combatant, and the end gives no Tactical order', () => {
    const placing = scene(field(), [{ tile: at(1, 1) }], [{ tile: at(10, 1) }]);
    const actor = combatant(placing, 'agents-1');
    // Placement, Click: a click on a Tile places the selected Combatant there, and a click on a Combatant selects it.
    expect(primaryClick(placing, 'agents-1', at(5, 5), OPENING_STEP_TYPE)).toEqual({
      kind: 'input',
      input: { kind: 'place', combatant: 'agents-1', tile: at(5, 5), facing: actor.facing },
    });
    expect(primaryClick(placing, null, at(5, 5), OPENING_STEP_TYPE)).toBeNull();
    expect(primaryClick(placing, 'agents-1', at(10, 1), OPENING_STEP_TYPE)).toEqual({
      kind: 'select',
      combatant: 'enemies-1',
    });
    expect(secondaryClick(placing, actor, at(1, 3), OPENING_SHOT_TYPE)).toEqual({
      kind: 'place',
      combatant: 'agents-1',
      tile: at(1, 1),
      facing: 'south',
    });
    const ended: TacticalCombatState = { ...fight(), stage: 'ended', outcome: 'Won' };
    expect(primaryClick(ended, 'agents-1', at(5, 5), OPENING_STEP_TYPE)).toBeNull();
    expect(secondaryClick(ended, combatant(ended, 'agents-1'), at(8, 3), OPENING_SHOT_TYPE)).toBeNull();
  });
});

describe('CSIM2: Sight', () => {
  const state = fight();
  const selected = combatant(state, 'agents-1');
  const other = combatant(state, 'enemies-2');

  it('asks for the Watched Tiles the select names, in the colour of the side whose they are', () => {
    expect(watchedOf('off', selected, other)).toBeNull();
    expect(watchedOf('selected', selected, null)).toEqual({ who: { combatant: 'agents-1' }, side: 'agents' });
    // While the pointer is over the Tile of another Combatant, its Watched Tiles are tinted in place of them.
    expect(watchedOf('selected', selected, other)).toEqual({
      who: { combatant: 'enemies-2' },
      side: 'enemies',
    });
    expect(watchedOf('selected', null, other)).toEqual({ who: { combatant: 'enemies-2' }, side: 'enemies' });
    expect(watchedOf('selected', null, null)).toBeNull();
    expect(watchedOf('agents', null, other)).toEqual({ who: { side: 'agents' }, side: 'agents' });
    expect(watchedOf('enemies', selected, null)).toEqual({ who: { side: 'enemies' }, side: 'enemies' });
  });

  it('steps through the options of the select with the V key, and from the last to the first', () => {
    const seen: WatchedChoice[] = [];
    let choice: WatchedChoice = 'selected';
    for (let press = 0; press < 4; press += 1) {
      choice = nextWatchedChoice(choice);
      seen.push(choice);
    }
    expect(seen).toEqual(['agents', 'enemies', 'off', 'selected']);
  });
});

describe('CSIM2: End and replay', () => {
  it('shows at each time the state that getTacticalStateAt returns, taken on from a state the replay kept', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const content = ok(tools.getContent());
    const map = ok(tools.getCombatMaps())[0]!;
    const placing = ok(
      tools.startTacticalCombat(
        tacticalSetupOf(
          content,
          map,
          openingTeams(content, layoutOf(map, pieceCatalogOfTools(tools))),
          OPENING_SEED,
        ),
      ),
    );
    let state = ok(tools.applyTacticalInput(placing, { kind: 'begin' }));
    let keyframes: readonly TacticalCombatState[] = [state];
    const run = (ticks: number): void => {
      state = ok(tools.advanceTacticalCombat(state, ticks));
      keyframes = withKeyframe(keyframes, state);
    };
    // Tactical inputs made on the way, two of them at the very time of a state the replay kept.
    const someone = state.combatants[0]!.id;
    run(120);
    const firstInput = state.time;
    state = ok(
      tools.applyTacticalInput(state, { kind: 'setStance', combatant: someone, stance: 'holdPosition' }),
    );
    run(KEYFRAME_SPACING / TICK);
    const secondInput = state.time;
    expect(keyframes.at(-1)?.time).toBe(secondInput);
    state = ok(tools.applyTacticalInput(state, { kind: 'setTacticalAi', side: 'enemies', on: false }));
    state = ok(tools.applyTacticalInput(state, { kind: 'setStance', side: 'agents', stance: 'fallBack' }));
    run(70);
    expect(state.inputs).toHaveLength(3);
    const times = [
      0,
      firstInput - TICK,
      firstInput,
      firstInput + TICK,
      secondInput,
      secondInput + TICK,
      state.time,
    ];
    for (const time of times) {
      const expected = ok(tools.getTacticalStateAt(state, time));
      expect(replayedState(tools, state, keyframes, time)).toEqual(expected);
      // A time between two Ticks is shown as the Tick before it.
      expect(replayedState(tools, state, keyframes, time + TICK / 2)).toEqual(expected);
    }
    // A time past the end is shown as the end.
    expect(replayedState(tools, state, keyframes, state.time + 500)).toEqual(state);
    // With no state kept, the operation itself answers.
    expect(replayedState(tools, state, [null], firstInput)).toEqual(
      ok(tools.getTacticalStateAt(state, firstInput)),
    );
  }, 120_000);
});
