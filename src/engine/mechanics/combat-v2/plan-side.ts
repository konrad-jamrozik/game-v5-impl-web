/**
 * TAI, Plans: what the Tactician of a side does with its Plans. It divides the side into Fire teams that stand close
 * together, has a Plan made for each, notices what happened since that the Plan did not count on, e.g. that another
 * opponent came into view or that one of the Fire team was hit, has those that wait for one another go on once all of
 * them are there, and gives each Combatant the Tactical order that its Job asks for.
 *
 * A side makes one Plan after another, each in another Tick than the other side makes one, and none for a Fire team
 * before its Combatants could have reacted to what happened, so that a side of many thinks no longer in a Tick than one
 * of few.
 */
import { facingNearest } from './geometry.ts';
import { postureIndex, tileAt, tileIndex } from './ground.ts';
import { SIDES, type Side } from './map.ts';
import { PLANNING, isInFight, isLookedFor, isSent, makePlan } from './planner.ts';
import { damageRate, fightingOrder, stayingOrder, type Faced } from './tactical-ai.ts';
import { decideBy, delayOf } from './tactical-orders.ts';
import { isSpotted, pictureOf, postureOf, traced, type Sim, type Unit } from './tactical-sim.ts';
import {
  isDucking,
  type FireTeam,
  type TacticalJob,
  type TacticalOrderRequest,
  type TacticalPlan,
  type Task,
} from './tactical-state.ts';

/**
 * How often, in Ticks, the Plan of a Fire team is looked at at the latest, and how often one for a search in which
 * somebody is on its way, which is looked at once they are there.
 */
const LOOKS = 200;
const SEARCH_LOOKS = 1000;
/** The same for a Fire team that moves up, since the opponents move meanwhile. */
const MOVE_LOOKS = 400;
/** The least time from one look at a Plan to the next, in Ticks. */
const PLAN_PAUSE = 40;
/** How often a side makes a Plan at the most, in Ticks: more than there are sides. */
const PLAN_EVERY = 3;
/** How long after it was made a Plan is made anew where nobody of the Fire team fights, in Ticks. */
const PLAN_AGE = 600;
/** How often a Tactician looks whether something happened, in Ticks. */
const NOTICE_INTERVAL = 5;
/** Below which share of a full Magazine a Combatant who is Ducking, or has nobody to shoot at, reloads. */
const RUN_LOW = 0.5;
/** How many opponents a Combatant weighs a shot at: the nearest. */
const TARGETS = 6;

/**
 * TAI, Fire teams: divides Combatants into Fire teams of about `plan_team_size` that stand close together: in the
 * order in which they stand along the longer side of the ground that they take up.
 */
export function divideByPlace(units: readonly Unit[], size: number): void {
  const teams = Math.max(1, Math.round(units.length / size));
  const xs = units.map((unit) => unit.c.tile.x);
  const ys = units.map((unit) => unit.c.tile.y);
  const wide = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
  const along = (unit: Unit): number => (wide ? unit.c.tile.x : unit.c.tile.y);
  const across = (unit: Unit): number => (wide ? unit.c.tile.y : unit.c.tile.x);
  [...units]
    .sort((a, b) => along(a) - along(b) || across(a) - across(b) || a.place - b.place)
    .forEach((unit, at) => {
      unit.c.fireTeam = Math.floor((at * teams) / units.length);
    });
}

/**
 * TAI, Stances that say where: takes their Jobs from Combatants that a Set Stance input names, so that the Tactician
 * makes another Plan for their Fire teams at once, around what they were told.
 */
export function takeJobs(sim: Sim, units: readonly Unit[]): void {
  const told = new Set(units.map((unit) => unit.c.id));
  for (const side of SIDES) {
    const tactician = sim.tacticians[side];
    if (tactician.plans.some((plan) => plan.jobs.some((job) => told.has(job.combatant)))) {
      tactician.plans = tactician.plans.map((plan) => {
        const jobs = plan.jobs.filter((job) => !told.has(job.combatant));
        return jobs.length === plan.jobs.length ? plan : { ...plan, jobs };
      });
    }
  }
}

/**
 * TAI, Stances that say where: leaves its Stance to the Tactical AI again once a Combatant did what it was told: one
 * that was to advance to a Tile is there, and one that was to go round has no opponent left that its side knows of.
 */
function endStance(sim: Sim, { at, c }: Unit, searches: boolean, searched: boolean): void {
  const tile = c.stanceGiven?.tile ?? null;
  const isDone =
    c.stanceChoice === 'advance'
      ? tile !== null && squareTo(tile, tileAt(sim.ground, at)) <= sim.ai.holdRadius ** 2
      : c.stanceChoice === 'flank' && searches && !searched;
  if (isDone) {
    c.stanceChoice = null;
    c.stanceGiven = null;
    c.stance = 'advance';
  }
}

/** The opponents that a side knows of, the one it only looks for among them. */
const foesOf = (picture: Sim, side: Side): Unit[] =>
  picture.units.filter((unit) => unit.able && unit.c.side !== side);

/**
 * Whether something happened that a Plan did not count on: `anew` where that calls for another Plan, i.e. the Fire team
 * has other Combatants, it knows of another opponent, or it found the first or lost the last; `adjust` where it calls
 * for a look at the present one, i.e. an opponent moved, fell, or went out of its knowledge, or one of the Fire team
 * was hit.
 */
function whatChanged(
  picture: Sim,
  plan: TacticalPlan,
  team: readonly Unit[],
  foes: readonly Unit[],
): 'anew' | 'adjust' | null {
  const { width } = picture.ground;
  const known = new Map(foes.filter((foe) => !foe.standIn).map((foe) => [foe.c.id, foe]));
  const searches = foes.every((foe) => isLookedFor(picture, foe));
  if (plan.jobs.length !== team.length || (plan.kind === 'search') !== searches) {
    return 'anew';
  }
  if (searches) {
    return null;
  }
  if (plan.kind === 'moveUp') {
    // It goes on until it is there, or until it is in the fight.
    const fought = foes.filter((foe) => !isLookedFor(picture, foe));
    return isInFight(picture, team, fought) || isFighting(plan, team, foes) ? 'anew' : null;
  }
  let adjust = false;
  for (const { combatant, tile, comes } of plan.against) {
    const foe = known.get(combatant);
    if (foe === undefined) {
      adjust = true;
      continue;
    }
    const dx = (foe.at % width) - (tile % width);
    const dy = Math.floor(foe.at / width) - Math.floor(tile / width);
    adjust ||= dx * dx + dy * dy >= (comes ? 36 : 4);
    known.delete(combatant);
  }
  // One more that is near, or any where it was made against few.
  for (const foe of known.values()) {
    if (plan.against.length < picture.ai.planOpponents || team.some((unit) => near(unit, foe, 20))) {
      return 'anew';
    }
  }
  const jobs = new Map(plan.jobs.map((job) => [job.combatant, job]));
  return adjust || team.some((unit) => unit.c.healthHundredths < (jobs.get(unit.c.id)?.health ?? 0))
    ? 'adjust'
    : null;
}

const near = (a: Unit, b: Unit, tiles: number): boolean => {
  const dx = a.c.tile.x - b.c.tile.x;
  const dy = a.c.tile.y - b.c.tile.y;
  return dx * dx + dy * dy <= tiles * tiles;
};

/** Whether heavy fire caught one of a Fire team on its way since its Plan was looked at. */
const isCaught = (sim: Sim, plan: TacticalPlan, team: readonly Unit[]): boolean =>
  team.some((unit) => {
    if (!unit.c.ducking || unit.c.unnerved !== null) {
      return false;
    }
    const job = plan.jobs.find((one) => one.combatant === unit.c.id);
    return job !== undefined && !job.ducking && unit.at !== tileIndex(sim.ground, job.tile);
  });

/** Whether each that waits for the others is there, or they waited long enough. */
function areReady(sim: Sim, plan: TacticalPlan, team: readonly Unit[]): boolean {
  if (plan.since !== null && sim.time >= plan.since + sim.ai.planWaitTime) {
    return true;
  }
  const byId = new Map(team.map((unit) => [unit.c.id, unit]));
  return plan.jobs.every((job) => {
    const unit = byId.get(job.combatant);
    if (job.waits === null || unit === undefined || unit.c.unnerved !== null) {
      return true;
    }
    return (
      unit.at === job.way[job.waits] &&
      unit.c.action?.kind !== 'step' &&
      (job.waits < job.way.length - 1 || unit.c.carry === 'raised')
    );
  });
}

/** TAI, How a Fire team searches: whether everybody that went on in a search is there, so that the others go on next. */
const haveArrived = (sim: Sim, plan: TacticalPlan): boolean =>
  plan.jobs.some((job) => job.way.length > 1) &&
  plan.jobs.every((job) => {
    const unit = sim.byId.get(job.combatant);
    return (
      unit === undefined ||
      unit.c.unnerved !== null ||
      isSent(unit) ||
      (unit.at === tileIndex(sim.ground, job.tile) && unit.c.action?.kind !== 'step')
    );
  });

/** Whether one of a Fire team or one of its opponents was harmed since its Plan was looked at, or an opponent fell. */
const isFighting = (plan: TacticalPlan, team: readonly Unit[], foes: readonly Unit[]): boolean =>
  plan.jobs.length !== team.length ||
  team.some((unit) => {
    const job = plan.jobs.find((one) => one.combatant === unit.c.id);
    return job !== undefined && unit.c.healthHundredths < job.health;
  }) ||
  plan.against.some(({ combatant, health }) => {
    const foe = foes.find((unit) => unit.c.id === combatant);
    return foe !== undefined && foe.c.healthHundredths < health;
  });

/** Whether the rest of the way of a Job goes on only once the others are there too. */
const hasGoneOn = (sim: Sim, plan: TacticalPlan, job: TacticalJob): boolean =>
  job.waits === null || (plan.went !== null && sim.time >= plan.went + job.after);

/**
 * TAI, Plans: what the Tactician of a side does after a Tick, by the state as it then stands, where
 * `own` are its Combatants Able to fight.
 */
export function commandPlans(sim: Sim, side: Side, own: readonly Unit[]): void {
  const tactician = sim.tacticians[side];
  const picture = pictureOf(sim, side);
  const teams = new Map<FireTeam, Unit[]>();
  for (const unit of own) {
    const team = teams.get(unit.c.fireTeam);
    if (team === undefined) {
      teams.set(unit.c.fireTeam, [unit]);
    } else {
      team.push(unit);
    }
  }
  const foes = foesOf(picture, side);
  const searching = foes.every((foe) => isLookedFor(picture, foe));
  const retreats = side === 'agents' && sim.retreating;
  const looks = sim.time % NOTICE_INTERVAL === 0;
  let changed = false;
  const plans: TacticalPlan[] = [];
  for (const plan of tactician.plans) {
    const team = teams.get(plan.fireTeam);
    if (team === undefined) {
      changed = true;
      continue;
    }
    if (looks && !retreats) {
      for (const unit of team) {
        endStance(sim, unit, searching, plan.kind === 'search');
      }
    }
    let { went, engaged, due } = plan;
    if (went === null && plan.jobs.some((job) => job.waits !== null) && areReady(sim, plan, team)) {
      went = sim.time;
      engaged = sim.time;
      for (const job of plan.jobs) {
        const unit = sim.byId.get(job.combatant);
        if (job.waits !== null && unit !== undefined && unit.able) {
          decideBy(unit, sim.time + job.after);
        }
      }
    }
    if (looks) {
      if (sim.time >= engaged + 5 * NOTICE_INTERVAL && isFighting(plan, team, foes)) {
        engaged = sim.time;
      }
      if (retreats !== (plan.kind === 'fallBack') || whatChanged(picture, plan, team, foes) !== null) {
        due = Math.min(due, Math.max(sim.time + delayOf(sim, team[0] as Unit), plan.looked + PLAN_PAUSE));
      }
      if (isCaught(sim, plan, team)) {
        due = sim.time;
      }
      if ((plan.kind === 'search' || plan.kind === 'moveUp') && haveArrived(sim, plan)) {
        due = Math.min(due, sim.time + sim.ai.searchListenTime);
      }
    }
    const isSame = went === plan.went && engaged === plan.engaged && due === plan.due;
    changed ||= !isSame;
    plans.push(isSame ? plan : { ...plan, went, engaged, due });
  }

  // One Fire team at a time: first one that has no Plan, then the one whose next Plan fell due first. But at once each
  // of which somebody was told something, so that whoever told it sees what comes of that.
  const next = plans
    .filter((plan) => plan.jobs.length < (teams.get(plan.fireTeam) as Unit[]).length)
    .map((plan) => plan.fireTeam);
  if (next.length === 0 && sim.time % PLAN_EVERY === SIDES.indexOf(side)) {
    let first = Infinity;
    for (const team of teams.keys()) {
      const due = plans.find((one) => one.fireTeam === team)?.due ?? -1;
      if (due <= sim.time && due < first) {
        next[0] = team;
        first = due;
      }
    }
  }
  if (next.length > 0) {
    tactician.plans = plans;
  }
  for (const fireTeam of next) {
    const was = plans.find((plan) => plan.fireTeam === fireTeam) ?? null;
    const team = teams.get(fireTeam) as Unit[];
    const anew =
      was === null ||
      searching ||
      was.kind === 'moveUp' ||
      retreats !== (was.kind === 'fallBack') ||
      whatChanged(picture, was, team, foes) === 'anew' ||
      sim.time >= Math.max(was.made, was.engaged) + PLAN_AGE;
    const made = makePlan(picture, side, fireTeam, team, was, anew);
    const isUnderWay = made.jobs.some((job) => job.way.length > 1);
    const looksAgain =
      isUnderWay && searching ? SEARCH_LOOKS : isUnderWay && made.kind === 'moveUp' ? MOVE_LOOKS : LOOKS;
    const plan: TacticalPlan = { ...made, due: sim.time + looksAgain };
    const at = plans.findIndex((one) => one.fireTeam === fireTeam);
    if (at >= 0) {
      plans[at] = plan;
    } else {
      plans.push(plan);
    }
    changed = true;
    const before = new Map(was?.jobs.map((job) => [job.combatant, job]));
    if (
      was === null ||
      was.kind !== plan.kind ||
      was.timing !== plan.timing ||
      plan.jobs.some((job) => before.get(job.combatant)?.way !== job.way)
    ) {
      traced(sim, sim.time, side, plan);
    }
    for (const job of plan.jobs) {
      const unit = sim.byId.get(job.combatant);
      const old = before.get(job.combatant);
      if (
        unit !== undefined &&
        (old === undefined ||
          old.way !== job.way ||
          old.waits !== job.waits ||
          old.kneeling !== job.kneeling ||
          old.lean !== job.lean ||
          old.facing !== job.facing)
      ) {
        decideBy(unit, sim.time);
      }
    }
  }
  if (changed) {
    tactician.plans = plans;
    for (const plan of plans) {
      for (const job of plan.jobs) {
        const unit = sim.byId.get(job.combatant);
        if (unit !== undefined && unit.able) {
          unit.c.task = taskOfJob(sim, plan, job, unit);
        }
      }
    }
  }
}

/** TAI, Glossary: the Task that a Combatant has by its Job, for whoever looks on. */
function taskOfJob(sim: Sim, plan: TacticalPlan, job: TacticalJob, unit: Unit): Task {
  const { stance } = unit.c;
  if (plan.kind === 'fallBack' || stance === 'fallBack') {
    return 'fallingBack';
  }
  if (stance === 'holdPosition') {
    return 'holding';
  }
  const there = unit.at === tileIndex(sim.ground, job.tile);
  if (there) {
    return plan.kind === 'hold' ? 'holding' : 'overwatching';
  }
  return plan.kind === 'flank' || stance === 'flank' ? 'flanking' : 'advancing';
}

/** What a Combatant is to do, with the way where it goes. */
export interface JobOrder {
  readonly order: TacticalOrderRequest | null;
  readonly way?: readonly number[];
}

/**
 * TAI, Plans: the Tactical order that a Combatant has from its Job, by the state as it stands, where `sim` is the
 * picture of its side: a Go to along its way, to its Tile or to where it waits for the others; there, what it does from
 * the Tile with the body that the Job names; and where it waits, a shot at whoever shows, or else it kneels and looks
 * toward where it goes on.
 */
export function orderOfJob(sim: Sim, unit: Unit): JobOrder {
  const { ground } = sim;
  const { width } = ground;
  const c = unit.c;
  const plan = sim.tacticians[c.side].plans.find((one) => one.fireTeam === c.fireTeam);
  const job = plan?.jobs.find((one) => one.combatant === c.id);
  if (plan === undefined || job === undefined) {
    return { order: null };
  }
  const goesOn = hasGoneOn(sim, plan, job);
  const tile = tileIndex(ground, job.tile);
  const target = goesOn ? tile : (job.way[job.waits ?? 0] as number);
  if (unit.at !== target) {
    const isLeaving = plan.kind === 'fallBack' || c.stance === 'fallBack';
    if (!isLeaving && !isDucking(c)) {
      // Whoever comes upon an opponent close by shoots rather than run past it.
      const near = sim.units.filter(
        (other) =>
          other.able &&
          other.c.side !== c.side &&
          isSpotted(sim, other) &&
          squareTo(c.tile, { x: other.at % width, y: Math.floor(other.at / width) }) <= PLANNING.stops ** 2,
      );
      const stops = near.length === 0 ? null : fightingOrder(sim, unit, near);
      if (stops !== null) {
        return { order: stops };
      }
    }
    const { order } = c;
    const stepType =
      order !== null && order.kind === 'goTo' && order.by === 'ai' && tileIndex(ground, order.tile) === target
        ? order.stepType
        : !isLeaving &&
            (plan.kind === 'search' ||
              plan.kind === 'moveUp' ||
              (plan.went === null && plan.against.length === 0))
          ? 'standard'
          : 'sprint';
    return { order: { kind: 'goTo', tile: tileAt(ground, target), stepType }, way: job.way };
  }
  const runsLow = c.magazine < c.handling.magazine * RUN_LOW;
  if (isDucking(c)) {
    // It keeps its head down until it is Ducking no more: it kneels, leans nowhere, and reloads meanwhile.
    return c.kneeling && c.lean === null
      ? { order: runsLow ? { kind: 'reload' } : null }
      : { order: { kind: 'face', facing: c.facing, kneeling: true, lean: null } };
  }
  const known: Faced[] = sim.units
    .filter((other) => other.able && other.c.side !== c.side)
    .map((other) => ({
      unit: other,
      at: other.at,
      x: other.at % width,
      y: Math.floor(other.at / width),
    }))
    .sort((a, b) => squareTo(c.tile, a) - squareTo(c.tile, b) || a.unit.place - b.unit.place)
    .slice(0, TARGETS);
  // It shoots at nobody that has been out of sight for long, which would only give it away, unless others are to pass.
  const isCover = plan.jobs.some((other) => {
    const one = sim.byId.get(other.combatant);
    return one !== undefined && one.at !== tileIndex(ground, other.tile) && hasGoneOn(sim, plan, other);
  });
  const faced = known.filter(
    ({ unit: foe }) =>
      foe.standIn ||
      isCover ||
      isSpotted(sim, foe) ||
      (foe.c.contact !== null && sim.time - foe.c.contact.at <= sim.ai.blindFireTime),
  );
  const body = postureIndex({ kneeling: job.kneeling, lean: job.lean, ducking: false, figure: 0 });
  if (goesOn && plan.kind !== 'search' && faced.length > 0) {
    const rates = faced.map(({ unit: foe }) =>
      damageRate(sim, unit, unit.at, body, foe.at, postureIndex(postureOf(foe))),
    );
    const offence = rates.reduce((sum, rate) => sum + rate, 0);
    if (offence > 0 || job.lean !== null) {
      return {
        order: stayingOrder(sim, unit, {
          opponents: faced,
          body,
          offence,
          dealtTo: (place) => rates[place] as number,
        }),
      };
    }
  }
  const fights = fightingOrder(
    sim,
    unit,
    faced.filter(({ unit: foe }) => !foe.standIn).map(({ unit: foe }) => foe),
  );
  if (fights !== null) {
    return { order: fights };
  }
  if (runsLow) {
    return { order: { kind: 'reload' } };
  }
  if (!goesOn && (job.waits ?? 0) < job.way.length - 1) {
    // It is to run on from here: it stays on its feet, with its weapon down.
    return { order: null };
  }
  // It looks toward the nearest opponent.
  const toward = known[0];
  const facing =
    job.facing ??
    (toward === undefined || (toward.x === c.tile.x && toward.y === c.tile.y)
      ? c.facing
      : facingNearest(toward.x - c.tile.x, toward.y - c.tile.y));
  const kneeling = !goesOn || job.kneeling;
  const lean = goesOn ? job.lean : null;
  return c.kneeling === kneeling && c.lean === lean && c.facing === facing && c.carry === 'raised'
    ? { order: null }
    : { order: { kind: 'face', facing, kneeling, lean } };
}

const squareTo = (
  tile: { readonly x: number; readonly y: number },
  { x, y }: { readonly x: number; readonly y: number },
): number => {
  const dx = tile.x - x;
  const dy = tile.y - y;
  return dx * dx + dy * dy;
};
