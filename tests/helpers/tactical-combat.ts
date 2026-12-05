/**
 * What the tests of TCOMBAT share: the values of its worked examples as Fixture values, Fixture Tactical weapons, a
 * Combat map that holds nothing but its two Starting areas, and the making of Tactical actions.
 */
import {
  edgeOf,
  emptyCombatMap,
  withEdgePiece,
  withStartingArea,
  type CombatMap,
  type Direction,
  type TilePosition,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import type { PieceKindId } from '../../src/engine/mechanics/combat-v2/pieces.ts';
import type { TacticalWeapon } from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  applyTacticalAction,
  startTacticalCombat,
  tacticalRulesOf,
  type ShotRandom,
  type TacticalAction,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalCombatantSetup,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { injectedRandom } from '../../src/engine/random.ts';
import { isRejection, type Rejection } from '../../src/engine/result.ts';
import type { TacticalCombatParametersGdr } from '../../src/gdr/index.ts';

/** The values of the worked examples of TCOMBAT, in hundredths. */
export const PARAMETERS: TacticalCombatParametersGdr = {
  type: 'TacticalCombatParameters',
  id: 'tactical_combat_parameters',
  timeUnitsBase: 4000,
  timeUnitsPerSpeed: 25,
  stepCost: 400,
  diagonalStepCost: 570,
  doorOpeningCost: 400,
  rotationCost: 100,
  distancePenalty: 200,
  halfCoverFactor: 60,
  fullCoverFactor: 30,
  unseenAttackerFactor: 120,
  incapacitationHealthFraction: 10,
};
export const RULES = tacticalRulesOf(PARAMETERS);

/**
 * Fixture Tactical weapons. The Test rifle has the two Shot types of the worked examples: a Standard shot for a share
 * of 25 with an accuracy of 75, and an Aimed shot for a share of 60 with an accuracy of 125, each with a range of 20.
 * Its hit has a damage outcome from 8 to 12. The Test carbine makes no Aimed shot, and the Test cannon hits for 10 to
 * 14.
 */
export const TEST_RIFLE: TacticalWeapon = {
  id: 'test_rifle',
  name: 'Test rifle',
  damage: 10,
  leastDamage: 8,
  greatestDamage: 12,
  standardShot: { costShare: 25, accuracy: 75, range: 20 },
  aimedShot: { costShare: 60, accuracy: 125, range: 20 },
};
export const TEST_CARBINE: TacticalWeapon = {
  id: 'test_carbine',
  name: 'Test carbine',
  damage: 9,
  leastDamage: 7,
  greatestDamage: 11,
  standardShot: { costShare: 30, accuracy: 65, range: 3 },
  aimedShot: null,
};
export const TEST_CANNON: TacticalWeapon = {
  id: 'test_cannon',
  name: 'Test cannon',
  damage: 12,
  leastDamage: 10,
  greatestDamage: 14,
  standardShot: { costShare: 25, accuracy: 75, range: 20 },
  aimedShot: null,
};
export const WEAPONS: readonly TacticalWeapon[] = [TEST_RIFLE, TEST_CARBINE, TEST_CANNON];

export const at = (x: number, y: number): TilePosition => ({ x, y });

/** A Combat map that holds nothing. */
export const open = (width: number, height: number): CombatMap =>
  emptyCombatMap('test_map', 'Test map', width, height);

export const withPiece = (
  map: CombatMap,
  tile: TilePosition,
  side: Direction,
  piece: PieceKindId,
): CombatMap => withEdgePiece(map, edgeOf(tile, side), piece);

/**
 * A Combat map 12 Tiles wide and 8 high that holds nothing but its two Starting areas: the first two columns of its
 * first four rows for the Agents' side, and the last two columns of those rows for the Enemies' side.
 */
export function field(): CombatMap {
  let map = open(12, 8);
  for (let y = 0; y < 4; y += 1) {
    for (const x of [0, 1]) {
      map = withStartingArea(map, at(x, y), 'agents');
      map = withStartingArea(map, at(10 + x, y), 'enemies');
    }
  }
  return map;
}

/**
 * Combatants as a setup supplies them: each with an effective max health of 30, no effective armor, a Shooting
 * accuracy of 60, and the Test rifle, unless `values` say otherwise.
 */
export const combatants = (
  count: number,
  speed = 60,
  values: Partial<TacticalCombatantSetup> = {},
): TacticalCombatantSetup[] =>
  Array.from({ length: count }, (_, index) => ({
    name: `Combatant ${index + 1}`,
    speed,
    maxHealth: 30,
    armor: 0,
    accuracy: 60,
    weapon: TEST_RIFLE.id,
    ...values,
  }));

/** The seed of the Tactical combats the tests start. */
export const SEED = 'tactical-test';

export function started(map: CombatMap = field(), agents = 2, enemies = 2, speed = 60): TacticalCombatState {
  return startedWith(map, combatants(agents, speed), combatants(enemies, speed));
}

export function startedWith(
  map: CombatMap,
  agents: readonly TacticalCombatantSetup[],
  enemies: readonly TacticalCombatantSetup[],
  seed = SEED,
): TacticalCombatState {
  const state = startTacticalCombat(PARAMETERS, WEAPONS, { map, agents, enemies, seed });
  if (isRejection(state)) {
    throw new Error(state.message);
  }
  return state;
}

export function applied(
  state: TacticalCombatState,
  action: TacticalAction,
  randomOf?: ShotRandom,
): TacticalCombatState {
  const next = applyTacticalAction(state, action, randomOf);
  if (isRejection(next)) {
    throw new Error(`${action.kind}: ${next.message}`);
  }
  return next;
}

/** The reason a Tactical action is rejected for. */
export function rejected(state: TacticalCombatState, action: unknown): string {
  const next = applyTacticalAction(state, action);
  if (!isRejection(next)) {
    throw new Error('The Tactical action was not rejected.');
  }
  return next.reason;
}

export const begun = (state: TacticalCombatState): TacticalCombatState => applied(state, { kind: 'begin' });

export const combatant = (state: TacticalCombatState, id: string): TacticalCombatant =>
  state.combatants.find((item) => item.id === id)!;

export const reasonOf = (value: unknown): string => (value as Rejection).reason;

/** A state on which some values of one Combatant are others, e.g. a current health a test starts from. */
export function withValues(
  state: TacticalCombatState,
  id: string,
  values: Partial<TacticalCombatant>,
): TacticalCombatState {
  return {
    ...state,
    combatants: state.combatants.map((item) => (item.id === id ? { ...item, ...values } : item)),
  };
}

/**
 * The random outcomes of one shot of `shooter`, fixed: its hit outcome, and for a hit its damage outcome. Such a
 * source gives no Hit roll, which is then the bound its hit outcome allows.
 */
export const fixedShot =
  (shooter: string, hit: boolean, damage?: number): ShotRandom =>
  () =>
    injectedRandom({
      [`combat.hit.${shooter}`]: [hit],
      ...(damage === undefined ? {} : { [`combat.damage.${shooter}`]: [damage] }),
    });

/** The state a Standard shot or an Aimed shot with fixed random outcomes leaves. */
export function shot(
  state: TacticalCombatState,
  shooter: string,
  target: string,
  outcome: { readonly hit: boolean; readonly damage?: number; readonly aimed?: boolean },
): TacticalCombatState {
  return applied(
    state,
    { kind: 'shoot', combatant: shooter, target, shotType: outcome.aimed === true ? 'aimed' : 'standard' },
    fixedShot(shooter, outcome.hit, outcome.damage),
  );
}
