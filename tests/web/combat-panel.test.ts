/**
 * Tests of CSIM2: what the Combat panel and the Map view decide of a Tactical combat that runs in real time, on the
 * module that decides it without a browser: how its time passes, its Setup, the figure of a Combatant over each
 * Tactical action, which shots are still seen and heard, what a click makes of a Tile, the lines of the Tactical log
 * and of the readouts, the tints of the Tile scores and of the Sight part, and the replay.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  BODY_HEIGHT,
  BODY_HEIGHTS,
  SIDE_NAMES,
  STANCE_NAMES,
  STEP_TYPES,
  TICK,
  TILE_VOXELS,
  TIME_UNIT,
  UPRIGHT,
  layoutOf,
  startingAreaTiles,
  weaponPoint,
  type ShotType,
  type SightLine,
  type StepType,
  type TacticalBody,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalLogEntry,
  type TacticalOutlook,
  type TacticalShotOption,
  type TileScore,
  type TileScores,
  type WatchedTile,
} from '../../src/engine/index.ts';
import {
  KEYFRAME_SPACING,
  OPENING_SEED,
  OPENING_SHOT_TYPE,
  OPENING_STEP_TYPE,
  STEP_TYPE_BUTTONS,
  TIME_UNITS_A_SECOND,
  WATCHED_STEPS,
  armorLine,
  bodyButtons,
  bodyLines,
  boundingLine,
  firingPose,
  kneelingDrop,
  leanReach,
  shotTypeButtons,
  shotTypeInForce,
  steadinessLine,
  taskTag,
  combatantNames,
  combatantOn,
  pointedTile,
  tileUnder,
  conditionLine,
  doingLine,
  figurePoses,
  figureTile,
  watchedShade,
  candidateFrames,
  isCandidateTile,
  floorTints,
  goToLine,
  groundCovered,
  healthLine,
  heardShotsFrom,
  isPathfinder,
  keptTints,
  logLine,
  logLines,
  markedLine,
  nextWatchedChoice,
  offeredEnemyArchetypes,
  offeredWeapons,
  openingTeams,
  orderLine,
  outcomeLine,
  PLAY_ON_TIME,
  SPEEDS,
  NO_READINGS,
  combatViewAt,
  HELP_PARTS,
  HELP_SYMBOLS,
  nextPanelChoice,
  outlookHeading,
  outlookLines,
  panelButtonLabel,
  riskOf,
  scoreBars,
  shownTileScore,
  sideHeading,
  speedOfKey,
  placeOf,
  sideStanceButtonMarked,
  primaryClick,
  replayMoved,
  replayStepLabel,
  REPLAY_STEPS,
  replayTimeLine,
  replayedState,
  secondaryClick,
  seedAfter,
  shotEffectsAt,
  sideShotsLine,
  sightMapLines,
  sightingLine,
  stanceLine,
  strideOf,
  tacticalSetupOf,
  ticksOver,
  tileScoreLine,
  tileScoreOn,
  tileScoreTints,
  timeLine,
  watchedOf,
  watchedTints,
  withKeyframe,
  type GroundCovered,
  type WatchedChoice,
} from '../../src/web/combat-v2/combat-model.ts';
import {
  COMBATANT_HEIGHT,
  TOPPLE_TIME,
  facingTurn,
  scenePointOfVoxels,
  shadeTexels,
  standingPoint,
  type TileTint,
} from '../../src/web/combat-v2/combat-view.ts';
import { BUILD_ARMOR } from '../../src/web/combat-v2/figure-parts.ts';
import { heightOfVoxels, pieceCatalogOfTools } from '../../src/web/combat-v2/map-model.ts';
import { muzzlePoint } from '../../src/web/combat-v2/figure-rig.ts';
import { SHOT_EFFECT_TIME } from '../../src/web/combat-v2/shot-effects.ts';
import { exposureOpacity } from '../../src/web/combat-v2/symbols.ts';
import { enemyRowsOfSite, numbersOf } from '../../src/web/combat-simulator.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import {
  PARAMETERS,
  PIECES,
  TEST_CARBINE,
  after,
  applied,
  at,
  begunByHand,
  bodiesOf,
  combatant,
  face,
  field,
  goTo,
  layout,
  open,
  ordered,
  scene,
  shootAt,
  walled,
  withPiece,
  withValues,
} from '../helpers/tactical-combat.ts';

type ActionKind = NonNullable<TacticalCombatant['action']>['kind'];
type FireEntry = Extract<TacticalLogEntry, { kind: 'fire' }>;
type ShotEntry = FireEntry['shots'][number];

/** No Weapon of the Fixture values is one of a Game build, so each shot is drawn as that of an unknown Weapon. */
const noShot = (): null => null;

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

/** The state at the first Tick from a state on at which a Combatant makes a Tactical action of a kind. */
function doing(state: TacticalCombatState, id: string, kind: ActionKind): TacticalCombatState {
  let now = state;
  for (let tick = 0; tick < 600; tick += 1) {
    if (combatant(now, id).action?.kind === kind) {
      return now;
    }
    now = after(now, TICK);
  }
  throw new Error(`${id} never makes a ${kind}.`);
}

/** The Tactical action a Combatant makes, which a test has it make. */
function actionOf(state: TacticalCombatState, id: string): NonNullable<TacticalCombatant['action']> {
  const { action } = combatant(state, id);
  if (action === null) {
    throw new Error(`${id} makes no Tactical action.`);
  }
  return action;
}

const poseOf = (
  state: TacticalCombatState,
  time: number,
  id: string,
  selected: string | null = null,
  bodies: readonly TacticalBody[] = [],
) => {
  const pose = figurePoses(state, time, selected, noShot, null, bodies).find((item) => item.id === id);
  if (pose === undefined) {
    throw new Error(`${id} has no figure.`);
  }
  return pose;
};

/**
 * A shot that hit Soldier 2 on (8, 3), 18 Voxels above the ground, with what the worked example of CSIM2, Log lines,
 * has it take, unless `values` say otherwise.
 */
const shotMade = (values: Partial<ShotEntry> = {}): ShotEntry => ({
  at: { x: 127.5, y: 52.5, z: 18 },
  hit: 'target',
  combatant: 'enemies-2',
  piece: null,
  damage: 13,
  armorRemoved: 4,
  healthRemovedHundredths: 900,
  left: 'ableToFight',
  fell: false,
  ...values,
});

/** A shot that hit no Combatant: one that nothing stopped, unless `values` say otherwise. */
const strayShot = (values: Partial<ShotEntry> = {}): ShotEntry =>
  shotMade({
    at: { x: 180, y: 60, z: 18 },
    hit: 'nothing',
    combatant: null,
    damage: null,
    armorRemoved: 0,
    healthRemovedHundredths: 0,
    left: null,
    ...values,
  });

/** A Fire of the Tactical log with the values of the worked example of CSIM2, Log lines, unless `values` say otherwise. */
const fire = (time: number, values: Partial<FireEntry> = {}): FireEntry => ({
  time,
  kind: 'fire',
  shooter: 'agents-1',
  target: 'enemies-2',
  shotType: 'snapShot',
  fire: 0,
  from: at(2, 2),
  to: at(8, 3),
  muzzle: { x: 37.5, y: 37.5, z: 21.5 },
  spread: 7.8,
  hitChance: 266,
  shots: [shotMade()],
  ...values,
});

/** A shot a Combatant would have at another from a Tile, with the Hit chance of each of its Fires. */
const shotOption = (target: string, shotType: ShotType, ...chances: number[]): TacticalShotOption => ({
  target,
  shotType,
  aimTime: 30,
  fires: chances.map((hitChance) => ({ spread: 7.8, hitChance })),
  distance: 6,
  unseenAttacker: false,
  leastDamage: 10,
  greatestDamage: 15,
});

/** A state with a Tactical log and a time a test names. */
const logged = (
  state: TacticalCombatState,
  log: readonly TacticalLogEntry[],
  time: number,
): TacticalCombatState => ({
  ...state,
  log,
  time,
});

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

  it('Panel: the button reads an arrow for what a press does, and steps the Combat panel through wide, narrow, and hidden', () => {
    expect(panelButtonLabel('wide')).toBe('Panel ›');
    expect(panelButtonLabel('narrow')).toBe('Panel »');
    expect(panelButtonLabel('hidden')).toBe('Panel «');
    expect(nextPanelChoice('wide')).toBe('narrow');
    expect(nextPanelChoice('narrow')).toBe('hidden');
    expect(nextPanelChoice('hidden')).toBe('wide');
  });

  it('Run controls: the keys 1 to 6 select the Speeds in their order, and no other key selects one', () => {
    expect(['1', '2', '3', '4', '5', '6'].map(speedOfKey)).toEqual([0.1, 0.25, 0.5, 1, 2, 4]);
    expect(speedOfKey('7')).toBeNull();
    expect(speedOfKey('0')).toBeNull();
    expect(speedOfKey('p')).toBeNull();
  });

  it('Help: the note tells how a Combatant is placed and told what to do, and lists the keys', () => {
    expect(HELP_PARTS.map((part) => part.heading)).toEqual([
      'Placement',
      'Fight',
      'Explosives',
      'Blasts',
      'Run',
      'View',
    ]);
    expect(HELP_PARTS[1]?.text).toContain(
      'With Orders by pointer on: select a Combatant to give it a Tactical order.',
    );
    // A Go to by pointer names the Step type in force, and the note tells where that is set.
    expect(HELP_PARTS[1]?.text).toContain(
      'Click a Tile to go to it, by the Step type whose button is marked in the Selected Combatant part.',
    );
    expect(HELP_PARTS[4]?.text).toContain('Backquote: Pause');
    // Its second column explains every symbol: each Task symbol, the Exposure symbol, and what has no symbol.
    expect(HELP_SYMBOLS.map((item) => item.heading)).toEqual([
      'Advancing',
      'Bounding',
      'Overwatching',
      'Holding',
      'Falling back',
      'Colour of a Task symbol',
      'Exposure',
      'Health bar',
      'Go to marks',
      'Line above the Map view',
    ]);
    expect(HELP_SYMBOLS.map((item) => item.symbol)).toEqual([
      'arrow',
      'chevrons',
      'eye',
      'shield',
      'arrowBack',
      'arrow',
      'triangle',
      'bar',
      null,
      null,
    ]);
    // Each text names the Combatant, and the Exposure symbol is shown at 5 severities evenly spaced.
    expect(HELP_SYMBOLS[2]?.text).toContain('the Combatant keeps its Tile');
    const steps = HELP_SYMBOLS.find((item) => item.heading === 'Exposure')?.steps ?? [];
    expect(steps.map((step) => step.label)).toEqual(['0%', '25%', '50%', '75%', '100%']);
    expect(steps.map((step) => step.opacity)).toEqual([0, 25, 50, 75, 100].map(exposureOpacity));
    expect(new Set(steps.map((step) => step.colour)).size).toBe(5);
  });

  it('Outlook: the heading over the readout names the other side and the Tile', () => {
    expect(outlookHeading('agents', at(11, 29))).toBe("Enemies' side with a Line of fire at Tile (12, 30)");
    expect(outlookHeading('enemies', at(0, 4))).toBe("Agents' side with a Line of fire at Tile (1, 5)");
  });

  it('Combatants: the heading of a side folds its rows, and reads how many are Able to fight while folded', () => {
    const state = withValues(fight(), 'agents-2', { condition: 'dead' });
    expect(sideHeading(state, 'agents', false)).toBe("▾ Agents' side");
    expect(sideHeading(state, 'agents', true)).toBe("▸ Agents' side · 2 of 3 Able to fight");
  });

  it('Sides: the line of a side marks the Stance that all its Combatants Able to fight have, and AI while it is left to the Tactical AI', () => {
    const state = fight();
    const all = (stance: 'advance' | 'holdPosition' | 'fallBack', choice: boolean): TacticalCombatState => ({
      ...state,
      combatants: state.combatants.map((item) =>
        item.side === 'agents' ? { ...item, stance, stanceChoice: choice ? stance : null } : item,
      ),
    });
    // Left to the Tactical AI, which chose Advance: AI and Advance are marked.
    const byAi = all('advance', false);
    expect(sideStanceButtonMarked(byAi, 'agents', null)).toBe(true);
    expect(sideStanceButtonMarked(byAi, 'agents', 'advance')).toBe(true);
    expect(sideStanceButtonMarked(byAi, 'agents', 'holdPosition')).toBe(false);
    // Set by hand: the Stance is marked, and AI is not.
    const set = all('fallBack', true);
    expect(sideStanceButtonMarked(set, 'agents', null)).toBe(false);
    expect(sideStanceButtonMarked(set, 'agents', 'fallBack')).toBe(true);
    // Combatants of the side with different Stances mark no Stance.
    const mixed: TacticalCombatState = {
      ...byAi,
      combatants: byAi.combatants.map((item) =>
        item.id === 'agents-2' ? { ...item, stance: 'holdPosition', stanceChoice: 'holdPosition' } : item,
      ),
    };
    expect(sideStanceButtonMarked(mixed, 'agents', 'advance')).toBe(false);
    expect(sideStanceButtonMarked(mixed, 'agents', 'holdPosition')).toBe(false);
    expect(sideStanceButtonMarked(mixed, 'agents', null)).toBe(false);
  });

  it('loses no time between two frames: what is left over of a frame counts toward the next Tick', () => {
    // Frames of 16 milliseconds at the Speed 1× are 16 hundredths of a Time Unit each.
    let leftover = 0;
    let ticks = 0;
    for (let frame = 0; frame < 125; frame += 1) {
      const over = ticksOver(leftover, 16, 1);
      ticks += over.ticks;
      leftover = over.leftover;
      expect(leftover).toBeLessThan(TICK);
    }
    // 125 frames are 2 seconds, in which 20 Time Units pass.
    expect(ticks * TICK + leftover).toBeCloseTo(2 * TIME_UNITS_A_SECOND * TIME_UNIT, 6);
  });

  it('reads the health of a Combatant as it is, its armor while it has any, and what it is when it cannot fight', () => {
    const state = fight();
    const whole = { ...combatant(state, 'agents-1'), healthHundredths: 2400, maxHealth: 30, currentArmor: 5 };
    expect(healthLine(whole)).toBe('24 / 30');
    expect(armorLine(whole)).toBe('+5');
    expect(healthLine({ ...whole, healthHundredths: 850 })).toBe('8.5 / 30');
    expect(armorLine({ ...whole, currentArmor: 0 })).toBeNull();
    expect(conditionLine(whole)).toBeNull();
    expect(conditionLine({ ...whole, condition: 'dead' })).toBe('Dead');
    expect(conditionLine({ ...whole, condition: 'incapacitated' })).toBe('Incapacitated');
  });

  it('reads what a Combatant does, its Stance, and its Tactical order, with who gave each', () => {
    const state = fight();
    expect(timeLine(1234)).toBe('123 TU');
    expect(doingLine(state, combatant(state, 'agents-1'))).toBe('Waits');
    expect(orderLine(state, combatant(state, 'agents-1'))).toBe('No Tactical order');
    const sent = ordered(state, 'agents-1', goTo(at(11, 6)));
    expect(orderLine(sent, combatant(sent, 'agents-1'))).toBe('Go to (12, 7), Standard step by hand');
    // A Go to reads the Step type it names.
    for (const { stepType, label } of STEP_TYPE_BUTTONS) {
      const named = ordered(state, 'agents-1', goTo(at(11, 6), stepType));
      expect(orderLine(named, combatant(named, 'agents-1'))).toBe(`Go to (12, 7), ${label} by hand`);
    }
    expect(STEP_TYPE_BUTTONS.map((button) => button.label)).toEqual([
      'Cautious step',
      'Standard step',
      'Sprint step',
    ]);
    const aiming = doing(ordered(state, 'agents-1', shootAt('enemies-2')), 'agents-1', 'aim');
    expect(doingLine(aiming, combatant(aiming, 'agents-1'))).toBe('Aims at Soldier 2');
    // A Stance that no Set Stance input gave reads by its name alone.
    const left = combatant(state, 'agents-1');
    expect(stanceLine(left)).toBe(STANCE_NAMES[left.stance]);
    const set = applied(state, { kind: 'setStance', combatant: 'agents-1', stance: 'holdPosition' });
    expect(stanceLine(combatant(set, 'agents-1'))).toBe('Hold position set');
  });

  it('Selected Combatant: reads Kneeling, the Lean, the Spread while it is settled, and the Unsteadiness above 1', () => {
    const state = fight();
    const actor = combatant(state, 'agents-1');
    expect(bodyLines(actor)).toEqual([]);
    expect(bodyLines({ ...actor, kneeling: true })).toEqual(['Kneeling']);
    expect(bodyLines({ ...actor, lean: 'east' })).toEqual(['Lean east']);
    expect(bodyLines({ ...actor, kneeling: true, lean: 'north' })).toEqual(['Kneeling', 'Lean north']);
    // The worked example: a weapon settled on a target with a Spread of 7.8°, and an Unsteadiness of 1.25.
    const settled = { ...actor, settled: { target: 'enemies-2', spread: 7.8 } };
    expect(steadinessLine(settled, 1.25)).toBe('Spread 7.8° · Unsteadiness ×1.25');
    // The Unsteadiness reads only above 1, and the Spread only while the weapon is settled on a target.
    expect(steadinessLine(settled, 1)).toBe('Spread 7.8°');
    expect(steadinessLine(settled, null)).toBe('Spread 7.8°');
    expect(steadinessLine(actor, 1.5)).toBe('Unsteadiness ×1.50');
    expect(steadinessLine(actor, 1)).toBeNull();
    expect(steadinessLine(actor, null)).toBeNull();
    // The rules give both: a Combatant that makes a Standard step has the Unsteadiness of that Step type, one that
    // has made no Step has 1, and one that aims has a settled Spread.
    const stepping = doing(ordered(state, 'agents-1', goTo(at(5, 2))), 'agents-1', 'step');
    const unsteady = bodiesOf(stepping).find((body) => body.combatant === 'agents-1')!;
    expect(unsteady.unsteadiness).toBeCloseTo(PARAMETERS.standardStep.unsteadiness / 100, 9);
    expect(steadinessLine(combatant(stepping, 'agents-1'), unsteady.unsteadiness)).toBe('Unsteadiness ×1.50');
    expect(bodiesOf(state).every((body) => body.unsteadiness === 1)).toBe(true);
    const aiming = doing(ordered(state, 'agents-1', shootAt('enemies-2')), 'agents-1', 'aim');
    expect(steadinessLine(combatant(aiming, 'agents-1'), 1)).toMatch(/^Spread \d+\.\d°$/);
  });

  it('Selected Combatant: a button for each Shot type its Weapon handling offers, and the Snap shot where the marked one is not', () => {
    const state = begunByHand(
      scene(
        field(),
        [{ tile: at(2, 2) }, { tile: at(0, 5), setup: { weapon: TEST_CARBINE.weapon } }],
        [{ tile: at(8, 3) }],
      ),
    );
    const rifle = combatant(state, 'agents-1');
    const carbine = combatant(state, 'agents-2');
    expect(shotTypeButtons(rifle)).toEqual([
      { shotType: 'hipShot', label: 'Hip shot' },
      { shotType: 'snapShot', label: 'Snap shot' },
      { shotType: 'aimedShot', label: 'Aimed shot' },
      { shotType: 'burst', label: 'Burst' },
    ]);
    expect(shotTypeButtons(carbine).map((button) => button.shotType)).toEqual(TEST_CARBINE.shotTypes);
    // The Shot type in force is the one marked, and the Snap shot where the Weapon handling does not offer that one.
    expect(shotTypeInForce(rifle, 'aimedShot')).toBe('aimedShot');
    expect(shotTypeInForce(carbine, 'aimedShot')).toBe('snapShot');
    expect(shotTypeInForce(carbine, 'hipShot')).toBe('hipShot');
    expect(shotTypeInForce(null, 'burst')).toBe('burst');
    // A Shoot by pointer names it.
    expect(secondaryClick(state, carbine, at(8, 3), shotTypeInForce(carbine, 'aimedShot'))).toMatchObject({
      order: { kind: 'shoot', target: 'enemies-1', shotType: 'snapShot' },
    });
  });

  it('Selected Combatant: Kneel and the four Lean buttons each make the Face that changes that alone', () => {
    const state = fight();
    const actor = combatant(state, 'agents-1');
    const faceOf = (kneeling: boolean, lean: 'north' | 'east' | 'south' | 'west' | null) => ({
      kind: 'order',
      combatant: 'agents-1',
      order: { kind: 'face', facing: actor.facing, kneeling, lean },
    });
    const buttons = bodyButtons(actor, null);
    expect(buttons.map((button) => button.key)).toEqual(['kneel', 'north', 'east', 'south', 'west']);
    expect(buttons.map((button) => button.label)).toEqual([
      'Kneel',
      'Lean north',
      'Lean east',
      'Lean south',
      'Lean west',
    ]);
    expect(buttons.every((button) => !button.marked && button.disabledReason === null)).toBe(true);
    expect(buttons[0]!.input).toEqual(faceOf(true, null));
    expect(buttons[2]!.input).toEqual(faceOf(false, 'east'));
    // The rules take each: the Combatant kneels, and leans out.
    const kneels = doing(applied(state, buttons[0]!.input), 'agents-1', 'kneel');
    expect(doingLine(kneels, combatant(kneels, 'agents-1'))).toBe('Kneels');
    const leans = doing(applied(state, buttons[2]!.input), 'agents-1', 'leanOut');
    expect(doingLine(leans, combatant(leans, 'agents-1'))).toBe('Leans out to the east');
    // While it is Kneeling with a Lean, Kneel reads Stand up, and it and the button of its Lean are marked. Stand up
    // keeps the Lean, the button of its Lean takes the Lean away, and another Lean button changes the Lean.
    const bent = bodyButtons({ ...actor, kneeling: true, lean: 'east' }, null);
    expect(bent.map((button) => button.label)[0]).toBe('Stand up');
    expect(bent.map((button) => button.marked)).toEqual([true, false, true, false, false]);
    expect(bent[0]!.input).toEqual(faceOf(false, 'east'));
    expect(bent[2]!.input).toEqual(faceOf(true, null));
    expect(bent[1]!.input).toEqual(faceOf(true, 'north'));
    // A Face given before the one before it is carried out adds to that one: after Kneel, Lean east gives the Face
    // that is Kneeling with that Lean, and a Face by pointer keeps the Kneeling that was ordered.
    const told = applied(state, buttons[0]!.input);
    const waiting = combatant(told, 'agents-1');
    expect(waiting.kneeling).toBe(false);
    const next = bodyButtons(waiting, null);
    expect(next[0]!.label).toBe('Kneel');
    expect(next[0]!.input).toEqual(faceOf(true, null));
    expect(next[2]!.input).toEqual(faceOf(true, 'east'));
    const both = combatant(applied(told, next[2]!.input), 'agents-1');
    expect(bodyButtons(both, null)[1]!.input).toEqual(faceOf(true, 'north'));
    expect(secondaryClick(told, waiting, at(2, 6), OPENING_SHOT_TYPE)).toEqual({
      kind: 'order',
      combatant: 'agents-1',
      order: { kind: 'face', facing: 'south', kneeling: true, lean: null },
    });
    // A Face that the Tactical AI gave is not added to: the body is taken as the Combatant has it.
    const given = { ...waiting, order: { ...waiting.order!, by: 'ai' as const } };
    expect(bodyButtons(given, null)[2]!.input).toEqual(faceOf(false, 'east'));
    // A Lean button is disabled where the outlook says that the rules allow no Lean out that way, but not the one of
    // the Lean the Combatant has, which takes that Lean away.
    const side = (leanOut: boolean) => ({ top: 0, leanOut }) as const;
    const outlook: TacticalOutlook = {
      sides: { north: side(false), east: side(false), south: side(true), west: side(true) },
      sighted: [],
    };
    const limited = bodyButtons({ ...actor, lean: 'east' }, outlook);
    expect(limited.map((button) => button.disabledReason === null)).toEqual([true, false, true, true, true]);
    expect(limited[1]!.disabledReason).toBe('The rules allow no Lean out to the north from this Tile');
    // No button changes the body of a Combatant that is not Able to fight.
    const fallen = bodyButtons({ ...actor, condition: 'dead' }, null);
    expect(fallen.every((button) => button.disabledReason === 'Agent 1 is not Able to fight')).toBe(true);
  });

  it('tells the Task of a Combatant, whether it has not made its move of the Bound, and which Combatant is the Pathfinder', () => {
    const state = fight();
    // Neither side is in Bounding overwatch yet, so every Combatant is Advancing.
    const still: TacticalCombatState = {
      ...state,
      combatants: state.combatants.map((item) => ({ ...item, task: 'advancing', boundFrom: null })),
      tacticians: {
        agents: { pathfinder: null, bounding: null, boundSince: 0 },
        enemies: { pathfinder: null, bounding: null, boundSince: 0 },
      },
    };
    const tagOf = (of: TacticalCombatState, id: string) => taskTag(combatant(of, id));
    expect(tagOf(still, 'agents-1')?.text).toBe('Advancing');
    expect(isPathfinder(still, combatant(still, 'agents-1'))).toBe(false);
    // The Agents' side is in Bounding overwatch: its first Fire team, of Agent 1 and Agent 3, makes the Bound, and of the two only
    // Agent 1 still has not made its move of the Bound. Agent 2 is Overwatching, and is its Pathfinder.
    const going = withValues(
      withValues(
        withValues(
          {
            ...still,
            tacticians: {
              ...still.tacticians,
              agents: { pathfinder: 'agents-2', bounding: 0, boundSince: 0 },
            },
          },
          'agents-1',
          { task: 'bounding', boundFrom: at(2, 2) },
        ),
        'agents-2',
        { task: 'overwatching', boundFrom: null },
      ),
      'agents-3',
      { task: 'bounding', boundFrom: null },
    );
    expect(going.combatants.slice(0, 3).map((item) => item.fireTeam)).toEqual([0, 1, 0]);
    expect(tagOf(going, 'agents-1')).toEqual({ text: 'Bounding', moveToMake: true });
    expect(tagOf(going, 'agents-2')).toEqual({ text: 'Overwatching', moveToMake: false });
    expect(tagOf(going, 'agents-3')).toEqual({ text: 'Bounding', moveToMake: false });
    expect(tagOf(going, 'enemies-1')?.text).toBe('Advancing');
    // Every Task reads as the Glossary names it, and a Combatant that is not Able to fight has none.
    expect(tagOf(withValues(going, 'agents-3', { task: 'fallingBack' }), 'agents-3')).toEqual({
      text: 'Falling back',
      moveToMake: false,
    });
    expect(tagOf(withValues(going, 'agents-3', { task: 'holding' }), 'agents-3')?.text).toBe('Holding');
    const fallen = withValues(going, 'agents-2', { condition: 'dead' });
    expect(tagOf(fallen, 'agents-2')).toBeNull();
    expect(isPathfinder(going, combatant(going, 'agents-2'))).toBe(true);
    expect(isPathfinder(going, combatant(going, 'agents-1'))).toBe(false);
    expect(isPathfinder(fallen, combatant(fallen, 'agents-2'))).toBe(false);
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

  it('Seed: a Seed field that holds a whole number holds the next one once a Tactical combat is dropped', () => {
    expect(seedAfter(OPENING_SEED)).toBe('2');
    expect(seedAfter('99')).toBe('100');
    // A whole number greater than any a number holds exactly.
    expect(seedAfter('12345678901234567890')).toBe('12345678901234567891');
    // Any other seed stays.
    expect(seedAfter('alpha')).toBe('alpha');
    expect(seedAfter('1.5')).toBe('1.5');
    expect(seedAfter('')).toBe('');
  });

  it('names an Agent after its place in its side and an Enemy after its place among those of its EnemyArchetype', async () => {
    const { engine } = await startEngine();
    const content = ok(engine.session.combatSimulator.getContent());
    const [first, second] = content.enemyArchetypes;
    const row = enemyRowsOfSite(content, content.missionSiteArchetypes[0]!.id)[0]!;
    const teams = {
      ...openingTeams(content, null),
      enemies: [first!, second!, first!].map((archetype) => ({ ...row, archetype: archetype.id })),
    };
    const names = combatantNames(content, teams);
    expect(names.agents).toEqual(teams.agents.map((_, index) => `Agent ${index + 1}`));
    expect(names.enemies).toEqual([`${first!.name} 1`, `${second!.name} 1`, `${first!.name} 2`]);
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
  it('Step: the figure glides from the Tile it leaves to the Tile it goes to', () => {
    const stepping = doing(ordered(fight(), 'agents-1', goTo(at(5, 2))), 'agents-1', 'step');
    const step = actionOf(stepping, 'agents-1');
    if (step.kind !== 'step') {
      throw new Error('No Step.');
    }
    const walker = combatant(stepping, 'agents-1');
    const from = walker.tile;
    const length = step.ends - step.started;
    expect(placeOf(walker, step.started)).toEqual(from);
    expect(placeOf(walker, step.started + length / 2)).toEqual({
      x: (from.x + step.to.x) / 2,
      y: (from.y + step.to.y) / 2,
    });
    expect(placeOf(walker, step.ends)).toEqual(step.to);
    const pose = poseOf(stepping, step.started + length / 2, 'agents-1');
    expect({ x: pose.x, y: pose.y }).toEqual(placeOf(walker, step.started + length / 2));
    // The figure is on the Tile it leaves for the first half of the way, and on the Tile it goes to from then on.
    expect(figureTile(walker, step.started + length / 4)).toEqual(from);
    expect(figureTile(walker, step.started + (3 * length) / 4)).toEqual(step.to);
    const quarter = after(stepping, length / 4);
    expect(combatantOn(quarter, from)?.id).toBe('agents-1');
    const threeQuarters = after(stepping, (3 * length) / 4);
    expect(combatantOn(threeQuarters, step.to)?.id).toBe('agents-1');
    expect(combatantOn(threeQuarters, from)).toBeNull();
  });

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

  it('Step: a Step that opens a Door stands until the Door is open, and glides from then on', () => {
    // A line of Walls east of column 3 with one Door in it, in the row of the Combatant.
    const map = withPiece(walled(3), at(3, 1), 'east', 'door');
    const state = begunByHand(
      scene(map, [{ tile: at(3, 1), values: { facing: 'east' } }], [{ tile: at(10, 6) }]),
    );
    const stepping = doing(ordered(state, 'agents-1', goTo(at(5, 1))), 'agents-1', 'step');
    const step = actionOf(stepping, 'agents-1');
    if (step.kind !== 'step' || step.doorOpensAt === null) {
      throw new Error('No Step that opens a Door.');
    }
    const walker = combatant(stepping, 'agents-1');
    expect(step.doorOpensAt).toBeGreaterThan(step.started);
    expect(placeOf(walker, (step.started + step.doorOpensAt) / 2)).toEqual(walker.tile);
    expect(placeOf(walker, step.doorOpensAt)).toEqual(walker.tile);
    expect(placeOf(walker, (step.doorOpensAt + step.ends) / 2)).toEqual({
      x: (walker.tile.x + step.to.x) / 2,
      y: (walker.tile.y + step.to.y) / 2,
    });
  });

  /**
   * A Go to of Agent 1 by Steps of a Step type, shown one state after another until it stands on the Tile: the state at
   * the first Tick of each Step, with the ground covered that goes with it, and the last state with its own.
   */
  function walked(
    start: TacticalCombatState,
    tile: { x: number; y: number },
    stepType: StepType = 'standard',
  ) {
    const steps: { state: TacticalCombatState; covered: GroundCovered }[] = [];
    let now = ordered(start, 'agents-1', goTo(tile, stepType));
    let covered = groundCovered(null, now);
    for (let tick = 0; tick < 900 && combatant(now, 'agents-1').order !== null; tick += 1) {
      const { action } = combatant(now, 'agents-1');
      const last = steps.at(-1)?.state;
      if (
        action?.kind === 'step' &&
        (last === undefined || actionOf(last, 'agents-1').started !== action.started)
      ) {
        steps.push({ state: now, covered });
      }
      now = after(now, TICK);
      covered = groundCovered(covered, now);
    }
    return { steps, last: now, covered };
  }

  it('Step: the figure covers ground over each Step, from when it stood to when it stands again', () => {
    // Three Steps east in a row, each from when the one before took effect.
    const start = fight();
    expect(strideOf(combatant(start, 'agents-1'), start.time)).toBeNull();
    const { steps, last } = walked(start, at(5, 2));
    expect(steps).toHaveLength(3);
    expect(combatant(last, 'agents-1').tile).toEqual(at(5, 2));
    const strides = steps.map(({ state, covered }) => {
      const walker = combatant(state, 'agents-1');
      const step = actionOf(state, 'agents-1');
      return {
        start: strideOf(walker, step.started, covered),
        middle: strideOf(walker, (step.started + step.ends) / 2, covered),
        end: strideOf(walker, step.ends, covered),
      };
    });
    // The ground covered goes on from Step to Step, and only the last Step has the figure stand at its end.
    expect(strides.map((stride) => stride.start)).toEqual([
      { stepType: 'standard', covered: 0, ahead: null },
      { stepType: 'standard', covered: 1, ahead: null },
      { stepType: 'standard', covered: 2, ahead: 1 },
    ]);
    strides.forEach((stride, index) => {
      expect(stride.middle?.covered).toBeCloseTo(index + 0.5, 9);
      expect(stride.end?.covered).toBeCloseTo(index + 1, 9);
    });
    expect(strides.map((stride) => stride.middle?.ahead)).toEqual([null, null, expect.closeTo(0.5, 9)]);
    expect(strides[2]!.end?.ahead).toBe(0);
    // The figure has the stride of its Combatant, and none once it stands.
    const second = steps[1]!.state;
    const secondStarted = actionOf(second, 'agents-1').started;
    expect(poseOf(second, secondStarted, 'agents-1').stride).toEqual(strides[1]!.start);
    expect(poseOf(second, secondStarted, 'agents-2').stride).toBeNull();
    expect(poseOf(last, last.time, 'agents-1').stride).toBeNull();
    // Between two Steps of one Go to it has no Tactical action for a Tick, over which it still goes.
    const walker = combatant(second, 'agents-1');
    const between = {
      ...walker,
      action: null,
      left: { tile: at(walker.tile.x - 1, walker.tile.y), at: 400 },
    };
    expect(strideOf(between, 400)).toEqual({ stepType: 'standard', covered: 1, ahead: null });
    expect(strideOf(between, 400 + 2 * TICK)).toBeNull();
    expect(strideOf({ ...between, order: null }, 400)).toBeNull();
    // There the ground covered that is kept tells of the Steps before the last.
    const known: GroundCovered = new Map([
      [walker.id, { started: 360, ends: 400, to: walker.tile, length: 1, before: 3 }],
    ]);
    expect(strideOf(between, 400, known)).toEqual({ stepType: 'standard', covered: 4, ahead: null });

    // One Step to a Tile that touches at a corner covers more ground, and it both starts and ends at rest.
    const across = doing(ordered(fight(), 'agents-1', goTo(at(3, 3))), 'agents-1', 'step');
    const stride = strideOf(combatant(across, 'agents-1'), actionOf(across, 'agents-1').started);
    expect(stride).toEqual({ stepType: 'standard', covered: 0, ahead: expect.closeTo(Math.SQRT2, 9) });

    // A Step that opens a Door covers ground from when the Door is open, out of rest.
    const map = withPiece(walled(3), at(3, 1), 'east', 'door');
    const door = doing(
      ordered(
        begunByHand(scene(map, [{ tile: at(3, 1), values: { facing: 'east' } }], [{ tile: at(10, 6) }])),
        'agents-1',
        goTo(at(5, 1)),
      ),
      'agents-1',
      'step',
    );
    const opening = actionOf(door, 'agents-1');
    if (opening.kind !== 'step' || opening.doorOpensAt === null) {
      throw new Error('No Step that opens a Door.');
    }
    const opener = combatant(door, 'agents-1');
    expect(strideOf(opener, opening.started)).toMatchObject({ covered: 0 });
    expect(strideOf(opener, opening.doorOpensAt)).toMatchObject({ covered: 0 });
    expect(strideOf(opener, (opening.doorOpensAt + opening.ends) / 2)?.covered).toBeCloseTo(0.5, 9);
  });

  it('Step: the figure goes by the Step type of its Step, and between two Steps by that of its Go to', () => {
    for (const stepType of STEP_TYPES) {
      const { steps } = walked(fight(), at(5, 2), stepType);
      expect(steps).toHaveLength(3);
      for (const { state, covered } of steps) {
        expect(strideOf(combatant(state, 'agents-1'), state.time, covered)?.stepType).toBe(stepType);
        expect(poseOf(state, state.time, 'agents-1').stride?.stepType).toBe(stepType);
      }
    }
    // A Step under way keeps its Step type under a Go to that names another, which the Tick between two Steps goes by.
    const { steps } = walked(fight(), at(5, 2));
    const stepping = ordered(steps[0]!.state, 'agents-1', goTo(at(5, 2), 'sprint'));
    const walker = combatant(stepping, 'agents-1');
    expect(strideOf(walker, stepping.time)?.stepType).toBe('standard');
    const between = {
      ...walker,
      action: null,
      left: { tile: at(walker.tile.x - 1, walker.tile.y), at: 400 },
    };
    expect(strideOf(between, 400)?.stepType).toBe('sprint');
  });

  it('Step: the ground covered is kept from each state shown to the next, and starts again once the figure has stood', () => {
    const { steps, last, covered } = walked(fight(), at(5, 2));
    const [first, second, third] = steps.map(({ state }) => state) as [
      TacticalCombatState,
      TacticalCombatState,
      TacticalCombatState,
    ];
    const startOf = (state: TacticalCombatState, kept: GroundCovered | null) =>
      strideOf(combatant(state, 'agents-1'), actionOf(state, 'agents-1').started, groundCovered(kept, state));
    // A state that shows the Step already kept changes nothing.
    expect(groundCovered(steps[2]!.covered, third)).toBe(steps[2]!.covered);
    expect(groundCovered(null, fight()).size).toBe(0);
    // With nothing kept, the state tells only of the Step before, by the Tile the Combatant left.
    expect(startOf(first, null)?.covered).toBe(0);
    expect(startOf(second, null)?.covered).toBe(1);
    expect(startOf(third, null)?.covered).toBe(1);
    expect(strideOf(combatant(third, 'agents-1'), actionOf(third, 'agents-1').started)?.covered).toBe(1);
    // A state of an earlier time, e.g. where the replay went back, drops the Steps after it.
    expect(startOf(first, covered)?.covered).toBe(0);
    expect(startOf(second, groundCovered(covered, first))?.covered).toBe(1);
    // Once the figure has stood, its next Step starts from rest.
    const again = walked(after(last, 5 * TICK), at(7, 2));
    expect(again.steps).toHaveLength(2);
    expect(startOf(again.steps[0]!.state, covered)?.covered).toBe(0);
    expect(startOf(again.steps[0]!.state, null)?.covered).toBe(0);
    expect(startOf(again.steps[1]!.state, again.steps[0]!.covered)?.covered).toBe(1);
  });

  it('Armor and Weapon shape: the figure wears what its effective armor says and holds the weapon of its `shot`', () => {
    const state = withValues(
      withValues(withValues(fight(), 'agents-1', { armor: 0 }), 'agents-2', { armor: BUILD_ARMOR.plates }),
      'enemies-1',
      { armor: BUILD_ARMOR.full + 20, weapon: 'beam' },
    );
    const shotOf = (weapon: string) => (weapon === 'beam' ? ('laser_pistol' as const) : null);
    const poses = figurePoses(state, state.time, null, shotOf);
    const pose = (id: string) => poses.find((item) => item.id === id);
    expect(pose('agents-1')?.build).toBe('uniform');
    expect(pose('agents-2')?.build).toBe('plates');
    expect(pose('enemies-1')?.build).toBe('full');
    expect(pose('enemies-1')?.shot).toBe('laser_pistol');
    // A weapon that the Game build does not have is drawn as a rifle.
    expect(pose('agents-1')?.shot).toBe('rifle');
  });

  it('Rotation: the figure turns from its Facing to the next over the Rotation', () => {
    const turning = doing(
      ordered(fight(), 'agents-1', { kind: 'face', facing: 'south', kneeling: false, lean: null }),
      'agents-1',
      'rotation',
    );
    const rotation = actionOf(turning, 'agents-1');
    if (rotation.kind !== 'rotation') {
      throw new Error('No Rotation.');
    }
    const from = facingTurn(combatant(turning, 'agents-1').facing);
    const to = facingTurn(rotation.to);
    // A Rotation is 45° of the way, so the middle of it is the mean of its two ends.
    expect(Math.abs(to - from)).toBeCloseTo(Math.PI / 4, 9);
    expect(poseOf(turning, rotation.started, 'agents-1').facing).toBeCloseTo(from, 9);
    expect(poseOf(turning, (rotation.started + rotation.ends) / 2, 'agents-1').facing).toBeCloseTo(
      (from + to) / 2,
      9,
    );
    expect(poseOf(turning, rotation.ends, 'agents-1').facing).toBeCloseTo(to, 9);
  });

  it('Weapon: the weapon swings up over a Raise and down over a Lower, and is up or down between them', () => {
    const state = fight();
    expect(poseOf(state, state.time, 'agents-1').raised).toBe(0);
    const raising = doing(ordered(state, 'agents-1', shootAt('enemies-2')), 'agents-1', 'raise');
    const raise = actionOf(raising, 'agents-1');
    expect(poseOf(raising, raise.started, 'agents-1').raised).toBe(0);
    expect(poseOf(raising, (raise.started + raise.ends) / 2, 'agents-1').raised).toBeCloseTo(0.5, 9);
    const raised = doing(raising, 'agents-1', 'aim');
    expect(poseOf(raised, raised.time, 'agents-1').raised).toBe(1);
    // A Lower, as a Fixture value: the weapon is as far down a share of the way as a Raise is up that far.
    const lowering = withValues(raised, 'agents-1', {
      raised: true,
      action: { kind: 'lower', started: raised.time, ends: raised.time + 30 },
    });
    expect(poseOf(lowering, raised.time, 'agents-1').raised).toBe(1);
    expect(poseOf(lowering, raised.time + 10, 'agents-1').raised).toBeCloseTo(2 / 3, 9);
    expect(poseOf(lowering, raised.time + 30, 'agents-1').raised).toBe(0);
  });

  it('Aim: the figure turns from its Facing to its target, and its lines run to the Aim point by the Spread', () => {
    const aiming = doing(ordered(fight(), 'agents-1', shootAt('enemies-2')), 'agents-1', 'aim');
    const bodies = bodiesOf(aiming);
    const aim = actionOf(aiming, 'agents-1');
    const shooter = combatant(aiming, 'agents-1');
    const target = combatant(aiming, 'enemies-2');
    const facing = facingTurn(shooter.facing);
    // The direction from the Tile of the shooter to that of the target, which is not straight along its Facing.
    const toward = Math.atan2(target.tile.x - shooter.tile.x, target.tile.y - shooter.tile.y);
    expect(toward).not.toBeCloseTo(facing, 3);
    const middle = (aim.started + aim.ends) / 2;
    expect(poseOf(aiming, aim.started, 'agents-1').facing).toBeCloseTo(facing, 9);
    expect(poseOf(aiming, middle, 'agents-1').facing).toBeCloseTo((facing + toward) / 2, 9);
    expect(poseOf(aiming, aim.ends, 'agents-1').facing).toBeCloseTo(toward, 9);
    // The lines run to the Aim point that the rules hold, and open by the Spread on which the weapon is settled.
    const aimPoint = bodies.find((body) => body.combatant === 'agents-1')?.aimPoint ?? null;
    const settled = shooter.settled;
    if (aimPoint === null || settled === null) {
      throw new Error('Agent 1 aims at no Aim point.');
    }
    for (const time of [aim.started, middle, aim.ends]) {
      expect(poseOf(aiming, time, 'agents-1', null, bodies).aim).toEqual({
        target: scenePointOfVoxels(aimPoint),
        spread: settled.spread,
      });
    }
    // The Aim point lies in the body of the target: over its Tile, and no higher than a Combatant.
    const point = scenePointOfVoxels(aimPoint);
    expect(at(Math.floor(point.x), Math.floor(point.z))).toEqual(target.tile);
    expect(point.y).toBeGreaterThan(0);
    expect(point.y).toBeLessThan(COMBATANT_HEIGHT);
    // The Spread narrows over the Aim, and so the two lines beside the line close.
    const later = after(aiming, 5 * TICK);
    expect(actionOf(later, 'agents-1').kind).toBe('aim');
    expect(poseOf(later, later.time, 'agents-1', null, bodiesOf(later)).aim!.spread).toBeLessThan(
      settled.spread,
    );
    // A Combatant that aims at nothing has no lines, and without what the rules hold of the bodies none has.
    expect(poseOf(aiming, middle, 'agents-2', null, bodies).aim).toBeNull();
    expect(poseOf(aiming, middle, 'agents-1').aim).toBeNull();
    // Sight, Aim lines: while they are off, the Map view draws no line of an Aim.
    const readings = NO_READINGS;
    const view = (aimLines: boolean) =>
      combatViewAt({
        state: aiming,
        pieces: PIECES,
        time: middle,
        selected: null,
        shotOf: noShot,
        readings,
        aimLines,
        bodies,
      });
    expect(view(true).figures.some((pose) => pose.aim !== null)).toBe(true);
    expect(view(false).figures.every((pose) => pose.aim === null)).toBe(true);
  });

  it('Fire and Recover: the figure points at its target, its weapon kicks back, and it turns back to its Facing', () => {
    const firing = doing(ordered(fight(), 'agents-1', shootAt('enemies-2')), 'agents-1', 'fire');
    const shooter = combatant(firing, 'agents-1');
    const target = combatant(firing, 'enemies-2');
    const toward = Math.atan2(target.tile.x - shooter.tile.x, target.tile.y - shooter.tile.y);
    expect(poseOf(firing, firing.time, 'agents-1').facing).toBeCloseTo(toward, 9);
    expect(poseOf(firing, firing.time, 'agents-1').kick).toBe(0);
    const recovering = doing(firing, 'agents-1', 'recover');
    const recover = actionOf(recovering, 'agents-1');
    const facing = facingTurn(combatant(recovering, 'agents-1').facing);
    const middle = (recover.started + recover.ends) / 2;
    expect(poseOf(recovering, recover.started, 'agents-1').kick).toBe(1);
    expect(poseOf(recovering, middle, 'agents-1').kick).toBeCloseTo(0.5, 9);
    expect(poseOf(recovering, recover.ends, 'agents-1').kick).toBe(0);
    expect(poseOf(recovering, recover.started, 'agents-1').facing).toBeCloseTo(toward, 9);
    expect(poseOf(recovering, middle, 'agents-1').facing).toBeCloseTo((toward + facing) / 2, 9);
    expect(poseOf(recovering, recover.ends, 'agents-1').facing).toBeCloseTo(facing, 9);
  });

  it('Kneeling: the figure goes down over its Kneel and comes up over its Stand up, as far as its body is lower', () => {
    const kneeling = doing(ordered(fight(), 'agents-1', face('east', true)), 'agents-1', 'kneel');
    const kneel = actionOf(kneeling, 'agents-1');
    const body = bodiesOf(kneeling).find((item) => item.combatant === 'agents-1')!;
    // The body of a Kneeling Combatant is lower than one that stands, and its figure is as much lower, at the scale
    // of the Map view. In the open it does not kneel up.
    expect(body.height).toBe(BODY_HEIGHT);
    expect(body.kneelsUp).toBe(false);
    const drop = kneelingDrop(false);
    expect(drop).toBeCloseTo(heightOfVoxels(BODY_HEIGHTS.standing - BODY_HEIGHTS.kneeling), 9);
    expect(drop).toBeGreaterThan(0);
    // Where it kneels up it is higher: lower than a figure that stands by less.
    expect(kneelingDrop(true)).toBeCloseTo(
      heightOfVoxels(BODY_HEIGHTS.standing - BODY_HEIGHTS.kneelingUp),
      9,
    );
    expect(kneelingDrop(true)).toBeLessThan(drop);
    expect(kneelingDrop(true)).toBeGreaterThan(0);
    const kneelOf = (state: TacticalCombatState, time: number): number =>
      poseOf(state, time, 'agents-1', null, bodiesOf(state)).kneel;
    expect(kneelOf(kneeling, kneel.started)).toBe(0);
    expect(kneelOf(kneeling, (kneel.started + kneel.ends) / 2)).toBeCloseTo(drop / 2, 9);
    expect(kneelOf(kneeling, kneel.ends)).toBeCloseTo(drop, 9);
    const knelt = after(kneeling, kneel.ends - kneeling.time);
    expect(combatant(knelt, 'agents-1').kneeling).toBe(true);
    expect(kneelOf(knelt, knelt.time)).toBeCloseTo(drop, 9);
    const rising = doing(ordered(knelt, 'agents-1', face('east')), 'agents-1', 'standUp');
    const standUp = actionOf(rising, 'agents-1');
    expect(kneelOf(rising, standUp.started)).toBeCloseTo(drop, 9);
    expect(kneelOf(rising, (standUp.started + standUp.ends) / 2)).toBeCloseTo(drop / 2, 9);
    expect(kneelOf(rising, standUp.ends)).toBe(0);
    // A Combatant that does not kneel stands, and without what the rules hold of the bodies no figure kneels.
    expect(poseOf(knelt, knelt.time, 'agents-2', null, bodiesOf(knelt)).kneel).toBe(0);
    expect(poseOf(knelt, knelt.time, 'agents-1').kneel).toBe(0);
  });

  it('Lean: the figure bends out over its Lean out as far as its Weapon voxel moves, and back over its Lean back', () => {
    // Agent 1 faces east, so its front is east: a Lean to the north moves its Weapon voxel 10 Voxels north and 4 east.
    const reach = leanReach('north', 'east');
    expect(reach.x).toBeCloseTo(4 / TILE_VOXELS, 9);
    expect(reach.z).toBeCloseTo(-10 / TILE_VOXELS, 9);
    // A Combatant that faces along its Lean has no front to either side of it.
    expect(leanReach('east', 'east').x).toBeCloseTo(10 / TILE_VOXELS, 9);
    expect(leanReach('east', 'east').z).toBeCloseTo(0, 9);
    const leaning = doing(ordered(fight(), 'agents-1', face('east', false, 'north')), 'agents-1', 'leanOut');
    const leanOut = actionOf(leaning, 'agents-1');
    const leanOf = (state: TacticalCombatState, time: number) => poseOf(state, time, 'agents-1').lean;
    const expectLean = (lean: { x: number; z: number } | null, share: number): void => {
      expect(lean?.x).toBeCloseTo(reach.x * share, 9);
      expect(lean?.z).toBeCloseTo(reach.z * share, 9);
    };
    expectLean(leanOf(leaning, leanOut.started), 0);
    expectLean(leanOf(leaning, (leanOut.started + leanOut.ends) / 2), 0.5);
    expectLean(leanOf(leaning, leanOut.ends), 1);
    const leant = after(leaning, leanOut.ends - leaning.time);
    expect(combatant(leant, 'agents-1').lean).toBe('north');
    expectLean(leanOf(leant, leant.time), 1);
    const back = doing(ordered(leant, 'agents-1', face('east')), 'agents-1', 'leanBack');
    const leanBack = actionOf(back, 'agents-1');
    expectLean(leanOf(back, leanBack.started), 1);
    expectLean(leanOf(back, (leanBack.started + leanBack.ends) / 2), 0.5);
    expectLean(leanOf(back, leanBack.ends), 0);
    // A Combatant without a Lean bends nowhere.
    expect(poseOf(leant, leant.time, 'agents-2').lean).toBeNull();
    // It turns to its target from where it holds its weapon, and not from the middle of its Tile.
    const firing = doing(ordered(leant, 'agents-1', shootAt('enemies-2')), 'agents-1', 'fire');
    const target = combatant(firing, 'enemies-2');
    expect(poseOf(firing, firing.time, 'agents-1').facing).toBeCloseTo(
      Math.atan2(target.tile.x - (2 + reach.x), target.tile.y - (2 + reach.z)),
      9,
    );
  });

  it('Fire: the figure of a shooter is posed from its Weapon voxel, so that a shot leaves the muzzle as drawn', () => {
    const state = fight();
    const shooter = combatant(state, 'agents-1');
    const upright = weaponPoint(at(2, 2), UPRIGHT, shooter.facing, false);
    const standing = firingPose(shooter, at(2, 2), at(8, 3), 'rifle', upright);
    expect(standing).toMatchObject({ x: 2, y: 2, kneel: 0, lean: null, raised: 1, kick: 0, fallen: 0 });
    expect(standing.facing).toBeCloseTo(Math.atan2(6, 1), 9);
    // A Weapon voxel that is lower and further out is that of a Kneeling Combatant with a Lean: the figure is as
    // much lower, holds its weapon as far out, and turns to its target from there.
    const knelt = weaponPoint(at(2, 2), { kneeling: true, lean: 'north' }, shooter.facing, false);
    const posed = firingPose(shooter, at(2, 2), at(8, 3), 'rifle', knelt);
    expect(posed.kneel).toBeCloseTo(((upright.z - knelt.z) / BODY_HEIGHT) * COMBATANT_HEIGHT, 9);
    expect(posed.kneel).toBeGreaterThan(0);
    const reach = leanReach('north', shooter.facing);
    expect(posed.lean?.x).toBeCloseTo(reach.x, 9);
    expect(posed.lean?.z).toBeCloseTo(reach.z, 9);
    expect(posed.facing).toBeCloseTo(Math.atan2(6 - reach.x, 1 - reach.z), 9);
    // The muzzle of the figure is as much lower and as far out as its Weapon voxel is.
    const [from, to] = [muzzlePoint(standing), muzzlePoint(posed)];
    expect(from.y - to.y).toBeCloseTo(posed.kneel, 2);
    const turned = firingPose(shooter, at(2, 2), at(8, 3), 'rifle', { ...knelt, z: upright.z });
    const out = muzzlePoint({ ...turned, facing: standing.facing });
    expect(out.x - from.x).toBeCloseTo(reach.x, 2);
    expect(out.z - from.z).toBeCloseTo(reach.z, 2);
    // The shots of a Fire leave that muzzle.
    const made = fire(552, { muzzle: knelt });
    const seen = shotEffectsAt(logged(state, [made], 552), 552, noShot);
    expect(seen[0]!.muzzle).toEqual(to);
    // A Fire whose shooter saw nothing to shoot from has no muzzle, and shows no shot.
    expect(shotEffectsAt(logged(state, [fire(552, { muzzle: null })], 552), 552, noShot)).toEqual([]);
  });

  it('Fallen: a Combatant topples from the Fire that felled it on, and one that never fought lies', () => {
    const felled = 1000;
    const state = logged(
      withValues(withValues(fight(), 'enemies-2', { condition: 'dead' }), 'enemies-1', {
        condition: 'incapacitated',
      }),
      [fire(felled, { shots: [strayShot(), shotMade({ left: 'dead', fell: true })] })],
      felled,
    );
    expect(poseOf(state, felled, 'enemies-2').fallen).toBe(0);
    const halfway = poseOf(state, felled + (TOPPLE_TIME * TIME_UNIT) / 2, 'enemies-2').fallen;
    expect(halfway).toBeGreaterThan(0);
    expect(halfway).toBeLessThan(1);
    expect(poseOf(state, felled + TOPPLE_TIME * TIME_UNIT, 'enemies-2').fallen).toBe(1);
    // No Fire felled Soldier 1, which was Incapacitated from the start.
    expect(poseOf(state, felled, 'enemies-1').fallen).toBe(1);
    expect(poseOf(state, felled, 'agents-1').fallen).toBe(0);
  });

  it('marks the figure of the selected Combatant alone', () => {
    const state = fight();
    const poses = figurePoses(state, state.time, 'agents-2', noShot);
    expect(poses.filter((pose) => pose.selected).map((pose) => pose.id)).toEqual(['agents-2']);
  });

  it('Fire: a shot is seen from its Fire until its effects are over, wherever its Combatants went since', () => {
    const made = 552;
    const over = made + SHOT_EFFECT_TIME * TIME_UNIT;
    const state = logged(
      fight(),
      [
        { time: 0, kind: 'input', input: { kind: 'begin' } },
        fire(made),
        { time: made, kind: 'task', combatant: 'enemies-2', task: 'fallingBack' },
      ],
      over,
    );
    expect(shotEffectsAt(state, made - TICK, noShot)).toEqual([]);
    const seen = shotEffectsAt(state, made, noShot);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ firedAt: made / TIME_UNIT, index: 1, targetId: 'enemies-2', hit: true });
    // The shot is drawn to the point at which it ended: 15 Voxels are a Tile, and the Voxels of a standing body the
    // height of a figure.
    expect(seen[0]!.target.x).toBeCloseTo(8.5, 9);
    expect(seen[0]!.target.z).toBeCloseTo(3.5, 9);
    expect(seen[0]!.target.y).toBeCloseTo((18 / BODY_HEIGHT) * COMBATANT_HEIGHT, 9);
    expect(shotEffectsAt(state, over - TICK, noShot)).toEqual(seen);
    expect(shotEffectsAt(state, over, noShot)).toEqual([]);
    // Both Combatants have gone elsewhere since, as they have when the replay shows the shot from a later state.
    const moved = withValues(withValues(state, 'agents-1', { tile: at(0, 0) }), 'enemies-2', {
      tile: at(11, 7),
      facing: 'north',
    });
    expect(shotEffectsAt(moved, made, noShot)).toEqual(seen);
  });

  it('Fire: each shot of a Fire of several shots is seen, and one that hit no Combatant shakes none', () => {
    const several = fire(552, {
      shots: [
        shotMade(),
        strayShot({ at: { x: 105, y: 45, z: 9 }, hit: 'piece', piece: 'half_wall' }),
        shotMade({ at: { x: 157.5, y: 97.5, z: 12 }, hit: 'combatant', combatant: 'enemies-1' }),
      ],
    });
    const seen = shotEffectsAt(logged(fight(), [several], 552), 552, noShot);
    expect(seen.map((shot) => shot.targetId)).toEqual(['enemies-2', null, 'enemies-1']);
    expect(seen.map((shot) => shot.hit)).toEqual([true, false, true]);
    // Each has a number of its own, and all leave the one muzzle.
    expect(new Set(seen.map((shot) => shot.index)).size).toBe(3);
    expect(seen.every((shot) => Math.floor(shot.index) === 0)).toBe(true);
    expect(new Set(seen.map((shot) => JSON.stringify(shot.muzzle))).size).toBe(1);
    // The weapon flashes once for the Fire, with the first of its shots.
    expect(seen.map((shot) => shot.first)).toEqual([true, false, false]);
    // The one a Half-wall stopped ends there, in dust, and takes nothing of anyone.
    expect(seen[1]!.target).toEqual({ x: 7, y: (9 / BODY_HEIGHT) * COMBATANT_HEIGHT, z: 3 });
    expect(seen[1]!.harm).toBeNull();
    expect(seen.map((shot) => shot.stopped)).toEqual([false, true, false]);
    expect(seen[2]!.harm).toMatchObject({ took: 'health' });
    // The ground stops a shot as a Piece does, and one that nothing stopped ends in no dust.
    const strays = fire(552, { shots: [strayShot({ hit: 'ground' }), strayShot()] });
    expect(shotEffectsAt(logged(fight(), [strays], 552), 552, noShot).map((shot) => shot.stopped)).toEqual([
      true,
      false,
    ]);
    // A Fire that made no shot shows none.
    expect(shotEffectsAt(logged(fight(), [fire(552, { shots: [] })], 552), 552, noShot)).toEqual([]);
  });

  it('Sounds: what is heard from a time on is each Fire of which a Sound may still start', () => {
    // A Fire is heard as a hit where any of its shots hit a Combatant.
    const state = logged(
      fight(),
      [fire(100), fire(400, { shots: [strayShot()] }), fire(420, { shots: [strayShot(), shotMade()] })],
      420,
    );
    const all = heardShotsFrom(state, 0, noShot);
    expect(all.map((shot) => shot.index)).toEqual([0, 1, 2]);
    expect(all.map((shot) => shot.firedAt)).toEqual([10, 40, 42]);
    expect(all.map((shot) => shot.hit)).toEqual([true, false, true]);
    // A Fire whose effects were over before the time is heard no more.
    const over = 100 + SHOT_EFFECT_TIME * TIME_UNIT;
    expect(heardShotsFrom(state, over, noShot).map((shot) => shot.index)).toEqual([1, 2]);
    expect(heardShotsFrom(state, over - TICK, noShot)).toHaveLength(3);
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

  it('reads the time of a Path and the outlook of a Tile as the worked examples do', () => {
    expect(goToLine(137)).toBe('Go to: 137 Ticks');
    const shots = [
      shotOption('enemies-2', 'hipShot', 124),
      shotOption('enemies-2', 'snapShot', 266),
      shotOption('enemies-2', 'aimedShot', 410),
      shotOption('enemies-2', 'burst', 266, 170, 91),
    ];
    expect(
      sightingLine(
        'Soldier 2',
        'Agent 1',
        { combatant: 'enemies-2', share: 0.45, inItsFieldOfView: false },
        shots,
      ),
    ).toBe(
      'Soldier 2: sees 45% of Agent 1, outside its Field of view · Hip 12.4% · Snap 26.6% · Aimed 41.0% · Burst 26.6% to 9.1%',
    );
    // A Combatant the selected one has no shot at reads what it would see alone.
    expect(
      sightingLine('Soldier 3', 'Agent 1', { combatant: 'enemies-3', share: 1, inItsFieldOfView: true }, []),
    ).toBe('Soldier 3: sees 100% of Agent 1');
    // One that has no Line of fire to the selected Combatant sees nothing of it.
    expect(sightingLine('Soldier 1', 'Agent 1', null, shots.slice(1, 2))).toBe(
      'Soldier 1: sees 0% of Agent 1 · Snap 26.6%',
    );
  });

  it('Outlook: the readout names each Combatant with a Line of fire to the selected one, and then each it could shoot', () => {
    const state = fight();
    const side = { top: 0, leanOut: false } as const;
    const outlook: TacticalOutlook = {
      sides: { north: side, east: side, south: side, west: side },
      sighted: [{ combatant: 'enemies-2', share: 0.5, inItsFieldOfView: true }],
    };
    const shots = [shotOption('enemies-1', 'snapShot', 91), shotOption('enemies-2', 'snapShot', 266)];
    expect(outlookLines(state, 'agents-1', outlook, shots)).toEqual([
      'Soldier 2: sees 50% of Agent 1 · Snap 26.6%',
      'Soldier 1: sees 0% of Agent 1 · Snap 9.1%',
    ]);
  });
});

describe('CSIM2: Log lines', () => {
  const state = fight();
  const line = (entry: TacticalLogEntry): string => logLine(state, PIECES, entry);

  it('reads a Fire with its Spread, its Hit chance, and what its shot hit, as the worked example does', () => {
    const head = '552 · Agent 1 → Soldier 2: Snap shot, Spread 7.8°, 26.6%';
    expect(line(fire(552))).toBe(`${head}, hits: armor −4, health −9`);
    // A hit on a target without armor names no armor, and health that is not whole reads as it is.
    expect(
      line(
        fire(552, {
          shotType: 'aimedShot',
          spread: 2.04,
          shots: [shotMade({ armorRemoved: 0, healthRemovedHundredths: 850 })],
        }),
      ),
    ).toBe('552 · Agent 1 → Soldier 2: Aimed shot, Spread 2.0°, 26.6%, hits: health −8.5');
    // A shot that hit another Combatant names it.
    const other = shotMade({
      hit: 'combatant',
      combatant: 'enemies-1',
      armorRemoved: 2,
      healthRemovedHundredths: 500,
    });
    expect(line(fire(552, { shots: [other] }))).toBe(`${head}, hits Soldier 1: armor −2, health −5`);
    // A shot that hit no Combatant tells what stopped it, or that nothing did.
    const stopped = (piece: ShotEntry['piece']) => fire(552, { shots: [strayShot({ hit: 'piece', piece })] });
    expect(line(stopped('half_wall'))).toBe(`${head}, stopped by a Half-wall`);
    expect(line(stopped('sandbags'))).toBe(`${head}, stopped by Sandbags`);
    expect(line(fire(552, { shots: [strayShot({ hit: 'ground' })] }))).toBe(`${head}, into the ground`);
    expect(line(fire(552, { shots: [strayShot()] }))).toBe(`${head}, flies past`);
    // A Fire that made no shot has no Spread and no Hit chance.
    expect(line(fire(552, { muzzle: null, spread: null, hitChance: null, shots: [] }))).toBe(
      '552 · Agent 1 → Soldier 2: Snap shot, no shot',
    );
    expect(line(fire(552, { shots: [shotMade({ left: 'dead', fell: true })] }))).toMatch(
      /health −9, Soldier 2 is dead$/,
    );
    expect(line(fire(552, { shots: [shotMade({ left: 'incapacitated', fell: true })] }))).toMatch(
      /health −9, Soldier 2 is Incapacitated$/,
    );
    expect(line(fire(552, { shots: [{ ...other, left: 'dead', fell: true }] }))).toMatch(
      /hits Soldier 1: armor −2, health −5, Soldier 1 is dead$/,
    );
  });

  it('reads a Fire of several shots with how many hit, what they took, and each other Combatant hit', () => {
    const head = '552 · Agent 1 → Soldier 2: Snap shot, Spread 7.8°, 26.6%';
    const pellet = shotMade({ armorRemoved: 2, healthRemovedHundredths: 300 });
    const aside = shotMade({
      hit: 'combatant',
      combatant: 'enemies-1',
      armorRemoved: 0,
      healthRemovedHundredths: 300,
    });
    const strays = Array.from({ length: 5 }, () => strayShot());
    expect(
      line(
        fire(552, {
          shots: [
            pellet,
            pellet,
            strays[0]!,
            shotMade({ armorRemoved: 0, healthRemovedHundredths: 300 }),
            ...strays.slice(1),
          ],
        }),
      ),
    ).toBe(`${head}, 3 of 8 hit: armor −4, health −9`);
    expect(line(fire(552, { shots: [pellet, aside, ...strays] }))).toBe(
      `${head}, 1 of 7 hit: armor −2, health −3; 1 hits Soldier 1: health −3`,
    );
    expect(line(fire(552, { shots: [aside, aside, ...strays] }))).toBe(
      `${head}, 0 of 7 hit; 2 hit Soldier 1: health −6`,
    );
    expect(line(fire(552, { shots: strays }))).toBe(`${head}, 0 of 5 hit`);
    // It ends by naming each Combatant it left dead or Incapacitated.
    expect(
      line(
        fire(552, {
          shots: [
            pellet,
            { ...pellet, left: 'incapacitated', fell: true },
            { ...aside, left: 'dead', fell: true },
          ],
        }),
      ),
    ).toBe(
      `${head}, 2 of 3 hit: armor −4, health −6; 1 hits Soldier 1: health −3, Soldier 2 is Incapacitated, Soldier 1 is dead`,
    );
  });

  it('reads each Tactical input, each Stance the Tactical AI changed, the retreat, and the end', () => {
    const input = (made: Extract<TacticalLogEntry, { kind: 'input' }>['input']): string =>
      line({ time: 120, kind: 'input', input: made });
    expect(line({ time: 0, kind: 'input', input: { kind: 'begin' } })).toBe('0 · The fight begins');
    expect(input({ kind: 'order', combatant: 'agents-1', order: goTo(at(11, 6), 'sprint') })).toBe(
      '120 · Agent 1 is ordered: Go to (12, 7), Sprint step',
    );
    expect(input({ kind: 'order', combatant: 'agents-1', order: goTo(at(11, 6), 'cautious') })).toBe(
      '120 · Agent 1 is ordered: Go to (12, 7), Cautious step',
    );
    expect(input({ kind: 'order', combatant: 'agents-1', order: goTo(at(11, 6)) })).toBe(
      '120 · Agent 1 is ordered: Go to (12, 7), Standard step',
    );
    expect(input({ kind: 'order', combatant: 'agents-1', order: shootAt('enemies-2', 'aimedShot') })).toBe(
      '120 · Agent 1 is ordered: Shoot at Soldier 2, Aimed shot',
    );
    const face = (kneeling: boolean, lean: 'east' | null) =>
      input({
        kind: 'order',
        combatant: 'agents-1',
        order: { kind: 'face', facing: 'north', kneeling, lean },
      });
    expect(face(false, null)).toBe('120 · Agent 1 is ordered: Face north');
    expect(face(true, null)).toBe('120 · Agent 1 is ordered: Face north, Kneeling');
    expect(face(false, 'east')).toBe('120 · Agent 1 is ordered: Face north, Lean east');
    expect(face(true, 'east')).toBe('120 · Agent 1 is ordered: Face north, Kneeling, Lean east');
    expect(input({ kind: 'order', combatant: 'agents-1', order: null })).toBe(
      '120 · Agent 1 is ordered: no order',
    );
    expect(input({ kind: 'setStance', combatant: 'agents-1', stance: 'holdPosition' })).toBe(
      '120 · Agent 1 is set to Hold position',
    );
    expect(input({ kind: 'setStance', side: 'enemies', stance: 'fallBack' })).toBe(
      "120 · The Enemies' side is set to Fall back",
    );
    expect(input({ kind: 'setStance', combatant: 'agents-1', stance: null })).toBe(
      '120 · Agent 1 is left to the AI',
    );
    expect(input({ kind: 'setTacticalAi', side: 'enemies', on: false })).toBe(
      "120 · The AI of the Enemies' side is turned off",
    );
    expect(input({ kind: 'setTacticalAi', side: 'enemies', on: true })).toBe(
      "120 · The AI of the Enemies' side is turned on",
    );
    expect(input({ kind: 'cancelRetreat' })).toBe('120 · The Agents fight on');
    expect(line({ time: 120, kind: 'task', combatant: 'agents-3', task: 'fallingBack' })).toBe(
      '120 · Agent 3 takes the Task Falling back',
    );
    expect(line({ time: 120, kind: 'retreat' })).toBe('120 · The Agents retreat');
    expect(line({ time: 4125, kind: 'end', outcome: 'Won' })).toBe('4,125 · Won');
  });

  it('lists the Tactical log in its order, each line with the place and the time of its entry', () => {
    const log: TacticalLogEntry[] = [
      { time: 0, kind: 'input', input: { kind: 'begin' } },
      fire(552),
      { time: 552, kind: 'task', combatant: 'enemies-2', task: 'fallingBack' },
    ];
    const lines = logLines(logged(state, log, 600), PIECES);
    expect(lines.map((item) => [item.index, item.time])).toEqual([
      [0, 0],
      [1, 552],
      [2, 552],
    ]);
    expect(lines.map((item) => item.text)).toEqual(log.map(line));
  });

  it("gives a line the colour of what it tells, as seen from the Agents' side, and the Combatants it names", () => {
    const miss = { shots: [strayShot()] };
    const onAgent = shotMade({ combatant: 'agents-1' });
    const log: TacticalLogEntry[] = [
      { time: 0, kind: 'input', input: { kind: 'begin' } },
      fire(100),
      fire(200, { shooter: 'enemies-2', target: 'agents-1', shots: [onAgent] }),
      fire(300, miss),
      fire(400, { ...miss, shooter: 'enemies-2', target: 'agents-1' }),
      { time: 500, kind: 'task', combatant: 'enemies-2', task: 'fallingBack' },
      {
        time: 550,
        kind: 'input',
        input: { kind: 'setStance', combatant: 'agents-1', stance: 'holdPosition' },
      },
      { time: 560, kind: 'input', input: { kind: 'setStance', side: 'agents', stance: null } },
      { time: 600, kind: 'end', outcome: 'Won' },
    ];
    const lines = logLines(logged(state, log, 600), PIECES);
    expect(lines.map((item) => item.tone)).toEqual([
      'plain',
      'positive',
      'danger',
      'muted',
      'muted',
      'plain',
      'plain',
      'plain',
      'positive',
    ]);
    expect(lines.map((item) => item.combatants)).toEqual([
      [],
      ['agents-1', 'enemies-2'],
      ['enemies-2', 'agents-1'],
      ['agents-1', 'enemies-2'],
      ['enemies-2', 'agents-1'],
      ['enemies-2'],
      ['agents-1'],
      [],
      [],
    ]);
    // A Fire has the colour of whom it hit, whoever made it: an Agent that hits an Agent is Danger, also where the
    // Fire hit an Enemy as well, and an Enemy that hits an Enemy is Positive. The line names everyone it hit.
    const own = shotMade({ hit: 'combatant', combatant: 'agents-2' });
    const mixed = logLines(
      logged(
        state,
        [
          fire(100, { shots: [own] }),
          fire(200, { shots: [shotMade(), own] }),
          fire(300, { shooter: 'enemies-1', target: 'agents-1', shots: [shotMade({ hit: 'combatant' })] }),
        ],
        600,
      ),
      PIECES,
    );
    expect(mixed.map((item) => item.tone)).toEqual(['danger', 'danger', 'positive']);
    expect(mixed.map((item) => item.combatants)).toEqual([
      ['agents-1', 'enemies-2', 'agents-2'],
      ['agents-1', 'enemies-2', 'agents-2'],
      ['enemies-1', 'agents-1', 'enemies-2'],
    ]);
    // The end is Positive for Won, and Danger otherwise.
    for (const outcome of ['Wiped', 'Retreated'] as const) {
      expect(logLines(logged(state, [{ time: 600, kind: 'end', outcome }], 600), PIECES)[0]!.tone).toBe(
        'danger',
      );
    }
  });
});

describe('CSIM2: Tile scores', () => {
  const tile = (x: number, values: Partial<TileScore>): TileScore => ({
    tile: at(x, 0),
    score: 0,
    offence: 0,
    exposure: 0,
    travel: 0,
    pull: 0,
    spacing: 0,
    shelter: 0,
    kneeling: false,
    lean: null,
    ...values,
  });
  const scores: TileScores = {
    combatant: 'agents-1',
    stance: 'advance',
    task: 'advancing',
    caution: 120,
    bound: null,
    chosen: at(1, 0),
    others: [],
    tiles: [
      tile(0, { score: 80, exposure: 40 }),
      tile(1, { score: -40, exposure: 10 }),
      tile(2, { score: 0, exposure: 0 }),
      tile(3, { score: 20 }),
    ],
  };

  it('Tint: a value tints in Positive where it adds to the Tile score and in Danger where it takes from it', () => {
    // The Tile score itself adds where it is above 0, the stronger the greater it is beside the greatest.
    expect(tileScoreTints(scores, 'score')).toEqual<TileTint[]>([
      { tile: at(0, 0), colour: 'positive', strength: 1 },
      { tile: at(1, 0), colour: 'danger', strength: 0.5 },
      { tile: at(3, 0), colour: 'positive', strength: 0.25 },
    ]);
    // Exposure takes from the Tile score, so it tints in Danger, and a value of 0 has no tint.
    expect(tileScoreTints(scores, 'exposure')).toEqual<TileTint[]>([
      { tile: at(0, 0), colour: 'danger', strength: 1 },
      { tile: at(1, 0), colour: 'danger', strength: 0.25 },
    ]);
    // A term that is 0 on every Candidate Tile tints none.
    expect(tileScoreTints(scores, 'pull')).toEqual([]);
  });

  it('Readout: the Tile of the Choice is read while the pointer is over no Candidate Tile', () => {
    expect(shownTileScore(scores, at(0, 0))?.score).toBe(80);
    expect(shownTileScore(scores, at(9, 9))?.score).toBe(-40);
    expect(shownTileScore(scores, null)?.score).toBe(-40);
    expect(shownTileScore(null, at(0, 0))).toBeNull();
  });

  it('Bars: a row for the Tile score and each of its terms, filled by its share of the greatest magnitude', () => {
    const ai = fight().ai;
    const best = scores.tiles[0]!;
    // Risk is Caution × Exposure: 1.20 × 0.40.
    expect(riskOf(scores.caution, best)).toBe(48);
    const bars = scoreBars(scores, best, ai);
    expect(bars.map((bar) => bar.name)).toEqual([
      'Tile score',
      'Offence',
      'Exposure',
      'Caution',
      'Risk',
      'Travel',
      'Pull',
      'Spacing',
      'Shelter',
    ]);
    const bar = (key: string) => bars.find((item) => item.key === key)!;
    // The greatest magnitude on any Candidate Tile is the Tile score 0.80, and its bar runs right from the middle.
    // Every bar starts in its middle: to the right for a value above 0, to the left for one below 0.
    expect(bar('score')).toMatchObject({ value: '0.80', from: 50, width: 50, colour: 'var(--positive)' });
    // Exposure is a factor of Risk, so its bar is neither Positive nor Danger.
    expect(bar('exposure')).toMatchObject({
      value: '0.40',
      from: 50,
      width: 25,
      colour: 'var(--text-secondary)',
    });
    // Risk takes from the Tile score, so it is shown below 0 and runs to the left.
    expect(bar('risk')).toMatchObject({ value: '−0.48', colour: 'var(--danger)' });
    expect(bar('risk').width).toBeCloseTo(30);
    expect(bar('risk').from).toBeCloseTo(20);
    // A term of 0 has an empty bar, and is not shown as −0.
    expect(bar('travel')).toMatchObject({ value: '0.00', from: 50, width: 0 });
    expect(bar('pull')).toMatchObject({ value: '0.00', width: 0 });
    // Caution is filled by its share of the greatest Caution the TacticalAiParameters allow.
    expect(bar('caution').value).toBe('1.20');
    expect(bar('caution').width).toBeGreaterThan(0);
    expect(bar('caution').width).toBeLessThanOrEqual(100);
    // A Tile score below 0 runs left from the middle, in Danger.
    expect(scoreBars(scores, scores.tiles[1]!, ai)[0]).toMatchObject({
      value: '−0.40',
      from: 25,
      width: 25,
      colour: 'var(--danger)',
    });
  });

  it('Readout: the line gives the Tile score of the Candidate Tile under the pointer with every term', () => {
    const example = tile(4, { score: 82, offence: 110, exposure: 33, travel: 12, pull: 30, spacing: 6 });
    expect(tileScoreLine(example, 120)).toBe(
      'Tile score 0.82 = Offence 1.10 − Caution 1.20 × Exposure 0.33 − Travel 0.12 + Pull 0.30 − Spacing 0.06 + Shelter 0.00',
    );
    expect(tileScoreLine(tile(4, { score: -12 }), 100)).toMatch(/^Tile score −0\.12 = /);
    expect(tileScoreOn(scores, at(1, 0))).toBe(scores.tiles[1]);
    expect(tileScoreOn(scores, at(9, 9))).toBeNull();
    expect(tileScoreOn(scores, null)).toBeNull();
    expect(tileScoreOn(null, at(1, 0))).toBeNull();
  });

  it('Bounding: the line says why the Combatant weighs the Tiles it does, with their number', () => {
    expect(boundingLine(scores)).toBe('4 Candidate Tiles');
    expect(boundingLine({ ...scores, bound: 'moveToMake' })).toBe('Bounding: 4 Candidate Tiles');
    const one = scores.tiles.slice(0, 1);
    expect(boundingLine({ ...scores, bound: 'moveToMake', tiles: one })).toBe('Bounding: 1 Candidate Tile');
    expect(boundingLine({ ...scores, tiles: one })).toBe('1 Candidate Tile');
    expect(boundingLine({ ...scores, bound: 'keepsTile', tiles: one })).toBe(
      'Keeps its Tile until the Bound ends',
    );
  });
});

describe('CSIM2: Sight', () => {
  const state = fight();
  const selected = combatant(state, 'agents-1');
  const other = combatant(state, 'enemies-2');
  const watched: WatchedTile[] = [1, 2, 3, 4, 6].map((watchers, x) => ({ tile: at(x, 0), watchers }));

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

  it('tints a Watched Tile the stronger the more Combatants watch it: a step for each up to 4, the fourth for more', () => {
    const tints = watchedTints(watched, 'enemies');
    expect(tints.map((tint) => tint.colour)).toEqual(watched.map(() => 'enemies'));
    expect(tints.map((tint) => tint.strength)).toEqual([1, 2, 3, 4, 4].map((step) => step / 4));
    expect(WATCHED_STEPS).toBe(4);
  });

  it('shades each Watched Tile and never tints it, whatever else the Map view shows', () => {
    const scores: TileScores = {
      combatant: 'agents-1',
      stance: 'advance',
      task: 'advancing',
      caution: 100,
      bound: null,
      chosen: at(0, 0),
      others: [],
      tiles: [
        {
          tile: at(7, 7),
          score: 50,
          offence: 50,
          exposure: 0,
          travel: 0,
          pull: 0,
          spacing: 0,
          shelter: 0,
          kneeling: false,
          lean: null,
        },
      ],
    };
    const sight = { tiles: watched, side: 'agents' as const };
    expect(floorTints({ scores, term: 'score' })).toEqual(tileScoreTints(scores, 'score'));
    expect(floorTints(null)).toEqual([]);
    // Tile scores: a Tile in reach that is no Candidate Tile is tinted and read too, and then the Candidate Tiles
    // are framed.
    const other = {
      tile: at(3, 3),
      score: -25,
      offence: 0,
      exposure: 25,
      travel: 0,
      pull: 0,
      spacing: 0,
      shelter: 0,
      kneeling: false,
      lean: null,
    };
    const wide: TileScores = { ...scores, others: [other] };
    expect(tileScoreTints(wide, 'score').map((tint) => tint.tile)).toEqual([at(7, 7), at(3, 3)]);
    expect(tileScoreOn(wide, at(3, 3))).toBe(other);
    expect(isCandidateTile(wide, other)).toBe(false);
    expect(candidateFrames(wide)).toEqual([at(7, 7)]);
    expect(candidateFrames(scores)).toEqual([]);
    expect(tileScoreLine(other, 100, false)).toMatch(/^No Candidate Tile · Tile score/);
    const framed = shadeTexels(8, 8, [], [at(7, 7)]);
    expect(framed[(7 * 8 + 7) * 4 + 1]).toBe(255);
    expect(watchedShade(sight)).toEqual(watchedTints(watched, 'agents'));
    expect(watchedShade(null)).toEqual([]);
    // One point for each Tile: the strength of its shade out of 255, and nothing off the Combat map.
    const texels = shadeTexels(6, 1, [
      ...watchedShade(sight),
      { tile: at(9, 9), colour: 'agents', strength: 1 },
    ]);
    expect([0, 1, 2, 3, 4, 5].map((x) => texels[x * 4])).toEqual([64, 128, 191, 255, 255, 0]);
  });

  it('keeps the list of tints the Map view has while the next holds the same, so that it is written anew only on a change', () => {
    const kept = watchedTints(watched, 'agents');
    expect(keptTints(kept, watchedTints(watched, 'agents'))).toBe(kept);
    const fewer = watchedTints(watched.slice(1), 'agents');
    expect(keptTints(kept, fewer)).toBe(fewer);
    const otherSide = watchedTints(watched, 'enemies');
    expect(keptTints(kept, otherSide)).toBe(otherSide);
    const stronger = kept.map((tint, index) => (index === 0 ? { ...tint, strength: 1 } : tint));
    expect(keptTints(kept, stronger)).toBe(stronger);
  });

  it('draws each Sight line of the selected Combatant in the look that tells who watches', () => {
    const poses = figurePoses(state, state.time, 'agents-1', noShot);
    const lines: SightLine[] = [
      { combatant: 'enemies-1', watches: true, watchedBy: true },
      { combatant: 'enemies-2', watches: true, watchedBy: false },
      { combatant: 'agents-2', watches: false, watchedBy: true },
      { combatant: 'agents-3', watches: false, watchedBy: false },
    ];
    const drawn = sightMapLines(lines, 'agents-1', poses);
    expect(drawn.map((item) => item.look)).toEqual(['each', 'watches', 'watched']);
    const from = standingPoint(poseOf(state, state.time, 'agents-1'));
    expect(drawn.map((item) => item.from)).toEqual([from, from, from]);
    expect(drawn[1]!.to).toEqual(standingPoint(poseOf(state, state.time, 'enemies-2')));
    // With no Combatant selected, no Sight line is drawn.
    expect(sightMapLines(lines, null, poses)).toEqual([]);
  });
});

describe('CSIM2: End and replay', () => {
  it('reads the Combat outcome with its time, and the shots each side made with those that hit', () => {
    // Each shot of a Fire counts, and a shot that hit counts where it hit a Combatant of the other side.
    const shots = (count: number, hits: number, values: Partial<FireEntry>, struck: string): FireEntry[] =>
      Array.from({ length: count }, (_, index) =>
        fire(100 + index * 10, {
          ...values,
          shots: [index < hits ? shotMade({ combatant: struck }) : strayShot()],
        }),
      );
    const pellets = fire(300, {
      shots: [shotMade(), shotMade({ hit: 'combatant', combatant: 'agents-2' }), strayShot(), strayShot()],
    });
    const ended: TacticalCombatState = {
      ...logged(
        fight(),
        [
          ...shots(10, 5, {}, 'enemies-2'),
          pellets,
          fire(310, { muzzle: null, spread: null, hitChance: null, shots: [] }),
          ...shots(1, 1, { shooter: 'enemies-2', target: 'agents-1' }, 'agents-1'),
          { time: 4125, kind: 'end', outcome: 'Won' },
        ],
        4125,
      ),
      stage: 'ended',
      outcome: 'Won',
    };
    expect(outcomeLine(ended)).toBe('Won after 412 TU');
    expect(sideShotsLine(ended, 'agents')).toBe(`${SIDE_NAMES.agents}: 14 shots, 6 hits`);
    expect(sideShotsLine(ended, 'enemies')).toBe(`${SIDE_NAMES.enemies}: 1 shot, 1 hit`);
    expect(replayTimeLine(1234, 4125)).toBe('123/412 TU');
  });

  it('marks the last line at or before the time of the slider, and moves the slider by 1 Time Unit within the replay', () => {
    const lines = [0, 552, 552, 700].map((time, index) => ({ index, time, text: '' }));
    expect(markedLine(lines, 551)).toBe(0);
    expect(markedLine(lines, 552)).toBe(2);
    expect(markedLine(lines, 9999)).toBe(3);
    expect(markedLine(lines.slice(1), 10)).toBeNull();
    expect(replayMoved(552, 700, 1)).toBe(562);
    expect(replayMoved(552, 700, -1)).toBe(542);
    expect(replayMoved(695, 700, 1)).toBe(700);
    expect(replayMoved(5, 700, -1)).toBe(0);
    // Run controls: the six buttons move the slider by 1, 10, and 100 Time Units, within the replay.
    expect(REPLAY_STEPS.map(replayStepLabel)).toEqual([
      '−100 TU',
      '−10 TU',
      '−1 TU',
      '+1 TU',
      '+10 TU',
      '+100 TU',
    ]);
    expect(replayMoved(1552, 9000, 100)).toBe(2552);
    expect(replayMoved(1552, 9000, -10)).toBe(1452);
    expect(replayMoved(552, 9000, -100)).toBe(0);
    expect(replayMoved(8552, 9000, 100)).toBe(9000);
  });

  it('keeps a state of the Tactical combat about every so much time', () => {
    const state = fight();
    const first = withKeyframe([], state);
    expect(first).toEqual([state]);
    const soon = { ...state, time: state.time + KEYFRAME_SPACING - TICK };
    expect(withKeyframe(first, soon)).toBe(first);
    const later = { ...state, time: state.time + KEYFRAME_SPACING };
    expect(withKeyframe(first, later)).toEqual([state, later]);
  });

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
