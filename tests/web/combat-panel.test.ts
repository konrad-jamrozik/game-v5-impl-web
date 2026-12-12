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
  createTacticalTools,
  layoutOf,
  startingAreaTiles,
  type TacticalCombatState,
  type TilePosition,
} from '../../src/engine/index.ts';
import {
  KEYFRAME_SPACING,
  NO_SELECTION,
  explosiveClick,
  useExplosiveInput,
  boxSelected,
  dropsWaitingUseExplosive,
  explosiveButtons,
  explosiveMarked,
  gatherInputs,
  waitingUseExplosiveNow,
  selectionCombatants,
  selectionOf,
  shiftSelected,
  OPENING_SEED,
  OPENING_SHOT_TYPE,
  OPENING_STEP_TYPE,
  TIME_UNITS_A_SECOND,
  combatantOn,
  pointedTile,
  tileUnder,
  nextSightChoice,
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
  sightAskedOf,
  withKeyframe,
  type SightChoice,
} from '../../src/web/combat-v2/combat-model.ts';
import { pieceCatalogOfTools } from '../../src/web/combat-v2/map-model.ts';
import { TacticalRecording } from '../../src/web/combat-v2/tactical-runner.ts';
import { numbersOf } from '../../src/web/combat-simulator.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import {
  after,
  at,
  begunByHand,
  combatant,
  field,
  goTo,
  layout,
  open,
  ordered,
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
    // While Strike is marked, the click gives a Strike in place of the Shoot.
    expect(secondaryClick(state, actor, at(8, 3), 'strike')).toMatchObject({
      order: { kind: 'strike', target: 'enemies-2' },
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

  it('Select: with the Shift key held, a click adds a Combatant of the side of the Selection to it, or takes it out', () => {
    const state = fight();
    const one = selectionOf('agents-1');
    const two = shiftSelected(state, one, 'agents-2');
    // The Combatant added becomes the selected Combatant.
    expect(two).toEqual({ combatants: ['agents-1', 'agents-2'], selected: 'agents-2' });
    expect(shiftSelected(state, two, 'enemies-1')).toBe(two);
    // Taking out the selected Combatant selects the one of those left that joined last.
    expect(shiftSelected(state, two, 'agents-2')).toEqual({ combatants: ['agents-1'], selected: 'agents-1' });
    expect(shiftSelected(state, two, 'agents-1')).toEqual({ combatants: ['agents-2'], selected: 'agents-2' });
    expect(shiftSelected(state, NO_SELECTION, 'enemies-1')).toEqual(selectionOf('enemies-1'));
    // An order by pointer is given to the selected Combatant and the others that are Able to fight.
    const three = shiftSelected(state, two, 'agents-3');
    const fallen = withValues(state, 'agents-2', { condition: 'dead' });
    expect(selectionCombatants(fallen, three).map((item) => item.id)).toEqual(['agents-3', 'agents-1']);
  });

  it("Selection box: the Combatants whose figures stand in it, of the Agents' side first, the one nearest to the press selected", () => {
    const state = fight();
    const west = (point: { readonly x: number }) => point.x < 3;
    const east = (point: { readonly x: number }) => point.x > 3;
    expect(boxSelected(state, NO_SELECTION, west, { x: 0.5, z: 8 }, false)).toEqual({
      combatants: ['agents-3', 'agents-1', 'agents-2'],
      selected: 'agents-3',
    });
    expect(boxSelected(state, NO_SELECTION, east, { x: 11, z: 7 }, false)).toEqual({
      combatants: ['enemies-1', 'enemies-2'],
      selected: 'enemies-1',
    });
    expect(boxSelected(state, NO_SELECTION, () => true, null, false).combatants).toEqual([
      'agents-1',
      'agents-2',
      'agents-3',
    ]);
    // With the Shift key held, those of the side of the Selection join it, and the selected Combatant stays.
    const one = selectionOf('agents-1');
    expect(boxSelected(state, one, () => true, { x: 0.5, z: 8 }, true)).toEqual({
      combatants: ['agents-1', 'agents-2', 'agents-3'],
      selected: 'agents-1',
    });
    // A box that holds no such Combatant leaves the Selection as it was.
    expect(boxSelected(state, one, () => false, { x: 0.5, z: 8 }, false)).toBe(one);
    expect(boxSelected(state, one, east, { x: 11, z: 7 }, true)).toBe(one);
  });

  it('Go to: a Selection gathers around the Tile clicked, the nearest pair of a Combatant and a Tile with a Path first', () => {
    const state = fight();
    const sent = (id: string, tile: TilePosition) => ({ kind: 'order', combatant: id, order: goTo(tile) });
    const agents = ['agents-1', 'agents-2', 'agents-3'].map((id) => combatant(state, id));
    const everywhere = () => true;
    // Agent 1 on (2, 2) is nearest to (5, 4) and to (4, 5) alike, and takes the Tile nearer to the Tile clicked.
    expect(gatherInputs(state, agents, at(5, 5), OPENING_STEP_TYPE, everywhere)).toEqual([
      sent('agents-1', at(5, 4)),
      sent('agents-2', at(4, 5)),
      sent('agents-3', at(5, 5)),
    ]);
    // A pair with no Path between them is passed over.
    const notAgent2To45 = (id: string, tile: TilePosition) =>
      !(id === 'agents-2' && tile.x === 4 && tile.y === 5);
    expect(gatherInputs(state, agents, at(5, 5), OPENING_STEP_TYPE, notAgent2To45)).toEqual([
      sent('agents-1', at(5, 4)),
      sent('agents-3', at(4, 5)),
      sent('agents-2', at(5, 5)),
    ]);
    // Skipped: the Tile clicked, to which no Combatant of the Selection has a Path, and (0, 7), on which Agent 3
    // stands, which is not of the Selection. The Tile of Agent 2 is taken by Agent 2 itself.
    const pair = agents.slice(0, 2);
    const not06 = (_id: string, tile: TilePosition) => !(tile.x === 0 && tile.y === 6);
    expect(gatherInputs(state, pair, at(0, 6), OPENING_STEP_TYPE, not06)).toEqual([
      sent('agents-2', at(0, 5)),
      sent('agents-1', at(1, 6)),
    ]);
    // Where no Combatant is given a Tile, the first is given the Go to the Tile clicked, for the rules to say why.
    expect(gatherInputs(state, pair, at(0, 6), OPENING_STEP_TYPE, () => false)).toEqual([
      sent('agents-1', at(0, 6)),
    ]);
  });
});

describe('CSIM2: Orders by pointer, Set', () => {
  it('a click with an Explosive that is set gives the Go to another Tile, and the Use explosive once the Combatant stands there', () => {
    const state = withValues(fight(), 'agents-1', { explosives: { test_frag: 1, test_charge: 1 } });
    const agent = combatant(state, 'agents-1');
    // The button of each Explosive it carries marks it, also of one that is set.
    expect(
      explosiveButtons(state, agent, 'test_charge').map((button) => [button.explosive, button.marked]),
    ).toEqual([
      ['test_frag', false],
      ['test_charge', true],
    ]);
    expect(explosiveMarked(state, agent, 'test_charge')).toBe('test_charge');
    // On the Tile the Combatant stands on, and for an Explosive that is not set, a click gives the Use explosive at once.
    expect(explosiveClick(state, agent, 'test_charge', at(2, 2), 'standard')).toEqual({
      input: useExplosiveInput('agents-1', 'test_charge', at(2, 2)),
      waiting: null,
    });
    expect(explosiveClick(state, agent, 'test_frag', at(5, 2), 'standard').waiting).toBeNull();
    const waiting = { combatant: 'agents-1', explosive: 'test_charge', tile: at(4, 2) };
    expect(explosiveClick(state, agent, 'test_charge', at(4, 2), 'cautious')).toEqual({
      input: { kind: 'order', combatant: 'agents-1', order: goTo(at(4, 2), 'cautious') },
      waiting,
    });
    // It waits while the Go to there is under way, and is given once the Step onto the Tile is under way, which is
    // never broken off, and once the Combatant stands there with no order by hand.
    const stepTo = (at: TacticalCombatState) => {
      const action = combatant(at, 'agents-1').action;
      return action?.kind === 'step' ? action.to : null;
    };
    let going = ordered(state, 'agents-1', goTo(at(4, 2), 'cautious'));
    expect(waitingUseExplosiveNow(going, waiting)).toEqual({ input: null, waiting });
    const useExplosive = { input: useExplosiveInput('agents-1', 'test_charge', at(4, 2)), waiting: null };
    const seen: string[] = [];
    let step = combatant(going, 'agents-1').action;
    for (let tick = 0; tick < 1000 && combatant(going, 'agents-1').order !== null; tick += 1) {
      const to = stepTo(going);
      step = to === null ? step : combatant(going, 'agents-1').action;
      const now = waitingUseExplosiveNow(going, waiting);
      const line = `${to === null ? 'no Step' : `Step to (${to.x}, ${to.y})`}: ${now.input === null ? 'waits' : 'Use explosive'}`;
      if (seen.at(-1) !== line) {
        seen.push(line);
      }
      going = after(going, TICK);
    }
    expect(seen).toEqual([
      'no Step: waits',
      'Step to (3, 2): waits',
      'no Step: waits',
      'Step to (4, 2): Use explosive',
    ]);
    expect(combatant(going, 'agents-1').tile).toEqual(at(4, 2));
    expect(waitingUseExplosiveNow(going, waiting)).toEqual(useExplosive);
    const elsewhere = combatant(ordered(going, 'agents-1', goTo(at(6, 6))), 'agents-1').order;
    const byAi = elsewhere === null ? null : { ...elsewhere, by: 'ai' as const };
    expect(waitingUseExplosiveNow(withValues(going, 'agents-1', { order: byAi }), waiting)).toEqual(
      useExplosive,
    );
    // Another Tactical order by hand, a Go to that ended on another Tile, a Step off the Tile, and carrying none of
    // it drop the Use explosive.
    const dropped = { input: null, waiting: null };
    expect(waitingUseExplosiveNow(ordered(state, 'agents-1', goTo(at(5, 5))), waiting)).toEqual(dropped);
    expect(waitingUseExplosiveNow(state, waiting)).toEqual(dropped);
    const off = step?.kind === 'step' ? { ...step, to: at(5, 2) } : null;
    expect(off).not.toBeNull();
    expect(
      waitingUseExplosiveNow(withValues(going, 'agents-1', { order: byAi, action: off }), waiting),
    ).toEqual(dropped);
    expect(
      waitingUseExplosiveNow(withValues(going, 'agents-1', { explosives: { test_frag: 1 } }), waiting),
    ).toEqual(dropped);
    // So does another Order input for the Combatant, and nothing else.
    expect(dropsWaitingUseExplosive(waiting, { kind: 'order', combatant: 'agents-1', order: null })).toBe(
      true,
    );
    expect(dropsWaitingUseExplosive(waiting, { kind: 'order', combatant: 'agents-2', order: null })).toBe(
      false,
    );
    expect(
      dropsWaitingUseExplosive(waiting, { kind: 'setStance', combatant: 'agents-1', stance: null }),
    ).toBe(false);
  });
});

describe('CSIM2: Sight', () => {
  const state = fight();
  const selected = combatant(state, 'agents-1');
  const other = combatant(state, 'enemies-2');

  it('asks for the Line of sight of the Combatant or the side the select names', () => {
    expect(sightAskedOf('off', selected, other)).toBeNull();
    expect(sightAskedOf('selected', selected, null)).toEqual({
      who: { combatant: 'agents-1' },
      side: 'agents',
    });
    // While the pointer is over the Tile of another Combatant, its Line of sight is shaded in place of that one.
    expect(sightAskedOf('selected', selected, other)).toEqual({
      who: { combatant: 'enemies-2' },
      side: 'enemies',
    });
    expect(sightAskedOf('selected', null, other)).toEqual({
      who: { combatant: 'enemies-2' },
      side: 'enemies',
    });
    expect(sightAskedOf('selected', null, null)).toBeNull();
    expect(sightAskedOf('agents', null, other)).toEqual({ who: { side: 'agents' }, side: 'agents' });
    expect(sightAskedOf('enemies', selected, null)).toEqual({ who: { side: 'enemies' }, side: 'enemies' });
  });

  it('steps through the options of the select with the V key, and from the last to the first', () => {
    const seen: SightChoice[] = [];
    let choice: SightChoice = 'selected';
    for (let press = 0; press < 4; press += 1) {
      choice = nextSightChoice(choice);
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

  it('answers each time from the state of that Tick that the Worker kept, which getTacticalStateAt returns', async () => {
    const { engine } = await startEngine();
    const session = engine.session.combatSimulator;
    const content = ok(session.getContent());
    const map = ok(session.getCombatMaps())[0]!;
    const tools = createTacticalTools();
    const recording = new TacticalRecording();
    const recorded = recording.tools(tools, 1);
    const played = (result: ReturnType<typeof recorded.advanceTacticalCombat>): TacticalCombatState => {
      if (!result.ok) {
        throw new Error('The Tactical combat could not be played on.');
      }
      return result.value;
    };
    const placing = ok(
      tools.startTacticalCombat(
        tacticalSetupOf(
          content,
          map,
          openingTeams(content, layoutOf(map, pieceCatalogOfTools(session))),
          OPENING_SEED,
        ),
      ),
    );
    let state = played(recorded.applyTacticalInput(placing, { kind: 'begin' }));
    state = played(recorded.advanceTacticalCombat(state, 40));
    const input = state.time;
    const stance = { kind: 'setStance', combatant: state.combatants[0]!.id, stance: 'holdPosition' } as const;
    state = played(recorded.applyTacticalInput(state, stance));
    state = played(recorded.advanceTacticalCombat(state, 30));
    for (const time of [0, TICK, input - TICK, input, input + TICK, input + 17 * TICK, state.time]) {
      const kept = recording.latest(1, state.inputs, -1, time);
      expect(kept?.time).toBe(time);
      expect(kept).toEqual(ok(tools.getTacticalStateAt(state, time)));
    }
    // A Tactical combat whose Tactical inputs part from those of the course at a time gets no state kept from then on.
    const parted = [{ time: input, input: { ...stance, stance: 'fallBack' as const } }];
    expect(recording.latest(1, parted, -1, state.time)?.time).toBe(input - TICK);
    // Nor does another course.
    expect(recording.latest(2, state.inputs, -1, state.time)).toBeNull();
  }, 120_000);
});
