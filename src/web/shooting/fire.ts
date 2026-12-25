/**
 * SSIM, Fire mode: Volleys fired in Tactical combats. Each Tactical combat starts from the setup of the screen, takes
 * the Place inputs that put both Combatants where the screen placed them, takes Begin, turns the Tactical AI of both
 * sides off, and gives the shooter Shoot orders of the Shot type until its Volleys are made. Every rule is the engine's:
 * this module only makes the Tactical inputs and lets the Ticks pass, and it reads a browser no more than the engine
 * does, so that the Tactical Worker runs it too.
 */
import type {
  Result,
  ShotType,
  TacticalCombatSetup,
  TacticalCombatState,
  TacticalInput,
  TacticalShotRecord,
  VoxelPoint,
} from '../../engine/index.ts';

/** The operations of `session.combatSimulator` by which Volleys are fired. */
export interface FireTools {
  startTacticalCombat(setup: TacticalCombatSetup): Result<TacticalCombatState>;
  applyTacticalInput(state: TacticalCombatState, input: TacticalInput): Result<TacticalCombatState>;
  advanceTacticalCombat(state: TacticalCombatState, ticks: number): Result<TacticalCombatState>;
}

/** SSIM, Fire mode: what one press fires. */
export interface FireOrder {
  /** The setup of the Tactical combat of the screen; each Tactical combat has a seed of the press in place of its own. */
  readonly setup: TacticalCombatSetup;
  /** The Place inputs that put the target and the shooter where the screen placed them. */
  readonly places: readonly TacticalInput[];
  readonly shooter: string;
  readonly target: string;
  readonly shotType: ShotType;
  /** How many Volleys the press fires. */
  readonly volleys: number;
  /** "Aim again": whether the Volleys follow one another in one Tactical combat. */
  readonly aimAgain: boolean;
  /** The seed of the press: the Seed field followed by "#" and the number of the press. */
  readonly seed: string;
}

/** One shot of a Volley fired: when its Fire was, where it ended, and what it hit there. */
export interface FiredShot {
  /** The time of its Fire in its Tactical combat, in Ticks. */
  readonly firedAt: number;
  readonly at: VoxelPoint;
  readonly hit: TacticalShotRecord['hit'];
}

/** One Volley fired: each of its shots, and the Hit chance that the Tactical log holds for the Fire of each. */
export interface FiredVolley {
  readonly shots: readonly FiredShot[];
  readonly hitChances: readonly number[];
}

/** The most Ticks one Volley is waited for, after which the press stops with a message. */
const VOLLEY_TICKS_MOST = 5000;

/** How many Fires a Magazine holds here: the most there may be, so that no Volley measured is cut short by a Refill. */
const NEVER_EMPTY = 10_000;

/**
 * SSIM, Fire mode: the seeds of the Tactical combats of a press. While "Aim again" is on, its one Tactical combat has
 * the seed of the press; otherwise each Volley's Tactical combat has the seed of the press followed by "#" and the
 * number of the Volley, so that the Volleys of one press differ and the press is fired again by its seed.
 */
export function combatSeeds(order: Pick<FireOrder, 'aimAgain' | 'seed' | 'volleys'>): readonly string[] {
  return order.aimAgain
    ? [order.seed]
    : Array.from({ length: order.volleys }, (_, place) => `${order.seed}#${place + 1}`);
}

const messageOf = (result: Result<unknown>): string => (result.ok ? '' : result.error.message);

/**
 * SSIM, Fire mode, Firing: fires the Volleys of a press and returns each of them in order, or the engine's message
 * where it refuses a Tactical input. `onState`, where given, is told each state the Tactical combats pass through, Tick
 * by Tick, so that a Volley can be drawn as it is made.
 */
export function fireVolleys(
  tools: FireTools,
  order: FireOrder,
  onState?: (state: TacticalCombatState) => void,
):
  | { readonly ok: true; readonly volleys: readonly FiredVolley[] }
  | { readonly ok: false; readonly message: string } {
  const fired: FiredVolley[] = [];
  const seeds = combatSeeds(order);
  const { weaponHandlings } = order.setup;
  const setup =
    weaponHandlings === undefined
      ? order.setup
      : {
          ...order.setup,
          weaponHandlings: weaponHandlings.map((each) => ({ ...each, magazine: NEVER_EMPTY })),
        };
  for (const seed of seeds) {
    const started = tools.startTacticalCombat({ ...setup, seed });
    if (!started.ok) {
      return { ok: false, message: messageOf(started) };
    }
    let state = started.value;
    const inputs: readonly TacticalInput[] = [
      ...order.places,
      { kind: 'begin' },
      { kind: 'setTacticalAi', side: 'agents', on: false },
      { kind: 'setTacticalAi', side: 'enemies', on: false },
    ];
    for (const input of inputs) {
      const applied = tools.applyTacticalInput(state, input);
      if (!applied.ok) {
        return { ok: false, message: messageOf(applied) };
      }
      state = applied.value;
    }
    onState?.(state);
    const count = order.aimAgain ? order.volleys : 1;
    for (let volley = 0; volley < count; volley += 1) {
      const given = tools.applyTacticalInput(state, {
        kind: 'order',
        combatant: order.shooter,
        order: { kind: 'shoot', target: order.target, shotType: order.shotType },
      });
      if (!given.ok) {
        return { ok: false, message: messageOf(given) };
      }
      state = given.value;
      const from = state.log.length;
      // The Volley is made once the Shoot order has ended: its Aim, its Fires, and its Recover.
      for (let tick = 0; ; tick += 1) {
        const advanced = tools.advanceTacticalCombat(state, 1);
        if (!advanced.ok) {
          return { ok: false, message: messageOf(advanced) };
        }
        state = advanced.value;
        onState?.(state);
        const shooter = state.combatants.find((item) => item.id === order.shooter);
        if (shooter === undefined || shooter.order === null || state.stage !== 'fight') {
          break;
        }
        if (tick >= VOLLEY_TICKS_MOST) {
          return { ok: false, message: 'The shooter made no Volley in time.' };
        }
      }
      const shots: FiredShot[] = [];
      const hitChances: number[] = [];
      for (const entry of state.log.slice(from)) {
        if (entry.kind === 'fire' && entry.shooter === order.shooter && entry.hitChance !== null) {
          for (const shot of entry.shots) {
            shots.push({ firedAt: entry.time, at: shot.at, hit: shot.hit });
            hitChances.push(entry.hitChance);
          }
        }
      }
      fired.push({ shots, hitChances });
      if (state.stage !== 'fight') {
        break;
      }
    }
  }
  return { ok: true, volleys: fired };
}
