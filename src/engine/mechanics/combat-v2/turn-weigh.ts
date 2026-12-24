/**
 * TAI, Side turns: what the Tactical AI of a side reads of a Turn-based Tactical combat to weigh what one of its
 * Combatants may do. The opponents stand still while the side acts, so it is told exactly, for each Tile, which of them
 * see it, which still have Time left for a Reaction shot at whoever comes there, what each could do there in its next
 * Side turn, also from around a corner, and how much a Tile is worth on the way to where a Combatant fights best.
 *
 * Every harm is in hundredths of health, every worth a share of one Combatant put out of the fight, and every time in
 * Ticks. It reads only what the side knows, from the picture of the side, and all it keeps follows from that.
 */
import { COVER_DIRECTIONS, directionOf, shownShare } from './estimate.ts';
import { UNREACHED, hasSight, pathField, postureIndex, seenFrom, seerOn, type Ground } from './ground.ts';
import type { StepTimes } from './movement.ts';
import { openRatesOf } from './plan-ground.ts';
import { TIME_UNIT } from './shots.ts';
import { stepTimesOf } from './strain.ts';
import { plansOf, type ShooterPlans } from './tactical-ai.ts';
import { inFrontOf, isSpotted, postureOf, type Sim, type Unit } from './tactical-sim.ts';
import { isDucking, type TacticalRules } from './tactical-state.ts';

/** The numbers the Tactical AI weighs a Side turn by; each worth is a share of one Combatant. */
export const TURN_AI = {
  /** What of the worth of harm is the harm itself; the rest is the chance that it puts whoever takes it out. */
  hurt: 0.35,
  sure: 1.6,
  /** What the fall of one of its own counts for, where that of an opponent counts for 1. */
  caution: 1,
  /** What of that is left with each Side turn in which nobody fights, after so many of them, and at the least. */
  patience: 3,
  bolder: 0.8,
  boldest: 0.35,
  /** What counts of it for the Agents' side until the first shot: they have come to fight. */
  begins: 0.6,
  /** How many Side turns a place counts for, and what a Side turn on the way to a better one costs. */
  ahead: 1.6,
  way: 0.16,
  /** What an opponent does from a Tile to which it first has to go counts for, and one that is not Spotted. */
  comes: 0.55,
  thought: 0.6,
  /** What of its estimated harm a Combatant deals on the move and takes: nothing is as sure as an estimate. */
  deals: 0.9,
  /** What Time left at the end is worth for Reaction shots, for a whole Side turn of it. */
  watch: 0.1,
  /** What it takes from a place that it lies open all round, and that another of the side is right beside it. */
  open: 0.12,
  beside: 0.3,
  apart: 6,
  /** What a Step costs, so that nobody walks for nothing. */
  step: 0.003,
  /** How much longer a Step counts on watched ground for each point of health a Reaction shot costs there. */
  watched: 40,
};

/** What a Reaction shot costs, about, i.e. a Snap shot of a Rifle, which takes about a third of a Side turn. */
export const reactionCost = ({ sideTurnTime }: Pick<TacticalRules, 'sideTurnTime'>): number =>
  Math.round(0.35 * sideTurnTime);

/** The worths of harm by its share of what puts whoever takes it out, in steps of `1 / FINE` up to `MOST`. */
const FINE = 64;
const MOST = 4;
let worths: Float64Array | null = null;

/** What harm is worth, as a share of one Combatant, by its share of what puts whoever takes it out of the fight. */
export function worthOf(share: number): number {
  worths ??= Float64Array.from({ length: MOST * FINE + 2 }, (_, place) => {
    const part = place / FINE;
    return TURN_AI.hurt * Math.min(1, part) + (1 - TURN_AI.hurt) * (1 - Math.exp(-(part ** TURN_AI.sure)));
  });
  if (share >= MOST) {
    return 1;
  }
  const at = share * FINE;
  const place = Math.floor(at);
  const low = worths[place] as number;
  return low + (at - place) * ((worths[place + 1] as number) - low);
}

/** The harm that puts a Combatant out of the fight, in hundredths of health: its armor, then its health. */
export function toughnessOf(sim: Sim, { c }: Unit): number {
  const left = c.healthHundredths - sim.rules.incapacitatedHealthShare * c.attributes.health;
  return Math.max(100, 100 * c.currentArmor + left);
}

/** From how many Tiles an opponent is taken to shoot in its next Side turn beside its own, i.e. one to each side. */
const POSTS = 8;

/** What one opponent may do in its next Side turn: from where it stands, and from where it can go and still shoot. */
interface Threat {
  /** The Tiles it may shoot from, and what counts of a whole Side turn of its fire from each. */
  readonly posts: readonly {
    readonly at: number;
    readonly x: number;
    readonly y: number;
    readonly share: number;
  }[];
  /** The harm it would do in its Side turn, by `tile × 10 + posture`. */
  readonly harm: Map<number, number>;
}

/** An opponent that the side knows of, as a Side turn weighs it. */
export interface TurnFoe {
  readonly unit: Unit;
  readonly at: number;
  readonly x: number;
  readonly y: number;
  readonly posture: number;
  /** How much hitting it counts: 1 where it is Spotted. */
  readonly certainty: number;
  readonly tough: number;
  readonly plans: ShooterPlans;
  /** The Damage rates of a Kneeling shooter like it against one in the open, by the square of the distance. */
  readonly open: Int32Array;
  readonly range: number;
  readonly threat: Threat;
  /** What of its next Side turn it can fight in, from 0 to 1: one under heavy fire keeps its head down first. */
  readonly fit: number;
  /** TCOMBAT, Reaction shot: the Time left it can answer with, 0 for one that cannot; and its cheapest Shot cost. */
  readonly left: number;
  readonly least: number;
  /** The harm of one Reaction shot of it, by `tile × 10 + posture`. */
  readonly once: Map<number, number>;
}

/** What was worked out for opponents on a ground, by what tells one apart. */
interface Kept {
  readonly threats: Map<string, Threat>;
  readonly onces: Map<string, Map<number, number>>;
  readonly draws: Map<string, Draw>;
}
const kept = new WeakMap<Ground, Kept>();
const KEPT = 600;

function keptOn(ground: Ground): Kept {
  let on = kept.get(ground);
  if (on === undefined) {
    on = { threats: new Map(), onces: new Map(), draws: new Map() };
    kept.set(ground, on);
  }
  return on;
}

function remembered<T>(map: Map<string, T>, key: string, make: () => T, most = KEPT): T {
  let value = map.get(key);
  if (value === undefined) {
    if (map.size >= most) {
      map.clear();
    }
    value = make();
    map.set(key, value);
  }
  return value;
}

const squareAt = (dx: number, dy: number): number => Math.min(2047, dx * dx + dy * dy);

/** Where an opponent may shoot from in its next Side turn. */
function threatOf(sim: Sim, unit: Unit, steps: StepTimes, least: number): Threat {
  const { ground } = sim;
  const { width } = ground;
  const { sideTurnTime } = sim.rules;
  const x = unit.at % width;
  const y = Math.floor(unit.at / width);
  const posts = [{ at: unit.at, x, y, share: 1 }];
  const field = pathField(ground, steps, unit.at, null, sideTurnTime - least);
  // The Tile furthest off to each side, since from there it sees what it does not see from where it stands.
  const best: { at: number; far: number; time: number }[] = [];
  for (const at of field.reached) {
    if (at === unit.at) {
      continue;
    }
    const dx = (at % width) - x;
    const dy = Math.floor(at / width) - y;
    const side = Math.floor(((directionOf(dx, dy) + 2) % COVER_DIRECTIONS) / (COVER_DIRECTIONS / POSTS));
    const far = dx * dx + dy * dy;
    const time = field.time[at] as number;
    const was = best[side];
    if (was === undefined || far > was.far || (far === was.far && time < was.time)) {
      best[side] = { at, far, time };
    }
  }
  for (const post of best) {
    if (post !== undefined) {
      posts.push({
        at: post.at,
        x: post.at % width,
        y: Math.floor(post.at / width),
        share: (TURN_AI.comes * (sideTurnTime - post.time)) / sideTurnTime,
      });
    }
  }
  return { posts, harm: new Map() };
}

/** The opponents that a side knows of and that are Able to fight, as `sim`, the picture of the side, has them. */
export function turnFoesOf(sim: Sim, foes: readonly Unit[]): TurnFoe[] {
  const { ground, rules } = sim;
  const { width } = ground;
  const { threats, onces } = keptOn(ground);
  return foes.map((unit) => {
    const { c, at } = unit;
    const plans = plansOf(sim, unit);
    const least = plans.kneeling.reduce((time, plan) => Math.min(time, plan.time), rules.sideTurnTime);
    const steps = stepTimesOf(sim, unit, 'standard');
    const spotted = isSpotted(sim, unit);
    const who = `${c.handling.weapon} ${plans.accuracy} ${plans.damage} ${unit.sightRange}`;
    const threat = remembered(threats, `${at} ${who} ${steps.straight}`, () =>
      threatOf(sim, unit, steps, least),
    );
    // Suppression, Ducking: whoever ducks waits until its Suppression is down to `ducking_end`.
    const { suppressionFade, duckingEnd } = sim.strain;
    const waits = isDucking(c)
      ? (Math.max(0, c.suppressionHundredths - duckingEnd) / suppressionFade) * TIME_UNIT
      : 0;
    const reacts = !unit.standIn && c.unnerved === null && !isDucking(c);
    const left = reacts ? (spotted ? (c.timeLeft ?? 0) : rules.sideTurnTime) : 0;
    const counts = plans.kneeling.map((plan) => Math.floor(left / plan.time)).join(' ');
    return {
      unit,
      at,
      x: at % width,
      y: Math.floor(at / width),
      posture: postureIndex(postureOf(unit)),
      certainty: spotted ? 1 : unit.standIn ? 0.3 : TURN_AI.thought,
      tough: toughnessOf(sim, unit),
      plans,
      open: openRatesOf(sim, unit),
      range: unit.sightRange,
      threat,
      fit:
        (unit.standIn ? 0.4 : spotted ? 1 : 0.8) *
        (c.unnerved === null ? Math.max(0, 1 - waits / rules.sideTurnTime) : 0.3),
      left: left >= least ? left : 0,
      least,
      once: remembered(onces, `${at} ${c.facing} ${who} ${counts}`, () => new Map<number, number>()),
    };
  });
}

/**
 * The harm that an opponent would do in its next Side turn, were it to fight nobody else, to a Combatant on a Tile with
 * a body, a place in `POSTURES`: from the best of the Tiles it may shoot from, past what cover the Tile has.
 */
export function threatAt(ground: Ground, time: number, foe: TurnFoe, tile: number, posture: number): number {
  const { harm, posts } = foe.threat;
  const key = tile * 10 + posture;
  let most = harm.get(key);
  if (most === undefined) {
    most = 0;
    const x = tile % ground.width;
    const y = Math.floor(tile / ground.width);
    for (const post of posts) {
      if (post.at === tile) {
        continue;
      }
      const dx = post.x - x;
      const dy = post.y - y;
      const could = (foe.open[squareAt(dx, dy)] as number) * post.share;
      if (could > most && hasSight(ground, post.at, tile, foe.range)) {
        most = Math.max(most, (could * shownShare(ground, tile, directionOf(dx, dy), posture)) / 100);
      }
    }
    harm.set(key, most);
  }
  return (most * foe.fit * time) / TIME_UNIT;
}

/** Whether an opponent, as it stands, has a Tile in sight and in front of it. */
export const watches = (sim: Sim, foe: TurnFoe, tile: number): boolean =>
  hasSight(sim.ground, foe.at, tile, foe.range) &&
  inFrontOf(sim, foe.unit, { x: tile % sim.ground.width, y: Math.floor(tile / sim.ground.width) });

/** TCOMBAT, Reaction shot: the harm that one of an opponent would do to a Combatant on a Tile with a body. */
export function reactionAt(sim: Sim, foe: TurnFoe, tile: number, posture: number): number {
  const key = tile * 10 + posture;
  let harm = foe.once.get(key);
  if (harm === undefined) {
    harm = 0;
    if (foe.at !== tile && watches(sim, foe, tile)) {
      const { ground } = sim;
      const dx = foe.x - (tile % ground.width);
      const dy = foe.y - Math.floor(tile / ground.width);
      // The Damage rate is that of its best Shot type, so one shot of it does the harm of its Shot cost.
      harm =
        ((foe.open[squareAt(dx, dy)] as number) *
          Math.max(foe.least, reactionCost(sim.rules)) *
          shownShare(ground, tile, directionOf(dx, dy), posture)) /
        (100 * TIME_UNIT);
    }
    foe.once.set(key, harm);
  }
  return harm;
}

/** How much each Tile draws a Combatant on, as a worth: what the best place to fight from is worth, less the way there. */
export interface Draw {
  readonly worth: Float32Array;
}

/** What a list of Tiles with costs is taken from in the order of the costs: a list for each of so many Ticks. */
const LISTS = 8192;

/**
 * What each Tile draws from `gains`, the worth of being on each Tile, NaN for a Tile that is worth nothing by itself:
 * the most that a Tile it can reach is worth, less `TURN_AI.way` for each Side turn of the way there by Standard steps.
 * `slow` gives for each Tile how much longer a Step onto it counts, as a share of its time.
 */
export function drawTo(sim: Sim, gains: Float32Array, slow: Float32Array | null): Draw {
  const { ground } = sim;
  const { size, stepTo, stepOpens } = ground;
  const { straight, diagonal, door } = ground.steps.standard;
  const rate = TURN_AI.way / sim.rules.sideTurnTime;
  let greatest = -Infinity;
  for (let tile = 0; tile < size; tile += 1) {
    const gain = gains[tile] as number;
    if (gain > greatest) {
      greatest = gain;
    }
  }
  const cost = new Int32Array(size).fill(UNREACHED);
  const worth = new Float32Array(size);
  if (greatest === -Infinity) {
    return { worth };
  }
  const lists: (number[] | undefined)[] = new Array<number[] | undefined>(LISTS);
  let waiting = 0;
  let furthest = 0;
  const put = (tile: number, at: number): void => {
    if (at < (cost[tile] as number)) {
      cost[tile] = at;
      furthest = Math.max(furthest, at);
      const place = at % LISTS;
      const list = lists[place];
      if (list === undefined) {
        lists[place] = [tile, at];
      } else {
        list.push(tile, at);
      }
      waiting += 1;
    }
  };
  // Every place starts as many Ticks later as it is worth less than the best one.
  const starts: { tile: number; at: number }[] = [];
  for (let tile = 0; tile < size; tile += 1) {
    const gain = gains[tile] as number;
    if (gain > -Infinity) {
      const at = Math.round((greatest - gain) / rate);
      if (at < LISTS - 1000) {
        starts.push({ tile, at });
      }
    }
  }
  for (const { tile, at } of starts) {
    put(tile, at);
  }
  for (let now = 0; waiting > 0 && now <= furthest; now += 1) {
    const place = now % LISTS;
    const list = lists[place];
    if (list === undefined || list.length === 0) {
      continue;
    }
    lists[place] = undefined;
    for (let entry = 0; entry < list.length; entry += 2) {
      waiting -= 1;
      const tile = list[entry] as number;
      if ((list[entry + 1] as number) !== now || (cost[tile] as number) !== now) {
        continue;
      }
      // The way leads from the next Tile to this one, so it is this one's ground that slows it.
      const slower = slow === null ? 1 : 1 + (slow[tile] as number);
      for (let at = tile * 8; at < tile * 8 + 8; at += 1) {
        const next = stepTo[at] as number;
        if (next >= 0) {
          const time = at % 2 === 1 ? diagonal : straight + (stepOpens[at] === 1 ? door : 0);
          put(next, now + Math.min(LISTS - 1, Math.round(time * slower)));
        }
      }
    }
  }
  for (let tile = 0; tile < size; tile += 1) {
    const at = cost[tile] as number;
    worth[tile] = at === UNREACHED ? greatest - 1000 * rate * sim.rules.sideTurnTime : greatest - rate * at;
  }
  return { worth };
}

/**
 * Where a Combatant like `unit` fights best against `foes`: what each Tile from which it sees one of them is worth to it
 * for a whole Side turn there, i.e. what it deals to the one it deals the most to, past the cover that one has from
 * there, less what those that see the Tile do to it behind the cover it has; and from there how much every Tile draws it
 * on, by ways that keep out of what the opponents see.
 */
export function drawToFight(sim: Sim, unit: Unit, foes: readonly TurnFoe[], caution: number): Draw {
  const { ground } = sim;
  const { width, size } = ground;
  const plans = plansOf(sim, unit);
  const tough = Math.max(1000, 1000 * Math.round(toughnessOf(sim, unit) / 1000));
  const key = [
    unit.c.handling.weapon,
    plans.accuracy,
    plans.damage,
    unit.sightRange,
    tough,
    Math.round(20 * caution),
    ...foes.map(
      (foe) =>
        `${foe.unit.place}:${foe.at}:${foe.posture}:${Math.round(4 * foe.certainty)}:${Math.round(4 * foe.fit)}:${Math.round(foe.tough / 1000)}`,
    ),
  ].join(' ');
  return remembered(
    keptOn(ground).draws,
    key,
    () => {
      const open = openRatesOf(sim, unit);
      const turn = sim.rules.sideTurnTime / TIME_UNIT;
      const best = new Float32Array(size);
      const sum = new Float32Array(size);
      const harm = new Float32Array(size);
      for (const foe of foes) {
        // What each direction shows of it.
        const shown = Array.from({ length: COVER_DIRECTIONS }, (_, direction) =>
          shownShare(ground, foe.at, direction, foe.posture),
        );
        const taken = turn * foe.fit * foe.certainty;
        for (const tile of seenFrom(ground, seerOn(ground, foe.at, Math.max(foe.range, unit.sightRange)))) {
          const dx = (tile % width) - foe.x;
          const dy = Math.floor(tile / width) - foe.y;
          const square = dx * dx + dy * dy;
          if (square === 0) {
            continue;
          }
          const direction = directionOf(dx, dy);
          if (square <= unit.sightRange ** 2) {
            const deals =
              (open[Math.min(2047, square)] as number) *
              turn *
              ((shown[direction] as number) / 100) *
              TURN_AI.deals;
            const worth = foe.certainty * worthOf(deals / foe.tough);
            sum[tile] = (sum[tile] as number) + worth;
            if (worth > (best[tile] as number)) {
              best[tile] = worth;
            }
          }
          if (square <= foe.range ** 2) {
            harm[tile] =
              (harm[tile] as number) +
              ((foe.open[Math.min(2047, square)] as number) *
                taken *
                shownShare(ground, tile, directionOf(-dx, -dy), 5)) /
                100;
          }
        }
      }
      const gains = new Float32Array(size).fill(-Infinity);
      const slow = new Float32Array(size);
      for (let tile = 0; tile < size; tile += 1) {
        const share = (harm[tile] as number) / tough;
        slow[tile] = Math.min(2, share);
        if ((best[tile] as number) > 0.02) {
          gains[tile] =
            (best[tile] as number) +
            0.15 * Math.min(1, (sum[tile] as number) - (best[tile] as number)) -
            // Its opponents fight others as well.
            caution * worthOf(0.6 * share);
        }
      }
      return drawTo(sim, gains, slow);
    },
    60,
  );
}
