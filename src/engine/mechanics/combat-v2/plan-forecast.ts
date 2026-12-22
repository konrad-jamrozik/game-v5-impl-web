/**
 * TAI, Plans, Forecast: how a Plan would go, played ahead in a model far rougher than the fight itself. It knows
 * nothing of Voxels and draws no random outcome: each Combatant is on its way, then in its place; whoever is in place
 * shoots at whom it harms most; harm wears down the Probability that a Combatant still fights, and with it what that
 * Combatant does; and fire that comes near keeps heads down. So it sees what a Tile weighed by itself does not show:
 * that four who come into view together fare better than four who come one by one, that an opponent kept Ducking lets
 * others pass, that one shot down shoots at nobody, and that whoever waits for an opponent on its way shoots first.
 *
 * It adds, subtracts, multiplies, and divides and does nothing else with its numbers, so every machine works out the
 * same Forecast.
 */
import { TIME_UNIT } from './shots.ts';
import type { PlanTiming } from './tactical-state.ts';

/** What one Combatant of a Plan may do: a Tile to take, the way there, and what it would do and take. */
export interface PlanOption {
  /** The Tile, by its index, and the body it has there, a place in `POSTURES`. */
  readonly tile: number;
  readonly x: number;
  readonly y: number;
  readonly posture: number;
  /** The Tiles from the one it stands on to that Tile, both among them, and the place in it where it waits. */
  readonly way: readonly number[];
  readonly waits: number;
  /** How long it takes to where it waits, and from there until it shoots, in Ticks. */
  readonly ready: number;
  readonly run: number;
  /**
   * Whether nobody watches the Tile where it waits, and whether it waits there for the others in a Plan that has it so.
   */
  readonly hidden: boolean;
  readonly joins: boolean;
  /** The harm it takes before it is where it waits, in hundredths of health. */
  readonly harm: number;
  /** For each opponent: what it deals and takes in its place, and takes on the run, in hundredths for a Time Unit. */
  readonly deal: Float64Array;
  readonly take: Float64Array;
  readonly pass: Float64Array;
  /**
   * For each opponent: how long it takes, from when it has this Combatant in sight, until it shoots at it, in Ticks.
   */
  readonly notice: Float64Array;
  /** For each opponent: whether its Tile shelters it against this Combatant there, and this one against it: 1 or 0. */
  readonly over: Uint8Array;
  readonly under: Uint8Array;
  /** What the option costs besides, e.g. for a way longer than need be, as a share of one Combatant. */
  readonly cost: number;
  /** Whose Tiles the way goes over as the Fire team now stands: a bit for each of its Combatants, by their order. */
  readonly past: number;
  /** Whether the Tile is none of those where the Combatant was told to be. */
  readonly astray: boolean;
}

/** A Combatant of either side as a Forecast reads it. */
export interface Fighter {
  /** The harm it takes until it is out of the fight, in hundredths of health. */
  readonly toughness: number;
  /** What its fall counts for. */
  readonly worth: number;
  /** The Suppression that its fire brings in a Time Unit, and the Suppression it has, in hundredths. */
  readonly press: number;
  readonly suppression: number;
}

/** The values of TacticalStrainParameters that a Forecast reads, in hundredths. */
export interface ForecastRules {
  readonly duckingStart: number;
  readonly duckingEnd: number;
  readonly suppressionFade: number;
  /** What a Ducking Combatant takes of the harm from the other side of its cover, and in the open, as shares. */
  readonly hunkered: number;
  readonly flat: number;
}

/** How long one step of a Forecast is, in Ticks, and how many it goes ahead from where something first happens. */
const STEP = 40;
const STEPS = 26;
/**
 * How hard harm wears a Combatant down: it still fights with a Probability of W / (x³ + W) at a harm of x times its
 * toughness, about what three hits that bring one down come to.
 */
const WEAR = 1.7;
const leftAt = (x: number): number => WEAR / (x * x * x + WEAR);
/** How much a later fall counts for less: nothing of it is left after so many Ticks. */
const FADE = 10_000;
/** How much more a shooter turns to an opponent that is nearly down. */
const FINISH = 0.5;
/** After how long, in Ticks, only half of what is foreseen still holds, since everybody moves about. */
const HOLDS_FOR = 600;

/** TAI, Plans, Timing: who only has to shoot shoots at most so long after it left where it waited, in Ticks. */
const SHORT_RUN = 60;
/** TAI, Plans, Timing: how long after those that only have to shoot opened fire the rest goes on, in Ticks. */
const COVER_LEAD = 80;

/**
 * TAI, Plans, Timing: how long after everybody is ready a Combatant goes on, of which `run` is how long it then takes
 * until it shoots, and `longest` the greatest of those that wait.
 */
export const startAfter = (timing: PlanTiming, run: number, longest: number): number =>
  timing === 'together' ? longest - run : timing === 'covered' && run > SHORT_RUN ? COVER_LEAD : 0;

/** The lists that a Forecast fills anew, for at most so many Combatants on each side. */
const MOST = 32;
/** When each first shows itself to the opponents, and when it is in its place and shoots. */
const shows = new Float64Array(MOST);
const there = new Float64Array(MOST);
const alive = new Float64Array(MOST);
const harmed = new Float64Array(MOST);
const pressed = new Float64Array(MOST);
const ducks = new Float64Array(MOST);
const takes = new Float64Array(MOST);
const feels = new Float64Array(MOST);
const foeAlive = new Float64Array(MOST);
const foeHarmed = new Float64Array(MOST);
const foePressed = new Float64Array(MOST);
const foeDucks = new Float64Array(MOST);
const foeTakes = new Float64Array(MOST);
const foeFeels = new Float64Array(MOST);

/** The share of the time that a Combatant with a Suppression is Ducking. */
function duckingShare(suppression: number, { duckingStart, duckingEnd }: ForecastRules): number {
  const share = (suppression - duckingEnd) / (duckingStart - duckingEnd);
  return share <= 0 ? 0 : share >= 1 ? 1 : share;
}

/**
 * TAI, Plans, Forecast: what a Plan comes to: what the opponents that fall count for, less `caution` times what those
 * of its own that fall count for. `picks` names an option of each Combatant.
 */
export function forecast(
  own: readonly Fighter[],
  picks: readonly PlanOption[],
  foes: readonly Fighter[],
  timing: PlanTiming,
  caution: number,
  rules: ForecastRules,
): number {
  const n = own.length;
  const m = foes.length;
  // When each comes into view and when it is in its place.
  let gathered = 0;
  let longest = 0;
  if (timing !== 'alone') {
    for (let i = 0; i < n; i += 1) {
      const pick = picks[i] as PlanOption;
      if (pick.joins) {
        if (pick.ready > gathered) {
          gathered = pick.ready;
        }
        if (pick.run > longest) {
          longest = pick.run;
        }
      }
    }
  }
  let value = 0;
  let first = Infinity;
  for (let i = 0; i < n; i += 1) {
    const pick = picks[i] as PlanOption;
    const starts =
      timing !== 'alone' && pick.joins ? gathered + startAfter(timing, pick.run, longest) : pick.ready;
    shows[i] = pick.hidden ? starts : 0;
    there[i] = starts + pick.run;
    const fighter = own[i] as Fighter;
    const left = leftAt(pick.harm / fighter.toughness);
    harmed[i] = pick.harm;
    alive[i] = left;
    pressed[i] = fighter.suppression;
    ducks[i] = duckingShare(fighter.suppression, rules);
    value -= caution * fighter.worth * (1 - left) + pick.cost;
    // Something happens first where somebody comes into view or shoots.
    for (let k = 0; k < m; k += 1) {
      if ((pick.deal[k] as number) > 0 || (pick.take[k] as number) > 0 || (pick.pass[k] as number) > 0) {
        first = Math.min(first, shows[i] as number, starts);
        break;
      }
    }
  }
  if (first === Infinity) {
    return value;
  }
  for (let k = 0; k < m; k += 1) {
    foeAlive[k] = 1;
    foeHarmed[k] = 0;
    const { suppression } = foes[k] as Fighter;
    foePressed[k] = suppression;
    foeDucks[k] = duckingShare(suppression, rules);
  }
  for (let step = 0; step < STEPS; step += 1) {
    const time = first + step * STEP + STEP / 2;
    // What fire does in this step, the less the further ahead it is.
    const span = (STEP / TIME_UNIT) * (HOLDS_FOR / (HOLDS_FOR + time));
    const fades = (rules.suppressionFade * STEP) / TIME_UNIT;
    for (let i = 0; i < n; i += 1) {
      takes[i] = 0;
      feels[i] = 0;
    }
    for (let k = 0; k < m; k += 1) {
      foeTakes[k] = 0;
      foeFeels[k] = 0;
    }
    // Each in its place shoots at the opponent it harms most, and sooner at one that is nearly down.
    for (let i = 0; i < n; i += 1) {
      const acts = (alive[i] as number) * (1 - (ducks[i] as number));
      if (time < (there[i] as number) || acts < 0.02) {
        continue;
      }
      const { deal, over } = picks[i] as PlanOption;
      let best = 0;
      let most = 0;
      let at = -1;
      for (let k = 0; k < m; k += 1) {
        let rate = deal[k] as number;
        if (rate === 0) {
          continue;
        }
        rate *= 1 - (1 - (over[k] === 1 ? rules.hunkered : rules.flat)) * (foeDucks[k] as number);
        const left = foeAlive[k] as number;
        const wish = rate * left * (1 + FINISH * (1 - left));
        if (wish > most) {
          most = wish;
          best = rate;
          at = k;
        }
      }
      if (at >= 0) {
        foeTakes[at] = (foeTakes[at] as number) + acts * best;
        foeFeels[at] = (foeFeels[at] as number) + acts * (own[i] as Fighter).press;
      }
    }
    // Each opponent shoots at the one of those in its view that it harms most.
    for (let k = 0; k < m; k += 1) {
      const acts = (foeAlive[k] as number) * (1 - (foeDucks[k] as number));
      if (acts < 0.02) {
        continue;
      }
      let best = 0;
      let most = 0;
      let at = -1;
      for (let i = 0; i < n; i += 1) {
        const pick = picks[i] as PlanOption;
        if (time < (shows[i] as number) + (pick.notice[k] as number)) {
          continue;
        }
        let rate: number;
        if (time >= (there[i] as number)) {
          rate = pick.take[k] as number;
          rate *= 1 - (1 - (pick.under[k] === 1 ? rules.hunkered : rules.flat)) * (ducks[i] as number);
        } else {
          rate = pick.pass[k] as number;
        }
        const wish = rate * (alive[i] as number);
        if (wish > most) {
          most = wish;
          best = rate;
          at = i;
        }
      }
      if (at >= 0) {
        takes[at] = (takes[at] as number) + acts * best;
        feels[at] = (feels[at] as number) + acts * (foes[k] as Fighter).press;
      }
    }
    const counts = time >= FADE ? 0 : 1 - time / FADE;
    let ownLeft = 0;
    let foesLeft = 0;
    for (let i = 0; i < n; i += 1) {
      const fighter = own[i] as Fighter;
      const was = alive[i] as number;
      const harm = (harmed[i] as number) + (takes[i] as number) * span;
      harmed[i] = harm;
      const left = leftAt(harm / fighter.toughness);
      alive[i] = left;
      ownLeft += left;
      value -= caution * fighter.worth * (was - left) * counts;
      const feeling = (pressed[i] as number) + (feels[i] as number) * span - fades;
      pressed[i] = feeling < 0 ? 0 : feeling > 10_000 ? 10_000 : feeling;
      ducks[i] = duckingShare(pressed[i] as number, rules);
    }
    for (let k = 0; k < m; k += 1) {
      const foe = foes[k] as Fighter;
      const was = foeAlive[k] as number;
      const harm = (foeHarmed[k] as number) + (foeTakes[k] as number) * span;
      foeHarmed[k] = harm;
      const left = leftAt(harm / foe.toughness);
      foeAlive[k] = left;
      foesLeft += left;
      value += foe.worth * (was - left) * counts;
      const feeling = (foePressed[k] as number) + (foeFeels[k] as number) * span - fades;
      foePressed[k] = feeling < 0 ? 0 : feeling > 10_000 ? 10_000 : feeling;
      foeDucks[k] = duckingShare(foePressed[k] as number, rules);
    }
    if (foesLeft < 0.1 * m || ownLeft < 0.1 * n) {
      break;
    }
  }
  return value;
}
