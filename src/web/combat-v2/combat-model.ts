/**
 * CSIM2, Combat panel: what the Combat panel and the Map view decide of a Tactical combat without drawing: what the
 * lines and the buttons read, what a click on the Map view asks for, and what the Map view draws over the Combat map,
 * as the values of `combat-view.ts`, so that it is decided and tested without a browser. The teams of the setup are
 * those of `team-rows.ts`. Nothing here holds a rule of a Tactical combat: what happens in it, what a Combatant has in
 * sight, and how a shot would go come from the operations of `session.combatSimulator`.
 *
 * The times of a Tactical combat are in hundredths of a Time Unit here, as its state holds them; the Map view draws
 * in Time Units.
 */
import {
  BODY_HEIGHTS,
  DIRECTIONS,
  FACINGS,
  FACING_NAMES,
  SHOT_TYPE_NAMES,
  bodyBuildOf,
  SIDES,
  SIDE_NAMES,
  STANCE_NAMES,
  STEP_TYPES,
  deepFreezeWhole,
  explosiveTokensAtBegin,
  explosiveTokensHeld,
  STEP_TYPE_NAMES,
  TASK_NAMES,
  TICK,
  isWaiting,
  TILE_VOXELS,
  TIME_UNIT,
  UNNERVED_NAMES,
  UPRIGHT,
  facingNearest,
  isDucking,
  isFromHip,
  mayReload,
  mayShoot,
  otherSide,
  reloadTime,
  rotatedFacing,
  rulesTimeOf,
  sameCombatMap,
  stanceOf,
  timeUnitsOf,
  weaponPoint,
  type BlastLook,
  type BrokenPiece,
  type CombatMap,
  type Delivery,
  type Direction,
  type Facing,
  type FlankSide,
  type PieceCatalog,
  type PieceRubble,
  type ShotType,
  type Side,
  type SightLine,
  type Stance,
  type StepType,
  type TacticalBlast,
  type TacticalBlastRecord,
  type TacticalBlowRecord,
  type TacticalBody,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalContact,
  type CombatantExposure,
  type TacticalFireRecord,
  type TacticalHarmRecord,
  type TacticalInput,
  type TacticalLogEntry,
  type TacticalOrderRequest,
  type TacticalOutlook,
  type TacticalRules,
  type TacticalShotOption,
  type TacticalPhase,
  type TacticalShotRecord,
  type TacticalSighting,
  type TacticalStrain,
  type TilePosition,
  type VoxelPoint,
  type WeaponCarry,
  type SightTile,
  type SightTilesOf,
} from '../../engine/index.ts';
import type { ShotKind } from '../shots.ts';
import {
  chanceOpacity,
  facingTurn,
  outlookBars,
  pathSegments,
  scenePointOfVoxels,
  shadeOpacity,
  standingPoint,
  turnBetween,
  type BlastPreview,
  type CombatView,
  type FigurePose,
  type FigureRelease,
  type FigureStride,
  type FloorPoint,
  type MapLine,
  type ShadedTile,
  type SpreadCone,
  type TileTint,
} from './combat-view.ts';
import {
  chunksOf,
  scorchOf,
  specksOf,
  type BlastEffect,
  type BlastHarm,
  type FlameTile,
  type ScorchedTile,
} from './blast-effects.ts';
import {
  HELD_BACK_COLOURS,
  HELD_BACK_NAMES,
  STRAIN_BARS_KEY,
  heldBackOf,
  strainStrips,
} from './held-back.ts';
import {
  CONTACTS_KEY,
  KNOWLEDGE_KEY,
  OPENING_KNOWLEDGE_CHOICE,
  contactMarks,
  isOpponentShown,
  shownAs,
  type KnowledgeChoice,
} from './known-view.ts';
import { columnBoxes, heightOfVoxels, mapShown, type Box, type Burst, type MapShown } from './map-model.ts';
import { glassNear, roofBoxes } from './map-look.ts';
import { groupDigits } from '../format.ts';
import { playedOn } from './tactical-runner.ts';
import {
  HELD_BACK_SYMBOLS,
  TASK_SYMBOLS,
  exposureSeverity,
  type FigureLabel,
  type FigureSymbols,
  type GoToMark,
  type HeldBack,
  type SymbolColour,
  type SymbolId,
} from './symbols.ts';
import { dollStart, muzzlePoint, setDown } from './figure-rig.ts';
import { NO_SOLIDS, fallOf, limpAt, numberOf, solidsOf, type FallCause, type Solids } from './rag-doll.ts';
import { SHOT_EFFECT_TIME, SHOT_TIMES, landsAfter, type ShotEffect, type ShotHarm } from './shot-effects.ts';
import type { HeardShot } from './shot-sounds.ts';

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const lerp = (from: number, to: number, share: number): number => from + (to - from) * share;

// ---------------------------------------------------------------------------------------------------------------
// Layout and keys

/** CSIM2, Layout, Panel: what the Combat panel is: wide, narrow, or hidden. */
export type PanelChoice = 'wide' | 'narrow' | 'hidden';

export const PANEL_CHOICES: readonly PanelChoice[] = ['wide', 'narrow', 'hidden'];

/** CSIM2, Layout, Panel: the Combat panel opens wide. */
export const OPENING_PANEL_CHOICE: PanelChoice = 'wide';

/** CSIM2, Layout, Panel: the key that presses the button. */
export const PANEL_KEY = 'P';

/** CSIM2, Layout, Panel: the button steps the Combat panel through wide, narrow, and hidden. */
export function nextPanelChoice(choice: PanelChoice): PanelChoice {
  return PANEL_CHOICES[(PANEL_CHOICES.indexOf(choice) + 1) % PANEL_CHOICES.length] ?? OPENING_PANEL_CHOICE;
}

/**
 * CSIM2, Layout, Panel: the button reads "Panel" and an arrow for what a press does: "›" where it makes the Combat
 * panel narrow, "»" where it hides it, and "«" where it shows it wide again.
 */
const PANEL_ARROWS: Readonly<Record<PanelChoice, string>> = { narrow: '›', hidden: '»', wide: '«' };

export function panelButtonLabel(choice: PanelChoice): string {
  return `Panel ${PANEL_ARROWS[nextPanelChoice(choice)]}`;
}

/**
 * CSIM2, Layout, Run controls: the keys 1 to 8 select the Speeds in their order, and the Backquote key, by its code,
 * pauses. The Speed a key selects; null for any other key.
 */
export function speedOfKey(key: string): number | null {
  return /^[1-9]$/.test(key) ? (SPEEDS[Number(key) - 1] ?? null) : null;
}

export const PAUSE_KEY_CODE = 'Backquote';

/** CSIM2, Run controls: the Space key presses Play, and the Period key presses "+1 TU". */
export const PLAY_KEY = ' ';
export const STEP_KEY = '.';
/** CSIM2, Fight, End Phase: the key that presses it in a Turn-based Tactical combat. */
export const END_PHASE_KEY = 'Backspace';
/** CSIM2, End and replay: the keys of the run controls that go by what is done in a Turn-based Tactical combat. */
export const BACK_PHASE_KEY = 'Home';
export const FINISH_PHASE_KEY = 'End';
export const FINISH_ACTION_KEY = '/';
/** CSIM2, Sight: the keys of the select and of the checkbox. */
export const LINE_OF_SIGHT_KEY = 'V';
export const SIGHT_LINES_KEY = 'G';
export const AIM_LINES_KEY = 'A';
export const SPREAD_CONE_KEY = 'S';
export const POV_KEY = 'Z';
/** CSIM2, Symbols: the 0 key presses the Combatant outlines checkbox. */
export const OUTLINES_KEY = '0';
/** CSIM2, Plans and Jobs: the keys of the Jobs, the Fire teams, and the Tactician marks checkboxes. */
export const JOBS_KEY = 'H';
export const FIRE_TEAMS_KEY = 'K';
export const TACTICIAN_MARKS_KEY = 'J';

// ---------------------------------------------------------------------------------------------------------------
// Time

/** CSIM2, Fight: while a Tactical combat runs, 10 Time Units pass in a second at the Speed 1×. */
export const TIME_UNITS_A_SECOND = 10;

/** CSIM2, Fight, Run controls: the Speeds of the select, and the one it opens at. */
export const SPEEDS: readonly number[] = [0.1, 0.25, 0.5, 1, 2, 4, 8, 16];
export const OPENING_SPEED = 1;

export function speedLabel(speed: number): string {
  return `${speed}×`;
}

/**
 * CSIM2, End and replay: when the Tactical combat ends while it runs, and when the replay comes to the end, the Map
 * view plays on for 10 Time Units, here in Ticks.
 */
export const PLAY_ON_TIME = 10 * TIME_UNIT;

/**
 * CSIM2, Fight: how far a Tactical combat that runs has come after some milliseconds at a Speed: the whole Ticks that
 * passed, and what is left over toward the next one, a part of a Tick. `leftover` is what was left over
 * before, so that no time is lost between two frames.
 */
export function ticksOver(
  leftover: number,
  milliseconds: number,
  speed: number,
): { readonly ticks: number; readonly leftover: number } {
  const passed = leftover + (milliseconds / 1000) * TIME_UNITS_A_SECOND * TIME_UNIT * speed;
  const ticks = Math.max(0, Math.floor(passed / TICK));
  return { ticks, leftover: Math.max(0, passed - ticks * TICK) };
}

// ---------------------------------------------------------------------------------------------------------------
// Setup

/** CSIM2, Setup: the Seed field opens holding "1". */
export const OPENING_SEED = '1';

/**
 * CSIM2, Setup: what the Seed field holds once a Tactical combat is dropped: a Seed field that holds a whole number
 * holds the next one, e.g. "2" after "1", so that the next Tactical combat starts from other Tiles and goes otherwise.
 * Any other seed stays.
 */
export function seedAfter(seed: string): string {
  return /^\d+$/.test(seed) ? String(BigInt(seed) + 1n) : seed;
}

/** CSIM2, Run controls, Restart with new seed: the whole numbers from which the seed is drawn begin at 1. */
const NEW_SEED_MOST = 999_999;

/**
 * CSIM2, Run controls, Restart with new seed: a whole number drawn at random, other than the seed in force. `random` is
 * at least 0 and less than 1.
 */
export function newSeed(random: number, inForce: string): string {
  const drawn = 1 + Math.floor(random * NEW_SEED_MOST);
  return String(drawn) === inForce ? String((drawn % NEW_SEED_MOST) + 1) : String(drawn);
}

/** CSIM2, Setup: the line above Place while the Combat map shown is not a valid Combat map. */
export const INVALID_MAP_LINE = 'This Combat map is not valid, so no Tactical combat is fought on it.';

/**
 * CSIM2, Combat panel: what the Map view shows of the Combat map of a Tactical combat: its Pieces, which of its Doors
 * are Open Doors, so that what the Combatants walk through is seen open, and which Voxel columns are broken. `pieces`
 * are the kinds of Piece and the PieceMaterials of the Game build.
 *
 * `kept` is what was shown before of the same Tactical combat, or null. Its Combat map is shown on where the state
 * holds the same Combat map as another copy, e.g. the state after Begin holds a copy of that of the placement, so that
 * what is kept for the Combat map shown, e.g. the shapes of its Pieces, is not made again at its first Blast.
 */
export function shownMapOf(
  state: TacticalCombatState,
  pieces: PieceCatalog,
  kept: MapShown | null = null,
): MapShown {
  const map =
    kept !== null &&
    kept.pieces === pieces &&
    (kept.map === state.map || (kept.map.id === state.map.id && sameCombatMap(kept.map, state.map)))
      ? kept.map
      : state.map;
  return mapShown(map, pieces, state.openDoors, state.broken);
}

/**
 * CSIM2, Drawing of the Pieces: how many Voxel columns of the Pieces of a Tactical combat are broken. They only break,
 * so two states of one Tactical combat with as many have the same ones broken.
 */
export function brokenColumnCount(state: TacticalCombatState): number {
  return state.broken.reduce((sum, piece) => sum + piece.columns.length, 0);
}

// ---------------------------------------------------------------------------------------------------------------
// Lines and labels

const MINUS = '−';

/** A value in hundredths with two decimal places, e.g. 82 as "0.82" and −12 as "−0.12". */
export function hundredthsText(hundredths: number): string {
  const size = Math.abs(Math.round(hundredths));
  return `${hundredths < 0 ? MINUS : ''}${Math.trunc(size / 100)}.${String(size % 100).padStart(2, '0')}`;
}

/** Points held in hundredths, as they are: whole where they are whole, e.g. 900 as "9" and 850 as "8.5". */
export function pointsText(hundredths: number): string {
  const text = hundredthsText(hundredths);
  return text.endsWith('.00') ? text.slice(0, -3) : text.endsWith('0') ? text.slice(0, -1) : text;
}

/** A share of 1000 as a percentage with one decimal place, e.g. 266 as "26.6%". */
export function thousandthsText(thousandths: number): string {
  return `${Math.trunc(thousandths / 10)}.${thousandths % 10}%`;
}

/** CSIM2, Fight: a Tile is named by its column and its row, counted from 1 from the west and from the north. */
export function tileName(tile: TilePosition): string {
  return `(${tile.x + 1}, ${tile.y + 1})`;
}

export const nameOf = (state: TacticalCombatState, id: string): string =>
  state.combatants.find((combatant) => combatant.id === id)?.name ?? id;

export const ableToFight = (combatant: TacticalCombatant): boolean => combatant.condition === 'ableToFight';

/** The display name of an Explosive of a Tactical combat, e.g. "Frag grenade"; its identifier where it has none. */
export const explosiveName = (state: TacticalCombatState, id: string): string =>
  state.explosives.find((explosive) => explosive.id === id)?.name ?? id;

/** An Explosive as a line names one of it, e.g. "a Frag grenade" or "an Incendiary grenade". */
export function explosiveText(state: TacticalCombatState, id: string): string {
  const name = explosiveName(state, id);
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
}

const deliveryOf = (state: TacticalCombatState, id: string): Delivery =>
  state.explosives.find((explosive) => explosive.id === id)?.delivery ?? 'thrown';

/**
 * CSIM2, Log lines, Release: what a Combatant does with an Explosive by its `delivery`, as the line of a Release that
 * took effect says it, e.g. "throws", and as the line of a Combatant says it over its Release, e.g. "Throws".
 */
const RELEASE_VERBS: Readonly<Record<Delivery, { readonly done: string; readonly doing: string }>> = {
  thrown: { done: 'throws', doing: 'Throws' },
  launched: { done: 'launches', doing: 'Launches' },
  set: { done: 'sets', doing: 'Sets' },
};

/** A time in whole Time Units, rounded down, e.g. "123" for 1,234 Ticks. */
export const wholeTimeUnits = (time: number): string => groupDigits(timeUnitsOf(time));

/** A time held in Ticks, in Time Units with one decimal place where it has one, e.g. "10" or "8.5". */
export const timeUnitsText = (ticks: number): string => pointsText(ticks * 10);

/**
 * CSIM2, Layout, Run controls, Time line: the time of the Tactical combat, e.g. "123 TU": while it runs, in whole Time
 * Units, and while it is paused to the Tick, e.g. "123.4 TU", since a step may let a single Tick pass.
 */
export function timeLine(time: number, running: boolean): string {
  return `${running ? wholeTimeUnits(time) : timeUnitsText(time)} TU`;
}

/**
 * CSIM2, Fight, Phase: the Phase under way in a Turn-based Tactical combat and its Combat round, e.g.
 * "Combat round 3 · Agents' phase"; null in a Simultaneous one, which has none.
 */
export function phaseLine({ turn }: Pick<TacticalCombatState, 'turn'>): string | null {
  return turn === null ? null : phaseText(turn);
}

export const phaseText = ({ side, number }: { readonly side: Side; readonly number: number }): string =>
  `Combat round ${Math.ceil(number / 2)} · ${side === 'agents' ? "Agents' phase" : "Enemies' phase"}`;

/**
 * CSIM2, Fight, End Phase: why the button is disabled, e.g. since the Tactical AI plays the side that acts; null
 * while whoever plays that side may end its Phase.
 */
export function endPhaseDisabledReason({ turn, stage, aiOn }: TacticalCombatState): string | null {
  if (turn === null || stage !== 'fight') {
    return 'No Phase is under way';
  }
  if (aiOn[turn.side]) {
    return `The AI plays the ${SIDE_NAMES[turn.side]}. Untick "AI plays this side" to play it by hand`;
  }
  return turn.ended ? 'The Phase has ended' : null;
}

/**
 * CSIM2, Fight, Combatants: the Time left of a Combatant Able to fight in a Turn-based Tactical combat, e.g. "12.6 TU";
 * null for any other Combatant, and in a Simultaneous Tactical combat.
 */
export function timeLeftLine(state: TacticalCombatState, combatant: TacticalCombatant): string | null {
  return state.turn === null || !ableToFight(combatant)
    ? null
    : `${timeUnitsText(combatant.timeLeft ?? 0)} TU`;
}

/**
 * CSIM2, Fight, Selected Combatant: the Time left of a Combatant beside the time that each has in a Phase, e.g.
 * "Time left 12.6 / 50 TU"; null where `timeLeftLine` is null.
 */
export function timeLeftOfWholeLine(state: TacticalCombatState, combatant: TacticalCombatant): string | null {
  return timeLeftLine(state, combatant) === null
    ? null
    : `Time left ${timeUnitsText(combatant.timeLeft ?? 0)} / ${timeUnitsText(state.rules.phaseTime)} TU`;
}

/** CSIM2, Fight, Combatants: current Health over the most they can have, e.g. "24 / 50". */
export function healthLine(combatant: TacticalCombatant): string {
  return `${pointsText(combatant.healthHundredths)} / ${pointsText(combatant.mostHealthHundredths)}`;
}

/** CSIM2, Fight, Combatants: the current armor while the Combatant has any, e.g. "+5". */
export function armorLine(combatant: TacticalCombatant): string | null {
  return combatant.currentArmor > 0 ? `+${combatant.currentArmor}` : null;
}

/** CSIM2, Fight, Combatants: what a Combatant that is not Able to fight reads; null for one that is. */
export function conditionLine(combatant: TacticalCombatant): string | null {
  return combatant.condition === 'dead'
    ? 'Dead'
    : combatant.condition === 'incapacitated'
      ? combatant.unconscious
        ? HELD_BACK_NAMES.unconscious
        : 'Incapacitated'
      : null;
}

/** CSIM2, Fight, Combatants: what a Combatant does, e.g. "Aims at Soldier 2", or "Waits" while it does nothing. */
export function doingLine(state: TacticalCombatState, combatant: TacticalCombatant): string {
  const { action } = combatant;
  switch (action?.kind) {
    case undefined:
      return 'Waits';
    case 'step':
      return `Steps to ${tileName(action.to)}`;
    case 'rotation':
      return `Rotates to ${FACING_NAMES[action.to]}`;
    case 'kneel':
      return 'Kneels';
    case 'standUp':
      return 'Stands up';
    case 'leanOut':
      return `Leans out to the ${action.to}`;
    case 'leanBack':
      return 'Leans back';
    case 'raise':
      return `Raises their weapon${action.to === 'atHip' ? ' to the hip' : ''}`;
    case 'lower':
      return `Lowers their weapon${action.to === 'atHip' ? ' to the hip' : ''}`;
    case 'refill':
      return 'Refills their Magazine';
    case 'aim':
      return `Aims at ${nameOf(state, action.target)}`;
    case 'fire':
      return `Fires at ${nameOf(state, action.target)}`;
    case 'recover':
      return 'Recovers';
    case 'blow':
      return `Strikes at ${nameOf(state, action.target)}`;
    case 'release':
      return `${RELEASE_VERBS[deliveryOf(state, action.explosive)].doing} ${explosiveText(state, action.explosive)}`;
  }
}

/** CSIM2, PoV view, Progress of the shot: what its head reads of a shot, and how much of the Aim has passed. */
export interface ShotProgress {
  readonly text: string;
  /** The share of the time of the Aim that has passed, from 0 to 1; null outside an Aim. */
  readonly aimed: number | null;
}

/**
 * CSIM2, PoV view, Progress of the shot: the Shot type with how much of its Aim has passed and how much is left, e.g.
 * "Aimed shot · 7 of 10 Ticks, 70% · 3 left, 30%", or with the Fire it makes, e.g. "Burst · Fire 2 of 3"; null
 * while the Combatant makes neither.
 */
export function shotProgress(state: TacticalCombatState, combatant: TacticalCombatant): ShotProgress | null {
  const { action } = combatant;
  if (action?.kind === 'aim') {
    const whole = action.ends - action.started;
    const passed = Math.min(whole, state.time - action.started);
    const percent = Math.round((passed / whole) * 100);
    return {
      text: `${SHOT_TYPE_NAMES[action.shotType]} · ${passed} of ${whole} Ticks, ${percent}% · ${whole - passed} left, ${100 - percent}%`,
      aimed: passed / whole,
    };
  }
  if (action?.kind === 'fire') {
    return {
      text: `${SHOT_TYPE_NAMES[action.shotType]} · Fire ${action.fire + 1} of ${state.rules.shotTypes[action.shotType].fires}`,
      aimed: null,
    };
  }
  return null;
}

/**
 * CSIM2, Fight: a Stance with what a Set Stance input says beside it, e.g. "Flank left", "Hold position at (12, 7)", or
 * "Advance to (12, 7)".
 */
export function stanceText(
  stance: Stance,
  said: { readonly tile?: TilePosition | null; readonly flank?: FlankSide | null } | null,
): string {
  const name = STANCE_NAMES[stance];
  const { tile = null, flank = null } = said ?? {};
  if (tile !== null) {
    return `${name} ${stance === 'holdPosition' ? 'at' : 'to'} ${tileName(tile)}`;
  }
  return flank === null ? name : `${name} ${flank}`;
}

/** CSIM2, Fight, Combatants: the Stance of a Combatant, followed by "set" where a Set Stance input gave it. */
export function stanceLine({ stance, stanceChoice, stanceGiven }: TacticalCombatant): string {
  return `${stanceText(stance, stance === stanceChoice ? stanceGiven : null)}${stanceChoice === null ? '' : ' set'}`;
}

/** CSIM2, Fight, Combatants: the Task of a Combatant Able to fight, e.g. "Overwatching"; null for any other Combatant. */
export const taskTag = (combatant: TacticalCombatant): string | null =>
  ableToFight(combatant) ? TASK_NAMES[combatant.task] : null;

/**
 * A Tactical order as a line names it, e.g. "Go to (12, 7), Standard step", "Shoot at Soldier 2, Aimed shot", or
 * "Face north, Kneeling, Lean east", where a Face names Kneeling and a Lean only where it asks for them.
 */
export function orderText(state: TacticalCombatState, order: TacticalOrderRequest): string {
  switch (order.kind) {
    case 'goTo':
      return `Go to ${tileName(order.tile)}, ${STEP_TYPE_NAMES[order.stepType]}`;
    case 'shoot':
      return `Shoot at ${nameOf(state, order.target)}, ${SHOT_TYPE_NAMES[order.shotType]}`;
    case 'strike':
      return `Strike at ${nameOf(state, order.target)}`;
    case 'reload':
      return 'Reload';
    case 'face':
      return `Face ${FACING_NAMES[order.facing]}${order.kneeling ? ', Kneeling' : ''}${order.lean === null ? '' : `, Lean ${order.lean}`}`;
    case 'bomb':
      return `Use explosive ${tileName(order.tile)} with ${explosiveText(state, order.explosive)}`;
  }
}

/**
 * CSIM2, Fight, Selected Combatant: its Tactical order, followed by "by hand" where an Order input gave it; a
 * Combatant without one has no Tactical order.
 */
export function orderLine(state: TacticalCombatState, combatant: TacticalCombatant): string {
  const { order } = combatant;
  return order === null
    ? 'No Tactical order'
    : `${orderText(state, order)}${order.by === 'input' ? ' by hand' : ''}`;
}

/** CSIM2, Fight, Selected Combatant: whether their weapon is lowered, at the hip, or raised. */
export function weaponStateLine({ carry }: TacticalCombatant): string {
  return carry === 'atHip' ? 'weapon at the hip' : `weapon ${carry}`;
}

/**
 * CSIM2, Fight, Selected Combatant: how many Fires the Magazine of a Combatant holds, how much of a Refill that is not
 * done yet they have made, and how many Spare rounds they have where these can run out, e.g. "Magazine 3 / 30 · Refill 45%
 * done · 60 Spare rounds"; null for somebody whose Weapon has no Magazine, e.g. a Knife.
 */
export const magazineLine = (combatant: TacticalCombatant): string | null =>
  combatant.handling.magazine === 0
    ? null
    : `Magazine ${magazineText(combatant)}${
        combatant.spareRounds === null ? '' : ` · ${combatant.spareRounds} Spare rounds`
      }`;

/** The same without the name of the Magazine, for a line that names it already, e.g. "3 / 30 · Refill 45% done". */
export function magazineText({ magazine, refilled, handling }: TacticalCombatant): string {
  const held = `${magazine} / ${handling.magazine}`;
  return refilled === 0
    ? held
    : `${held} · Refill ${Math.floor((100 * refilled) / handling.refillTime)}% done`;
}

/** A Lean as a line and a button name it, e.g. "Lean east". */
export const leanName = (lean: Direction): string => `Lean ${lean}`;

/**
 * CSIM2, Fight, Selected Combatant: how it holds its body: "Kneeling" while it is, and its Lean, e.g. "Lean east";
 * none for a Combatant that neither kneels nor leans.
 */
export function bodyLines(combatant: TacticalCombatant): string[] {
  return [
    ...(combatant.kneeling ? ['Kneeling'] : []),
    ...(combatant.lean === null ? [] : [leanName(combatant.lean)]),
  ];
}

/** TCOMBAT, Unsteadiness, as a readout gives it: with two decimal places, e.g. "Unsteadiness ×1.25". */
const unsteadinessText = (unsteadiness: number): string => `Unsteadiness ×${unsteadiness.toFixed(2)}`;

/**
 * CSIM2, Fight, Selected Combatant: the Spread of its weapon while that is settled on a target, and its Unsteadiness
 * while that is above 1, e.g. "Spread 7.8° · Unsteadiness ×1.25"; null with neither. `unsteadiness` is the
 * Unsteadiness the rules give it, or null where that is not known.
 */
export function steadinessLine(combatant: TacticalCombatant, unsteadiness: number | null): string | null {
  const parts = [
    ...(combatant.settled === null ? [] : [`Spread ${degreesText(combatant.settled.spread)}`]),
    ...(unsteadiness !== null && unsteadiness > 1 ? [unsteadinessText(unsteadiness)] : []),
  ];
  return parts.length === 0 ? null : parts.join(' · ');
}

/**
 * CSIM2, Symbols: the look of the Task symbol of a Combatant. Its colour tells what the Combatant does with their
 * weapon: Text while it is lowered, Warning while it is raised or at the hip and the Combatant attacks no one, and
 * Accent while they shoot or strike, i.e. over their Aim, their Fire, their Recover, and their Blow.
 */
export function taskSymbolLook(combatant: TacticalCombatant): {
  readonly colour: SymbolColour;
} {
  const kind = combatant.action?.kind;
  const attacks = kind === 'aim' || kind === 'fire' || kind === 'recover' || kind === 'blow';
  return {
    colour: attacks ? 'accent' : combatant.carry === 'lowered' ? 'text' : 'warning',
  };
}

/** What the legend or the Help dialog shows of a symbol in one of its looks. */
export interface SymbolLook {
  readonly key: string;
  readonly symbol: SymbolId;
  readonly colour: string;
  readonly opacity: number;
  readonly name: string;
}

/** CSIM2, Layout: the legend and the Help dialog show a Task symbol in each of its looks, and say what each tells. */
export const SYMBOL_LOOKS: readonly SymbolLook[] = [
  {
    key: 'lowered',
    symbol: TASK_SYMBOLS.advancing,
    colour: 'var(--text)',
    opacity: 1,
    name: 'Weapon lowered',
  },
  {
    key: 'raised',
    symbol: TASK_SYMBOLS.advancing,
    colour: 'var(--warning)',
    opacity: 1,
    name: 'Weapon raised or at the hip',
  },
  {
    key: 'shoots',
    symbol: TASK_SYMBOLS.advancing,
    colour: 'var(--accent)',
    opacity: 1,
    name: 'Shoots or strikes',
  },
];

/** CSIM2, Layout: the legend and the Help dialog show the symbol of each way in which a Combatant is held back. */
export const HELD_BACK_LOOKS: readonly SymbolLook[] = (
  [
    'ducking',
    'reloading',
    'freezing',
    'fleeing',
    'firingWildly',
    'unconscious',
  ] as const satisfies readonly HeldBack[]
).map((held) => ({
  key: held,
  symbol: HELD_BACK_SYMBOLS[held],
  colour: `var(--${HELD_BACK_COLOURS[held]})`,
  opacity: 1,
  name: HELD_BACK_NAMES[held],
}));

/** CSIM2, Layout: the legend and the Help dialog show what each Strain bar tells. */
export const BAR_LOOKS: readonly Pick<SymbolLook, 'key' | 'colour' | 'name'>[] = [
  { key: 'energy', colour: 'var(--beam)', name: 'Energy' },
  { key: 'winded', colour: 'var(--danger)', name: 'Energy while Winded' },
  { key: 'morale', colour: 'var(--text)', name: 'Morale damage' },
  { key: 'composure', colour: 'var(--warning)', name: 'Composure damage' },
  { key: 'stun', colour: 'var(--accent)', name: 'Stun' },
];

/** CSIM2, Layout: what the legend shows of the Time left bar of a Turn-based Tactical combat. */
export const TIME_LEFT_LOOK = { colour: 'var(--positive-bright)', name: 'Time left' } as const;

/** CSIM2, Fight, Sides and Selected Combatant: one button of a Stance; that of AI leaves it to the Tactical AI. */
export interface StanceButton {
  readonly key: string;
  readonly label: string;
  readonly tooltip: string | undefined;
  readonly stance: Stance | null;
  /** The side on which Flank goes round; null where the button names none. */
  readonly flank: FlankSide | null;
}

const stanceButton = (
  stance: Stance | null,
  tooltip?: string,
  flank: FlankSide | null = null,
): StanceButton => ({
  key: stance === null ? 'ai' : flank === null ? stance : `${stance}-${flank}`,
  label: stance === null ? 'AI' : stanceText(stance, { flank }),
  tooltip,
  stance,
  flank,
});

const goesRound = (flank: FlankSide): string =>
  `They go round the opponents on the ${flank}, as seen from where they stand, while the others of their Fire team shoot`;

/** CSIM2, Fight, Sides and Selected Combatant: the buttons of a Stance. */
export const STANCE_BUTTONS: readonly StanceButton[] = [
  stanceButton(null, 'The Tactical AI settles again what they do'),
  stanceButton('advance', 'They go at the opponents, and risk more than the Tactical AI would'),
  stanceButton('flank', goesRound('left'), 'left'),
  stanceButton('flank', goesRound('right'), 'right'),
  stanceButton('holdPosition', 'They take cover near where they stand, stay there, and shoot'),
  stanceButton('fallBack', 'They go back to the Starting area of their side'),
];

/**
 * CSIM2, Fight, Selected Combatant: one button that marks a Stance for the pointer, so that a click on a Tile gives the
 * Selection that Stance with that Tile.
 */
export interface StanceMarkButton {
  readonly stance: Stance;
  readonly label: string;
  readonly marked: boolean;
  readonly disabledReason: string | null;
  readonly tooltip: string;
}

/** What a click on a Tile has the Selection do while a Stance is marked; Flank names a side and no Tile. */
const STANCES_WITH_TILE: readonly {
  readonly stance: Stance;
  readonly label: string;
  readonly does: string;
}[] = [
  {
    stance: 'advance',
    label: 'Advance to…',
    does: 'go there, and then leaves them to the Tactical AI',
  },
  {
    stance: 'holdPosition',
    label: 'Hold position at…',
    does: 'take cover around it, stay there, and shoot',
  },
  { stance: 'fallBack', label: 'Fall back to…', does: 'go back there and stay' },
];

/**
 * CSIM2, Fight, Selected Combatant: the buttons that mark a Stance for the pointer. `marked` is the Stance marked.
 */
export function stanceMarkButtons(combatant: TacticalCombatant, marked: Stance | null): StanceMarkButton[] {
  return STANCES_WITH_TILE.map(({ stance, label, does }) => {
    const isMarked = marked === stance;
    return {
      stance,
      label,
      marked: isMarked,
      disabledReason: ableToFight(combatant) ? null : `${combatant.name} is not Able to fight`,
      tooltip: isMarked
        ? `${STANCE_NAMES[stance]} is marked: a click on a Tile has the Selection ${does}. Press again, or Escape, to take the mark away`
        : `Mark ${STANCE_NAMES[stance]}: a click on a Tile then has the Selection ${does}`,
    };
  });
}

/**
 * CSIM2, Fight, Selected Combatant: the Stance that is marked for the pointer: the one whose button was pressed,
 * `marked`, while the selected Combatant can be given it. Null without one.
 */
export function stanceMarked(
  state: TacticalCombatState | null,
  combatant: TacticalCombatant | null,
  marked: Stance | null,
): Stance | null {
  return state !== null &&
    state.stage === 'fight' &&
    combatant !== null &&
    ableToFight(combatant) &&
    stanceMarkButtons(combatant, marked).some((button) => button.marked)
    ? marked
    : null;
}

/**
 * CSIM2, Fight, Selected Combatant: the Set Stance input that gives each Combatant of the Selection Able to fight a
 * Stance: one for all of them, so that the Tactician plans for them at once. Null where none of them is Able to fight.
 */
export function stanceInput(
  group: readonly TacticalCombatant[],
  stance: Stance | null,
  said: { readonly tile?: TilePosition; readonly flank?: FlankSide } = {},
): TacticalInput | null {
  const combatants = group.filter(ableToFight).map(({ id }) => id);
  const [first] = combatants;
  if (first === undefined) {
    return null;
  }
  return {
    kind: 'setStance',
    ...(combatants.length === 1 ? { combatant: first } : { combatants }),
    stance,
    ...said,
  };
}

/**
 * CSIM2, Fight, Selected Combatant: the three buttons that set the Step type that a Go to by pointer names, each
 * named as the Glossary names its Step type.
 */
export const STEP_TYPE_BUTTONS: readonly { readonly stepType: StepType; readonly label: string }[] =
  STEP_TYPES.map((stepType) => ({ stepType, label: STEP_TYPE_NAMES[stepType] }));

/** CSIM2, Fight, Selected Combatant: the Step type in force when the screen opens. */
export const OPENING_STEP_TYPE: StepType = 'standard';

/**
 * CSIM2, Fight, Selected Combatant: the Shot type in force when the screen opens, and whenever the Weapon handling of
 * the selected Combatant does not offer the one marked: the Snap shot.
 */
export const OPENING_SHOT_TYPE: ShotType = 'snapShot';

/** CSIM2, Fight, Selected Combatant: what the button of a Hip shot tells of it, as a Combatant may have none. */
const FROM_HIP_TOOLTIP =
  '. It is made with the weapon at the hip, so it leaves lower than every other shot: over a Half-wall a Kneeling Combatant has none';

/**
 * CSIM2, Fight, Selected Combatant: the row of buttons that set the Shot type that a Shoot by pointer names: one for
 * each Shot type that the Weapon handling of the Combatant offers, each named as the Glossary names its Shot type, and
 * in a Turn-based Tactical combat followed by its Shot cost, e.g. "Snap shot · 5 TU".
 */
export function shotTypeButtons(combatant: TacticalCombatant): {
  readonly shotType: ShotType;
  readonly label: string;
  readonly tooltip: string;
}[] {
  const { shotTypes, shotCosts } = combatant.handling;
  return shotTypes.map((shotType, place) => {
    const name = SHOT_TYPE_NAMES[shotType];
    const cost = shotCosts?.[place];
    const tooltip = `A Shoot given by pointer names the ${name}`;
    const more = isFromHip(shotType) ? FROM_HIP_TOOLTIP : '';
    return cost === undefined
      ? { shotType, label: name, tooltip: `${tooltip}${more}` }
      : {
          shotType,
          label: `${name} · ${timeUnitsText(cost)} TU`,
          tooltip: `${tooltip}, which takes ${timeUnitsText(cost)} TU of the Combatant's Time left${more}`,
        };
  });
}

/**
 * CSIM2, Fight, Selected Combatant: the Shot type in force, which a Shoot by pointer names and whose button is marked:
 * the one that was marked last, or the Snap shot where the Weapon handling of the selected Combatant does not offer
 * that one.
 */
export function shotTypeInForce(combatant: TacticalCombatant | null, marked: ShotType): ShotType {
  return combatant === null || combatant.handling.shotTypes.includes(marked) ? marked : OPENING_SHOT_TYPE;
}

/**
 * CSIM2, Fight, Selected Combatant: what a click on an opponent has a Combatant do: shoot at it, by a Shot type, or
 * strike at it, while the Strike button is marked.
 */
export type AttackByPointer = ShotType | 'strike';

/** CSIM2, Fight, Selected Combatant: one of the five buttons that change the body of the Combatant. */
export interface BodyButton {
  /** Which button it is: Kneel, or the Lean toward a direction. */
  readonly key: 'kneel' | Direction;
  readonly label: string;
  readonly marked: boolean;
  /** Why it is disabled, or null where it is not. */
  readonly disabledReason: string | null;
  readonly tooltip: string;
  /** The Order input it makes: the Face with the Facing of the Combatant and the rest of its body as they are. */
  readonly input: TacticalInput;
}

/**
 * CSIM2, Fight, Selected Combatant, and Orders by pointer: the Facing and the body that a Face given by hand leaves as
 * they are: those the Combatant has, or, while it still has a Face that an Order input gave it, those that Face
 * names. So a Face given before the one before it is carried out adds to that one, e.g. Kneel and then Lean east,
 * pressed while the Tactical combat is paused, give the Face that is Kneeling with the Lean to the east.
 */
export function faceInForce(combatant: TacticalCombatant): {
  readonly facing: Facing;
  readonly kneeling: boolean;
  readonly lean: Direction | null;
} {
  const { order } = combatant;
  return order !== null && order.kind === 'face' && order.by === 'input'
    ? { facing: order.facing, kneeling: order.kneeling, lean: order.lean }
    : { facing: combatant.facing, kneeling: combatant.kneeling, lean: combatant.lean };
}

/**
 * CSIM2, Fight, Selected Combatant: the five buttons that change the body of the Combatant, each by the Order input
 * that gives it the Face with its Facing and the rest of its body as they are, see `faceInForce`: Kneel, which reads
 * Stand up and is marked while the Combatant is Kneeling, and Lean north, Lean east, Lean south, and Lean west, of
 * which the one of the Lean it has is marked and takes that Lean away. A Lean button is disabled where `outlook`, the
 * outlook of the Combatant on its Tile, says that the rules allow no Lean out that way; without an outlook none is.
 */
export function bodyButtons(
  combatant: TacticalCombatant,
  outlook: TacticalOutlook | null,
  costs: Pick<TacticalRules, 'kneelTime' | 'standUpTime' | 'leanTime'> | null = null,
): BodyButton[] {
  // In a Turn-based Tactical combat, whose rules are `costs`: what of its Time left it takes.
  const taking = (time: number | undefined): string =>
    time === undefined ? '' : `, which takes ${timeUnitsText(time)} TU of their Time left`;
  const unable = ableToFight(combatant) ? null : `${combatant.name} is not Able to fight`;
  const rest = faceInForce(combatant);
  const face = (kneeling: boolean, lean: Direction | null): TacticalInput => ({
    kind: 'order',
    combatant: combatant.id,
    order: { kind: 'face', facing: rest.facing, kneeling, lean },
  });
  return [
    {
      key: 'kneel',
      label: combatant.kneeling ? 'Stand up' : 'Kneel',
      marked: combatant.kneeling,
      disabledReason: unable,
      tooltip: combatant.kneeling
        ? `Give the Combatant the Face in which they are not Kneeling, with their Facing and their Lean as they are${taking(costs?.standUpTime)}`
        : `Give the Combatant the Face in which they are Kneeling, with their Facing and their Lean as they are${taking(costs?.kneelTime)}`,
      input: face(!combatant.kneeling, rest.lean),
    },
    ...DIRECTIONS.map((direction): BodyButton => {
      const has = combatant.lean === direction;
      const allowed = has || outlook === null || outlook.sides[direction].leanOut;
      return {
        key: direction,
        label: leanName(direction),
        marked: has,
        disabledReason:
          unable ?? (allowed ? null : `The rules allow no Lean out to the ${direction} from this Tile`),
        tooltip: `${
          has
            ? 'Give the Combatant the Face without a Lean, with their Facing as it is'
            : `Give the Combatant the Face with the Lean to the ${direction}, with their Facing as it is`
        }${taking(costs?.leanTime)}`,
        input: face(rest.kneeling, has ? null : direction),
      };
    }),
  ];
}

/** CSIM2, Fight, Selected Combatant: the tooltip of Strike, in a Turn-based Tactical combat with what a Blow takes. */
export const strikeTooltip = ({ turn, rules }: TacticalCombatState): string =>
  `A click that would give a Shoot gives a Strike, which reaches an opponent beside the Combatant${turn === null ? '' : ` and takes ${timeUnitsText(rules.blowTime)} TU of the Combatant's Time left`}`;

/**
 * CSIM2, Fight, Selected Combatant: the Reload button, which gives the Combatant the Reload at once, in a Turn-based
 * Tactical combat with what that takes.
 */
export function reloadButton(
  { turn }: TacticalCombatState,
  combatant: TacticalCombatant,
): Pick<ExplosiveButton, 'label' | 'disabledReason' | 'tooltip'> {
  const { handling, magazine, refilled, spareRounds, name } = combatant;
  const may = mayReload(combatant);
  const time = `${timeUnitsText(reloadTime(handling, magazine, refilled, spareRounds))} TU`;
  const taking =
    turn === null ? time : `${time} of the Combatant's Time left, and what is left of it in their next Phase`;
  return {
    label: turn === null || !may ? 'Reload' : `Reload · ${time}`,
    disabledReason: !ableToFight(combatant)
      ? `${name} is not Able to fight`
      : handling.magazine === 0
        ? 'Their Weapon has no Magazine'
        : magazine >= handling.magazine
          ? 'The Magazine is full'
          : may
            ? null
            : `${name} has no Spare rounds left`,
    tooltip: `The Combatant fills the Magazine of their weapon again, which takes ${taking}`,
  };
}

/** CSIM2, Fight, Selected Combatant: one button of the last row: an Explosive the Combatant carries. */
export interface ExplosiveButton {
  /** The identifier of the Explosive. */
  readonly explosive: string;
  /** The `name` of the Explosive and how many of it the Combatant carries, e.g. "Frag grenade ×2". */
  readonly label: string;
  /** Whether its Explosive is marked for a Use explosive by pointer. */
  readonly marked: boolean;
  readonly disabledReason: string | null;
  readonly tooltip: string;
}

/** CSIM2, Orders by pointer, Use explosive: the Order input that gives a Combatant the Use explosive with an Explosive at a Tile. */
export function useExplosiveInput(combatant: string, explosive: string, tile: TilePosition): TacticalInput {
  return { kind: 'order', combatant, order: { kind: 'bomb', explosive, tile } };
}

/**
 * CSIM2, Fight, Selected Combatant: the last row of buttons, one for each Explosive the Combatant carries, in the
 * order of the Explosives of the Tactical combat. Each marks its Explosive for a Use explosive by pointer, and takes the mark
 * away when it is pressed again; `marked` is the Explosive marked.
 */
export function explosiveButtons(
  state: TacticalCombatState,
  combatant: TacticalCombatant,
  marked: string | null,
): ExplosiveButton[] {
  const unable = !ableToFight(combatant)
    ? `${combatant.name} is not Able to fight`
    : combatant.released === true
      ? `${combatant.name} has sent an Explosive in this Phase already`
      : null;
  return state.explosives.flatMap((explosive): ExplosiveButton[] => {
    const count = combatant.explosives[explosive.id] ?? 0;
    if (count <= 0) {
      return [];
    }
    const set = explosive.delivery === 'set';
    const isMarked = marked === explosive.id;
    const taking =
      state.turn === null
        ? ''
        : `. Its Release takes ${timeUnitsText(explosive.releaseTime)} TU of the Time left of the Combatant, which makes at most one in a Phase`;
    // Set: the Explosive is set on the Tile the Combatant stands on, so a click on another Tile sends it there first.
    const click = set
      ? 'a click on the Tile the Combatant stands on gives them the Use explosive with it there, and a click on another Tile gives them the Go to that Tile and then the Use explosive'
      : 'a click on a Tile gives the Combatant the Use explosive with it at that Tile';
    return [
      {
        explosive: explosive.id,
        label: `${explosive.name} ×${count}`,
        marked: isMarked,
        disabledReason: unable,
        tooltip: isMarked
          ? `The ${explosive.name} is marked: ${click}. Press again, or Escape, to take the mark away${taking}`
          : `Mark the ${explosive.name}: the Map view then shows what its Blast would do at the Tile under the pointer, and ${click}${taking}`,
      },
    ];
  });
}

/**
 * CSIM2, Fight, Selected Combatant: the Explosive that is marked for a Use explosive by pointer: the one whose button was
 * pressed, `marked`, while the fight goes on and the selected Combatant is Able to fight and carries it. Null without
 * one, e.g. once the Combatant has made the Release of the last it carried.
 */
export function explosiveMarked(
  state: TacticalCombatState | null,
  combatant: TacticalCombatant | null,
  marked: string | null,
): string | null {
  if (state === null || state.stage !== 'fight' || combatant === null || marked === null) {
    return null;
  }
  if (combatant.released === true) {
    // TCOMBAT, Release: it makes no other in this Phase.
    return null;
  }
  const explosive = state.explosives.find((item) => item.id === marked);
  return explosive !== undefined && ableToFight(combatant) && (combatant.explosives[marked] ?? 0) > 0
    ? marked
    : null;
}

/**
 * CSIM2, Orders by pointer, Set: the Use explosive that a set by pointer waits to give: the Combatant, the Explosive whose
 * `delivery` is `set`, and the Tile on which it is set.
 */
export interface WaitingUseExplosive {
  readonly combatant: string;
  readonly explosive: string;
  readonly tile: TilePosition;
}

/** Whether an Explosive is set on the Tile its Combatant stands on, by its `delivery`. */
export const isSet = (state: TacticalCombatState, explosive: string): boolean =>
  state.explosives.find((item) => item.id === explosive)?.delivery === 'set';

/**
 * CSIM2, Orders by pointer, Use explosive and Set: the Order input a click on a Tile makes while an Explosive is marked, and
 * the Use explosive it leaves waiting. It is the Use explosive with that Explosive at that Tile, but for an Explosive whose `delivery` is
 * `set` on another Tile than the one the Combatant stands on: then it is the Go to that Tile with the Step type
 * marked, and the Use explosive waits until the Combatant stands there.
 */
export function explosiveClick(
  state: TacticalCombatState,
  combatant: TacticalCombatant,
  explosive: string,
  tile: TilePosition,
  stepType: StepType,
): { readonly input: TacticalInput; readonly waiting: WaitingUseExplosive | null } {
  return isSet(state, explosive) && !sameTile(combatant.tile, tile)
    ? {
        input: { kind: 'order', combatant: combatant.id, order: { kind: 'goTo', tile, stepType } },
        waiting: { combatant: combatant.id, explosive, tile },
      }
    : { input: useExplosiveInput(combatant.id, explosive, tile), waiting: null };
}

/**
 * CSIM2, Orders by pointer, Set: what becomes of a waiting Use explosive in a state of the fight. Once the Combatant stands on
 * the Tile with no Tactical order that an Order input gave it, it is given the Use explosive, by `input`, and waits no more.
 * So it is already while the Step of its Go to onto that Tile is under way: a Step is never broken off, so the Use explosive
 * starts once it has taken effect, before the Tactical AI of its side could decide for the Combatant and take it
 * elsewhere between two states the screen shows. While the rest of its Go to that Tile is under way it waits on. It is
 * dropped once its Go to ended on another Tile, once it steps off the Tile, once it has another Tactical order that an
 * Order input gave it, and once it is no longer Able to fight, carries none of the Explosive, or the fight is over.
 * Another Order input for the Combatant drops it too; see `dropsWaitingUseExplosive`.
 */
export function waitingUseExplosiveNow(
  state: TacticalCombatState,
  waiting: WaitingUseExplosive,
): { readonly input: TacticalInput | null; readonly waiting: WaitingUseExplosive | null } {
  const combatant = state.combatants.find((item) => item.id === waiting.combatant);
  if (
    state.stage !== 'fight' ||
    combatant === undefined ||
    !ableToFight(combatant) ||
    (combatant.explosives[waiting.explosive] ?? 0) <= 0
  ) {
    return { input: null, waiting: null };
  }
  const { order, action } = combatant;
  const useExplosive = {
    input: useExplosiveInput(combatant.id, waiting.explosive, waiting.tile),
    waiting: null,
  };
  const stepping = action?.kind === 'step' ? action.to : null;
  if (order !== null && order.by === 'input') {
    if (order.kind !== 'goTo' || !sameTile(order.tile, waiting.tile)) {
      return { input: null, waiting: null };
    }
    return stepping !== null && sameTile(stepping, waiting.tile) ? useExplosive : { input: null, waiting };
  }
  return sameTile(combatant.tile, waiting.tile) && stepping === null
    ? useExplosive
    : { input: null, waiting: null };
}

/** CSIM2, Orders by pointer, Set: whether a Tactical input drops a waiting Use explosive: an Order input for its Combatant. */
export function dropsWaitingUseExplosive(waiting: WaitingUseExplosive, input: TacticalInput): boolean {
  return input.kind === 'order' && input.combatant === waiting.combatant;
}

/**
 * CSIM2, Orders by pointer, Blast: the state in which the Blast of a set Explosive is asked for a Tile the Combatant
 * does not stand on: the state as though it stood there, with no Tactical action under way. It is frozen whole, so that
 * the Session takes it with no copy of what it shares with `state`, e.g. its Combat map, at each Tile pointed at.
 */
export function standingOn(
  state: TacticalCombatState,
  combatant: string,
  tile: TilePosition,
): TacticalCombatState {
  return deepFreezeWhole({
    ...state,
    combatants: state.combatants.map((item) =>
      item.id === combatant ? { ...item, tile, action: null } : item,
    ),
  });
}

/** CSIM2, Fight, Selected Combatant: the Use explosive a set by pointer waits to give follows its Tactical order. */
export function waitingUseExplosiveLine(
  state: TacticalCombatState,
  waiting: WaitingUseExplosive | null,
  combatant: string,
): string | null {
  return waiting === null || waiting.combatant !== combatant
    ? null
    : `then ${explosiveName(state, waiting.explosive)}`;
}

/** CSIM2, Orders by pointer, Blast: the readout of the Blast that a Use explosive would bring, in Warning where `refused`. */
export interface BlastReadout {
  readonly text: string;
  /** Whether the rules would not let the Explosive be sent there, of which the text says why. */
  readonly refused: boolean;
}

/** CSIM2, Orders by pointer, Blast: the tooltip of the readout says what it holds and what the Map view shows. */
export const BLAST_HELP =
  'What the Blast of the marked Explosive would do at the Tile under the pointer, or at the Tile the selected Combatant stands on: the Pieces that would fall or break, each Combatant it would harm with their damage outcome and their Stun, and the Tiles that would burn. A thrown Explosive may come down on another Tile near it, the further off the longer the throw and the lower the throwing accuracy. On the Map view, the ring in Accent marks how far the Blast would break Voxel columns and the thinner ring in Danger how far it would harm Combatants; each Voxel column that would break is tinted in Danger, and each Tile that would burn in Warning. Where the rules would not let the Explosive be sent there, the readout says why.';

/**
 * CSIM2, Orders by pointer, Blast: the readout names the Explosive and the Tile, and says what the Blast would do,
 * e.g. "Frag grenade at (12, 7): 3 Pieces fall, 2 more break · Soldier 2 −28 · Agent 3 −6", each number the damage
 * outcome of that Combatant, with the Stun the Blast would add to it, e.g. "Soldier 2 −28, Stun +12", or "Soldier 2
 * Stun +30" for one it would only stun, followed by the Tiles that would burn, e.g. "9 Tiles burn"; ": no harm" where
 * it would do none of them. Where the rules would not let the Explosive be sent there, it says why.
 */
export function blastReadout(
  state: TacticalCombatState,
  explosive: string,
  tile: TilePosition,
  blast: TacticalBlast,
): BlastReadout {
  if (!blast.allowed) {
    return { text: blast.message, refused: true };
  }
  const fell = blast.pieces.filter((piece) => piece.falls).length;
  const pieces = piecesText(fell, blast.pieces.length - fell);
  const burning = tilesBurnText(blast.burning.length);
  const parts = [
    ...(pieces === null ? [] : [pieces]),
    ...blast.harmed.map(
      (harm) =>
        `${nameOf(state, harm.combatant)} ${[
          ...(harm.damage > 0 ? [`${MINUS}${harm.damage}`] : []),
          ...(harm.stun > 0 ? [stunText(harm.stun)] : []),
        ].join(', ')}`,
    ),
    ...(burning === null ? [] : [burning]),
  ];
  return {
    text: `${explosiveName(state, explosive)} at ${tileName(tile)}: ${parts.length === 0 ? 'no harm' : parts.join(' · ')}`,
    refused: false,
  };
}

/** Orders by pointer, Blast: a Voxel column that would break is tinted by a box this much larger than it is drawn. */
const PREVIEW_MARGIN = 0.03;

/**
 * CSIM2, Orders by pointer, Blast: what the Map view shows of the Blast that a Use explosive with an Explosive would bring;
 * null where the rules would not let the Explosive be sent there, where the Map view shows no ring.
 */
export function blastPreviewOf(
  state: TacticalCombatState,
  pieces: PieceCatalog,
  explosive: string,
  blast: TacticalBlast,
): BlastPreview | null {
  const sent = state.explosives.find((item) => item.id === explosive);
  if (!blast.allowed || sent === undefined) {
    return null;
  }
  const point = scenePointOfVoxels(blast.blastPoint);
  const shown = shownMapOf(state, pieces);
  return {
    at: { x: point.x, z: point.z },
    breachRadius: sent.breachRadius / 100,
    blastRadius: sent.blastRadius / 100,
    columns: blast.pieces.flatMap((piece) =>
      columnBoxes(shown, piece).map((box) => ({
        x: box.x,
        y: box.y,
        z: box.z,
        sizeX: box.sizeX + PREVIEW_MARGIN,
        sizeY: box.sizeY + PREVIEW_MARGIN,
        sizeZ: box.sizeZ + PREVIEW_MARGIN,
        turn: 0,
        pitch: 0,
      })),
    ),
    burning: blast.burning,
  };
}

/**
 * CSIM2, Fight, Sides: whether a Stance button of a side is marked: that of the Stance that every Combatant of the
 * side Able to fight has, and AI while the Stance of each of them is left to the Tactical AI.
 */
export function sideStanceButtonMarked(
  state: TacticalCombatState,
  side: Side,
  button: StanceButton,
): boolean {
  const own = state.combatants.filter((combatant) => combatant.side === side && ableToFight(combatant));
  return own.length > 0 && own.every((combatant) => stanceButtonMarked(combatant, button));
}

/**
 * CSIM2, Fight, Selected Combatant: whether a Stance button is marked: that of the Stance in force, with the side on
 * which it goes round where the button names one, and AI while the Stance is left to the Tactical AI.
 */
export function stanceButtonMarked(combatant: TacticalCombatant, { stance, flank }: StanceButton): boolean {
  return stance === null
    ? combatant.stanceChoice === null
    : combatant.stance === stance && (flank === null || combatant.stanceGiven?.flank === flank);
}

export type RotateSide = 'left' | 'right';

/** CSIM2, Placement: the Facing 45° to the left or to the right of another, seen from above. */
export function facingToThe(side: RotateSide, facing: Facing): Facing {
  return rotatedFacing(facing, side === 'left' ? -1 : 1);
}

/** The name of a Shot type without "shot", as a readout names it, e.g. "Snap", "Aimed", or "Burst". */
const shotWord = (shotType: ShotType): string => SHOT_TYPE_NAMES[shotType].replace(' shot', '');

/**
 * CSIM2, Orders by pointer, Outlook: the Hit chance of a shot, for a Shot type of several Fires that of its first and
 * of its last, e.g. "Snap 26.6%" or "Burst 26.6% to 9.1%", and with `costs` its Shot cost, e.g. "Snap 26.6% for 5 TU".
 */
function shotChances(shot: TacticalShotOption, costs: boolean): string {
  const first = shot.fires[0];
  const last = shot.fires.at(-1);
  if (first === undefined || last === undefined) {
    return shotWord(shot.shotType);
  }
  const chances =
    shot.fires.length === 1
      ? thousandthsText(first.hitChance)
      : `${thousandthsText(first.hitChance)} to ${thousandthsText(last.hitChance)}`;
  return `${shotWord(shot.shotType)} ${chances}${costs ? ` for ${timeUnitsText(shot.time)} TU` : ''}`;
}

/**
 * CSIM2, Orders by pointer, Path: the time of the Path of a Go to in Ticks, e.g. "Go to: 137 Ticks", and in a Turn-based
 * Tactical combat what of the Time left `left` it takes, e.g. "Go to: 13.7 of 50 TU", or that it ends on the way.
 */
export function goToLine(time: number, left: number | null = null): string {
  if (left !== null) {
    return time <= left
      ? `Go to: ${timeUnitsText(time)} of ${timeUnitsText(left)} TU`
      : `Go to: ${timeUnitsText(time)} TU, Time left ${timeUnitsText(left)} TU, so it stops on the way`;
  }
  return `Go to: ${groupDigits(time)} ${time === 1 ? 'Tick' : 'Ticks'}`;
}

/**
 * CSIM2, Orders by pointer, Outlook: a Combatant of the other side with a Line of fire to the selected Combatant on
 * the Tile, or to which that one would have a Line of fire from it: the share of the body of the selected Combatant
 * that it would see, "not facing it" where the Tile does not lie in front of it, and the Hit chance of each shot the
 * selected Combatant would have at it from the Tile, e.g. "Soldier 2: sees 45% of Agent 1, not facing it · Hip
 * 12.4% · Snap 26.6% · Aimed 41.0% · Burst 26.6% to 9.1%". A Combatant with no Line of fire to the selected one, for
 * which `sighting` is null, sees 0% of it. `known` is what stands before the shots at one that the side of the
 * selected Combatant has not Spotted; see `knownAs`.
 */
export function sightingLine(
  name: string,
  selectedName: string,
  sighting: TacticalSighting | null,
  shots: readonly TacticalShotOption[],
  known: string | null = null,
  costs = false,
): string {
  const share = sighting === null ? 0 : Math.round(sighting.share * 100);
  const outside = sighting !== null && !sighting.inFrontOfIt ? ', not facing them' : '';
  const chances = shots.map((shot) => ` · ${shotChances(shot, costs)}`);
  return `${name}: sees ${share}% of ${selectedName}${outside}${known === null ? '' : ` · ${known}`}${chances.join('')}`;
}

/**
 * CSIM2, Orders by pointer, Outlook: what the side of the selected Combatant knows of one that it has not Spotted: the
 * Tile on which its Contact shows it, at which the shots are, or that it has no Contact of it, so that no shot is. Null
 * for one that is Spotted.
 */
export function knownAs(
  combatant: Pick<TacticalCombatant, 'spotted' | 'contact'> | undefined,
): string | null {
  return combatant === undefined || combatant.spotted
    ? null
    : combatant.contact === null
      ? 'no Contact'
      : `Contact at ${tileName(combatant.contact.tile)}`;
}

/**
 * CSIM2, Orders by pointer, Outlook: the heading over the readout names the other side and the Tile, e.g. "Enemies'
 * side with a Line of fire at Tile (12, 30)".
 */
export function outlookHeading(side: Side, tile: TilePosition): string {
  return `${SIDE_NAMES[otherSide(side)]} with a Line of fire at Tile ${tileName(tile)}`;
}

/** CSIM2, Orders by pointer, Outlook: the tooltip of the heading says what a line holds. */
export const OUTLOOK_HELP =
  'Each Combatant of the other side who would have a Line of fire to the selected Combatant on this Tile, or to whom the selected Combatant would have one from it: the share of the body of the selected Combatant that the other would see, "not facing them" where the Tile does not lie in front of the other, and the Hit chance of each shot the selected Combatant would have at the other from the Tile, for a Shot type of several Fires that of its first and of its last. A Hip shot leaves lower than every other shot, so it is missing where cover stops it, e.g. a Half-wall before a Kneeling Combatant. Of one who is not Spotted, the line names the Tile on which their Contact shows them, at which the shots would be, or says that the side of the selected Combatant has no Contact of them. The Tile is the one under the pointer, or the one the selected Combatant stands on.';

/**
 * CSIM2, Orders by pointer, Outlook: the lines of the outlook of a Tile: one for each Combatant of the other side
 * that would have a Line of fire to the selected Combatant on it, and then one for each other to which the selected
 * Combatant would have a Line of fire from it.
 */
export function outlookLines(
  state: TacticalCombatState,
  selected: string,
  outlook: TacticalOutlook,
  shots: readonly TacticalShotOption[],
): string[] {
  const selectedName = nameOf(state, selected);
  const shotsAt = (id: string): TacticalShotOption[] => shots.filter((shot) => shot.target === id);
  const sighted = new Set(outlook.sighted.map((sighting) => sighting.combatant));
  const unsighted = [...new Set(shots.map((shot) => shot.target))].filter((id) => !sighted.has(id));
  const line = (id: string, sighting: TacticalSighting | null): string =>
    sightingLine(
      nameOf(state, id),
      selectedName,
      sighting,
      shotsAt(id),
      knownAs(state.combatants.find((combatant) => combatant.id === id)),
      state.turn !== null,
    );
  return [
    ...outlook.sighted.map((sighting) => line(sighting.combatant, sighting)),
    ...unsighted.map((id) => line(id, null)),
  ];
}

/** CSIM2, Placement: the help line of the part. */
export const PLACEMENT_HELP_LINE =
  'Drag a Combatant to a Tile of the Starting area of their side. Right-click a Tile to face it.';

/** CSIM2, Orders by pointer: the help line of the readouts. */
export const ORDERS_HELP_LINE =
  "Click a Combatant to make them the Selection alone. Shift-click a Combatant, or their row, to add them to the Selection or take them out; each Combatant of the Selection stands in a ring, and the selected Combatant in a thicker one. With Orders by pointer on, the Selection is given Tactical orders. Drag with the left mouse button to draw a Selection box: the Combatants of one side whose figures stand in it become the Selection, the Agents' side first, or join it with Shift held. Drag with the middle mouse button to move the camera. Click a Tile to send the Selection there, so that it gathers around that Tile, by the Step type whose button is marked in the Selected Combatant part. Right-click a Tile to have each Combatant of the Selection face it, with their body as it is, or a Combatant of the other side to have each shoot at that opponent, by the Shot type whose button is marked there, or, while Strike is marked, strike at that opponent where that opponent stands beside them. The Stance buttons and Cancel order act for each Combatant of the Selection. Advance to…, Hold position at…, and Fall back to… mark a Stance, and a click on a Tile gives the Selection that Stance with that Tile and takes the mark away, whether or not Orders by pointer is on; the Tactician then plans for the others around what the Selection was told, and the Go to marks show the way of each at once, also while the fight is paused. Kneel, which reads Stand up while the Combatant is Kneeling, and the four Lean buttons change the body of the selected Combatant, each by the Face with their Facing as it is; the button of the Lean they have takes that Lean away.";

/** CSIM2, Orders by pointer, Use explosive and Blast: the help line of the Explosive buttons and of the Use explosive by pointer. */
export const EXPLOSIVES_HELP_LINE =
  'The last row of buttons in the Selected Combatant part has one for each Explosive the selected Combatant carries, with how many they carry. Each button marks its Explosive: the Map view then shows what its Blast would do at the Tile under the pointer, and a click on a Tile gives the Combatant the Use explosive with it at that Tile and takes the mark away, whether or not Orders by pointer is on. An Explosive that is set, e.g. a C4 charge, is set on the Tile the Combatant stands on: a click on another Tile sends the Combatant there first, its Blast is shown as though the Combatant stood there, and the Combatant sets it once they stand on that Tile; another order drops that Use explosive. The ring in Accent marks how far the Blast would break Voxel columns, and the thinner ring in Danger how far it would harm Combatants. Each Voxel column that would break is tinted in Danger, and each Tile that would burn in Warning. Pressing the button again, or Escape, takes the mark away.';

/**
 * CSIM2, Drawing of the Pieces and Blasts on the Map view: the help line of what a Blast leaves on the Map view: the
 * broken Pieces, the rubble, the scorch, and the flames over the Burning Tiles.
 */
export const BLAST_HELP_LINE =
  'An Explosive bursts in a Blast at its Blast point. A Piece is drawn only where its Voxel columns stand: where a Blast broke some of them, the Piece is cut along those that stand, in flat faces darkened by soot, and a Piece that fell is gone. A roof is drawn no more within the breach radius of a Blast, and glass shatters within its blast radius. What a Blast broke lies on the floor as rubble, which looks like the PieceMaterial it was, and the floor around the Blast point is scorched. Flames stand over each Burning Tile, and die down over the last 15 Time Units for which it burns; its floor stays scorched. Rubble and scorch act on nothing, and stay until the Tactical combat is dropped.';

/** CSIM2, Sight: the help line of the shade of the Line of sight select. */
export const SIGHT_HELP_LINE =
  'The Line of sight select shades in purple each Tile in sight of the selected Combatant, or of the Combatant under the pointer: the Tiles in front of them, as far as their Sight range, that no Piece hides from them. The stronger the purple, the likelier they notice an opponent whose Stealth is as good as their own Perception and who makes a Standard step there in the open. What lies behind them has no shade. For a side, a Tile is the more strongly shaded the more of its Combatants have it in sight. A black line runs along the rim of the shaded Tiles.';

/** CSIM2, What each side knows: how a Combatant comes to be noticed. */
export const DETECTION_HELP_LINE =
  'Whether a Combatant notices an opponent whom they have in sight is a Detection roll: one for each Tile that the opponent enters, and while the opponent stays there another only from a better place, or after a throw. An opponent in the open is noticed from no farther than the Noticing distance, which is the greater the faster the opponent moves, and which grows with the Perception of the observer and falls with the Stealth of the opponent. Within it, the Detection chance falls toward the side and with how much of the body is hidden.';

/** CSIM2, What each side knows: the help line of the Show select and of the Contacts checkbox. */
export const KNOWLEDGE_HELP_LINE = `Each side knows only what its Combatants have noticed and heard. The Show select has the Map view show everything, or only what one side knows: then an opponent of that side stands there while they are Spotted, stands half see-through where the Contact of the side shows it, and is not drawn while the side knows nothing of them. The Combat panel and the Tactical log always tell everything. With Contacts on, a question mark stands over the Tile of each Contact. ${DETECTION_HELP_LINE}`;

/** CSIM2, PoV view and Combatant menu: the help line of the PoV view. */
export const POV_HELP_LINE =
  'Right-click a Combatant, or their row, and press PoV in the menu to see the fight with their eyes, over their raised weapon, with walls and roofs as they stand and the other side as their own side knows it. From the start of their Aim to the end of their Recover a circle shows the Firing cone of their shot, a dashed circle half of that, within which half the shots fall, and a cross the Aim point: the circles narrow as the Combatant aims and widen with each Fire. Its head names the Shot type, and tells how much of the Aim has passed and how much is left. Press Aim circles there to see two more circles during an Aim: the Firing cone as the Aim started, and the one that its first Fire will have if the target makes no Step. Press Line of fire there to see every Voxel of the other Combatants in one of four colours: of the other side and of their own side, those that a shot from where they stand can hit, and those behind a Piece or behind somebody else, which show through it. The mouse wheel zooms in. The PoV view shows the selected Combatant, so a click on another one shows the view of that one, and while it is open the Firing cone is drawn on the Map view too. With Orders by pointer on, a right-click on a Combatant of the other side is a Tactical order, and their row opens the menu.';

/** CSIM2, Combatant menu: what it tells besides opening the PoV view, in either Combat mode. */
export const MENU_HELP =
  'Right-click a Combatant, or their row, to see what they do at the moment, e.g. aim a Snap shot, and how many of its Ticks have passed, what their Job is, and what they carry: their Weapon, their Armor with what is left of it, their Explosives, and how many Fires their Magazine still holds. A Combatant may Reload as often as they need to. Below stands what holds them back or wears them down, e.g. their Composure damage or that they are Winded.';

/** CSIM2, Combatant menu: the help line of what it tells besides opening the PoV view. */
export const COMBATANT_MENU_HELP_LINE = `${MENU_HELP} In a Turn-based Tactical combat it also lists all that they do with the Time left that the last Phase of their side gave them, with the Time Units each takes: a tick marks what is done, a triangle what is under way, and a ring what is still to come. A Combatant settles their whole Phase at its start, so what is to come is known before it shows. The Shot cost of a shot holds its Raise, its Aim, and its Recover. Under it stand their Reaction shots in the Phase of the other side, which take of the same Time left. The menu tells everything about either side, as the Combat panel does.`;

/** CSIM2, Fight, Strain: the help line of what a fight does to a Combatant besides wounding it. */
export const STRAIN_HELP_LINE =
  "Sprint steps, throws, and Blows take Energy, and rest brings it back; a Winded Combatant cannot sprint. Whoever carries more than their Carrying capacity goes the slower. Shots and Blasts that pass close do Composure damage, which spoils a Combatant's shots and slows their steps until it fades, and has them Ducking once it reaches their Ducking threshold. Wounds, the fall of others of their side, and the sight of a terrible opponent do Morale damage, and a Combatant who has more of it than their Nerve threshold may lose their nerve: they freeze, flee, or fire wildly for a while. A stun grenade and a Blow bring Stun, which knocks a Combatant Unconscious once it reaches their current Health. The Strain and Attributes part under Selected Combatant shows all of it, and what each value is.";

/** CSIM2, Setup, Combat mode, and Fight: the help line of a Turn-based Tactical combat. */
export const PHASES_HELP_LINE =
  "The Combat mode in the setup says how a Tactical combat goes: Simultaneous, where both sides act at the same time, or Turn-based, where each Combat round has an Agents' phase and then an Enemies' phase. In a Phase of their side each Combatant has the same Time left, and all they do takes of it: each Step, which takes the less the greater their Speed, each change of their body, each throw and Strike, and each shot its Shot cost, which holds the whole Aim. They aim as in a Simultaneous one: the Aim narrows the Spread, and a further shot at the same target goes on from where the last one left the weapon, until the shooter moves, kneels, stands up, leans, or brings the weapon to another height, e.g. to the hip for a Hip shot. What they keep is for Reaction shots in the next Phase of the other side: they answer each thing that an opponent does in sight and in front of them with one shot at the most, once their Time left times their Reflexes is clearly more than that of the opponent, and they never answer one who is Ducking. Composure damage that reaches their Ducking threshold gets a Combatant down at once, in whichever Phase: they are Ducking, their Time left is gone, and they stay down until they do something in a Phase of their side. That Phase gives them only a part of their time, and their Composure damage is then gone. Energy comes back when the Phase of its side ends. An order by pointer is carried out at once, and a Combatant may be given one after another while their Time left suffices, but at most one Use explosive in a Phase. End Phase, or the Backspace key, ends the Phase of a side that the AI does not play. The green bar under a Combatant is their Time left. What Combatants do one after the other is shown at the same time wherever the one does not depend on the other.";

/** CSIM2, Help dialog: its first part tells what the pointer does, and lists the keys of the screen. */
export const HELP_TITLE = 'Pointer and keys';

/** CSIM2, Help dialog: the keys of the view, which it lists also while the Map editor is open. */
export const VIEW_HELP_PART: { readonly heading: string; readonly text: string } = {
  heading: 'View',
  text: `W: Walls. F: Look. R: Roofs. Y: Crowns. M: Map editor. P: Panel. L: Legend. V: Line of sight. G: Sight lines. A: Aim lines. S: Firing cone. ${POV_KEY}: PoV. ${KNOWLEDGE_KEY}: Show. ${CONTACTS_KEY}: Contacts. T: Task symbols. X: Exposure symbols. B: Health bars. ${STRAIN_BARS_KEY}: Strain bars. N: Names. O: Go to marks. ${JOBS_KEY}: Jobs. ${FIRE_TEAMS_KEY}: Fire teams. ${TACTICIAN_MARKS_KEY}: Tactician marks. ${OUTLINES_KEY}: Combatant outlines. Q, E: turn the camera. Escape: take the mark of an Explosive or of a Stance away, then empty the Selection.`,
};

/** CSIM2, Help dialog: the keys of the Run controls in either Combat mode. */
export const RUN_HELP =
  'Space: Play or Pause. 1 to 8: the Speeds, from 0.1× to 16×. Backquote: Pause. Period: +1 TU. Left arrow, Right arrow: Rotate in Placement, and after it the slider of the replay, up to the latest moment of the fight.';

export const HELP_PARTS: readonly { readonly heading: string; readonly text: string }[] = [
  { heading: 'Placement', text: PLACEMENT_HELP_LINE },
  { heading: 'Fight', text: ORDERS_HELP_LINE },
  { heading: 'Phases', text: PHASES_HELP_LINE },
  { heading: 'Explosives', text: EXPLOSIVES_HELP_LINE },
  { heading: 'Blasts', text: BLAST_HELP_LINE },
  { heading: 'Line of sight', text: SIGHT_HELP_LINE },
  { heading: 'What each side knows', text: KNOWLEDGE_HELP_LINE },
  { heading: 'Combatant menu', text: COMBATANT_MENU_HELP_LINE },
  { heading: 'PoV', text: POV_HELP_LINE },
  { heading: 'Strain', text: STRAIN_HELP_LINE },
  {
    heading: 'Run',
    text: `${RUN_HELP} In a Turn-based fight, Home: back to the start of the Phase, or of the one before it; End: finish the Phase at once; Slash: finish at once what the selected Combatant does next, i.e. all of their way, or one Fire, Blow, or Release; Backspace: End Phase.`,
  },
  {
    heading: 'Flags',
    text: 'F9: a Flag at the moment that shows, with whoever is selected and where the camera stands, also while the fight goes on and in its replay. The Fight tab or the Combat panel lists the Flags with their notes, and pressing the time of one goes back to it: exactly there, or, while the fight runs, to 30 Time Units before. The game records every fight of the Combat simulator V2 and of the Tactics simulator by itself, and one of the test suite once it has a Flag. The Simulators dialog of the Main menu lists them all, to be watched or fought again.',
  },
  VIEW_HELP_PART,
];

// ---------------------------------------------------------------------------------------------------------------
// The Tactical log

/** An angle as a line gives it, in degrees with one decimal place, e.g. "7.8°". */
export const degreesText = (degrees: number): string => `${degrees.toFixed(1)}°`;

/** CSIM2, Log lines: what some shots took of the Combatant they hit, e.g. "armor −4, Health −9". */
function harmText(shots: readonly TacticalShotRecord[]): string {
  const armor = shots.reduce((sum, shot) => sum + shot.armorRemoved, 0);
  const health = shots.reduce((sum, shot) => sum + shot.healthRemovedHundredths, 0);
  return `${armor > 0 ? `armor ${MINUS}${armor}, ` : ''}Health ${MINUS}${pointsText(health)}`;
}

/**
 * CSIM2, Log lines: the Piece that stopped a shot, by the `name` of its kind, e.g. "stopped by a Half-wall" or "stopped
 * by Sandbags".
 */
function stoppedBy(pieces: PieceCatalog, piece: string | null): string {
  const name = (piece === null ? null : pieces.kind(piece)?.name) ?? 'Piece';
  return name.endsWith('s') ? `stopped by ${name}` : `stopped by a ${name}`;
}

/** The shots of a Fire that hit a Combatant, for each Combatant in the order in which the Fire first hit it. */
function shotsByCombatant(entry: TacticalFireRecord): Map<string, TacticalShotRecord[]> {
  const hits = new Map<string, TacticalShotRecord[]>();
  for (const shot of entry.shots) {
    if (shot.combatant !== null) {
      hits.set(shot.combatant, [...(hits.get(shot.combatant) ?? []), shot]);
    }
  }
  return hits;
}

/**
 * CSIM2, Log lines: the line of a Fire, e.g. "Agent 1 → Soldier 2: Snap shot, Firing cone 7.8°, 26.6%, hits: armor −4,
 * Health −9", or, for a Fire of several shots, "…, 26.6%, 3 of 8 hit: armor −4, Health −9; 1 hits Soldier 5: Health
 * −3". A Fire that leaves a Combatant it hit dead or Incapacitated ends by saying so. That of a Reaction shot says that
 * it is one, e.g. "Soldier 2 → Agent 1: Reaction shot, Snap shot, Firing cone 7.8°, …".
 */
function fireText(state: TacticalCombatState, pieces: PieceCatalog, entry: TacticalFireRecord): string {
  const head = `${nameOf(state, entry.shooter)} → ${nameOf(state, entry.target)}: ${entry.reaction === true ? 'Reaction shot, ' : ''}${SHOT_TYPE_NAMES[entry.shotType]}`;
  const [first] = entry.shots;
  if (first === undefined || entry.spread === null || entry.hitChance === null) {
    return `${head}, no shot`;
  }
  const aimed = `${head}, Firing cone ${degreesText(entry.spread)}, ${thousandthsText(entry.hitChance)}`;
  const hits = shotsByCombatant(entry);
  const left = [...hits].map(([id, shots]) => {
    const condition = shots.at(-1)?.left;
    return condition === 'dead'
      ? `, ${nameOf(state, id)} is dead`
      : condition === 'incapacitated'
        ? `, ${nameOf(state, id)} is Incapacitated`
        : '';
  });
  if (entry.shots.length === 1) {
    const told =
      first.hit === 'target'
        ? `hits: ${harmText([first])}`
        : first.combatant !== null
          ? `hits ${nameOf(state, first.combatant)}: ${harmText([first])}`
          : first.hit === 'piece'
            ? stoppedBy(pieces, first.piece)
            : first.hit === 'ground'
              ? 'into the ground'
              : 'flies past';
    return `${aimed}, ${told}${left.join('')}`;
  }
  const onTarget = hits.get(entry.target) ?? [];
  const others = [...hits]
    .filter(([id]) => id !== entry.target)
    .map(
      ([id, shots]) =>
        `; ${shots.length} ${shots.length === 1 ? 'hits' : 'hit'} ${nameOf(state, id)}: ${harmText(shots)}`,
    );
  const tally = `${onTarget.length} of ${entry.shots.length} hit${onTarget.length === 0 ? '' : `: ${harmText(onTarget)}`}`;
  return `${aimed}, ${tally}${others.join('')}${left.join('')}`;
}

/** CSIM2, Log lines, and Orders by pointer, Blast: the Stun that a Blast or a Blow adds, e.g. "Stun +12". */
const stunText = (stun: number): string => `Stun +${stun}`;

/**
 * CSIM2, Log lines: what a Blast, a burn, or a Blow did to a Combatant, e.g. "armor −4, Health −19, Stun +12", and
 * "Stun +30" alone where it took nothing.
 */
function harmOf(harm: TacticalHarmRecord): string {
  const took = harm.damage > 0 || harm.stun === 0;
  return [
    ...(harm.armorRemoved > 0 ? [`armor ${MINUS}${harm.armorRemoved}`] : []),
    ...(took ? [`Health ${MINUS}${pointsText(harm.healthRemovedHundredths)}`] : []),
    ...(harm.stun > 0 ? [stunText(harm.stun)] : []),
  ].join(', ');
}

/**
 * CSIM2, Log lines, and Orders by pointer, Blast: the Pieces of which a Blast breaks Voxel columns, e.g. "3 Pieces
 * fall, 2 more break", "1 Piece falls", or "2 Pieces break": how many fall, and how many others break; null where
 * it breaks none.
 */
function piecesText(fell: number, broke: number): string | null {
  if (fell > 0) {
    return `${fell} ${fell === 1 ? 'Piece falls' : 'Pieces fall'}${broke > 0 ? `, ${broke} more ${broke === 1 ? 'breaks' : 'break'}` : ''}`;
  }
  return broke > 0 ? `${broke} ${broke === 1 ? 'Piece breaks' : 'Pieces break'}` : null;
}

/** CSIM2, Log lines, and Orders by pointer, Blast: the Tiles a Blast sets burning, e.g. "9 Tiles burn"; null for none. */
function tilesBurnText(count: number): string | null {
  return count > 0 ? `${count} ${count === 1 ? 'Tile burns' : 'Tiles burn'}` : null;
}

/**
 * CSIM2, Log lines: how the harm of a Blast, a burn, or a Blow ends where it leaves the Combatant dead or
 * Incapacitated.
 */
function leftText(state: TacticalCombatState, harm: TacticalHarmRecord): string {
  return harm.left === 'dead'
    ? `, ${nameOf(state, harm.combatant)} is dead`
    : harm.left === 'incapacitated'
      ? `, ${nameOf(state, harm.combatant)} is Incapacitated`
      : '';
}

/**
 * CSIM2, Log lines: the line of a Blast, e.g. "Frag grenade of Agent 1 bursts at (12, 7): 3 Pieces fall, 2 more
 * break; Soldier 2: armor −4, Health −19; Agent 3: Health −6, Agent 3 is Incapacitated; 9 Tiles burn", each part only
 * where the Blast did it, and ": no harm" where it did none of them.
 */
function blastText(state: TacticalCombatState, entry: TacticalBlastRecord): string {
  const fell = entry.pieces.filter((piece) => piece.fell).length;
  const pieces = piecesText(fell, entry.pieces.length - fell);
  const burning = tilesBurnText(entry.tilesSetBurning);
  const parts = [
    ...(pieces === null ? [] : [pieces]),
    ...entry.harmed.map(
      (harm) => `${nameOf(state, harm.combatant)}: ${harmOf(harm)}${leftText(state, harm)}`,
    ),
    ...(burning === null ? [] : [burning]),
  ];
  return `${explosiveName(state, entry.explosive)} of ${nameOf(state, entry.by)} bursts at ${tileName(entry.tile)}: ${parts.length === 0 ? 'no harm' : parts.join('; ')}`;
}

/**
 * CSIM2, Log lines: the line of a Blow, e.g. "Agent 1 → Soldier 2: Strike, 60.0%, hits: Health −12, Stun +20", "…,
 * 60.0%, misses", or "…: Strike, finds nobody there" where its target was no longer on the Tile it struck.
 */
function blowText(state: TacticalCombatState, entry: TacticalBlowRecord): string {
  const head = `${nameOf(state, entry.striker)} → ${nameOf(state, entry.target)}: Strike`;
  if (entry.strikeChance === null) {
    return `${head}, finds nobody there`;
  }
  const told = entry.harm === null ? 'misses' : `hits: ${harmOf(entry.harm)}${leftText(state, entry.harm)}`;
  return `${head}, ${thousandthsText(entry.strikeChance)}, ${told}`;
}

function inputText(state: TacticalCombatState, input: TacticalInput): string {
  switch (input.kind) {
    case 'place':
      return `${nameOf(state, input.combatant)} is placed`;
    case 'begin':
      return 'The fight begins';
    case 'order':
      return `${nameOf(state, input.combatant)} is ordered: ${input.order === null ? 'no order' : orderText(state, input.order)}`;
    case 'startRetreat':
      return 'The Agents retreat';
    case 'cancelRetreat':
      return 'The Agents fight on';
    case 'setStance': {
      const who =
        'side' in input
          ? `The ${SIDE_NAMES[input.side]} is`
          : 'combatants' in input
            ? `${input.combatants.map((id) => nameOf(state, id)).join(', ')} are`
            : `${nameOf(state, input.combatant)} is`;
      return input.stance === null
        ? `${who} left to the AI`
        : `${who} set to ${stanceText(input.stance, input)}`;
    }
    case 'setTacticalAi':
      return `The AI of the ${SIDE_NAMES[input.side]} is turned ${input.on ? 'on' : 'off'}`;
    case 'endPhase':
      return 'The Phase is ended by hand';
  }
}

/**
 * CSIM2, Log lines: what the line of one entry of the Tactical log reads after its time. `pieces` are the kinds of
 * Piece of the Game build, by whose `name` a line names the Piece that stopped a shot.
 */
export function logText(state: TacticalCombatState, pieces: PieceCatalog, entry: TacticalLogEntry): string {
  switch (entry.kind) {
    case 'input':
      return inputText(state, entry.input);
    case 'retreat':
      return 'The Agents retreat';
    case 'end':
      return entry.outcome;
    case 'fire':
      return fireText(state, pieces, entry);
    case 'release':
      return `${nameOf(state, entry.combatant)} ${RELEASE_VERBS[deliveryOf(state, entry.explosive)].done} ${explosiveText(state, entry.explosive)} at ${tileName(entry.tile)}`;
    case 'blast':
      return blastText(state, entry);
    case 'burn':
      return `${nameOf(state, entry.combatant)} burns: ${harmOf(entry)}${leftText(state, entry)}`;
    case 'blow':
      return blowText(state, entry);
    case 'contact':
      return entry.noticed === null
        ? `The ${SIDE_NAMES[entry.side]} ${entry.by === 'saw' ? 'sees' : 'hears'} ${nameOf(state, entry.combatant)} at ${tileName(entry.tile)}`
        : `${nameOf(state, entry.noticed.combatant)} notices ${nameOf(state, entry.combatant)} at ${tileName(entry.tile)}, ${entry.noticed.chance}%`;
    case 'nerve':
      return `${nameOf(state, entry.combatant)} ${entry.outcome === null ? 'keeps' : 'loses'} their nerve, ${thousandthsText(entry.probability)}${entry.outcome === null ? '' : `: ${UNNERVED_NAMES[entry.outcome]}`}`;
    case 'unconscious':
      return `${nameOf(state, entry.combatant)} falls ${HELD_BACK_NAMES.unconscious}`;
    case 'cameTo':
      return `${nameOf(state, entry.combatant)} comes to`;
    case 'collapsed':
      return `${nameOf(state, entry.combatant)} drops from exhaustion`;
    case 'phase':
      return phaseText(entry);
  }
}

/** CSIM2, Log lines: the line of one entry of the Tactical log, which opens with its time in Ticks, e.g. "552 ·". */
export function logLine(state: TacticalCombatState, pieces: PieceCatalog, entry: TacticalLogEntry): string {
  return `${groupDigits(entry.time)} · ${logText(state, pieces, entry)}`;
}

/**
 * CSIM2, Log lines: the colour of a line, as seen from the Agents' side: Positive, Danger, Text secondary, or Text.
 */
export type LogTone = 'positive' | 'danger' | 'muted' | 'plain';

/**
 * CSIM2, Log lines: the Combatants to which what an entry tells did harm: whom a Fire or a Blow hit, whom a Blast or a
 * burn harmed, and who lost its nerve, fell Unconscious, or dropped from exhaustion. Null for an entry that is about no
 * harm at all, e.g. a Contact.
 */
function harmedIn(entry: TacticalLogEntry): readonly (string | null)[] | null {
  switch (entry.kind) {
    case 'fire':
      return entry.shots.map((shot) => shot.combatant);
    case 'blow':
      return entry.harm === null ? [] : [entry.harm.combatant];
    case 'blast':
      return entry.harmed.map((harm) => harm.combatant);
    case 'nerve':
      return entry.outcome === null ? [] : [entry.combatant];
    case 'burn':
    case 'unconscious':
    case 'collapsed':
      return [entry.combatant];
    default:
      return null;
  }
}

/**
 * CSIM2, Log lines: a line that tells of harm to an Agent is Danger, also where an Enemy came to harm as well, one that
 * tells of harm to Enemies alone is Positive, and one of something that might have done harm and did none, e.g. a Fire
 * that hit no Combatant or a Nerve check that the Combatant passed, is Text secondary. The end is Positive for Won and
 * Danger otherwise, and every other line is Text.
 */
export function logTone(state: TacticalCombatState, entry: TacticalLogEntry): LogTone {
  const ids = harmedIn(entry);
  if (ids !== null) {
    const sides = new Set(ids.map((id) => state.combatants.find((combatant) => combatant.id === id)?.side));
    return sides.has('agents') ? 'danger' : sides.has('enemies') ? 'positive' : 'muted';
  }
  if (entry.kind === 'end') {
    return entry.outcome === 'Won' ? 'positive' : 'danger';
  }
  return 'plain';
}

/** CSIM2, Log lines: the Combatants an entry names, e.g. the shooter, the target, and whoever else a Fire hit. */
export function logCombatants(entry: TacticalLogEntry): readonly string[] {
  switch (entry.kind) {
    case 'fire':
      return [...new Set([entry.shooter, entry.target, ...shotsByCombatant(entry).keys()])];
    case 'blow':
      return [entry.striker, entry.target];
    case 'release':
    case 'burn':
    case 'nerve':
    case 'unconscious':
    case 'cameTo':
    case 'collapsed':
      return [entry.combatant];
    case 'contact':
      return entry.noticed === null ? [entry.combatant] : [entry.noticed.combatant, entry.combatant];
    case 'blast':
      return [...new Set([entry.by, ...entry.harmed.map((harm) => harm.combatant)])];
    case 'input':
      return 'combatant' in entry.input
        ? [entry.input.combatant]
        : 'combatants' in entry.input
          ? entry.input.combatants
          : [];
    default:
      return [];
  }
}

/** One line of the Tactical log part: the place of its entry in the Tactical log, its time, and what it reads. */
export interface LogLine {
  readonly index: number;
  readonly time: number;
  readonly text: string;
  readonly tone: LogTone;
  /** The ids of the Combatants it names, which pressing it marks on the Map view. */
  readonly combatants: readonly string[];
}

/**
 * CSIM2, Log lines: the lines of the Tactical log, from the Begin input on, in its order; the part shows the latest
 * first. A line follows from its entry and from what holds through a Tactical combat, e.g. the names of its
 * Combatants, alone. So where `kept` holds the lines of a Tactical log of the same Tactical combat that starts as the
 * state's does, each entry the same, those lines are taken as they are, and only the entries past them are read.
 */
export function logLines(
  state: TacticalCombatState,
  pieces: PieceCatalog,
  kept: { readonly log: readonly TacticalLogEntry[]; readonly lines: readonly LogLine[] } | null = null,
): readonly LogLine[] {
  const { log } = state;
  const shared = kept === null ? 0 : Math.min(kept.lines.length, kept.log.length, log.length);
  if (kept !== null && shared > 0 && kept.log[shared - 1] === log[shared - 1]) {
    if (log.length <= kept.lines.length) {
      return log.length === kept.lines.length ? kept.lines : kept.lines.slice(0, log.length);
    }
    return [...kept.lines.slice(0, shared), ...linesFrom(state, pieces, shared)];
  }
  return linesFrom(state, pieces, 0);
}

/** The lines of the entries of the Tactical log of a state from the place `from` on. */
function linesFrom(state: TacticalCombatState, pieces: PieceCatalog, from: number): LogLine[] {
  return state.log.slice(from).map((entry, at) => ({
    index: from + at,
    time: entry.time,
    text: logLine(state, pieces, entry),
    tone: logTone(state, entry),
    combatants: logCombatants(entry),
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// End and replay

/** CSIM2, End and replay, Outcome line: the Combat outcome and the time at which it came, in whole Time Units, e.g. "Won after 412 TU". */
export function outcomeLine(state: TacticalCombatState): string {
  return `${state.outcome ?? ''} after ${wholeTimeUnits(state.time)} TU`;
}

const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * CSIM2, End and replay, Outcome line: the shots a side made and those that hit, e.g. "Agents' side: 14 shots, 6
 * hits". A shot that hit counts where it hit a Combatant of the other side.
 */
export function sideShotsLine(state: TacticalCombatState, side: Side): string {
  const sideOf = new Map(state.combatants.map((combatant) => [combatant.id, combatant.side]));
  const shots = state.log.flatMap((entry) =>
    entry.kind === 'fire' && sideOf.get(entry.shooter) === side ? entry.shots : [],
  );
  const hits = shots.filter((shot) => shot.combatant !== null && sideOf.get(shot.combatant) !== side);
  return `${SIDE_NAMES[side]}: ${counted(shots.length, 'shot')}, ${counted(hits.length, 'hit')}`;
}

/**
 * CSIM2, Layout, Run controls, Time line: the time of the replay over the time of the end, both to the Tick, e.g.
 * "123.4/412.7 TU".
 */
export function replayTimeLine(time: number, end: number): string {
  const toTheTick = (ticks: number): string => `${wholeTimeUnits(ticks)}.${Math.floor(ticks) % TIME_UNIT}`;
  return `${toTheTick(time)}/${toTheTick(end)} TU`;
}

/**
 * CSIM2, End and replay, Tactical log: the place of the last line at or before a time, which is marked; null when
 * every line comes after it.
 */
export function markedLine(lines: readonly Pick<LogLine, 'index' | 'time'>[], time: number): number | null {
  let marked: number | null = null;
  for (const line of lines) {
    if (line.time > time) {
      break;
    }
    marked = line.index;
  }
  return marked;
}

/**
 * CSIM2, End and replay, Replay: the slider moved by a number of Ticks, no further than its start or its end. The Left
 * arrow key and the Right arrow key move it by 1 Time Unit.
 */
export function replayMoved(time: number, end: number, ticks: number): number {
  return Math.min(end, Math.max(0, time + ticks));
}

/** A step of the slider of the replay: by this many Time Units or Ticks, on or, below 0, back. */
export interface ReplayStep {
  readonly by: number;
  readonly unit: 'timeUnit' | 'tick';
}

/** CSIM2, Layout, Run controls: in the fight and at its end, a button takes each of these steps. */
export const REPLAY_STEPS: readonly ReplayStep[] = [
  { by: -100, unit: 'timeUnit' },
  { by: -10, unit: 'timeUnit' },
  { by: -1, unit: 'timeUnit' },
  { by: -5, unit: 'tick' },
  { by: -1, unit: 'tick' },
  { by: 1, unit: 'tick' },
  { by: 5, unit: 'tick' },
  { by: 1, unit: 'timeUnit' },
  { by: 10, unit: 'timeUnit' },
  { by: 100, unit: 'timeUnit' },
];

/** CSIM2, Mission screen: the steps are of whole TU and of 1 Tick, so that its controls fit two lines. */
export const MISSION_REPLAY_STEPS: readonly ReplayStep[] = REPLAY_STEPS.filter(
  ({ by, unit }) => unit === 'timeUnit' || Math.abs(by) === 1,
);

/** CSIM2, End and replay: the steps of time that stand beside the other run controls of a Turn-based one. */
export const PHASE_REPLAY_STEPS: readonly ReplayStep[] = REPLAY_STEPS.filter(({ by }) => Math.abs(by) === 1);

/** How many Ticks a step of the replay moves its slider by. */
export const replayStepTicks = ({ by, unit }: ReplayStep): number => (unit === 'tick' ? by : by * TIME_UNIT);

/** CSIM2, Layout, Run controls: what the button of a step of the replay reads, e.g. "−10 TU" or "+1 Tick". */
export function replayStepLabel({ by, unit }: ReplayStep): string {
  const many = Math.abs(by);
  return `${by < 0 ? MINUS : '+'}${many} ${unit === 'timeUnit' ? 'TU' : many === 1 ? 'Tick' : 'Ticks'}`;
}

/** What a step does where the replay stands: it moves the replay, lets the fight go on, or does nothing. */
export type StepOffer =
  | { readonly kind: 'move'; readonly time: number }
  | { readonly kind: 'goOn'; readonly ticks: number }
  | { readonly kind: 'none'; readonly reason: string };

/**
 * CSIM2, End and replay: what a step does at a time of a Tactical combat whose latest moment is `latest`. It moves the
 * replay, no further than the start or that moment. At that moment of a fight that has not ended, the steps of +1 Tick
 * and of +1 TU let the fight itself go on by as much, and the greater ones do nothing. Nor do those while the fight
 * `waits` for whoever plays the side whose Phase it is.
 */
export function stepOffer(
  step: ReplayStep,
  time: number,
  latest: number,
  ended: boolean,
  waits = false,
): StepOffer {
  const ticks = replayStepTicks(step);
  if (ticks < 0) {
    return time <= 0
      ? { kind: 'none', reason: 'This is the start of the fight' }
      : { kind: 'move', time: replayMoved(time, latest, ticks) };
  }
  if (time < latest) {
    return { kind: 'move', time: replayMoved(time, latest, ticks) };
  }
  if (ended) {
    return { kind: 'none', reason: 'This is the end of the fight' };
  }
  if (waits) {
    return { kind: 'none', reason: 'The Phase waits for a Tactical order or for End Phase' };
  }
  return step.by === 1
    ? { kind: 'goOn', ticks: ticks / TICK }
    : { kind: 'none', reason: 'This is the latest moment of the fight' };
}

/**
 * CSIM2, End and replay: why a run control that finishes something at once does nothing at the state `shown` of a
 * Tactical combat whose latest moment is `latest`; null where it does something. `ended` tells whether it goes no
 * further than that moment.
 */
export function finishDisabledReason(
  latest: TacticalCombatState,
  shown: TacticalCombatState,
  ended = latest.stage === 'ended',
): string | null {
  const offer = stepOffer({ by: 1, unit: 'tick' }, shown.time, latest.time, ended, isWaiting(latest));
  return offer.kind === 'none' ? offer.reason : null;
}

/** The same for the one that finishes what the selected Combatant does next; null for `combatant` where none is selected. */
export function finishActionDisabledReason(
  latest: TacticalCombatState,
  shown: TacticalCombatState,
  combatant: TacticalCombatant | null,
  ended = latest.stage === 'ended',
): string | null {
  return combatant === null
    ? 'No Combatant is selected'
    : ableToFight(combatant)
      ? finishDisabledReason(latest, shown, ended)
      : `${combatant.name} is not Able to fight`;
}

/** The operations of `session.combatSimulator` that the replay shows a Tactical combat by. */
export interface ReplayTools {
  advanceTacticalCombat(
    state: TacticalCombatState,
    ticks: number,
  ): { readonly ok: true; readonly value: TacticalCombatState } | { readonly ok: false };
  applyTacticalInput(
    state: TacticalCombatState,
    input: TacticalInput,
  ): { readonly ok: true; readonly value: TacticalCombatState } | { readonly ok: false };
  getTacticalStateAt(
    state: TacticalCombatState,
    time: number,
  ): { readonly ok: true; readonly value: TacticalCombatState } | { readonly ok: false };
}

/** CSIM2, End and replay: the replay keeps a state of the Tactical combat about every this much time. */
export const KEYFRAME_SPACING = 20 * TIME_UNIT;

/**
 * CSIM2, End and replay: the states the Tactical combat went through that the replay keeps, in the order of their
 * time, with one more when `state` comes at least `KEYFRAME_SPACING` after the last. The same list when it does not.
 */
export function withKeyframe(
  keyframes: readonly TacticalCombatState[],
  state: TacticalCombatState,
): readonly TacticalCombatState[] {
  const last = keyframes.at(-1);
  return last === undefined || state.time >= last.time + KEYFRAME_SPACING ? [...keyframes, state] : keyframes;
}

/**
 * CSIM2, End and replay: the state a Tactical combat had at a time, as `getTacticalStateAt` returns it for the state
 * it ended in, `ended`. That operation plays the whole Tactical combat again from its start, which takes the longer the
 * later the time is, so a state the Tactical combat went through at or before the time is taken on from instead, by
 * the Ticks between them and the Tactical inputs made in them, each at its time: the nearest of `from`, which are in
 * the order of their time. Null when the rules refuse it, which no state of that Tactical combat makes them do.
 */
export function replayedState(
  tools: ReplayTools,
  ended: TacticalCombatState,
  from: readonly (TacticalCombatState | null)[],
  time: number,
): TacticalCombatState | null {
  const { target, state } = replayStart(ended, from, time);
  if (state === null) {
    const result = tools.getTacticalStateAt(ended, target);
    return result.ok ? result.value : null;
  }
  return playedOn(tools, ended.inputs, state, target);
}

/**
 * CSIM2, End and replay: the time the replay is taken to, a whole Tick from 0 to the end, and the state it is taken on
 * from, as `replayedState` chooses them; null where none of `from` serves.
 */
export function replayStart(
  ended: TacticalCombatState,
  from: readonly (TacticalCombatState | null)[],
  time: number,
): { readonly target: number; readonly state: TacticalCombatState | null } {
  const target = Math.min(ended.time, Math.max(0, Math.floor(time / TICK) * TICK));
  let state: TacticalCombatState | null = null;
  for (const candidate of from) {
    if (
      candidate !== null &&
      candidate.begun !== null &&
      candidate.time <= target &&
      candidate.time >= (state?.time ?? 0)
    ) {
      state = candidate;
    }
  }
  return { target, state };
}

// ---------------------------------------------------------------------------------------------------------------
// The pointer

export const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

/**
 * CSIM2, Combatants on the Map view: the Tile under the pointer is the one whose floor the pointer is over, for the
 * point of the floor under it in metres east and south of the north-west corner; none off the Combat map.
 */
export function tileUnder(
  map: { readonly width: number; readonly height: number },
  point: { readonly x: number; readonly z: number } | null,
): TilePosition | null {
  if (point === null || point.x < 0 || point.z < 0 || point.x >= map.width || point.z >= map.height) {
    return null;
  }
  return { x: Math.floor(point.x), y: Math.floor(point.z) };
}

/**
 * The Tile the figure of a Combatant is on: the one it stands on, or during a Step the one it goes to from half of
 * the way there on.
 */
/** CSIM2, Combatants on the Map view: the figure of a Combatant is taken to be this high and half this wide, in metres. */
const PICK_HEIGHT = 1.85;
const PICK_HALF_WIDTH = 0.32;

/**
 * CSIM2, Combatants on the Map view: the Tile the pointer is taken to be on. It is the Tile whose floor the pointer
 * is over, unless the pointer is over the figure of a Combatant Able to fight that stands on another Tile: then it is
 * the Tile of that Combatant, the one nearest to the camera where figures stand behind each other. `lean` says how
 * far, on the floor, a point 1 metre over the floor is seen from where it stands, as the camera looks.
 */
export function pointedTile(
  state: TacticalCombatState,
  point: { readonly x: number; readonly z: number } | null,
  lean: { readonly x: number; readonly z: number },
): TilePosition | null {
  const tile = tileUnder(state.map, point);
  const length = Math.hypot(lean.x, lean.z);
  if (point === null || length <= 0 || combatantOn(state, tile) !== null) {
    return tile;
  }
  let found: TilePosition | null = null;
  let nearest = -1;
  for (const combatant of state.combatants) {
    if (!ableToFight(combatant)) {
      continue;
    }
    const at = figureTile(combatant, state.time);
    const dx = point.x - (at.x + 0.5);
    const dz = point.z - (at.y + 0.5);
    const along = (dx * lean.x + dz * lean.z) / length;
    const across = Math.abs(dx * lean.z - dz * lean.x) / length;
    if (across <= PICK_HALF_WIDTH && along >= 0 && along <= PICK_HEIGHT * length && along > nearest) {
      nearest = along;
      found = at;
    }
  }
  return found ?? tile;
}

export function figureTile(combatant: TacticalCombatant, time: number): TilePosition {
  const place = placeOf(combatant, time);
  return { x: Math.round(place.x), y: Math.round(place.y) };
}

/** The Combatant Able to fight whose figure is on a Tile; a Combatant that is not holds its Tile no longer. */
export function combatantOn(state: TacticalCombatState, tile: TilePosition | null): TacticalCombatant | null {
  return tile === null
    ? null
    : (state.combatants.find(
        (combatant) => ableToFight(combatant) && sameTile(figureTile(combatant, state.time), tile),
      ) ?? null);
}

/** What a click of the primary mouse button on the Map view does in the fight. */
export type PrimaryClick =
  | { readonly kind: 'select'; readonly combatant: string }
  | { readonly kind: 'input'; readonly input: TacticalInput };

/**
 * CSIM2, Orders by pointer, Select and Go to: a click of the primary mouse button on the figure of a Combatant
 * selects it, and on any other Tile makes the Order input that gives the selected Combatant the Go to that Tile with
 * the Step type in force. Null where the click does nothing: off the Combat map, on another Tile with no Combatant
 * selected, and outside the fight, e.g. during Placement, where a press drags. Whether the rules allow the Tactical
 * input is for the engine to say.
 */
export function primaryClick(
  state: TacticalCombatState,
  selected: string | null,
  tile: TilePosition | null,
  stepType: StepType,
): PrimaryClick | null {
  if (state.stage === 'ended' || tile === null) {
    return null;
  }
  const on = combatantOn(state, tile);
  if (on !== null) {
    return { kind: 'select', combatant: on.id };
  }
  if (state.stage === 'placement') {
    // Placement, Click: on any other Tile it is the Place input there for the selected Combatant, with its Facing.
    const who = state.combatants.find((item) => item.id === selected);
    return who === undefined
      ? null
      : { kind: 'input', input: { kind: 'place', combatant: who.id, tile, facing: who.facing } };
  }
  return selected === null
    ? null
    : {
        kind: 'input',
        input: { kind: 'order', combatant: selected, order: { kind: 'goTo', tile, stepType } },
      };
}

/**
 * CSIM2, Placement, Turn, and Orders by pointer, Shoot or Strike, and Face: the Tactical input a click of the secondary
 * mouse button on a Tile makes for the selected Combatant, `actor`. In the fight, on the Tile of a Combatant of the
 * other side that is Able to fight it is the Order input that gives the Shoot at it, with the Shot type `attack`, or
 * the Strike, and on any other Tile but its own the Order input that gives the Face with the Facing nearest to the
 * direction from its Tile to that Tile, and with its body as it is, see `faceInForce`. During Placement it is the Place
 * input where the Combatant stands, with that Facing. Null where the click does nothing: without a selected Combatant,
 * off the Combat map, on its own Tile, and once the Tactical combat has ended.
 */
export function secondaryClick(
  state: TacticalCombatState,
  actor: TacticalCombatant | null,
  tile: TilePosition | null,
  attack: AttackByPointer,
): TacticalInput | null {
  if (actor === null || tile === null || state.stage === 'ended') {
    return null;
  }
  if (state.stage === 'fight') {
    const on = combatantOn(state, tile);
    if (on !== null && on.side !== actor.side) {
      return {
        kind: 'order',
        combatant: actor.id,
        order:
          attack === 'strike' || !mayShoot(actor)
            ? { kind: 'strike', target: on.id }
            : { kind: 'shoot', target: on.id, shotType: attack },
      };
    }
  }
  if (sameTile(actor.tile, tile)) {
    return null;
  }
  const facing = facingNearest(tile.x - actor.tile.x, tile.y - actor.tile.y);
  const { kneeling, lean } = faceInForce(actor);
  return state.stage === 'placement'
    ? { kind: 'place', combatant: actor.id, tile: actor.tile, facing }
    : { kind: 'order', combatant: actor.id, order: { kind: 'face', facing, kneeling, lean } };
}

// ---------------------------------------------------------------------------------------------------------------
// The Selection

/**
 * CSIM2, Orders by pointer: the Selection, in the order its Combatants joined it, and the selected Combatant, which is
 * one of them. With no Combatant selected it is empty.
 */
export interface Selection {
  readonly combatants: readonly string[];
  readonly selected: string | null;
}

export const NO_SELECTION: Selection = { combatants: [], selected: null };

/** The Selection of one Combatant alone, which is the selected Combatant; empty for none. */
export function selectionOf(id: string | null): Selection {
  return id === null ? NO_SELECTION : { combatants: [id], selected: id };
}

const sideOf = (state: TacticalCombatState, id: string | null): Side | null =>
  state.combatants.find((combatant) => combatant.id === id)?.side ?? null;

/**
 * CSIM2, Orders by pointer, Select: a click with the Shift key held on the figure or the row of a Combatant adds it to
 * the Selection, as the selected Combatant, or takes it out where it is in it. A Combatant of the other side than the
 * Selection leaves it as it was, and an empty Selection becomes that Combatant alone. Where the selected Combatant is
 * taken out, the one that joined the Selection last of those left is selected.
 */
export function shiftSelected(state: TacticalCombatState, selection: Selection, id: string): Selection {
  const side = sideOf(state, selection.selected);
  if (side === null || selection.combatants.length === 0) {
    return selectionOf(id);
  }
  if (sideOf(state, id) !== side) {
    return selection;
  }
  if (!selection.combatants.includes(id)) {
    return { combatants: [...selection.combatants, id], selected: id };
  }
  const left = selection.combatants.filter((item) => item !== id);
  return {
    combatants: left,
    selected: selection.selected === id ? (left.at(-1) ?? null) : selection.selected,
  };
}

/** CSIM2, Orders by pointer, Selection box: the point of a figure that must stand in the box, this high over the floor. */
export const FIGURE_MIDDLE_HEIGHT = 0.9;

/**
 * CSIM2, Orders by pointer, Selection box: the Selection a box makes when the button is released. `inBox` says whether
 * a point of the scene, in metres east, up, and south of the north-west corner of the floor, is seen in the box, and
 * `pressed` is the point of the floor where the drag was pressed. The Selection becomes the Combatants Able to fight
 * whose figures stand in the box, of the Agents' side where any of them do and of the Enemies' side otherwise, and the
 * selected Combatant is the one of them nearest to `pressed`. With `shift`, those of the side of the Selection join it
 * instead, and the selected Combatant stays the one it was. A box that holds no such Combatant leaves the Selection
 * as it was.
 */
export function boxSelected(
  state: TacticalCombatState,
  selection: Selection,
  inBox: (point: { readonly x: number; readonly y: number; readonly z: number }) => boolean,
  pressed: { readonly x: number; readonly z: number } | null,
  shift: boolean,
): Selection {
  const boxed = state.combatants.flatMap((combatant) => {
    if (!ableToFight(combatant)) {
      return [];
    }
    const place = placeOf(combatant, state.time);
    const middle = { x: place.x + 0.5, y: FIGURE_MIDDLE_HEIGHT, z: place.y + 0.5 };
    return inBox(middle) ? [{ combatant, middle }] : [];
  });
  const side = sideOf(state, selection.selected);
  if (shift && side !== null && selection.combatants.length > 0) {
    const joining = boxed
      .filter(({ combatant }) => combatant.side === side && !selection.combatants.includes(combatant.id))
      .map(({ combatant }) => combatant.id);
    return joining.length === 0
      ? selection
      : { combatants: [...selection.combatants, ...joining], selected: selection.selected };
  }
  const agents = boxed.filter(({ combatant }) => combatant.side === 'agents');
  const picked = agents.length > 0 ? agents : boxed;
  const [first] = picked;
  if (first === undefined) {
    return selection;
  }
  const distance = (middle: { readonly x: number; readonly z: number }): number =>
    pressed === null ? 0 : Math.hypot(middle.x - pressed.x, middle.z - pressed.z);
  let nearest = first;
  for (const each of picked) {
    if (distance(each.middle) < distance(nearest.middle)) {
      nearest = each;
    }
  }
  return {
    combatants: [
      nearest.combatant.id,
      ...picked.flatMap(({ combatant }) => (combatant === nearest.combatant ? [] : [combatant.id])),
    ],
    selected: nearest.combatant.id,
  };
}

/**
 * CSIM2, Orders by pointer: the Combatants an order by pointer is given to: the selected Combatant, and the others of
 * the Selection that are Able to fight, in the order they joined it. A Combatant of the Selection that is no longer
 * Able to fight is left out of it.
 */
export function selectionCombatants(state: TacticalCombatState, selection: Selection): TacticalCombatant[] {
  const selected = state.combatants.find((combatant) => combatant.id === selection.selected);
  if (selected === undefined) {
    return [];
  }
  const others = selection.combatants.flatMap((id) => {
    const combatant = state.combatants.find((item) => item.id === id);
    return combatant === undefined || combatant === selected || !ableToFight(combatant) ? [] : [combatant];
  });
  return [selected, ...others];
}

/** CSIM2, Fight, Selected Combatant: how many more Combatants the Selection holds, e.g. "4 more selected". */
export function moreSelectedLine(more: number): string | null {
  return more <= 0 ? null : `${groupDigits(more)} more selected`;
}

/**
 * CSIM2, Orders by pointer, Go to: a Selection is sent to a Tile so that it gathers around it. This many Tiles nearest
 * to the Tile clicked, for each Combatant of the Selection and some more, are looked at for the Tiles handed out.
 */
export const gatherTilesLookedAt = (combatants: number): number => 8 * combatants + 24;

/**
 * CSIM2, Orders by pointer, Go to: the Order inputs a click on a Tile makes to send the Selection, `combatants`, there
 * with the Step type marked, so that it gathers around that Tile. The Tiles are that Tile and the Tiles nearest to it,
 * in order of their distance from it, each one on which no Combatant Able to fight stands but one of the Selection, and
 * to which `hasPath` says `getTacticalPath` returns a Path for a Combatant of the Selection, as many as there are
 * Combatants. They are handed out one pair at a time, the pair of a Combatant and a Tile with a Path between them and
 * the least distance between them first; of pairs as far apart, that of the Tile nearer to the Tile clicked, and then
 * that of the Combatant that comes first in the Selection. A Combatant left without a Tile is given no Go to, but where
 * none is given one, the first is given the Go to the Tile clicked, so that the rules say why it cannot go there.
 * Only the Tiles nearest to the Tile clicked are looked at; see `gatherTilesLookedAt`.
 */
export function gatherInputs(
  state: TacticalCombatState,
  combatants: readonly TacticalCombatant[],
  tile: TilePosition,
  stepType: StepType,
  hasPath: (combatant: string, tile: TilePosition) => boolean,
): TacticalInput[] {
  const goTo = (combatant: string, to: TilePosition): TacticalInput => ({
    kind: 'order',
    combatant,
    order: { kind: 'goTo', tile: to, stepType },
  });
  const [first] = combatants;
  if (first === undefined) {
    return [];
  }
  const ids = new Set(combatants.map((combatant) => combatant.id));
  const held = new Set(
    state.combatants
      .filter((combatant) => ableToFight(combatant) && !ids.has(combatant.id))
      .map((combatant) => `${combatant.tile.x},${combatant.tile.y}`),
  );
  const known = new Map<string, boolean>();
  const pathed = (combatant: string, to: TilePosition): boolean => {
    const key = `${combatant}@${to.x},${to.y}`;
    let found = known.get(key);
    if (found === undefined) {
      found = hasPath(combatant, to);
      known.set(key, found);
    }
    return found;
  };
  const near: TilePosition[] = [];
  for (let y = 0; y < state.map.height; y += 1) {
    for (let x = 0; x < state.map.width; x += 1) {
      near.push({ x, y });
    }
  }
  const away = (a: TilePosition, b: TilePosition): number => Math.hypot(a.x - b.x, a.y - b.y);
  near.sort((a, b) => away(a, tile) - away(b, tile) || a.y - b.y || a.x - b.x);
  const tiles: TilePosition[] = [];
  for (const each of near.slice(0, gatherTilesLookedAt(combatants.length))) {
    if (tiles.length === combatants.length) {
      break;
    }
    if (!held.has(`${each.x},${each.y}`) && combatants.some((combatant) => pathed(combatant.id, each))) {
      tiles.push(each);
    }
  }
  const pairs = combatants.flatMap((combatant, who) =>
    tiles.map((to, where) => ({ combatant, to, who, where, distance: away(combatant.tile, to) })),
  );
  pairs.sort((a, b) => a.distance - b.distance || a.where - b.where || a.who - b.who);
  const given = new Set<string>();
  const taken = new Set<number>();
  const inputs: TacticalInput[] = [];
  for (const pair of pairs) {
    if (given.has(pair.combatant.id) || taken.has(pair.where) || !pathed(pair.combatant.id, pair.to)) {
      continue;
    }
    given.add(pair.combatant.id);
    taken.add(pair.where);
    inputs.push(goTo(pair.combatant.id, pair.to));
  }
  return inputs.length === 0 ? [goTo(first.id, tile)] : inputs;
}

/**
 * CSIM2, Combatant menu: the Combatant whose menu a click of the secondary mouse button on a Tile opens, in the fight
 * and at its end: the one that stands there, unless the click is a Shoot or a Strike, i.e. while the Orders by pointer
 * checkbox is on, the fight goes on, and that one is an opponent of the Selection that is Able to fight.
 */
export function menuCombatant(
  state: TacticalCombatState,
  selection: Selection,
  tile: TilePosition | null,
  ordersByPointer: boolean,
): TacticalCombatant | null {
  const on = state.stage === 'placement' ? null : combatantOn(state, tile);
  const ordered =
    on !== null &&
    ordersByPointer &&
    state.stage === 'fight' &&
    ableToFight(on) &&
    selectionCombatants(state, selection).some((combatant) => combatant.side !== on.side);
  return ordered ? null : on;
}

/**
 * CSIM2, Orders by pointer, Shoot or Strike, and Face: the Order inputs a click of the secondary mouse button on a Tile
 * makes in the fight, one for each Combatant of the Selection, `combatants`, by `secondaryClick`; a Combatant that
 * stands on the Tile faced is given none. The Shot type of each is the one in force for it; see `shotTypeInForce`.
 */
export function secondaryClicks(
  state: TacticalCombatState,
  combatants: readonly TacticalCombatant[],
  tile: TilePosition | null,
  attack: AttackByPointer,
): TacticalInput[] {
  return combatants.flatMap((combatant) => {
    const each = attack === 'strike' ? attack : shotTypeInForce(combatant, attack);
    const input = secondaryClick(state, combatant, tile, each);
    return input === null ? [] : [input];
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Figures

/** How far a Tactical action has come at a time, from 0 as it starts to 1 as it ends. */
export function actionShare(
  action: { readonly started: number; readonly ends: number },
  time: number,
): number {
  return action.ends <= action.started
    ? 1
    : clamp01((time - action.started) / (action.ends - action.started));
}

/**
 * CSIM2, Combatants on the Map view, Step: where the figure of a Combatant stands at a time, in Tiles. Over a Step it
 * glides from the Tile it leaves to the Tile it goes to; a Step that opens a Door stands until the Door is open, and
 * glides from then on.
 */
export function placeOf(
  combatant: TacticalCombatant,
  time: number,
): { readonly x: number; readonly y: number } {
  const { action, tile } = combatant;
  if (action?.kind !== 'step') {
    return tile;
  }
  const started = action.doorOpensAt ?? action.started;
  const share = actionShare({ started, ends: action.ends }, time);
  return { x: lerp(tile.x, action.to.x, share), y: lerp(tile.y, action.to.y, share) };
}

/** A Step the figure of a Combatant made or makes, with the ground it had covered since it stood when it started. */
interface SteppedGround {
  readonly started: number;
  readonly ends: number;
  readonly to: TilePosition;
  /** How far the Step goes, in Tiles: 1 for a straight Step, and more for a diagonal one. */
  readonly length: number;
  /** The ground covered since the figure stood, when the Step started, in Tiles. */
  readonly before: number;
}

/**
 * CSIM2, Combatants on the Map view, Step: for each Combatant, the last Step the Map view showed it making, with the
 * ground its figure had covered since it stood when that Step started. A Tactical combat state holds only the Step
 * under way, so whoever shows one state after another keeps this from each to the next; see `groundCovered`.
 */
export type GroundCovered = ReadonlyMap<string, SteppedGround>;

const NO_GROUND: GroundCovered = new Map();

/** A Step follows another at once when it starts within a Tick of the end of that one. */
const followsAt = (ended: number, started: number): boolean => started >= ended && started - ended <= TICK;

/**
 * The ground the figure of a Combatant had covered since it stood when it started a Step. A Step that opens a Door
 * starts from rest, and so does one that follows no other at once. Of the Steps before it the state tells only the
 * last, by the Tile it left, so without `known`, the Step shown before, the figure counts as having stood before that
 * one.
 */
function coveredBefore(
  combatant: TacticalCombatant,
  step: { readonly started: number; readonly doorOpensAt: number | null },
  known: SteppedGround | undefined,
): number {
  const { tile, left } = combatant;
  if (step.doorOpensAt !== null) {
    return 0;
  }
  if (known !== undefined && followsAt(known.ends, step.started) && sameTile(known.to, tile)) {
    return known.before + known.length;
  }
  return left !== null && followsAt(left.at, step.started)
    ? Math.hypot(tile.x - left.tile.x, tile.y - left.tile.y)
    : 0;
}

/**
 * CSIM2, Combatants on the Map view, Step: the ground covered that goes with a state, from the one that went with
 * the state shown before, or from null where none was. The Step a Combatant makes adds to the ground of the Step it
 * follows at once, so that the legs of its figure go on from Step to Step. A Step of a time later than that of the
 * state is dropped, e.g. after the replay went back.
 */
export function groundCovered(kept: GroundCovered | null, state: TacticalCombatState): GroundCovered {
  let next: Map<string, SteppedGround> | null = null;
  const changed = (): Map<string, SteppedGround> => {
    next ??= new Map(kept ?? NO_GROUND);
    return next;
  };
  for (const combatant of state.combatants) {
    const { id, action, tile } = combatant;
    const shown = kept?.get(id);
    const known = shown !== undefined && shown.started > state.time ? undefined : shown;
    if (known !== shown) {
      changed().delete(id);
    }
    if (
      action?.kind === 'step' &&
      (known === undefined || known.started !== action.started || !sameTile(known.to, action.to))
    ) {
      changed().set(id, {
        started: action.started,
        ends: action.ends,
        to: action.to,
        length: Math.hypot(action.to.x - tile.x, action.to.y - tile.y),
        before: coveredBefore(combatant, action, known),
      });
    }
  }
  return next ?? kept ?? NO_GROUND;
}

/**
 * CSIM2, Combatants on the Map view, Step: how the figure of a Combatant goes at a time: by the Step type of its
 * Step, the ground it has covered since it stood, and the ground it still covers before it stands, which is the rest
 * of this Step unless its Go to names a Tile farther than this Step goes. Over a Step it covers ground from when it
 * starts to glide. `covered` is the ground covered that goes with the state of the Combatant; without it the figure
 * counts as having stood before the last Step the state tells of. Null while it makes no Step.
 */
export function strideOf(
  combatant: TacticalCombatant,
  time: number,
  covered: GroundCovered | null = null,
): FigureStride | null {
  const { action, tile, left, order } = combatant;
  const shown = covered?.get(combatant.id);
  if (action === null) {
    // Between two Steps of one Go to a Combatant has no Tactical action for a Tick, over which it still goes.
    if (
      left === null ||
      time < left.at ||
      time - left.at > TICK ||
      order?.kind !== 'goTo' ||
      sameTile(order.tile, tile)
    ) {
      return null;
    }
    const last = shown !== undefined && shown.ends === left.at && sameTile(shown.to, tile) ? shown : null;
    return {
      stepType: order.stepType,
      covered:
        last === null ? Math.hypot(tile.x - left.tile.x, tile.y - left.tile.y) : last.before + last.length,
      ahead: null,
    };
  }
  if (action.kind !== 'step') {
    return null;
  }
  const started = action.doorOpensAt ?? action.started;
  const share = actionShare({ started, ends: action.ends }, time);
  const length = Math.hypot(action.to.x - tile.x, action.to.y - tile.y);
  const known = shown !== undefined && shown.started === action.started ? shown : undefined;
  const before = known?.before ?? coveredBefore(combatant, action, shown);
  return {
    stepType: action.stepType,
    covered: before + share * length,
    ahead: order?.kind !== 'goTo' || sameTile(order.tile, action.to) ? (1 - share) * length : null,
  };
}

/** What the weapons of the Combatants shoot like: the `shot` of a Weapon, or null for one the Game build has not. */
export type ShotOf = (weapon: string) => ShotKind | null;

/** CSIM2, Combatants on the Map view, Fallen: how high a Blow throws the one it fells, in metres: at its chest. */
const BLOW_HEIGHT = 1.2;

/** The `shot` a weapon is drawn and heard with when the Game build has not the Weapon. */
const UNKNOWN_SHOT: ShotKind = 'rifle';

/** CSIM2, Combatants on the Map view, Fire: when the shots of a Fire are seen to land: once their rounds have crossed. */
function landsAt(
  state: TacticalCombatState,
  fire: { readonly time: number; readonly shooter: string },
  shotOf: ShotOf,
): number {
  const weapon = state.combatants.find((item) => item.id === fire.shooter)?.weapon ?? '';
  return fire.time + landsAfter(shotOf(weapon) ?? UNKNOWN_SHOT) * TIME_UNIT;
}

/**
 * CSIM2, Combatants on the Map view, Fallen: the time at which a Combatant that is not Able to fight ceased to be, and
 * what threw it then: the shot of the Fire, the Blow, or the Blast that felled it, by the share of the most Health it
 * can have that it took, or the burn or its own exhaustion, which throw it nowhere. One that fell Unconscious was thrown
 * by the Blow or the Blast of that time that stunned it. Null where no entry of the Tactical log felled it.
 * `strikes` is when that is seen to strike it, at which its fall starts: a shot strikes once its round has crossed.
 */
function felledBy(
  state: TacticalCombatState,
  combatant: TacticalCombatant,
  shotOf: ShotOf,
): { readonly time: number; readonly strikes: number; readonly cause: FallCause } | null {
  const { id } = combatant;
  // What throws it is as strong as what it took of it, of its health or as Stun.
  const took = (record: { readonly healthRemovedHundredths: number; readonly stun?: number }): number =>
    Math.max(record.healthRemovedHundredths, (record.stun ?? 0) * 100) / combatant.mostHealthHundredths;
  // The time at which it fell Unconscious, once an entry that tells so is met.
  let stunnedAt: number | null = null;
  for (let index = state.log.length - 1; index >= 0; index -= 1) {
    const entry = state.log[index];
    if (entry === undefined) {
      continue;
    }
    if (stunnedAt !== null && entry.time !== stunnedAt) {
      break;
    }
    // Whether a harm felled it, by its wound or, at the time at which it fell Unconscious, by its Stun.
    const felled = (harm: TacticalHarmRecord): boolean =>
      harm.combatant === id && (harm.fell || (stunnedAt !== null && harm.stun > 0));
    if (entry.kind === 'fire') {
      const shot = entry.shots.find((item) => item.combatant === id && item.fell);
      if (shot !== undefined) {
        const at = scenePointOfVoxels(shot.at);
        const from =
          entry.muzzle === null
            ? { x: entry.from.x + 0.5, y: at.y, z: entry.from.y + 0.5 }
            : scenePointOfVoxels(entry.muzzle);
        return {
          time: entry.time,
          strikes: landsAt(state, entry, shotOf),
          cause: { kind: 'shot', from, at, took: took(shot) },
        };
      }
    } else if (entry.kind === 'blast') {
      const harm = entry.harmed.find(felled);
      if (harm !== undefined) {
        const explosive = state.explosives.find((item) => item.id === entry.explosive);
        return {
          time: entry.time,
          strikes: entry.time,
          cause: {
            kind: 'blast',
            point: scenePointOfVoxels(entry.point),
            radius: (explosive?.blastRadius ?? 0) / 100,
            took: took(harm),
          },
        };
      }
    } else if (entry.kind === 'blow') {
      if (entry.harm !== null && felled(entry.harm)) {
        const over = (tile: TilePosition) => ({ x: tile.x + 0.5, y: BLOW_HEIGHT, z: tile.y + 0.5 });
        return {
          time: entry.time,
          strikes: entry.time,
          cause: { kind: 'shot', from: over(entry.from), at: over(entry.to), took: took(entry.harm) },
        };
      }
    } else if (
      (entry.kind === 'burn' && entry.combatant === id && entry.fell) ||
      (entry.kind === 'collapsed' && entry.combatant === id)
    ) {
      return { time: entry.time, strikes: entry.time, cause: { kind: 'slump' } };
    } else if (entry.kind === 'unconscious' && entry.combatant === id) {
      stunnedAt = entry.time;
    }
  }
  return stunnedAt === null ? null : { time: stunnedAt, strikes: stunnedAt, cause: { kind: 'slump' } };
}

/** What the Map view shows of the Combat map of a state, by that Combat map, without a Door open or a Piece broken. */
const plainShown = new WeakMap<CombatMap, { readonly pieces: PieceCatalog; readonly shown: MapShown }>();

/**
 * The Pieces that stand on a Combat map, by what stands: the Blasts until then and the Open Doors, so that every body
 * that falls among the same Pieces shares them. At most `SOLIDS_KEPT` are kept for a Combat map.
 */
const solidsKept = new WeakMap<CombatMap, Map<string, Solids>>();
const SOLIDS_KEPT = 16;

/**
 * CSIM2, Combatants on the Map view, Fallen: the Pieces that stand at a time, among which a body falls: those of the
 * Combat map with the Doors that are open, without the Voxel columns that the Blasts until then broke, and without
 * the glass they shattered.
 */
function solidsAt(state: TacticalCombatState, pieces: PieceCatalog, time: number): Solids {
  let plain = plainShown.get(state.map);
  if (plain === undefined || plain.pieces !== pieces) {
    plain = { pieces, shown: mapShown(state.map, pieces) };
    plainShown.set(state.map, plain);
    solidsKept.delete(state.map);
  }
  const blasts = state.log.filter((entry) => entry.kind === 'blast' && entry.time <= time);
  const doors = state.openDoors.map((edge) => `${edge.line}${edge.x},${edge.y}`).join(';');
  const key = `${blasts.length}|${doors}`;
  let kept = solidsKept.get(state.map);
  if (kept === undefined) {
    kept = new Map();
    solidsKept.set(state.map, kept);
  }
  const known = kept.get(key);
  if (known !== undefined) {
    return known;
  }
  const broken = new Map<string, { readonly where: BrokenPiece; readonly columns: Set<number> }>();
  const bursts: Burst[] = [];
  for (const entry of blasts) {
    if (entry.kind !== 'blast') {
      continue;
    }
    for (const piece of entry.pieces) {
      const where =
        piece.edge === null
          ? `tile:${piece.tile?.x ?? 0},${piece.tile?.y ?? 0}`
          : `${piece.edge.line}:${piece.edge.x},${piece.edge.y}`;
      const had = broken.get(where);
      if (had === undefined) {
        broken.set(where, {
          where:
            piece.edge === null
              ? { tile: piece.tile ?? { x: 0, y: 0 }, columns: [] }
              : { edge: piece.edge, columns: [] },
          columns: new Set(piece.columns),
        });
      } else {
        for (const column of piece.columns) {
          had.columns.add(column);
        }
      }
    }
    const explosive = state.explosives.find((item) => item.id === entry.explosive);
    const point = scenePointOfVoxels(entry.point);
    bursts.push({
      x: point.x,
      z: point.z,
      breachRadius: (explosive?.breachRadius ?? 0) / 100,
      blastRadius: (explosive?.blastRadius ?? 0) / 100,
    });
  }
  const shown: MapShown = {
    ...plain.shown,
    openDoors: state.openDoors,
    broken: [...broken.values()].map(({ where, columns }) => ({ ...where, columns: [...columns] })),
  };
  const solids = solidsOf(shown, bursts);
  if (kept.size >= SOLIDS_KEPT) {
    const oldest = kept.keys().next().value;
    if (oldest !== undefined) {
      kept.delete(oldest);
    }
  }
  kept.set(key, solids);
  return solids;
}

/**
 * CSIM2, Combatants on the Map view, Fallen: how each Combatant Able to fight was last drawn, by the seed of its
 * Tactical combat and its identifier, so that its fall starts from the pose it had, e.g. in a Step.
 */
const lastStanding = new Map<
  string,
  {
    readonly pose: FigurePose;
    readonly time: number;
    readonly going: { readonly x: number; readonly z: number };
    readonly action: TacticalCombatant['action'];
  }
>();
const LAST_STANDING_KEPT = 2000;

/** How a Combatant was last drawn while it stood, where that was about the time `at` at which it fell; else null. */
function lastStandingAt(state: TacticalCombatState, id: string, at: number) {
  const last = lastStanding.get(`${state.seed}|${id}`);
  return last !== undefined && last.time <= at + TIME_UNIT && last.time >= at - 3 * TIME_UNIT ? last : null;
}

/** How fast the figure of a Combatant goes over the floor at a time, in metres a second: in a Step, and else not. */
function goingOf(combatant: TacticalCombatant): { readonly x: number; readonly z: number } {
  const { action, tile } = combatant;
  if (action?.kind !== 'step') {
    return { x: 0, z: 0 };
  }
  const seconds = (action.ends - (action.doorOpensAt ?? action.started)) / TIME_UNIT / TIME_UNITS_A_SECOND;
  return seconds <= 0
    ? { x: 0, z: 0 }
    : { x: (action.to.x - tile.x) / seconds, z: (action.to.y - tile.y) / seconds };
}

/**
 * CSIM2, Combatants on the Map view, Fallen: the figure of a Combatant that is not Able to fight, at a time: its rag
 * doll as its fall has it then, and how dark it is. The fall starts from how the figure was last drawn while it stood,
 * where that was about the time it fell, and from `standing` otherwise. Until what felled it is seen to strike it, e.g.
 * while the round still crosses, the figure stands so, and one that was in a Step goes on.
 */
function fallenPose(
  state: TacticalCombatState,
  combatant: TacticalCombatant,
  standing: FigurePose,
  time: number,
  pieces: PieceCatalog | null,
  shotOf: ShotOf,
): FigurePose {
  const felled = felledBy(state, combatant, shotOf);
  const at = felled?.time ?? null;
  const inSeconds = (ticks: number): number => ticks / TIME_UNIT / TIME_UNITS_A_SECOND;
  const key = `${state.seed}|${state.map.id}|${combatant.id}|${at ?? 'none'}|${combatant.tile.x},${combatant.tile.y}|${combatant.facing}`;
  const fall = fallOf(key, () => {
    const last = at === null ? null : lastStandingAt(state, combatant.id, at);
    const from = last?.pose ?? standing;
    const going = last?.going ?? { x: 0, z: 0 };
    // How long it goes on in its Step before it is struck.
    const goesOn = felled === null ? 0 : inSeconds(felled.strikes - felled.time);
    return {
      build: from.build,
      start: dollStart({
        ...from,
        x: from.x + going.x * goesOn,
        y: from.y + going.z * goesOn,
        shot: standing.shot,
      }),
      going,
      cause: felled?.cause ?? { kind: 'slump' },
      seed: numberOf(combatant.id) + (at ?? 0) * 0.37,
      solids: pieces === null ? NO_SOLIDS : solidsAt(state, pieces, at ?? state.time),
      bounds: { width: state.map.width, height: state.map.height },
    };
  });
  const seconds = felled === null ? Infinity : inSeconds(time - felled.strikes);
  const { limp, fallen } = limpAt(fall, seconds);
  return { ...standing, fallen, limp, aim: null, release: null };
}

/**
 * CSIM2, Combatants on the Map view, Release: a figure comes back to how it holds itself over this many Time Units
 * after its Release took effect, and one that set an Explosive down is this much lower meanwhile where the rules are
 * not asked how high a Kneeling body is, in metres.
 */
export const RELEASE_SETTLE = 3;
const SET_DROP = 0.65;

/**
 * CSIM2, Combatants on the Map view, Release: what the figure of a Combatant does with an Explosive at a time: over
 * its Release, how far that has come, and for a moment after the Release took effect, how far it has come back. Null
 * otherwise.
 */
function releaseOf(
  state: TacticalCombatState,
  combatant: TacticalCombatant,
  time: number,
): FigureRelease | null {
  const lookOf = (id: string): Pick<FigureRelease, 'delivery' | 'look'> | null => {
    const explosive = state.explosives.find((item) => item.id === id);
    return explosive === undefined ? null : { delivery: explosive.delivery, look: explosive.blast };
  };
  const { action } = combatant;
  if (action?.kind === 'release') {
    const look = lookOf(action.explosive);
    return look === null ? null : { ...look, share: actionShare(action, time), settled: 0 };
  }
  for (let index = state.log.length - 1; index >= 0; index -= 1) {
    const entry = state.log[index];
    if (entry === undefined || entry.time <= time - RELEASE_SETTLE * TIME_UNIT) {
      break;
    }
    if (entry.kind === 'release' && entry.combatant === combatant.id && entry.time <= time) {
      const look = lookOf(entry.explosive);
      return look === null
        ? null
        : { ...look, share: 1, settled: clamp01((time - entry.time) / (RELEASE_SETTLE * TIME_UNIT)) };
    }
  }
  return null;
}

/**
 * CSIM2, Combatants on the Map view, Blow: a figure draws its weapon back over this share of its Blow, by this much of
 * how far it then thrusts it ahead, and comes back to how it holds itself over this many Time Units after the Blow took
 * effect.
 */
const BLOW_DRAWN = 0.55;
const BLOW_BACK = 0.45;
export const BLOW_SETTLE = 3;

/** CSIM2, Combatants on the Map view, Blow: how a figure strikes at a moment. */
interface Striking {
  /** The Tile toward which it strikes. */
  readonly toward: TilePosition;
  /** How far it has turned there and brought its weapon up level, from 0 to 1. */
  readonly ready: number;
  /** How far it thrusts its weapon ahead, below 0 while it draws it back; see `FigurePose`. */
  readonly thrust: number;
}

/**
 * What is left at a time of the last Blow of a Combatant that took effect no more than a moment before; null for none.
 */
function struckOf(state: TacticalCombatState, id: string, time: number): Striking | null {
  for (let index = state.log.length - 1; index >= 0; index -= 1) {
    const entry = state.log[index];
    if (entry === undefined || entry.time <= time - BLOW_SETTLE * TIME_UNIT) {
      break;
    }
    if (entry.kind === 'blow' && entry.striker === id && entry.time <= time) {
      const left = 1 - clamp01((time - entry.time) / (BLOW_SETTLE * TIME_UNIT));
      return { toward: entry.to, ready: left, thrust: left * left };
    }
  }
  return null;
}

/**
 * CSIM2, Combatants on the Map view, Blow: how a Combatant strikes at a time: over its Blow it turns to the one it
 * strikes, draws its weapon back, and thrusts it ahead as the Blow takes effect, and for a moment after that it comes
 * back. Null otherwise. `standsOn` gives the Tile on which its side takes a target to stand.
 */
function strikingOf(
  state: TacticalCombatState,
  combatant: TacticalCombatant,
  time: number,
  standsOn: (target: string) => TilePosition | null,
): Striking | null {
  const { action, id } = combatant;
  if (action?.kind !== 'blow') {
    return struckOf(state, id, time);
  }
  // A Blow that follows another starts from how that one left the figure.
  const before = struckOf(state, id, action.started);
  const share = actionShare(action, time);
  const drawn = Math.sin((clamp01(share / BLOW_DRAWN) * Math.PI) / 2);
  const ahead = clamp01((share - BLOW_DRAWN) / (1 - BLOW_DRAWN));
  return {
    toward: standsOn(action.target) ?? combatant.tile,
    ready: lerp(before?.ready ?? 0, 1, drawn),
    thrust: lerp(lerp(before?.thrust ?? 0, -BLOW_BACK, drawn), 1, ahead * ahead),
  };
}

/** A Tile of no Combat map, on which the reach of a Lean is measured. */
const ANY_TILE: TilePosition = { x: 0, y: 0 };

/**
 * CSIM2, Combatants on the Map view, Kneeling and Lean: how far out a Combatant with a Lean holds its weapon from where
 * it holds it without one, on the floor, in metres toward east and toward south: as far as the rules move its Weapon
 * voxel for that Lean and its Facing.
 */
export function leanReach(lean: Direction, facing: Facing): FloorPoint {
  const without = weaponPoint(ANY_TILE, UPRIGHT, facing, false);
  const leaning = weaponPoint(ANY_TILE, { kneeling: false, lean }, facing, false);
  return { x: (leaning.x - without.x) / TILE_VOXELS, z: (leaning.y - without.y) / TILE_VOXELS };
}

/**
 * CSIM2, Combatants on the Map view, Kneeling and Lean: how much lower than a figure that stands the figure of a
 * Combatant is while it is Kneeling, in metres: by as much as its body is lower than a standing one, which is less
 * where it kneels up, and more where it lies low. The bodies of the rules are made of the figure lowered by exactly
 * this.
 */
export const kneelingDrop = (kneelsUp: boolean, low = false): number =>
  heightOfVoxels(BODY_HEIGHTS.standing - BODY_HEIGHTS[low ? 'low' : stanceOf(true, kneelsUp)]);

/**
 * CSIM2, Combatants on the Map view: the figure of each Combatant at a time, by what it does then.
 *
 * - **Step and Rotation:** it glides over its Step, in the gait of the Step type, and turns over its Rotation.
 * - **Weapon:** its weapon swings up over a Raise and down over a Lower, all the way or to the hip, from which it makes
 *   its Hip shots.
 * - **Refill:** it looks down at its weapon, and its free hand goes from there to its belt and back.
 * - **Kneeling and Lean:** it goes down on one knee over its Kneel and comes up over its Stand up, and it bends out
 *   over its Lean out and comes back over its Lean back.
 * - **Aim:** it turns from its Facing to its target over the Aim, and the line runs from its weapon to the Aim point.
 * - **Recover:** its weapon kicks back at the Fire and comes forward again over the Recover, as it turns back to its
 *   Facing.
 * - **Blow:** it turns to the one it strikes, draws its weapon back, and thrusts it ahead as the Blow takes effect.
 * - **Release:** over its Release it throws, launches, or goes down and sets the Explosive on the floor, by the
 *   `delivery` of the Explosive, and comes back to how it holds itself once the Release took effect.
 * - **Fallen:** a Combatant that is not Able to fight falls as a rag doll from what felled it on, thrown by it, and
 *   then lies where it came to rest; see `rag-doll.ts`.
 *
 * Each figure stands where its Combatant is. Where a side takes a Combatant to be that it has not Spotted is told by
 * `contactPose`, and whom a figure aims or strikes at it turns to as its side takes that one to stand.
 *
 * `time` is the time shown, which is that of the state or less than a Tick after it, and `covered` the ground
 * covered that goes with the state; see `strideOf`. `bodies` is what the rules hold of the body of each Combatant in
 * the state: without it no figure kneels, and no line of an Aim is drawn. `pieces` gives the Pieces among which a body
 * falls; without it a body falls through every Piece to the floor.
 */
export function figurePoses(
  state: TacticalCombatState,
  time: number,
  selection: Selection,
  shotOf: ShotOf,
  covered: GroundCovered | null = null,
  bodies: readonly TacticalBody[] = [],
  pieces: PieceCatalog | null = null,
): FigurePose[] {
  // Each Combatant of the Selection stands in a ring, and the selected Combatant in a thicker one.
  const ringed = new Set(selectionCombatants(state, selection).map((combatant) => combatant.id));
  const places = new Map(state.combatants.map((combatant) => [combatant.id, placeOf(combatant, time)]));
  // Where the other side takes each Combatant to stand, at which it aims, fires, and strikes (TCOMBAT, Contacts).
  const taken = new Map(
    state.combatants.map(({ id, contact }) => [id, contact === null ? places.get(id) : contact.tile]),
  );
  const bodyOf = new Map(bodies.map((body) => [body.combatant, body]));
  return state.combatants.map((combatant): FigurePose => {
    const { action } = combatant;
    const place = places.get(combatant.id) ?? combatant.tile;
    const share = action === null ? 0 : actionShare(action, time);
    const body = bodyOf.get(combatant.id);
    // Lean: it bends out over its Lean out, toward the direction of that Lean, and comes back over its Lean back.
    const leans = action?.kind === 'leanOut' ? action.to : combatant.lean;
    const leant = action?.kind === 'leanOut' ? share : action?.kind === 'leanBack' ? 1 - share : 1;
    const reach = leans === null ? null : leanReach(leans, combatant.facing);
    const lean = reach === null ? null : { x: reach.x * leant, z: reach.z * leant };
    // It turns to its target from where it holds its weapon, as the figure of a shooter does; see `firingPose`.
    const towardPlace = (end: { readonly x: number; readonly y: number } | undefined): number | null => {
      const from = { x: place.x + (lean?.x ?? 0), y: place.y + (lean?.z ?? 0) };
      return end === undefined || (from.x === end.x && from.y === end.y)
        ? null
        : Math.atan2(end.x - from.x, end.y - from.y);
    };
    const toward = (target: string): number | null => towardPlace(taken.get(target));
    const facing = facingTurn(combatant.facing);
    let turn = facing;
    if (action?.kind === 'rotation') {
      turn = turnBetween(facing, facingTurn(action.to), share);
    } else if (action?.kind === 'aim') {
      turn = turnBetween(facing, toward(action.target) ?? facing, share);
    } else if (action?.kind === 'fire') {
      turn = toward(action.target) ?? facing;
    } else if (action?.kind === 'recover' && combatant.settled !== null) {
      turn = turnBetween(toward(combatant.settled.target) ?? facing, facing, share);
    }
    // Blow: it turns to the one it strikes, with its weapon level, and comes back for a moment after it.
    const striking = ableToFight(combatant)
      ? strikingOf(state, combatant, time, (target) => taken.get(target) ?? null)
      : null;
    if (striking !== null) {
      turn = turnBetween(turn, towardPlace(striking.toward) ?? turn, striking.ready);
    }
    // Weapon: how much of it is at a height, over a Raise or a Lower that leaves that height or comes to it.
    const heldAt = (height: WeaponCarry): number => {
      const before = combatant.carry === height ? 1 : 0;
      return action?.kind === 'raise' || action?.kind === 'lower'
        ? lerp(before, action.to === height ? 1 : 0, share)
        : before;
    };
    const raised = heldAt('raised');
    const atHip = heldAt('atHip');
    // Kneeling: it goes down over its Kneel and comes up over its Stand up.
    const knelt =
      action?.kind === 'kneel' ? share : action?.kind === 'standUp' ? 1 - share : combatant.kneeling ? 1 : 0;
    const aimPoint = action?.kind === 'aim' ? (body?.aimPoint ?? null) : null;
    // Release: it throws, launches, or goes down and sets the Explosive on the floor, and comes back from it.
    const release = ableToFight(combatant) ? releaseOf(state, combatant, time) : null;
    const kneel = body === undefined ? 0 : kneelingDrop(body.kneelsUp, body.low) * knelt;
    const drop =
      release?.delivery === 'set'
        ? (body === undefined ? SET_DROP : kneelingDrop(body.kneelsUp)) * setDown(release)
        : 0;
    const pose: FigurePose = {
      id: combatant.id,
      side: combatant.side,
      x: place.x,
      y: place.y,
      facing: turn,
      ring: combatant.id === selection.selected ? 'selected' : ringed.has(combatant.id) ? 'selection' : null,
      build: bodyBuildOf(combatant.effectiveArmor),
      shot: shotOf(combatant.weapon) ?? UNKNOWN_SHOT,
      stride: strideOf(combatant, time, covered),
      raised: striking === null ? raised : lerp(raised, 1, striking.ready),
      ...(atHip === 0 ? {} : { hip: striking === null ? atHip : lerp(atHip, 0, striking.ready) }),
      ...(action?.kind === 'refill' ? { refill: share } : {}),
      kick: action?.kind === 'recover' ? 1 - share : 0,
      ...(striking === null ? {} : { thrust: striking.thrust }),
      fallen: 0,
      kneel: Math.max(kneel, drop),
      lean,
      // Aim: the line runs to the Aim point, and the two lines beside it open by the Firing cone.
      aim:
        aimPoint === null
          ? null
          : { target: scenePointOfVoxels(aimPoint), spread: combatant.settled?.spread ?? 0 },
      ...(release === null ? {} : { release }),
    };
    if (!ableToFight(combatant)) {
      // Fallen: it falls as a rag doll from the pose it had.
      return fallenPose(state, combatant, pose, time, pieces, shotOf);
    }
    if (state.stage === 'fight') {
      if (lastStanding.size >= LAST_STANDING_KEPT) {
        lastStanding.clear();
      }
      lastStanding.set(`${state.seed}|${combatant.id}`, { pose, time, going: goingOf(combatant), action });
    }
    return pose;
  });
}

/**
 * CSIM2, What each side knows: the figure that stands for a Combatant where a side takes it to be: on the Tile of its
 * Contact, with the Facing, the Kneeling, and the Lean the Contact shows, with its weapon lowered, and half
 * see-through. `pose` is how the Combatant itself is drawn, which tells what it wears and what weapon it has.
 */
export function contactPose(pose: FigurePose, contact: TacticalContact): FigurePose {
  return {
    id: pose.id,
    side: pose.side,
    x: contact.tile.x,
    y: contact.tile.y,
    facing: facingTurn(contact.facing),
    ring: pose.ring,
    build: pose.build,
    shot: pose.shot,
    stride: null,
    raised: 0,
    kick: 0,
    ghost: true,
    fallen: 0,
    kneel: contact.kneeling ? kneelingDrop(false) : 0,
    lean: contact.lean === null ? null : leanReach(contact.lean, contact.facing),
    aim: null,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Shots

/** How the figure of a shooter held itself at a Fire: how much lower than one that stands, and how far out its Lean had it. */
interface ShooterHeld {
  readonly kneel: number;
  readonly lean: FloorPoint | null;
}

/** By which `shootersHeld` names the place of a Weapon voxel over the Tile of its Combatant, in Voxels. */
const overTile = (x: number, y: number, z: number, fromHip: boolean): string => `${x}/${y}/${z}/${fromHip}`;

/**
 * Every way in which a shooter holds itself, by where its Weapon voxel is then over its Tile: the Tactical log holds of a
 * Fire only that. A Lean and Kneeling take the Weapon voxel of a Hip shot less far than that of every other shot.
 */
const shootersHeld: ReadonlyMap<string, ShooterHeld> = new Map(
  [false, true].flatMap((fromHip) =>
    FACINGS.flatMap((facing) =>
      [null, ...DIRECTIONS].flatMap((lean) =>
        (['standing', 'kneeling', 'kneelingUp'] as const).map((stance): [string, ShooterHeld] => {
          const kneeling = stance !== 'standing';
          const up = stance === 'kneelingUp';
          const { x, y, z } = weaponPoint(ANY_TILE, { kneeling, lean }, facing, up, fromHip);
          return [
            overTile(x, y, z, fromHip),
            { kneel: kneeling ? kneelingDrop(up) : 0, lean: lean === null ? null : leanReach(lean, facing) },
          ];
        }),
      ),
    ),
  ),
);

/**
 * CSIM2, Combatants on the Map view, Fire: the figure of a shooter as it stood when it made a Fire, of which the
 * Tactical log holds the Tile it stood on, the Tile of its target, and the middle of its Weapon voxel, `weapon`. It
 * holds itself as a Combatant with that Weapon voxel does, and it is turned from where it holds its weapon toward the
 * Tile of its target, with its weapon at the hip for a Hip shot and raised for every other. So a shot leaves the muzzle
 * of the figure as it is drawn, Kneeling and with a Lean too.
 */
export function firingPose(
  combatant: TacticalCombatant,
  tile: TilePosition,
  toward: TilePosition,
  shot: ShotKind,
  weapon: VoxelPoint,
  fromHip: boolean,
): FigurePose {
  const { kneel, lean } = shootersHeld.get(
    overTile(weapon.x - tile.x * TILE_VOXELS, weapon.y - tile.y * TILE_VOXELS, weapon.z, fromHip),
  ) ?? { kneel: 0, lean: null };
  const from = { x: tile.x + (lean?.x ?? 0), z: tile.y + (lean?.z ?? 0) };
  return {
    id: combatant.id,
    side: combatant.side,
    x: tile.x,
    y: tile.y,
    facing:
      from.x === toward.x && from.z === toward.y
        ? facingTurn(combatant.facing)
        : Math.atan2(toward.x - from.x, toward.y - from.z),
    ring: null,
    build: bodyBuildOf(combatant.effectiveArmor),
    shot,
    stride: null,
    raised: fromHip ? 0 : 1,
    hip: fromHip ? 1 : 0,
    kick: 0,
    fallen: 0,
    kneel,
    lean,
    aim: null,
  };
}

/**
 * A Fire makes fewer shots than this, so that each shot of the Tactical log has a number of its own: the place of its
 * Fire in the Tactical log, and for each further shot of that Fire a part of 1 more.
 */
const SHOTS_OF_A_FIRE = 64;

/**
 * What each harm of the Tactical log took, by the record of that harm: of a shot that hit a Combatant, of a Combatant
 * that a Blast or a Blow harmed, or of a burn. Null for one that took nothing.
 */
export type HarmsTaken = ReadonlyMap<object, ShotHarm | null>;

/**
 * CSIM2, Combatants on the Map view, Fire, and Blasts on the Map view, Harm: what each harm made of late took: health,
 * or armor alone, and the share it took of the health, or of the armor, that the Combatant had before it. It reads the
 * entries made less than `SHOT_EFFECT_TIME` before `time`, the latest first: what a Combatant had before a harm is what
 * it has in the state, and what that harm and each later one took, whether a shot, a Blast, a Blow, or a burn made it.
 */
export function harmsTaken(state: TacticalCombatState, time: number): HarmsTaken {
  const byId = new Map(state.combatants.map((combatant) => [combatant.id, combatant]));
  const had = new Map<string, { armor: number; health: number }>();
  const taken = new Map<object, ShotHarm | null>();
  const take = (
    record: { readonly armorRemoved: number; readonly healthRemovedHundredths: number },
    id: string | null,
  ): void => {
    const struck = id === null ? undefined : byId.get(id);
    if (struck === undefined) {
      taken.set(record, null);
      return;
    }
    const after = had.get(struck.id) ?? { armor: struck.currentArmor, health: struck.healthHundredths };
    const before = {
      armor: after.armor + record.armorRemoved,
      health: after.health + record.healthRemovedHundredths,
    };
    had.set(struck.id, before);
    taken.set(
      record,
      record.healthRemovedHundredths > 0
        ? { took: 'health', share: record.healthRemovedHundredths / before.health }
        : record.armorRemoved > 0
          ? { took: 'armor', share: record.armorRemoved / before.armor }
          : null,
    );
  };
  for (let index = state.log.length - 1; index >= 0; index -= 1) {
    const entry = state.log[index];
    if (entry === undefined || entry.time <= time - SHOT_EFFECT_TIME * TIME_UNIT) {
      break;
    }
    if (entry.kind === 'fire') {
      for (let place = entry.shots.length - 1; place >= 0; place -= 1) {
        const shot = entry.shots[place];
        if (shot !== undefined) {
          take(shot, shot.combatant);
        }
      }
    } else if (entry.kind === 'blast') {
      for (let place = entry.harmed.length - 1; place >= 0; place -= 1) {
        const harm = entry.harmed[place];
        if (harm !== undefined) {
          take(harm, harm.combatant);
        }
      }
    } else if (entry.kind === 'blow') {
      if (entry.harm !== null) {
        take(entry.harm, entry.harm.combatant);
      }
    } else if (entry.kind === 'burn') {
      take(entry, entry.combatant);
    }
  }
  return taken;
}

/**
 * CSIM2, Blasts on the Map view, Harm, and Combatants on the Map view, Blow: what the Blasts, the burns, and the Blows
 * of late took, by which the figure of a Combatant flashes as a hit makes it flash: each harm made no later than `time`
 * that took armor or health.
 */
export function blastHarmsAt(
  state: TacticalCombatState,
  time: number,
  harms: HarmsTaken = harmsTaken(state, time),
): BlastHarm[] {
  const made: BlastHarm[] = [];
  for (let index = state.log.length - 1; index >= 0; index -= 1) {
    const entry = state.log[index];
    if (entry === undefined || entry.time <= time - SHOT_EFFECT_TIME * TIME_UNIT) {
      break;
    }
    if (entry.time > time) {
      continue;
    }
    const records =
      entry.kind === 'blast'
        ? entry.harmed
        : entry.kind === 'burn'
          ? [entry]
          : entry.kind === 'blow' && entry.harm !== null
            ? [entry.harm]
            : [];
    for (const record of records) {
      const harm = harms.get(record) ?? null;
      if (harm !== null) {
        made.push({ combatant: record.combatant, at: entry.time / TIME_UNIT, harm });
      }
    }
  }
  return made.reverse();
}

// ---------------------------------------------------------------------------------------------------------------
// Blasts

const sameVoxels = (a: VoxelPoint, b: VoxelPoint): boolean => a.x === b.x && a.y === b.y && a.z === b.z;

/**
 * CSIM2, Blasts on the Map view, Breaking and Glass: what a Blast throws of what it broke, and what it broke that is
 * heard. `shown` holds the Pieces as the Combat map has them, `pieces` each Piece of which the Blast broke Voxel
 * columns, with those Voxel columns, and `before` the Blasts that burst earlier, by which a roof and glass are told
 * that an earlier Blast took. The Voxel columns it broke and what it broke of a roof become chunks, and every Voxel of
 * glass within its blast radius shatters into specks, also where its Voxel column broke. `seed` tells one Blast from
 * another. The Map view of a fight and the Piece catalogue both make the wreckage of a Blast with this (PCAT, Breaking
 * a Piece).
 */
export function blastWreckage(
  shown: MapShown,
  pieces: readonly Parameters<typeof columnBoxes>[1][],
  burst: Burst,
  before: readonly Burst[],
  blast: { readonly seed: number; readonly look: BlastLook },
): Pick<BlastEffect, 'chunks' | 'broke'> {
  const within = (box: Box, of: Burst): boolean => Math.hypot(box.x - of.x, box.z - of.z) <= of.blastRadius;
  const breaksAs = (material: string): PieceRubble | null =>
    shown.pieces.material(material)?.breaksAs ?? null;
  const broken = pieces.flatMap((piece) => columnBoxes(shown, piece));
  const shattered = glassNear(shown, burst.x, burst.z, burst.blastRadius).filter(
    (box) => within(box, burst) && !before.some((earlier) => within(box, earlier)),
  );
  const seed = { seed: blast.seed, point: { x: burst.x, z: burst.z } };
  // The `breaks_as` of what the Blast broke, without one twice.
  const broke = new Set<PieceRubble>();
  for (const box of broken) {
    const rubble = breaksAs(box.material);
    if (rubble !== null) {
      broke.add(rubble);
    }
  }
  if (shattered.length > 0) {
    broke.add('glass');
  }
  return {
    chunks: [
      ...chunksOf(
        [...broken.filter((box) => breaksAs(box.material) !== 'glass'), ...roofBoxes(shown, burst, before)],
        { ...seed, breachRadius: burst.breachRadius, look: blast.look },
        shown.map,
      ),
      ...specksOf(shattered, { ...seed, blastRadius: burst.blastRadius }, shown.map),
    ],
    broke: [...broke],
  };
}

/**
 * CSIM2, Blasts on the Map view: each Explosive of the Tactical log as the Map view draws it, in the order of the
 * Releases: from the entry of its Release, where it left the Combatant, its Blast point, and when it bursts; and from
 * the entry of its Blast, once the Tactical log holds it, the Voxel columns it broke, as chunks. An Explosive whose
 * Blast the log does not hold yet is under way. `kept` is what this gave for the Tactical log of the same Tactical
 * combat before: an Explosive that stands as it stood is not made again, so its chunks are cut once.
 */
export function blastEffectsOf(
  state: TacticalCombatState,
  pieces: PieceCatalog,
  kept: readonly BlastEffect[] | null = null,
): BlastEffect[] {
  return [...blastsRead(state, pieces, kept, null).effects];
}

/**
 * Where `blastsRead` came to in a Tactical log: how many of its entries it read, the Explosives of those entries, the
 * Blasts among them, and the Releases whose Blast they do not hold yet, each with its place among the Explosives.
 */
export interface BlastsRead {
  readonly entries: number;
  readonly effects: readonly BlastEffect[];
  readonly before: readonly Burst[];
  readonly open: readonly {
    readonly place: number;
    readonly entry: TacticalLogEntry & { readonly kind: 'release' };
  }[];
}

/**
 * CSIM2, Blasts on the Map view: the Explosives of the Tactical log of a state as `blastEffectsOf` gives them, read on
 * from `from`, where an earlier reading of the same course of the Tactical combat came to, so that each frame reads
 * only the entries new to it. `from` is read on only where the log holds at least the entries it read, as the log of
 * a later state of the same course does; otherwise the whole log is read.
 */
export function blastsRead(
  state: TacticalCombatState,
  pieces: PieceCatalog,
  kept: readonly BlastEffect[] | null,
  from: BlastsRead | null,
): BlastsRead {
  // The Pieces as the Combat map has them, from which a broken Piece has its variant and a Tile object its turns.
  let placed: MapShown | null = null;
  const shown = (): MapShown => (placed ??= mapShown(state.map, pieces));
  const explosives = new Map(state.explosives.map((explosive) => [explosive.id, explosive]));
  const known = new Map((kept ?? []).map((effect) => [effect.index, effect]));
  const goesOn = from !== null && from.entries <= state.log.length;
  const effects: BlastEffect[] = goesOn ? [...from.effects] : [];
  /** The Blasts of the entries read so far, by which a roof and glass are told that an earlier Blast took. */
  const before: Burst[] = goesOn ? [...from.before] : [];
  /** The Releases whose Blast the entries read so far do not hold, each with its place among `effects`. */
  const open: { readonly place: number; readonly entry: TacticalLogEntry & { readonly kind: 'release' } }[] =
    goesOn ? [...from.open] : [];
  for (let index = goesOn ? from.entries : 0; index < state.log.length; index += 1) {
    const entry = state.log[index] as TacticalLogEntry;
    if (entry.kind !== 'release' && entry.kind !== 'blast') {
      continue;
    }
    const explosive = explosives.get(entry.explosive);
    if (explosive === undefined) {
      continue;
    }
    const sizes = {
      look: explosive.blast,
      delivery: explosive.delivery,
      breachRadius: explosive.breachRadius / 100,
      blastRadius: explosive.blastRadius / 100,
    };
    if (entry.kind === 'release') {
      const had = known.get(index);
      const releasedAt = entry.time / TIME_UNIT;
      open.push({ place: effects.length, entry });
      effects.push(
        had !== undefined && !had.burst && had.releasedAt === releasedAt
          ? had
          : {
              index,
              ...sizes,
              releasedAt,
              // A `set` Explosive flies no time, and every other one lands its fuse before it bursts.
              landsAt: Math.max(entry.time, entry.bursts - explosive.fuse) / TIME_UNIT,
              burstsAt: entry.bursts / TIME_UNIT,
              burst: false,
              from: scenePointOfVoxels(entry.from),
              point: scenePointOfVoxels(entry.point),
              chunks: [],
              broke: [],
              scorch: [],
              fell: false,
              burns: null,
            },
      );
      continue;
    }
    // The Release of this Blast: the first still open of the same Explosive, Combatant, and Blast point that bursts now.
    const at = open.findIndex(
      (release) =>
        release.entry.explosive === entry.explosive &&
        release.entry.combatant === entry.by &&
        release.entry.bursts === entry.time &&
        sameVoxels(release.entry.point, entry.point),
    );
    const release = at < 0 ? undefined : open.splice(at, 1)[0];
    const of = release === undefined ? index : (effects[release.place]?.index ?? index);
    const burstsAt = entry.time / TIME_UNIT;
    const had = known.get(of);
    const point = scenePointOfVoxels(entry.point);
    const burst: Burst = {
      x: point.x,
      z: point.z,
      breachRadius: sizes.breachRadius,
      blastRadius: sizes.blastRadius,
    };
    const effect: BlastEffect =
      had !== undefined && had.burst && had.burstsAt === burstsAt
        ? had
        : {
            index: of,
            ...sizes,
            releasedAt: (release?.entry.time ?? entry.time) / TIME_UNIT,
            landsAt:
              release === undefined
                ? burstsAt
                : Math.max(release.entry.time, entry.time - explosive.fuse) / TIME_UNIT,
            burstsAt,
            burst: true,
            from: release === undefined ? point : scenePointOfVoxels(release.entry.from),
            point,
            // Breaking and Glass: the chunks of what it broke, and the specks of the glass it shattered.
            ...blastWreckage(shown(), entry.pieces, burst, before, { seed: of, look: sizes.look }),
            scorch: scorchOf(sizes.look, of, { x: point.x, z: point.z }, sizes.breachRadius),
            fell: entry.pieces.some((piece) => piece.fell),
            burns:
              entry.tilesSetBurning > 0 && explosive.burnTime !== null
                ? explosive.burnTime / TIME_UNIT
                : null,
          };
    before.push(burst);
    if (release === undefined) {
      effects.push(effect);
    } else {
      effects[release.place] = effect;
    }
  }
  return { entries: state.log.length, effects, before, open };
}

/**
 * CSIM2, Blasts on the Map view, Flames: the Burning Tiles of a state, over each of which flames stand. In a Turn-based
 * Tactical combat a Tile burns by the time of the rules, which stands still while a Phase is shown, so its flames
 * are drawn as those of one that has burned for a while and burns on for what the rules leave it.
 */
export function flamesOf(state: TacticalCombatState): FlameTile[] {
  const rules = rulesTimeOf(state);
  return state.burning.map(({ tile, since, until }) => ({
    tile,
    since: (state.turn === null ? since : Math.min(since, state.time - FLAMES_FLARED)) / TIME_UNIT,
    until: (state.turn === null ? until : state.time + until - rules) / TIME_UNIT,
  }));
}

/** For how long a Tile burns until its flames are at their full height, in hundredths of a Time Unit. */
const FLAMES_FLARED = 10 * TIME_UNIT;

/**
 * CSIM2, Blasts on the Map view, Flames: the Tiles of a Tactical combat that burn or have burned, each with the time
 * from which its floor is scorched, in Time Units. A state holds only the Tiles that burn at its time, so whoever shows
 * one state of a Tactical combat after another keeps this from each to the next: `kept` is what went with the states
 * shown before, or null where none was. It is `kept` itself where the state adds nothing.
 */
export function scorchedTiles(
  kept: readonly ScorchedTile[] | null,
  state: TacticalCombatState,
): readonly ScorchedTile[] {
  if (state.burning.length === 0) {
    return kept ?? [];
  }
  const key = (tile: TilePosition): number => tile.y * state.map.width + tile.x;
  const known = new Map((kept ?? []).map((tile) => [key(tile.tile), tile]));
  let changed = false;
  for (const { tile, since: burnsSince } of state.burning) {
    // In a Turn-based Tactical combat: from when a state first shows that it burns.
    const since = state.turn === null ? burnsSince : state.time;
    const had = known.get(key(tile));
    if (had === undefined || had.since > since / TIME_UNIT) {
      known.set(key(tile), { tile, since: since / TIME_UNIT });
      changed = true;
    }
  }
  return changed || kept === null ? [...known.values()] : kept;
}

/**
 * CSIM2, Combatants on the Map view, Fire: the shots that are still seen at a time: each shot of each Fire of the
 * Tactical log made no later than it and less than `SHOT_EFFECT_TIME` before it. A shot leaves the muzzle of the
 * figure of its shooter as that stood when it made the Fire, see `firingPose`, and crosses to the point at which the
 * rules have it end, so that a shot is drawn the same however the Tactical combat came to be shown. One that a Piece
 * or the ground stopped ends there in a puff of dust.
 */
export function shotEffectsAt(
  state: TacticalCombatState,
  time: number,
  shotOf: ShotOf,
  harms: HarmsTaken = harmsTaken(state, time),
): ShotEffect[] {
  const byId = new Map(state.combatants.map((combatant) => [combatant.id, combatant]));
  const shots: ShotEffect[] = [];
  for (let index = state.log.length - 1; index >= 0; index -= 1) {
    const entry = state.log[index];
    if (entry === undefined || entry.time <= time - SHOT_EFFECT_TIME * TIME_UNIT) {
      break;
    }
    if (entry.kind !== 'fire') {
      continue;
    }
    const shooter = byId.get(entry.shooter);
    const kind = shotOf(shooter?.weapon ?? '') ?? UNKNOWN_SHOT;
    const fromHip = isFromHip(entry.shotType);
    const muzzle =
      shooter === undefined || entry.muzzle === null
        ? null
        : muzzlePoint(firingPose(shooter, entry.from, entry.to, kind, entry.muzzle, fromHip));
    for (let place = entry.shots.length - 1; place >= 0; place -= 1) {
      const made = entry.shots[place];
      if (made === undefined) {
        continue;
      }
      const harm = harms.get(made) ?? null;
      if (entry.time > time || shooter === undefined || muzzle === null) {
        continue;
      }
      shots.push({
        firedAt: entry.time / TIME_UNIT,
        muzzle,
        ...(fromHip && entry.muzzle !== null ? { hip: scenePointOfVoxels(entry.muzzle) } : {}),
        target: scenePointOfVoxels(made.at),
        shot: kind,
        hit: made.combatant !== null,
        stopped: made.hit === 'piece' || made.hit === 'ground',
        first: place === 0,
        damage: shooter.weaponDamage,
        index: index + place / SHOTS_OF_A_FIRE,
        shooterId: shooter.id,
        targetId: made.combatant,
        harm,
      });
    }
  }
  return shots.reverse();
}

/**
 * SOUNDS, Tactical combat Sounds: what is heard of the Tactical log as its time moves on from `from`: each Fire made
 * after `SHOT_EFFECT_TIME` before it, of which a Sound may still start. A Fire is heard once, however many shots it
 * made, and as a hit where any of them hit a Combatant.
 */
export function heardShotsFrom(state: TacticalCombatState, from: number, shotOf: ShotOf): HeardShot[] {
  const byId = new Map(state.combatants.map((combatant) => [combatant.id, combatant]));
  const heard: HeardShot[] = [];
  for (let index = state.log.length - 1; index >= 0; index -= 1) {
    const entry = state.log[index];
    if (entry === undefined || entry.time <= from - SHOT_EFFECT_TIME * TIME_UNIT) {
      break;
    }
    if (entry.kind === 'fire') {
      heard.push({
        firedAt: entry.time / TIME_UNIT,
        shot: shotOf(byId.get(entry.shooter)?.weapon ?? '') ?? UNKNOWN_SHOT,
        hit: entry.shots.some((shot) => shot.combatant !== null),
        index,
      });
    }
  }
  return heard.reverse();
}

/**
 * CSIM2, Fight, Combatants: the heading of a side, a button with an arrow that folds its rows away. Folded, it also
 * reads how many Combatants of the side are Able to fight, e.g. "Agents' side · 5 of 6 Able to fight".
 */
export function sideHeading(state: TacticalCombatState, side: Side, folded: boolean): string {
  if (!folded) {
    return `▾ ${SIDE_NAMES[side]}`;
  }
  const own = state.combatants.filter((combatant) => combatant.side === side);
  return `▸ ${SIDE_NAMES[side]} · ${own.filter(ableToFight).length} of ${own.length} Able to fight`;
}

/**
 * CSIM2, Mission screen: the heading of the opponents of the side that the Player leads, e.g. "▾ Enemies' side · 2
 * Spotted, 1 Contact, 3 of 9 out of the fight". `state` is as that side is told it, see `stateToldTo`, and `count` how
 * many they were at Begin.
 */
export function knownHeading(state: TacticalCombatState, side: Side, count: number, folded: boolean): string {
  const known = state.combatants.filter((combatant) => combatant.side === side);
  const contacts = known.filter(({ contact }) => contact !== null).length;
  const out = known.filter((combatant) => combatant.contact === null && !ableToFight(combatant)).length;
  const spotted = known.length - contacts - out;
  const told = [
    ...(spotted > 0 ? [`${spotted} Spotted`] : []),
    ...(contacts > 0 ? [counted(contacts, 'Contact')] : []),
    ...(spotted + contacts === 0 ? ['no Contact'] : []),
    `${out} of ${count} out of the fight`,
  ];
  return `${folded ? '▸' : '▾'} ${SIDE_NAMES[side]} · ${told.join(', ')}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Sight

/** CSIM2, Sight: whose Line of sight the Map view shades: the Line of sight select. */
export type SightChoice = 'off' | 'selected' | Side;

export const SIGHT_CHOICES: readonly { readonly choice: SightChoice; readonly label: string }[] = [
  { choice: 'off', label: 'Off' },
  { choice: 'selected', label: 'Selected Combatant' },
  { choice: 'agents', label: SIDE_NAMES.agents },
  { choice: 'enemies', label: SIDE_NAMES.enemies },
];

/** CSIM2, Sight: the select opens at Selected Combatant. */
export const OPENING_SIGHT_CHOICE: SightChoice = 'selected';

/** CSIM2, Mission screen: the options of the select for whoever knows only what one side does; every one for null. */
export const sightChoicesOf = (knows: Side | null): typeof SIGHT_CHOICES =>
  knows === null ? SIGHT_CHOICES : SIGHT_CHOICES.filter(({ choice }) => choice !== otherSide(knows));

/** CSIM2, Sight: the V key steps through the options of the select, and from the last to the first. */
export function nextSightChoice(choice: SightChoice, choices = SIGHT_CHOICES): SightChoice {
  const at = choices.findIndex((item) => item.choice === choice);
  return choices[(at + 1) % choices.length]?.choice ?? 'off';
}

/**
 * CSIM2, Sight: whose Line of sight the select asks for, and of which side they are. For Selected Combatant it is that
 * of the selected Combatant, or of another Combatant while the pointer is over its Tile. Null where none is shaded.
 */
export function sightAskedOf(
  choice: SightChoice,
  selected: TacticalCombatant | null,
  hovered: TacticalCombatant | null,
): { readonly who: SightTilesOf; readonly side: Side } | null {
  if (choice === 'off') {
    return null;
  }
  if (choice !== 'selected') {
    return { who: { side: choice }, side: choice };
  }
  const whose = hovered ?? selected;
  return whose === null ? null : { who: { combatant: whose.id }, side: whose.side };
}

/** CSIM2, Sight: the shade of the Line of sight of a side has this many steps. */
export const SIGHT_STEPS = 4;

/**
 * CSIM2, Sight: the step of the shade of a Tile that `getSightTiles` gives, from the number of those asked about that
 * have it in sight: one step for each of them up to 4, and the last step for more. A Tile in sight of one Combatant
 * has the step 1.
 */
export function sightStep(count: number): number {
  return Math.min(SIGHT_STEPS, Math.max(1, count));
}

/**
 * CSIM2, Sight: a Tile is never tinted for Line of sight. It is shaded, and looks the same whatever else the Map view
 * shows: the shade of each Tile that `getSightTiles` gave for whom the select names: for one Combatant by its Detection
 * chance there, and for a side by how many of its Combatants have the Tile in sight.
 */
export function sightShade(tiles: readonly SightTile[] | null, ofOne: boolean): ShadedTile[] {
  return (tiles ?? []).map(({ tile, count, chance }) => ({
    tile,
    opacity: ofOne ? chanceOpacity(chance) : shadeOpacity(sightStep(count)),
  }));
}

/** The same list of shaded Tiles when it holds what another holds, so that the Map view writes the shade anew only on a change. */
export function keptShade(kept: readonly ShadedTile[], next: readonly ShadedTile[]): readonly ShadedTile[] {
  const same =
    kept.length === next.length &&
    kept.every((item, index) => {
      const other = next[index];
      return other !== undefined && sameTile(item.tile, other.tile) && item.opacity === other.opacity;
    });
  return same ? kept : next;
}

/**
 * CSIM2, Sight: each Sight line of the selected Combatant as a line between the two figures, in the look that tells
 * who has whom in sight: each has the other in sight, only the selected Combatant, or only the other Combatant.
 */
export function sightMapLines(
  lines: readonly SightLine[],
  selected: string | null,
  poses: readonly FigurePose[],
): MapLine[] {
  const from = poses.find((pose) => pose.id === selected);
  if (from === undefined) {
    return [];
  }
  return lines.flatMap((line): MapLine[] => {
    const to = poses.find((pose) => pose.id === line.combatant);
    return to === undefined || (!line.hasInSight && !line.inSightOf)
      ? []
      : [
          {
            from: standingPoint(from),
            to: standingPoint(to),
            look: line.hasInSight && line.inSightOf ? 'each' : line.hasInSight ? 'selectedOnly' : 'otherOnly',
          },
        ];
  });
}

// ---------------------------------------------------------------------------------------------------------------
// What the Map view draws

/** What the Map view shows of a Tactical combat beside its figures and its shots, which the operations answered. */
export interface ViewReadings {
  /** The tinted Tiles, e.g. the Distance ring of the Shooting simulator. */
  readonly tints: readonly TileTint[];
  /** Sight: the Tiles in sight of the Combatants the Sight part names, which are shaded. */
  readonly shade: readonly ShadedTile[];
  /** Sight: the Sight lines of the selected Combatant, while they are drawn. */
  readonly sightLines: readonly SightLine[];
  /** Orders by pointer, Path: the Tiles of the Path to the Tile under the pointer. */
  readonly path: readonly TilePosition[] | null;
  /** Orders by pointer, Outlook: the Tile of the outlook and what the outlook tells of each of its sides. */
  readonly outlook: { readonly tile: TilePosition; readonly sides: TacticalOutlook['sides'] } | null;
  /** Symbols: whether the symbol of its Task stands over each Combatant. */
  readonly taskSymbols: boolean;
  /** Symbols: the Exposure of each Combatant, from `getExposures`; null while Exposure symbols are off. */
  readonly exposures: readonly CombatantExposure[] | null;
  /** Symbols, Health bars: whether a Health bar stands over each Combatant. */
  readonly healthBars: boolean;
  /** Symbols, Strain bars: what `getTacticalStrain` gives of each Combatant; null, or left out, while they are off. */
  readonly strain?: readonly TacticalStrain[] | null;
  /** Symbols, Names: whether the name of every Combatant Able to fight stands under it. */
  readonly names: boolean;
  /** Symbols, Combatant outlines: whether an outline runs around the figure of every Combatant Able to fight. */
  readonly outlines: boolean;
  /** Symbols, Go to marks: whether the floor shows the Go to of every Combatant. */
  readonly goToMarks: boolean;
  /** Symbols, Go to marks: the Tiles of the Path of the Go to of each Combatant, by its id, while they are shown. */
  readonly goToPaths: ReadonlyMap<string, readonly TilePosition[]>;
  /** Orders by pointer, Blast: what the Blast of the marked Explosive would do at the Tile under the pointer. */
  readonly blast: BlastPreview | null;
  /** Sight, Firing cone: the shot whose Firing cone the selected Combatant shows, while the cone is drawn. */
  readonly cone?: SpreadConeShot | null;
}

/** CSIM2, Sight, Firing cone: the shot of the selected Combatant whose Firing cone is drawn. */
export interface SpreadConeShot {
  readonly combatant: string;
  /** Whether it is a Hip shot, which leaves the weapon at the hip. */
  readonly fromHip: boolean;
  /** The Aim point, in Voxels. */
  readonly aimPoint: VoxelPoint;
  /** The Firing cone of the shot, in degrees. */
  readonly spread: number;
  /** The Hit chance of the shot, in thousandths. */
  readonly hitChance: number;
}

/**
 * CSIM2, Sight, Firing cone, Not aiming: the Combatant at whom the cone of a selected Combatant that makes no Aim
 * points: of the Combatants of the other side that are Able to fight, the one under the pointer, or else the one its
 * Shoot order names, or else the nearest one to which it has a Line of fire, i.e. of which `shots`, from
 * `getTacticalShots` on its own Tile, has a shot. Null where there is none.
 */
export function spreadConeTarget(
  state: TacticalCombatState,
  actor: TacticalCombatant,
  hovered: TacticalCombatant | null,
  shots: readonly TacticalShotOption[],
): string | null {
  const opposing = (combatant: TacticalCombatant | null | undefined): combatant is TacticalCombatant =>
    combatant !== null && combatant !== undefined && combatant.side !== actor.side && ableToFight(combatant);
  if (opposing(hovered)) {
    return hovered.id;
  }
  const order = actor.order;
  const named =
    order !== null && order.kind === 'shoot'
      ? state.combatants.find((item) => item.id === order.target)
      : null;
  if (opposing(named)) {
    return named.id;
  }
  let nearest: TacticalShotOption | null = null;
  for (const shot of shots) {
    if (nearest === null || shot.distance < nearest.distance) {
      nearest = shot;
    }
  }
  return nearest?.target ?? null;
}

/** CSIM2, Sight, Firing cone: what stands beside the figure: that angle in degrees and the Hit chance of the shot. */
export function spreadConeLabel(spread: number, hitChance: number): string {
  return `${degreesText(spread)} · ${thousandthsText(hitChance)}`;
}

/** CSIM2, Symbols: the keys that press the Task symbols and Exposure symbols checkboxes. */
export const TASK_SYMBOLS_KEY = 'T';
export const EXPOSURE_SYMBOLS_KEY = 'X';
/** CSIM2, Symbols: the B key presses the Health bars checkbox. */
export const HEALTH_BARS_KEY = 'B';
/** CSIM2, Symbols: the N key presses the Names checkbox. */
export const NAMES_KEY = 'N';
/** CSIM2, Symbols: the O key presses the Go to marks checkbox. */
export const GO_TO_MARKS_KEY = 'O';

/**
 * CSIM2, Fight, Sides: how many Explosive tokens a side holds of those it held at Begin, e.g. "Explosive tokens 2 / 4";
 * null in a Turn-based Tactical combat, which has none.
 */
export function explosiveTokensLine(state: TacticalCombatState, side: Side): string | null {
  if (state.mode === 'turnBased') {
    return null;
  }
  const atBegin = explosiveTokensAtBegin(
    state.ai,
    state.combatants.filter((combatant) => combatant.side === side).length,
  );
  const held = explosiveTokensHeld(
    state.ai,
    state.combatants,
    side,
    state.tacticians[side],
    rulesTimeOf(state),
  );
  return `Explosive tokens ${held} / ${atBegin}`;
}

/** CSIM2, Sight: what the Map view shows of what the two sides know: the Show select and the Contacts checkbox. */
interface KnowledgeShown {
  readonly knowledge: KnowledgeChoice;
  readonly contacts: boolean;
}

/**
 * CSIM2, Symbols: the symbol over a Combatant and its look: that of what holds it back, or else that of its Task. Of an
 * opponent of the side whose knowledge is shown, that side sees only that it is Ducking, and nothing of its Task or of
 * its nerve.
 */
function symbolOver(
  combatant: TacticalCombatant,
  opponent: boolean,
): { readonly task: SymbolId; readonly colour: SymbolColour } | null {
  const held: HeldBack | null = !opponent
    ? heldBackOf(combatant)
    : ableToFight(combatant) && combatant.contact === null && isDucking(combatant)
      ? 'ducking'
      : null;
  if (held !== null) {
    return { task: HELD_BACK_SYMBOLS[held], colour: HELD_BACK_COLOURS[held] };
  }
  return opponent || !ableToFight(combatant)
    ? null
    : { task: TASK_SYMBOLS[combatant.task], ...taskSymbolLook(combatant) };
}

/**
 * CSIM2, Symbols: each Combatant, by its identifier, as its symbols, its bars, and its outline show it at a time: what a
 * shot took is not taken yet while its round still crosses, so one that the shot felled is Able to fight until then.
 */
function combatantsSeen(
  state: TacticalCombatState,
  time: number,
  shotOf: ShotOf,
): ReadonlyMap<string, TacticalCombatant> {
  const seen = new Map(state.combatants.map((combatant) => [combatant.id, combatant]));
  for (let index = state.log.length - 1; index >= 0; index -= 1) {
    const entry = state.log[index];
    if (entry === undefined || entry.time <= time - SHOT_TIMES.flight * TIME_UNIT) {
      break;
    }
    if (entry.kind !== 'fire' || landsAt(state, entry, shotOf) <= time) {
      continue;
    }
    for (const shot of entry.shots) {
      const struck = shot.combatant === null ? undefined : seen.get(shot.combatant);
      if (struck !== undefined) {
        seen.set(struck.id, {
          ...struck,
          healthHundredths: struck.healthHundredths + shot.healthRemovedHundredths,
          currentArmor: struck.currentArmor + shot.armorRemoved,
          // The rules end its Tactical action as it falls, so it is the one it was last drawn with.
          ...(shot.fell
            ? {
                condition: 'ableToFight' as const,
                unconscious: false,
                action: lastStandingAt(state, struck.id, entry.time)?.action ?? null,
              }
            : {}),
        });
      }
    }
  }
  return seen;
}

/** CSIM2, Symbols: the last Exposure read of each Combatant, by the seed of its Tactical combat and its identifier. */
const lastExposures = new Map<string, number>();

/**
 * CSIM2, Symbols: what stands over the head of each Combatant Able to fight and under it, and over each one that is
 * Unconscious. A figure that stands for a Contact has the Health bar of what the Contact shows. `seen` holds each
 * Combatant as `combatantsSeen` gives it.
 */
function figureSymbols(
  state: TacticalCombatState,
  seen: ReadonlyMap<string, TacticalCombatant>,
  figures: readonly FigurePose[],
  readings: ViewReadings,
  shown: KnowledgeShown,
): FigureSymbols[] {
  const strain = readings.strain ?? null;
  if (
    !readings.taskSymbols &&
    readings.exposures === null &&
    !readings.healthBars &&
    strain === null &&
    !shown.contacts
  ) {
    return [];
  }
  const exposureOf = new Map((readings.exposures ?? []).map((item) => [item.combatant, item.exposure]));
  if (lastExposures.size >= LAST_STANDING_KEPT) {
    lastExposures.clear();
  }
  for (const [id, exposure] of exposureOf) {
    lastExposures.set(`${state.seed}|${id}`, exposure);
  }
  const strainOf = new Map((strain ?? []).map((item) => [item.combatant, item]));
  return figures.flatMap((pose) => {
    const real = state.combatants.find((item) => item.id === pose.id);
    const combatant = seen.get(pose.id);
    if (real === undefined || combatant === undefined) {
      return [];
    }
    const as = shownAs(state, real, shown.knowledge);
    const opponent = isOpponentShown(state, combatant, shown.knowledge);
    const stands = as.kind === 'contact' || ableToFight(combatant);
    if (!stands && (opponent || heldBackOf(combatant) === null)) {
      return [];
    }
    const symbol = readings.taskSymbols ? symbolOver(combatant, opponent) : null;
    // No Exposure is read of one that has fallen, so one that a round still crosses to has the last one read of it.
    const struckSoon = !ableToFight(real) && ableToFight(combatant) && readings.exposures !== null;
    const exposure =
      stands && !opponent
        ? (exposureOf.get(combatant.id) ??
          (struckSoon ? lastExposures.get(`${state.seed}|${combatant.id}`) : undefined) ??
          0)
        : 0;
    const { healthHundredths, currentArmor } = as.kind === 'contact' ? as.contact : combatant;
    return [
      {
        at: standingPoint(pose),
        task: symbol?.task ?? null,
        colour: symbol?.colour ?? 'text',
        severity: exposure > 0 ? exposureSeverity(exposure, combatant.healthHundredths) : null,
        health:
          readings.healthBars && stands
            ? {
                health: clamp01(healthHundredths / combatant.mostHealthHundredths),
                armor: combatant.effectiveArmor > 0 ? clamp01(currentArmor / combatant.effectiveArmor) : null,
              }
            : null,
        // What an opponent has left of its time is nothing that the side whose knowledge is shown knows.
        timeLeft:
          state.turn !== null && readings.healthBars && stands && !opponent
            ? clamp01((combatant.timeLeft ?? 0) / state.rules.phaseTime)
            : null,
        strain: strain === null || opponent ? [] : strainStrips(combatant, strainOf.get(combatant.id)),
      },
    ];
  });
}

/**
 * CSIM2, Symbols, and Log lines: the name under a Combatant, and the frame around it. The name stands under the
 * selected Combatant, the one whose Tile the pointer is over, and each one the pressed line of the Tactical log
 * names, which the frame stands around too; while Names are on, it stands under every Combatant Able to fight.
 */
function figureLabels(
  seen: ReadonlyMap<string, TacticalCombatant>,
  figures: readonly FigurePose[],
  shown: {
    readonly names: boolean;
    readonly selected: string | null;
    readonly hovered: string | null;
    readonly marked: readonly string[];
  },
): FigureLabel[] {
  return figures.flatMap((pose) => {
    const combatant = seen.get(pose.id);
    if (combatant === undefined) {
      return [];
    }
    const framed = shown.marked.includes(combatant.id);
    const named =
      framed ||
      combatant.id === shown.selected ||
      combatant.id === shown.hovered ||
      (shown.names && (pose.ghost === true || ableToFight(combatant)));
    return named ? [{ at: standingPoint(pose), name: combatant.name, framed }] : [];
  });
}

/**
 * CSIM2, Symbols, Go to marks: the Tiles that each Combatant still steps to in the Phase shown, by its place among the
 * Combatants, in their order: the rules have made these Steps, and they are shown one after another.
 */
const stepsAhead = new WeakMap<object, ReadonlyMap<number, readonly TilePosition[]>>();
function stepsAheadIn({ pending }: TacticalPhase): ReadonlyMap<number, readonly TilePosition[]> {
  let steps = stepsAhead.get(pending);
  if (steps === undefined) {
    const found = new Map<number, TilePosition[]>();
    for (const { combatants } of pending) {
      for (const { place, now } of combatants) {
        if (now.tile !== undefined) {
          const tiles = found.get(place);
          if (tiles === undefined) {
            found.set(place, [now.tile]);
          } else {
            tiles.push(now.tile);
          }
        }
      }
    }
    steps = found;
    stepsAhead.set(pending, steps);
  }
  return steps;
}

/**
 * CSIM2, Symbols, Go to marks: where a Combatant has settled to go for their Job, while they are not there: that Tile, and
 * what is left of their way. Null for a Combatant who goes nowhere by themselves, e.g. one who has a Tactical order by hand.
 * In a Turn-based Tactical combat: the way they still go in the Phase shown, whoever gave it.
 */
export function wayOfJob(
  state: TacticalCombatState,
  combatant: TacticalCombatant,
): {
  readonly tile: TilePosition;
  readonly path: readonly TilePosition[];
} | null {
  const { side, order, tile, ai } = combatant;
  if (state.turn !== null) {
    const place = state.combatants.findIndex((item) => item.id === combatant.id);
    const path = stepsAheadIn(state.turn).get(place) ?? [];
    const last = path.at(-1);
    return last === undefined ? null : { tile: last, path };
  }
  if (!state.aiOn[side] || !ableToFight(combatant) || (order !== null && order.by !== 'ai')) {
    return null;
  }
  const { width } = state.map;
  const way = (ai.play?.way ?? []).map((index) => ({ x: index % width, y: Math.floor(index / width) }));
  const last = way.at(-1);
  const here = way.findIndex((each) => sameTile(each, tile));
  return last === undefined || sameTile(last, tile)
    ? null
    : { tile: last, path: here < 0 ? [] : way.slice(here + 1) };
}

/**
 * CSIM2, Fight: the Tile to which a Combatant was told to go who has not yet settled their way there, which they do only in
 * the next Tick, e.g. while the fight is stopped; null for any other.
 */
export const toldTile = (
  state: TacticalCombatState,
  { side, tile, stanceGiven, ai }: TacticalCombatant,
): TilePosition | null => {
  const told = stanceGiven?.tile ?? null;
  return state.turn !== null ||
    state.stage !== 'fight' ||
    !state.aiOn[side] ||
    ai.play !== null ||
    told === null ||
    sameTile(told, tile)
    ? null
    : told;
};

/**
 * CSIM2, Symbols, Go to marks: the Tile to which a Combatant goes, by their Job, by where they were just told to be, or by
 * their Go to; null for one who stays.
 */
export const goesTo = (state: TacticalCombatState, combatant: TacticalCombatant): TilePosition | null =>
  wayOfJob(state, combatant)?.tile ??
  toldTile(state, combatant) ??
  (combatant.order?.kind === 'goTo' && state.turn === null ? combatant.order.tile : null);

/**
 * CSIM2, Symbols, Go to marks: where each Combatant Able to fight goes, on the floor, but for none of the opponents of
 * a side whose knowledge is shown. The Tile of each Combatant of the Selection is left to its mark in Accent.
 */
function goToMarks(
  state: TacticalCombatState,
  time: number,
  selection: Selection,
  readings: ViewReadings,
  knowledge: KnowledgeChoice,
): GoToMark[] {
  if (!readings.goToMarks) {
    return [];
  }
  const accented = new Set(selectionCombatants(state, selection).map((combatant) => combatant.id));
  return state.combatants.flatMap((combatant) => {
    const tile = goesTo(state, combatant);
    if (!ableToFight(combatant) || tile === null || isOpponentShown(state, combatant, knowledge)) {
      return [];
    }
    const job = wayOfJob(state, combatant);
    const tiles = job?.path ?? readings.goToPaths.get(combatant.id) ?? [];
    return [
      {
        side: combatant.side,
        tile: accented.has(combatant.id) ? null : tile,
        path: tiles.length === 0 ? [] : pathSegments(placeOf(combatant, time), tiles),
      },
    ];
  });
}

export const NO_READINGS: ViewReadings = {
  tints: [],
  shade: [],
  sightLines: [],
  path: null,
  outlook: null,
  taskSymbols: false,
  exposures: null,
  healthBars: false,
  strain: null,
  names: false,
  outlines: false,
  goToMarks: false,
  goToPaths: new Map(),
  blast: null,
};

/**
 * CSIM2, Combatants on the Map view: what the Map view draws of a Tactical combat at a time: the figure of each
 * Combatant by what it does then, the shots still seen, the mark of the Tile the Go to of each Combatant of the
 * Selection names, and, for the selected Combatant, its Sight lines, the Path to the Tile under the pointer, and the
 * bars of the Tile of the outlook.
 *
 * What each side knows: where only what one side knows is shown, an opponent of that side is drawn as it is while it is
 * Spotted, where its Contact shows it while the side has one, and not at all otherwise, and nothing is drawn of what an
 * opponent does, means to do, or has in sight.
 *
 * `time` is in hundredths of a Time Unit: that of the state, or less than a Tick after it.
 */
export function combatViewAt(input: {
  readonly state: TacticalCombatState;
  /** The kinds of Piece and the PieceMaterials of the Game build, of whose Voxels the chunks of a Blast are cut. */
  readonly pieces: PieceCatalog;
  readonly time: number;
  readonly selection: Selection;
  readonly shotOf: ShotOf;
  readonly readings: ViewReadings;
  /** CSIM2, Sight: whether Aim lines are on; while they are off, no line of an Aim is drawn. */
  readonly aimLines?: boolean;
  /** CSIM2, What each side knows: the choice of the Show select; everything where it is left out. */
  readonly knowledge?: KnowledgeChoice;
  /** CSIM2, What each side knows: whether the Contacts checkbox is on. */
  readonly contacts?: boolean;
  /** CSIM2, Symbols: the Combatant whose Tile the pointer is over, whose name is shown. */
  readonly hovered?: string | null;
  /** CSIM2, Log lines: the Combatants that the pressed line of the Tactical log names. */
  readonly marked?: readonly string[];
  /** CSIM2, Combatants on the Map view, Step: the ground covered that goes with the state; see `groundCovered`. */
  readonly covered?: GroundCovered | null;
  /**
   * CSIM2, Combatants on the Map view, Kneeling and Lean, and Aim: what the rules hold of the body of each Combatant
   * of the state, from `getTacticalBodies`; see `figurePoses`.
   */
  readonly bodies?: readonly TacticalBody[];
  /**
   * CSIM2, Blasts on the Map view: the Explosives of the Tactical log of the state, from `blastEffectsOf`, for whoever
   * keeps them from one state to the next; without them they are read off the Tactical log anew.
   */
  readonly blasts?: readonly BlastEffect[];
  /**
   * CSIM2, Blasts on the Map view, Flames: the Tiles that burn or have burned, from `scorchedTiles`; without them the
   * floor is scorched only under the Tiles that burn.
   */
  readonly scorched?: readonly ScorchedTile[];
}): CombatView {
  const { state, time, readings, selection } = input;
  const knowledge = input.knowledge ?? OPENING_KNOWLEDGE_CHOICE;
  const contacts = input.contacts === true && state.stage !== 'placement';
  const posed = figurePoses(
    state,
    time,
    selection,
    input.shotOf,
    input.covered ?? null,
    input.bodies ?? [],
    input.pieces,
  );
  const byId = new Map(state.combatants.map((combatant) => [combatant.id, combatant]));
  const figures = posed.flatMap((pose): FigurePose[] => {
    const combatant = byId.get(pose.id);
    const shown = combatant === undefined ? null : shownAs(state, combatant, knowledge);
    if (shown?.kind === 'hidden') {
      return [];
    }
    if (shown?.kind === 'contact') {
      return [contactPose(pose, shown.contact)];
    }
    return [input.aimLines === false && pose.aim !== null ? { ...pose, aim: null } : pose];
  });
  const selected = byId.get(selection.selected ?? '') ?? null;
  // What is drawn of the selected Combatant alone, e.g. its Sight lines, is left out where the side whose knowledge is
  // shown does not know it.
  const told = selected === null || !isOpponentShown(state, selected, knowledge);
  const seen = (id: string): boolean => {
    const combatant = byId.get(id);
    return combatant !== undefined && shownAs(state, combatant, knowledge).kind === 'asItIs';
  };
  const harms = harmsTaken(state, time);
  const struck = combatantsSeen(state, time, input.shotOf);
  const flames = flamesOf(state);
  return {
    time: time / TIME_UNIT,
    figures,
    outlined: new Set(
      readings.outlines
        ? figures.flatMap((pose) => {
            const combatant = struck.get(pose.id);
            const stands = pose.ghost === true || (combatant !== undefined && ableToFight(combatant));
            return stands ? [pose.id] : [];
          })
        : [],
    ),
    shots: shotEffectsAt(state, time, input.shotOf, harms),
    tints: told ? readings.tints : [],
    shade: readings.shade,
    destinationTiles: told
      ? selectionCombatants(state, selection).flatMap((combatant) => goesTo(state, combatant) ?? [])
      : [],
    lines: told
      ? sightMapLines(
          readings.sightLines.filter((line) => seen(line.combatant)),
          selection.selected,
          figures,
        )
      : [],
    path:
      selected === null || readings.path === null || !told
        ? []
        : pathSegments(placeOf(selected, time), readings.path),
    bars:
      readings.outlook === null || !told ? [] : outlookBars(readings.outlook.tile, readings.outlook.sides),
    symbols: figureSymbols(state, struck, figures, readings, { knowledge, contacts }),
    contacts: contacts
      ? contactMarks(state, knowledge, (id) => {
          const pose = figures.find((item) => item.id === id);
          return pose === undefined ? null : standingPoint(pose);
        })
      : [],
    goTos: goToMarks(state, time, selection, readings, knowledge),
    labels: figureLabels(struck, figures, {
      names: readings.names,
      selected: selection.selected,
      hovered: input.hovered ?? null,
      marked: input.marked ?? [],
    }),
    // Blasts on the Map view: the Explosives, the flames, and the scorch as they stand at the time of the state.
    blasts: input.blasts ?? blastEffectsOf(state, input.pieces),
    flames,
    scorched: input.scorched ?? flames,
    harms: blastHarmsAt(state, time, harms),
    blastPreview: told ? readings.blast : null,
    cone: told ? spreadConeOf(readings.cone ?? null) : null,
  };
}

/** CSIM2, Sight, Firing cone: the cone the Map view draws of a shot of the selected Combatant. */
function spreadConeOf(shot: SpreadConeShot | null): SpreadCone | null {
  return shot === null
    ? null
    : {
        combatant: shot.combatant,
        fromHip: shot.fromHip,
        target: scenePointOfVoxels(shot.aimPoint),
        spread: shot.spread,
        label: spreadConeLabel(shot.spread, shot.hitChance),
      };
}

/** The Combatants of a Tactical combat as the Combat panel lists them: the Agents' side first. */
export function combatantsBySide(
  state: TacticalCombatState,
): { readonly side: Side; readonly combatants: readonly TacticalCombatant[] }[] {
  return SIDES.map((side) => ({
    side,
    combatants: state.combatants.filter((combatant) => combatant.side === side),
  }));
}
