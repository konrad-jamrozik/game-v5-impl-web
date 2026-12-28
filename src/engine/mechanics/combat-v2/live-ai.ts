/**
 * TAI, Decisions: how the Tactical AI goes on in a Simultaneous Tactical combat, by the same three layers of command as in
 * a Phase: the Tactician of a side settles what each Fire team does (`turn-side.ts`), the leader of each Fire team settles
 * the Job of each of its Combatants (`turn-team.ts`), and each Combatant decides by themselves how they do their Job
 * (`turn-play.ts`).
 *
 * Here everybody acts at once. So the Plan of a Fire team that fights is settled anew time and again, and that of any other
 * each time as long as a Phase has passed, or where its side comes to know of other opponents. A Combatant settles what
 * they do next, does the whole of it, e.g. they go, get down, and shoot, and weighs anew only then, or when something
 * happens that they did not count on. A Fire team at a time and a few Combatants at a time do so in a Tick, so that a side
 * of many thinks no longer in a Tick than one of few.
 */
import { mayFace } from './been.ts';
import { estimateOf } from './estimate.ts';
import { FACINGS, facingNearest, inFront, type Facing } from './geometry.ts';
import { POSTURES, hasSight, postureIndex, tileAt, type Ground } from './ground.ts';
import { facingOut } from './look-out.ts';
import { SIDES, type Side } from './map.ts';
import { facingToward, stepPlace } from './moves.ts';
import { isFighting, isInFight } from './fire-teams.ts';
import { probeEnd, probeStart, probing } from './probes.ts';
import { isLookedFor, isMarked } from './search.ts';
import { isFromHip, mayReload, reloadTime, shotTime } from './shots.ts';
import { decideBy, delayOf, reactBy } from './tactical-orders.ts';
import {
  decidesFor,
  isSpotted,
  liesLow,
  lineOfFire,
  neverBrokenOff,
  pictureOf,
  postureOf,
  type Sim,
  type Unit,
} from './tactical-sim.ts';
import type {
  FireTeam,
  TacticalCombatant,
  TacticalJob,
  TacticalOrderRequest,
  TacticalPlan,
  TacticalPlay,
  Task,
} from './tactical-state.ts';
import { endStance } from './told-where.ts';
import { jobOf } from './turn-ai.ts';
import type { Course } from './turn-changes.ts';
import {
  attentionOf,
  bestPlay,
  facingUnseen,
  foesOf,
  isClear,
  isCrowded,
  leanPast,
  leansOver,
  nearFoesOf,
  reloadsNow,
  restsFor,
  squareOf,
  timesOn,
  wayOf,
  weighingOf,
  type Play,
  type Weighing,
} from './turn-play.ts';
import { FIGHTS, isOutdated, roundOf, settleSide } from './turn-side.ts';
import { TURN_AI, comesIntoView, quietFor } from './turn-weigh.ts';

/** How often, in Ticks, the Tactician of a side looks whether something happened that its Plans did not count on. */
const NOTICE_INTERVAL = 5;
/** The least time from one Plan of a Fire team to its next, in Ticks, and the most while it fights. */
const PLAN = { pause: 40, lasts: 100 };
/** The same in a large fight, where the leaders of many Fire teams settle something. */
const PLAN_IN_A_CROWD = { pause: 100, lasts: 250 };
/** The least of a Fire team that falls back: who covers whom changes as soon as somebody keeps their head down. */
const LEAVING_PAUSE = 10;
/** How many Combatants weigh what they do in a Tick at the most, and in a large fight. */
const WEIGHS = 2;
const WEIGHS_IN_A_CROWD = 1;

/** How often, in Ticks, a Combatant looks whether something happened that they did not count on. */
const NOTICES = 10;

/** What stands for a Tile that draws them however little. */
const ANY = -1e6;
/** By how many eighths of a full turn a Combatant who rests must look elsewhere than where they should to turn. */
const TURNS = 2;
/** How often a Combatant who stops on their way to look about turns at the most. */
const LOOKS_ASIDE = 2;

/** How the fight goes on for a side: a Phase of both sides is as long as one of a side is in a Turn-based one. */
export function courseAt(sim: Sim, side: Side): Course {
  const { phaseTime } = sim.rules;
  const engaged = sim.tacticians[side].plans.reduce((last, plan) => Math.max(last, plan.engaged), 0);
  return {
    sim,
    side,
    number: Math.floor(sim.time / phaseTime) + 1,
    quiet: 2 * Math.floor((sim.time - engaged) / phaseTime),
    made: [],
    looked: '',
    time: sim.time,
  };
}

/** Whether what a Fire team does is to be settled anew. */
function isDue(
  course: Course,
  picture: Sim,
  plan: TacticalPlan,
  team: readonly Unit[],
  known: readonly Unit[],
): boolean {
  const { sim } = course;
  if (plan.made !== (course.number - 1) * sim.rules.phaseTime) {
    return true;
  }
  const leaves = team.every(({ c }) => c.stance === 'fallBack');
  const { pause, lasts } = isCrowded(sim) ? PLAN_IN_A_CROWD : PLAN;
  if (sim.time < plan.looked + (leaves ? LEAVING_PAUSE : pause)) {
    return false;
  }
  const { search } = sim.tacticians[course.side];
  const isOld = sim.time >= plan.looked + lasts;
  return (
    plan.kind === 'fallBack' ||
    (known.length > 0 && isOld) ||
    leaves ||
    isOutdated(course, plan) ||
    (plan.kind === 'moveUp' &&
      (isInFight(picture, team, known) ||
        team.some((unit) => known.some((foe) => squareOf(unit, foe) <= FIGHTS ** 2)))) ||
    (plan.kind === 'search' &&
      plan.goal !== null &&
      (isOld ||
        plan.jobs.some(({ kind }) => kind === 'watch') ||
        (search !== null && isMarked(search.seen, plan.goal))))
  );
}

/** What tells whether a Combatant has another Job than before. */
const jobText = (job: TacticalJob | null | undefined): string =>
  job === null || job === undefined ? '' : `${job.kind} ${job.against ?? ''}`;

/** The same with what of it changes how they do it: whether the opponent whom others pin for them minds them. */
function statedJob(picture: Sim, job: TacticalJob | null): string {
  const foe = job?.covered === true ? picture.byId.get(job.against ?? '') : undefined;
  return `${jobText(job)}${foe === undefined || job === null ? '' : ` ${attentionOf(picture, foe, job)}`}`;
}

/**
 * TAI, Layers of command: what the Tactician of a side and the leaders of its Fire teams do after a Tick, by the state as
 * it then stands, where `own` are its Combatants Able to fight.
 */
export function commandLayers(sim: Sim, side: Side, own: readonly Unit[]): void {
  const tactician = sim.tacticians[side];
  const picture = pictureOf(sim, side);
  const teams = new Map<FireTeam, Unit[]>();
  for (const unit of own) {
    teams.set(unit.c.fireTeam, [...(teams.get(unit.c.fireTeam) ?? []), unit]);
  }
  const foes = foesOf(picture, side);
  const known = foes.filter((foe) => !isLookedFor(picture, foe));
  if (sim.time % NOTICE_INTERVAL === 0) {
    let engaged = false;
    const plans = tactician.plans.map((plan) => {
      const team = teams.get(plan.fireTeam) ?? [];
      for (const unit of side === 'agents' && sim.retreating ? [] : team) {
        endStance(sim, unit, known.length === 0, plan.kind === 'search');
      }
      if (sim.time <= plan.engaged || !isFighting(plan, team, foes)) {
        return plan;
      }
      engaged = true;
      return { ...plan, engaged: sim.time };
    });
    if (engaged) {
      tactician.plans = plans;
    }
  }
  const course = courseAt(sim, side);
  // At once each Fire team of which somebody has no Job, e.g. since somebody was told something, so that whoever told them
  // sees what comes of that, and otherwise one at a time: the one whose Plan is the oldest.
  let next = [...teams.keys()].filter((fireTeam) => {
    const plan = tactician.plans.find((each) => each.fireTeam === fireTeam);
    return plan === undefined || plan.jobs.length < (teams.get(fireTeam) as Unit[]).length;
  });
  if (next.length === 0) {
    const due = tactician.plans.filter((plan) => {
      const team = teams.get(plan.fireTeam);
      return team !== undefined && isDue(course, picture, plan, team, known);
    });
    const [oldest] = due.sort((a, b) => a.looked - b.looked || a.fireTeam - b.fireTeam);
    next = oldest === undefined ? [] : [oldest.fireTeam];
  }
  if (next.length === 0) {
    return;
  }
  const was = new Map(tactician.plans.flatMap(({ jobs }) => jobs.map((job) => [job.combatant, job])));
  settleSide(course, next);
  for (const { jobs } of tactician.plans) {
    for (const job of jobs) {
      const unit = sim.byId.get(job.combatant);
      const before = was.get(job.combatant);
      if (unit === undefined || jobText(job) === jobText(before)) {
        continue;
      }
      // Another Job takes them as long to react to as anything that happens, e.g. as the opponent whom it is about does.
      if (before === undefined) {
        decideBy(unit, sim.time);
      } else {
        reactBy(unit, sim.time + delayOf(sim, unit));
      }
    }
  }
}

/** What a decision comes to for a Combatant. */
export interface Decision {
  readonly unit: Unit;
  /** The Tactical order they have from it, with the way of a Go to; null for none. */
  readonly order: TacticalOrderRequest | null;
  readonly way?: readonly number[];
  readonly play: TacticalPlay | null;
  readonly turned: boolean;
}

/**
 * The opponents who are up and whom a Combatant has in sight, or would have from another Tile. Whoever is Ducking and goes
 * all the same is up as well.
 */
const upInSight = ({ ground }: Sim, unit: Unit, foes: readonly Unit[], to = unit.at): Unit[] =>
  foes.filter(
    (foe) =>
      !foe.standIn &&
      !liesLow(foe) &&
      (hasSight(ground, foe.at, unit.at, unit.sightRange) ||
        (to !== unit.at && hasSight(ground, foe.at, to, unit.sightRange))),
  );

/** Of those the ones at whom a Combatant could shoot from where they are with a body. */
const inReach = (
  picture: Sim,
  unit: Unit,
  foes: readonly Unit[],
  body: Pick<TacticalPlay, 'kneeling' | 'lean'>,
): Unit[] =>
  upInSight(picture, unit, foes).filter(
    (foe) =>
      estimateOf(
        picture.ground,
        unit.at,
        postureIndex(body),
        foe.at,
        postureIndex(postureOf(foe)),
        'shooter',
        unit.sightRange,
      ).shown > 0,
  );

/** Whether opponents have a Combatant in sight of whom none could shoot at them for a while. */
function isQuiet(picture: Sim, unit: Unit, foes: readonly Unit[]): boolean {
  let watching = 0;
  for (const foe of foes) {
    if (!foe.standIn && hasSight(picture.ground, foe.at, unit.at, foe.sightRange)) {
      if (quietFor(picture, foe) < TURN_AI.chance) {
        return false;
      }
      watching += 1;
    }
  }
  return watching > 0;
}

/** Whether a Combatant aims or fires at the target of what they do. */
const isAtShot = ({ c: { action } }: Unit, { target }: TacticalPlay): boolean =>
  action !== null && (action.kind === 'aim' || action.kind === 'fire') && action.target === target;

/** Whether something happened that a Combatant did not count on when they settled what they do. */
function isStale(course: Course, picture: Sim, unit: Unit, play: TacticalPlay): boolean {
  const { sim, side } = course;
  const { c } = unit;
  // Whoever looks past a corner is back behind it before they think of whom they saw, unless they are hit on the way out.
  if (
    play.ahead !== null &&
    play.lean !== null &&
    play.looks === 1 &&
    (c.lean === play.lean || c.healthHundredths >= play.health) &&
    !c.ducking
  ) {
    return false;
  }
  const target = play.target === null ? undefined : picture.byId.get(play.target);
  const foes = foesOf(picture, side);
  const rests = play.way.at(-1) === unit.at && play.target === null && play.order === null;
  // In a large fight they mind another Job only once they have done what they settled to do, and nobody whom they would not
  // weigh: there somebody comes into view all the time.
  const inACrowd = isCrowded(sim);
  const { job } = jobOf(course, unit);
  // Whoever waits for another to come along does so only as long as that one does the same.
  const along = play.along === null ? undefined : picture.byId.get(play.along);
  if (
    play.along !== null &&
    sim.time < play.from &&
    (along === undefined || !along.able || along.c.ai.play?.along !== c.id)
  ) {
    return true;
  }
  return (
    sim.time >= play.until ||
    // Whoever stays where they are takes the chance that comes with it.
    (!play.quiet && play.way.at(-1) === unit.at && isQuiet(picture, unit, foes)) ||
    play.ducking !== c.ducking ||
    c.healthHundredths < play.health ||
    // Whoever goes together with another does so whatever their Job is meanwhile, and whoever is about to shoot shoots
    // first, unless they are to fall back.
    (play.along === null &&
      play.job !== statedJob(picture, job) &&
      (job?.kind === 'fallBack' || !(inACrowd || isAtShot(unit, play)))) ||
    (play.target !== null && target?.able !== true) ||
    // Whoever got an opponent down has the others to think of.
    (target !== undefined && play.sees.includes(target.c.id) && liesLow(target)) ||
    (rests ? inReach(picture, unit, foes, play) : upInSight(picture, unit, foes)).some(
      (foe) =>
        !play.sees.includes(foe.c.id) &&
        isSpotted(picture, foe) &&
        (!inACrowd || nearFoesOf(picture, unit, foes).includes(foe)),
    )
  );
}

/** What a Combatant has settled to do next, and what the one does whom they call along, if any. */
interface Settled {
  readonly play: TacticalPlay;
  readonly along: { readonly unit: Unit; readonly play: TacticalPlay } | null;
}

/** What a Combatant weighs best to do next. */
function settlePlay(course: Course, unit: Unit): Settled {
  const { plan, job } = jobOf(course, unit);
  const { c } = unit;
  const was = c.ai.play;
  const isUnderWay = was !== null && was.way.at(-1) !== unit.at;
  const weighing = weighingOf(course, unit, job, plan, plan === null ? null : roundOf(course, plan), {
    turned: c.ai.turned,
    ducking: c.ducking,
    // Whoever stopped on their way only to look goes on as they set out, where nothing speaks against it.
    ahead: isUnderWay ? undefined : (was?.ahead ?? undefined),
    goal: was?.ahead?.tile ?? (isUnderWay ? (was.way.at(-1) as number) : -1),
  });
  const play = bestPlay(weighing);
  return {
    play: settledAs(course, unit, weighing, play),
    along: play.along === undefined ? null : alongAs(course, weighing.picture, unit, play.along),
  };
}

/** What somebody does who comes along with a Combatant, `unit`. */
function alongAs(
  course: Course,
  picture: Sim,
  unit: Unit,
  { how: { unit: other, doing, foe, shotType }, theirs }: NonNullable<Play['along']>,
): NonNullable<Settled['along']> {
  const { sim, side } = course;
  const { c } = other;
  const { kneeling, lean } = POSTURES[doing.after] as (typeof POSTURES)[number];
  const foes = foesOf(picture, side);
  const from = sim.time + theirs;
  return {
    unit: other,
    play: {
      until:
        from +
        Math.ceil(
          doing.free + doing.shots * shotTime(picture.rules, c.handling, shotType) + c.handling.raise,
        ),
      way: doing.way,
      stepType: 'standard',
      cautious: doing.stepType === 'cautious' && doing.way.length > 1,
      kneeling,
      lean,
      target: foe.c.id,
      shotType,
      shots: doing.shots,
      order: null,
      given: false,
      reloads: false,
      waits: false,
      from,
      along: unit.c.id,
      ahead: null,
      looks: 0,
      looked: c.ai.play?.looked ?? null,
      job: statedJob(picture, jobOf(course, other).job),
      health: Math.max(0, c.healthHundredths),
      ducking: c.ducking,
      sees: upInSight(picture, other, foes, doing.way.at(-1) as number).map((each) => each.c.id),
      quiet: isQuiet(picture, other, foes),
    },
  };
}

/** What they do for that, step by step. */
function settledAs(course: Course, unit: Unit, weighing: Weighing, play: Play): TacticalPlay {
  const { sim, side } = course;
  const { picture, job } = weighing;
  const { ground, rules } = picture;
  const { c } = unit;
  const cut = play.tile === unit.at ? [unit.at] : wayOf(weighing, play);
  const looks = cut.at(-1) !== play.tile;
  const past = looks && !hasLookedPast(picture, unit, cut.at(-2) as number) ? leanPast(weighing, cut) : null;
  const way = past === null ? cut : cut.slice(0, -1);
  const to = way.at(-1) as number;
  const { kneeling, lean } = looks
    ? { kneeling: false, lean: past }
    : (POSTURES[play.posture] as (typeof POSTURES)[number]);
  const shoots = !looks && play.foe !== null && play.shotType !== null;
  // Whoever comes where somebody may see them, or wait for them, does so with their weapon raised, but not through a closed
  // Door right behind which somebody likely is: they hear it open, so whoever takes long only gives them time.
  const cautious =
    to !== unit.at &&
    (to === play.tile
      ? play.cautious === true
      : past === null &&
        (ground.stepOpens[stepPlace(ground, way.at(-2) as number, to)] !== 1 ||
          (weighing.lists.lurk[to] as number) < TURN_AI.rushes) &&
        lurksOn(weighing, way.at(-2) as number, to));
  const goes = timesOn(weighing, way, cautious).at(-1) as number;
  const shooting =
    shoots && play.shotType !== null
      ? play.shots * shotTime(rules, c.handling, play.shotType) + c.handling.raise
      : 0;
  const reloads = !looks && !shoots && play.order === null && (play.reloads ?? reloadsNow(weighing));
  const foes = foesOf(picture, side);
  const rests = to === unit.at && !shoots && play.order === null;
  const from = sim.time + (play.along?.waits ?? 0);
  return {
    until:
      from +
      Math.ceil(
        goes +
          shooting +
          Math.max(
            reloads
              ? reloadTime(c.handling, c.magazine, goes > 0 ? 0 : c.refilled, c.spareRounds) +
                  c.handling.raise
              : 0,
            play.rests ?? restsFor(weighing, to, goes + shooting),
          ),
      ),
    way,
    // Whoever goes where somebody may wait for them on the way is there as soon as they can.
    stepType: play.runs || lurksAt(weighing, cautious ? (way.at(-2) as number) : to) ? 'sprint' : 'standard',
    cautious,
    kneeling,
    lean,
    target: shoots ? play.foe.unit.c.id : null,
    shotType: shoots ? play.shotType : null,
    shots: shoots ? play.shots : 0,
    order: play.order,
    given: false,
    reloads,
    waits: play.rests !== undefined,
    from,
    along: play.along?.how.unit.c.id ?? null,
    ahead: looks ? { tile: play.tile, least: weighing.ahead?.least ?? ANY } : null,
    looks: 0,
    looked: past === null ? (c.ai.play?.looked ?? null) : { tile: to, at: sim.time },
    job: statedJob(picture, job),
    health: Math.max(0, c.healthHundredths),
    ducking: c.ducking,
    sees: (rests ? inReach(picture, unit, foes, { kneeling, lean }) : upInSight(picture, unit, foes, to)).map(
      (foe) => foe.c.id,
    ),
    quiet: isQuiet(picture, unit, foes),
  };
}

/**
 * Whether a Combatant has looked past a corner from a Tile a short time ago: whoever does so again and again shows
 * themself where they are expected.
 */
function hasLookedPast({ rules, time }: Sim, { c: { ai } }: Unit, from: number): boolean {
  const looked = ai.play?.looked ?? null;
  return looked !== null && looked.tile === from && time - looked.at < rules.phaseTime;
}

/**
 * The Facing in which a Combatant who looks for somebody sees the ground that their Fire team wants looked at; null where
 * they do not see it from where they are, or have it in sight already.
 */
function facingSought(course: Course, { ground }: Sim, { at, c, sightRange }: Unit): Facing | null {
  const plan = course.sim.tacticians[course.side].plans.find((each) => each.fireTeam === c.fireTeam);
  const job = plan?.jobs.find((each) => each.combatant === c.id);
  const goal = plan?.goal ?? null;
  if (job?.kind !== 'search' || goal === null || !hasSight(ground, at, goal, sightRange)) {
    return null;
  }
  const { x, y } = tileAt(ground, goal);
  return inFront(c.tile, c.facing, { x, y }) ? null : facingNearest(x - c.tile.x, y - c.tile.y);
}

/** The same, unless they have turned to and fro there before. */
const facedTo = (picture: Sim, unit: Unit, facing: Facing | null): Facing | null =>
  facing === null || !mayFace(picture, unit, facing) ? null : facing;

/** Whether somebody whom nobody knows of may well wait on the way to a Tile. */
const lurksAt = ({ hidden, unit, lists }: Weighing, tile: number): boolean =>
  hidden !== null && tile !== unit.at && (lists.lurk[tile] as number) >= TURN_AI.runsIn;

/** Whether somebody whom nobody knows of may well wait where a Step from one Tile to another leads into view. */
const lurksOn = ({ hidden, lists: { lurk } }: Weighing, from: number, to: number): boolean =>
  hidden !== null && (lurk[to] as number) - (lurk[from] as number) >= TURN_AI.looksPast;

/** By how many eighths of a full turn one Facing is off another. */
function apart(a: Facing, b: Facing): number {
  const off = Math.abs(FACINGS.indexOf(a) - FACINGS.indexOf(b));
  return Math.min(off, 8 - off);
}

/** What came into view with the last Step of a Combatant, from a Tile, and did not lie before them as they came. */
function asideOf(ground: Ground, { at, c: { tile } }: Unit, from: number): number[] {
  const was = tileAt(ground, from);
  const facing = facingNearest(tile.x - was.x, tile.y - was.y);
  return comesIntoView(ground, from, at).filter((each) => !inFront(tile, facing, tileAt(ground, each)));
}

/** What a Combatant does next of what they have settled to do; null where it is done, so that they weigh anew. */
function nextOf(course: Course, picture: Sim, unit: Unit, play: TacticalPlay): Decision | null {
  const { sim } = course;
  const { ground } = picture;
  const { c } = unit;
  const { turned } = c.ai;
  const under = c.order !== null && c.order.by === 'ai' ? c.order : null;
  if (play.order !== null) {
    if (under !== null && under.kind === play.order.kind) {
      return { unit, order: under, play, turned: false };
    }
    return play.given ? null : { unit, order: play.order, play: { ...play, given: true }, turned: false };
  }
  if (sim.time < play.from) {
    // They wait for the one who comes along.
    return { unit, order: null, play, turned };
  }
  const to = play.way.at(-1) as number;
  if (unit.at !== to) {
    // They go to the Tile before the last by the one Step type, and make the last Step by the other.
    const isLast = play.cautious && unit.at === play.way.at(-2);
    const way = play.cautious && !isLast ? play.way.slice(0, -1) : play.way;
    return {
      unit,
      order: {
        kind: 'goTo',
        tile: tileAt(ground, way.at(-1) as number),
        stepType: isLast ? 'cautious' : play.stepType,
      },
      way,
      play,
      turned: false,
    };
  }
  // Whoever is turning or getting down goes on with it, unless it is still about what they settled before.
  const isOld =
    under?.kind === 'face' &&
    play.looks === 0 &&
    !(under.kneeling === play.kneeling && under.lean === play.lean);
  if (
    under !== null &&
    ((under.kind === 'reload' && play.reloads) || (under.kind === 'face' && !isSet(c) && !isOld))
  ) {
    return { unit, order: under, play, turned };
  }
  if (play.ahead !== null && play.lean !== null) {
    // They look past a corner: they lean out with their weapon up and back at once, before anybody there can shoot.
    if (play.looks === 0) {
      const came = comesIntoView(ground, unit.at, leansOver(ground, unit.at, play.lean));
      const { kneeling, lean } = play;
      return {
        unit,
        order: {
          kind: 'face',
          facing: facedTo(picture, unit, facingUnseen(course, unit, came)) ?? c.facing,
          kneeling,
          lean,
        },
        play: { ...play, looks: 1 },
        turned,
      };
    }
    return play.looks > 1 || c.lean !== play.lean
      ? null
      : {
          unit,
          order: { kind: 'face', facing: c.facing, kneeling: play.kneeling, lean: null },
          play: { ...play, looks: 2 },
          turned,
        };
  }
  if (play.ahead !== null) {
    // They look about: at what came into view with their last Step but did not lie before them as they came. The side does
    // not remember what each of them has looked at, so they turn once to the one side and once to the other.
    const facing =
      play.looks >= LOOKS_ASIDE || play.way.length < 2
        ? null
        : facedTo(
            picture,
            unit,
            facingUnseen(course, unit, asideOf(ground, unit, play.way.at(-2) as number)),
          );
    return facing === null
      ? null
      : {
          unit,
          order: { kind: 'face', facing, kneeling: c.kneeling, lean: c.lean },
          play: { ...play, looks: play.looks + 1 },
          turned,
        };
  }
  const target = play.target === null ? undefined : picture.byId.get(play.target);
  const changes = c.kneeling !== play.kneeling || c.lean !== play.lean;
  if (target !== undefined && play.shotType !== null) {
    if (
      under !== null &&
      under.kind === 'shoot' &&
      under.target === play.target &&
      under.shotType === play.shotType
    ) {
      // Whoever weighed it anew in the middle of a shot goes on with that one.
      return { unit, order: under, play: { ...play, given: true }, turned: false };
    }
    const left = play.given ? play.shots - 1 : play.shots;
    if (left <= 0) {
      return null;
    }
    if (changes) {
      const facing = facingToward(c.facing, target.c.tile.x - c.tile.x, target.c.tile.y - c.tile.y);
      const { kneeling, lean } = play;
      return {
        unit,
        order: { kind: 'face', facing, kneeling, lean },
        play: { ...play, shots: left, given: false },
        turned: true,
      };
    }
    if (!isClear(course, unit, target, play.shotType)) {
      return null;
    }
    if (!lineOfFire(picture, unit, target, isFromHip(play.shotType)).visible) {
      // One of the others who is on their way hides the opponent still, so they wait until they have gone by.
      const facing = facingToward(c.facing, target.c.tile.x - c.tile.x, target.c.tile.y - c.tile.y);
      return {
        unit,
        order: { kind: 'face', facing, kneeling: play.kneeling, lean: play.lean },
        play: { ...play, until: Math.min(play.until, sim.time + NOTICES) },
        turned,
      };
    }
    return {
      unit,
      order: { kind: 'shoot', target: target.c.id, shotType: play.shotType },
      play: { ...play, shots: left, given: true },
      turned: false,
    };
  }
  if (play.way.length > 1 && !play.reloads) {
    // They are where they went. Whoever looks for somebody first looks at what they came to see, and then they weigh what
    // they do there.
    const facing = play.looks > 0 ? null : facedTo(picture, unit, facingSought(course, picture, unit));
    return facing === null
      ? null
      : {
          unit,
          order: { kind: 'face', facing, kneeling: c.kneeling, lean: c.lean },
          play: { ...play, looks: 1 },
          turned,
        };
  }
  // They rest.
  if (play.reloads && !changes && mayReload(c)) {
    return { unit, order: { kind: 'reload' }, play, turned };
  }
  const told = jobOf(course, unit).job?.facing ?? null;
  const out = c.ducking ? c.facing : (told ?? facingOut(course, unit));
  const facing =
    apart(out, c.facing) >= (told === null ? TURNS : 1)
      ? (facedTo(picture, unit, out) ?? c.facing)
      : c.facing;
  const { kneeling, lean } = play;
  return changes || facing !== c.facing || (c.carry !== 'raised' && !c.ducking)
    ? { unit, order: { kind: 'face', facing, kneeling, lean }, play, turned: turned || changes }
    : { unit, order: null, play, turned };
}

/** When a decision falls due for a Combatant. */
const dueOf = ({ decided, decideAt, reactAt, play }: TacticalCombatant['ai'], rethinkTime: number): number =>
  Math.min(
    decideAt ?? Infinity,
    reactAt ?? Infinity,
    play?.until ?? Infinity,
    play !== null && play.from > decided ? play.from : Infinity,
    decided + rethinkTime,
  );

/** Whether a Combatant who turned and got down to shoot, or leaned out, has done so, so that they aim at once. */
const isSet = ({ ai, order, action, kneeling, lean }: TacticalCombatant): boolean =>
  ai.play !== null &&
  ai.play.target !== null &&
  order !== null &&
  order.by === 'ai' &&
  order.kind === 'face' &&
  (action === null || action.kind === 'raise') &&
  kneeling === ai.play.kneeling &&
  lean === ai.play.lean;

/** TAI, Decisions: the decisions of a Tick, by the state that it found, of the Combatants for whom one falls due. */
export function decisionsOf(sim: Sim): Decision[] {
  const decisions: Decision[] = [];
  const waiting: {
    readonly unit: Unit;
    readonly course: Course;
    readonly due: number;
    readonly rank: number;
  }[] = [];
  for (const side of SIDES) {
    if (!sim.aiOn[side]) {
      continue;
    }
    const course = courseAt(sim, side);
    const picture = pictureOf(sim, side);
    let rank = 0;
    for (const unit of sim.units) {
      const { action, ai } = unit.c;
      if (unit.c.side !== side || !decidesFor(sim, unit)) {
        continue;
      }
      rank += 1;
      const due = isSet(unit.c) ? sim.time : dueOf(ai, sim.ai.rethinkTime);
      const { play } = ai;
      if (
        due > sim.time &&
        ai.reactAt === null &&
        play !== null &&
        (sim.time + unit.place) % NOTICES === 0 &&
        isStale(course, picture, unit, play)
      ) {
        reactBy(unit, sim.time + delayOf(sim, unit));
      }
      if (due > sim.time || (action !== null && (neverBrokenOff(action) || action.kind === 'release'))) {
        continue;
      }
      const next =
        play === null || isStale(course, picture, unit, play) ? null : nextOf(course, picture, unit, play);
      if (next === null) {
        waiting.push({ unit, course, due, rank });
      } else {
        decisions.push(next);
      }
    }
  }
  // Those who wait the longest come first, and of those who wait as long one of each side in turn.
  waiting.sort((a, b) => a.due - b.due || a.rank - b.rank || a.unit.place - b.unit.place);
  const called = new Set<string>();
  for (const { unit, course } of waiting.slice(0, isCrowded(sim) ? WEIGHS_IN_A_CROWD : WEIGHS)) {
    if (called.has(unit.c.id)) {
      continue;
    }
    const started = probing.on ? probeStart('tai.play') : 0;
    const { play, along } = settlePlay(course, unit);
    if (probing.on) {
      probeEnd('tai.play', started);
    }
    // The others of the side who weigh after them in the same Tick know where they go.
    unit.c.ai = { ...unit.c.ai, play };
    const next = nextOf(course, pictureOf(sim, course.side), unit, play);
    decisions.push(next ?? { unit, order: null, play: null, turned: unit.c.ai.turned });
    const other = along === null ? undefined : sim.byId.get(along.unit.c.id);
    if (along !== null && other !== undefined) {
      // Whoever is called along lets go of what they do, and waits until both set out.
      called.add(along.unit.c.id);
      other.c.ai = { ...other.c.ai, play: along.play };
      decisions.push({ unit: other, order: null, play: along.play, turned: other.c.ai.turned });
    }
    if (play.order?.kind === 'bomb') {
      sim.tokensSpent[course.side] += 1;
    }
  }
  for (const { unit } of decisions) {
    unit.c.task = taskOf(sim, unit);
  }
  return decisions;
}

/** TAI, Glossary: the Task that a Combatant has by their Job, for whoever looks on. */
function taskOf(sim: Sim, unit: Unit): Task {
  const { c } = unit;
  const { job } = jobOf(courseAt(sim, c.side), unit);
  if (c.stance === 'fallBack') {
    return 'fallingBack';
  }
  if (c.stance === 'flank' || job?.kind === 'goRound' || job?.kind === 'goIn') {
    return 'flanking';
  }
  if (c.stance === 'holdPosition') {
    return 'holding';
  }
  return (c.ai.play?.way.at(-1) ?? unit.at) === unit.at ? 'overwatching' : 'advancing';
}
