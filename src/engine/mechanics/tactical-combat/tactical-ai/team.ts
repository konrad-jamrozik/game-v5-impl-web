/**
 * TAI, Who pins and who goes round: what the leader of a Fire team has each Combatant of it do, i.e. their Jobs, in either
 * Combat mode, by the Plan that the Fire team has from the Tactician (`tactical-ai/side.ts`). In a fight the leader asks first
 * whether the Fire team can beat the opponents from where it is. Where their cover keeps them from that, some of the Fire
 * team pin the opponents, i.e. they shoot so that these keep their heads down, and the others go round to where one of the
 * opponents has no cover. Whoever goes round keeps at it, Phase after Phase, until they are there or there is nobody left
 * to go round to.
 *
 * A Job says what for, e.g. whom to pin. Where to pin that one from, and when to come out of cover, each Combatant decides
 * by themselves (`tactical-ai/play.ts`).
 */
import { atClosedDoor } from './closed-doors.ts';
import { LYING_LOW, directionOf, seenShare, shownShare } from './estimate.ts';
import { hasSight, pathField, postureIndex, waysFrom } from '../ground.ts';
import { KNEELING } from './moves.ts';
import { openRatesOf } from './ways.ts';
import { TIME_UNIT, mayShoot } from '../shots.ts';
import { postureOf, type Sim, type Unit } from '../tactical-sim.ts';
import type { JobKind, TacticalJob, TacticalPlan } from '../tactical-state.ts';
import { phasesApart } from './course.ts';
import { homeOf, isCrowded, nearFoesOf, squareOf, viewsOf } from './play.ts';
import {
  WEIGHTS,
  approachTo,
  phasesTo,
  quietFor,
  spanOf,
  toughnessOf,
  weighedFoesOf,
  wayBy,
  worthOf,
  type Approach,
  type Round,
  type WeighedFoe,
} from './weigh.ts';

const LEADER = {
  /** How likely a Fire team must be to put an opponent out of the fight in a Phase to need nobody who goes round. */
  enough: 0.9,
  /** How many Phases the way round may take, and how near its end a Combatant goes in. */
  longest: 9,
  goesIn: 0.8,
  /** The same for an opponent that is on the move, and so will be elsewhere: of the Fire team that attacks, and of one that flanks. */
  longestTo: { attack: 2, flank: 4 },
  /** What share of a Fire team goes round. */
  round: 0.5,
  /** What it counts for, in Phases, that a Combatant went round the opponent already, and that anybody did. */
  kept: 2.5,
  sameFoe: 1.5,
  /** What it counts for, in Phases, that a Combatant is as good as out of the fight. */
  hurt: 3,
  /** How much of its health a Combatant must have left to go anywhere, as a share of that of the healthiest. */
  fit: 0.35,
  /** How many Combatants pin one opponent at the most before the others fight as they see best. */
  pins: 3,
  /** What it counts for that a Combatant pinned the same opponent before, where one more on it counts for 1.2. */
  samePin: 1,
  /**
   * How long a Combatant may go, in Phases, to have whom it pins in sight, i.e. so long that it still shoots in the same
   * Phase, and what each Phase of that counts for.
   */
  toPost: 0.6,
  postOff: 1.6,
  /** How much farther off than another whom it attacks already may be, in Tiles. */
  sameTarget: 8,
  /** For how many Phases a Combatant stands somewhere in a Simultaneous Tactical combat until they are of no use there. */
  useless: 2,
};

/** How much of a Phase of its shots a Combatant has at an opponent in cover, in Damage rates of a Kneeling shooter. */
const SHOOTS = 0.6;
/** How long a way takes at a Sprint, as a share of what it takes otherwise. */
const SPRINTS = 0.65;
/** From where one too far off to see an opponent is taken to shoot at it later, in Tiles, and what shows of one in cover. */
const LATER = 15;
const IN_COVER = 60;

/**
 * What a Combatant deals to an opponent in a Phase from where it stands, as a share of putting it out of the fight, once
 * that one keeps its head down, as it does as soon as somebody shoots at it. For one that is too far off to see it, what
 * it would deal from nearer by.
 */
function dealtFrom(sim: Sim, unit: Unit, foe: WeighedFoe): number {
  const { ground } = sim;
  const dx = unit.c.tile.x - foe.x;
  const dy = unit.c.tile.y - foe.y;
  const square = dx * dx + dy * dy;
  let shows = 0;
  if (square > unit.sightRange ** 2) {
    const share = shownShare(ground, foe.at, directionOf(dx, dy), KNEELING);
    shows = share <= IN_COVER ? 0 : share;
  } else if (square > 0 && hasSight(ground, foe.at, unit.at, unit.sightRange)) {
    shows = seenShare(ground, unit.at, KNEELING, foe.at, LYING_LOW);
  }
  const from = square > unit.sightRange ** 2 ? LATER ** 2 : square;
  const rate = openRatesOf(sim, unit)[Math.min(2047, from)] as number;
  return worthOf((rate * (spanOf(sim) / TIME_UNIT) * SHOOTS * shows) / 100 / foe.tough);
}

/** When a Combatant last had something to do. */
const busyAt = ({ lastStep }: Unit['c'], { busy }: TacticalJob): number => Math.max(busy, lastStep?.at ?? 0);

/** What a Combatant has left of its health, from 0 to 1. */
const healthOf = ({ c }: Unit): number => c.healthHundredths / c.mostHealthHundredths;

/** How much a weapon loses with the distance: 1 for one that does as well far off as near by. */
function reachOf(sim: Sim, unit: Unit): number {
  const rates = openRatesOf(sim, unit);
  return (rates[18 ** 2] as number) / Math.max(1, rates[5 ** 2] as number);
}

/** A Job that says no more than what for, i.e. the Combatant finds their Tile themselves. */
function newJob(
  unit: Unit,
  kind: JobKind,
  against: string | null,
  way: readonly number[] = [unit.at],
): TacticalJob {
  return {
    combatant: unit.c.id,
    kind,
    against,
    way,
    kneeling: true,
    facing: null,
    covered: false,
    health: Math.max(0, unit.c.healthHundredths),
    trail: [],
    busy: 0,
  };
}

/**
 * How long a Combatant goes until it has each of some opponents in sight, in Phases; ∞ for one that it does not have in
 * sight from anywhere near.
 */
function toPosts(sim: Sim, unit: Unit, foes: readonly WeighedFoe[]): number[] {
  const { ground } = sim;
  const least = foes.map((foe) =>
    hasSight(ground, foe.at, unit.at, unit.sightRange) ? 0 : Number.POSITIVE_INFINITY,
  );
  if (least.every((time) => time === 0)) {
    return least;
  }
  const span = spanOf(sim);
  const { reached, time } = pathField(
    ground,
    ground.steps.standard,
    unit.at,
    null,
    Math.round(LEADER.toPost * span),
  );
  for (const tile of reached) {
    const phases = (time[tile] as number) / span;
    foes.forEach((foe, k) => {
      if (phases < (least[k] as number) && hasSight(ground, foe.at, tile, unit.sightRange)) {
        least[k] = phases;
      }
    });
  }
  return least;
}

/** Whom each of those that do not go round pins: first the one that others go round to, and then each some. */
function pinsOf(
  picture: Sim,
  pinning: readonly Unit[],
  foes: readonly WeighedFoe[],
  first: WeighedFoe | null,
  was: ReadonlyMap<string, TacticalJob>,
): Map<Unit, WeighedFoe | null> {
  const counts = new Map<WeighedFoe, number>();
  const pins = new Map<Unit, WeighedFoe | null>();
  const waiting = [...pinning];
  const posts = new Map(waiting.map((unit) => [unit, toPosts(picture, unit, foes)]));
  while (waiting.length > 0) {
    let best: { readonly unit: Unit; readonly foe: WeighedFoe; readonly score: number } | null = null;
    for (const unit of waiting) {
      const off = posts.get(unit) as readonly number[];
      for (const [k, foe] of foes.entries()) {
        const count = counts.get(foe) ?? 0;
        const phases = off[k] as number;
        if (count >= LEADER.pins || phases === Number.POSITIVE_INFINITY) {
          continue;
        }
        const score =
          count * 1.2 +
          Math.sqrt(squareOf(unit, foe.unit)) / 15 +
          LEADER.postOff * phases -
          (was.get(unit.c.id)?.against === foe.unit.c.id ? LEADER.samePin : 0) -
          (foe === first ? 1 : 0) +
          (foe.unit.standIn ? 3 : 0);
        if (best === null || score < best.score) {
          best = { unit, foe, score };
        }
      }
    }
    if (best === null) {
      break;
    }
    pins.set(best.unit, best.foe);
    counts.set(best.foe, (counts.get(best.foe) ?? 0) + 1);
    waiting.splice(waiting.indexOf(best.unit), 1);
  }
  for (const unit of waiting) {
    pins.set(unit, null);
  }
  return pins;
}

/** Whom a Combatant attacks that is too far off to pin anybody: whom it attacked before, or else the nearest. */
function attackedBy(
  unit: Unit,
  foes: readonly WeighedFoe[],
  was: TacticalJob | undefined,
): WeighedFoe | null {
  let best: WeighedFoe | null = null;
  let least = Infinity;
  for (const foe of foes) {
    const off =
      Math.sqrt(squareOf(unit, foe.unit)) - (was?.against === foe.unit.c.id ? LEADER.sameTarget : 0);
    if (off < least) {
      least = off;
      best = foe;
    }
  }
  return best;
}

/** What the leader of a Fire team settles in a fight. */
function fightingJobs(
  picture: Sim,
  plan: TacticalPlan,
  ready: readonly Unit[],
  staying: readonly Unit[],
  known: readonly Unit[],
  { helped, flanked, round }: Team,
): TacticalJob[] {
  const jobs: TacticalJob[] = [];
  const was = new Map(plan.jobs.map((job) => [job.combatant, job]));
  // Whoever is hurt far more than the others stays where it is and covers them from there. Where it has nobody in sight it
  // covers nobody, so there it goes on with them.
  const shooters = ready.filter(({ c }) => mayShoot(c));
  const fitness = new Map(shooters.map((unit) => [unit, toughnessOf(picture, unit)]));
  const fittest = Math.max(1, ...fitness.values());
  const healthiest = Math.max(0, ...ready.map(healthOf));
  const isFit = (unit: Unit): boolean =>
    healthOf(unit) >= LEADER.fit * healthiest ||
    !known.some((foe) => hasSight(picture.ground, foe.at, unit.at, unit.sightRange));
  const fit = ready.filter(isFit);
  const holding = [...staying, ...ready.filter((unit) => !isFit(unit))];
  // Whoever has nothing to shoot with neither pins anybody nor goes to where they could shoot at somebody from the side.
  const free = fit.filter(({ c }) => mayShoot(c));
  const about = fit[0] ?? holding[0];
  if (about === undefined) {
    return jobs;
  }
  const foes = weighedFoesOf(picture, nearFoesOf(picture, about, known));
  const all = [...free, ...holding];
  // Whom its shots will hardly put out of the fight, because of its cover.
  const hard = foes.filter(
    (foe) => all.reduce((sum, unit) => sum + dealtFrom(picture, unit, foe), 0) < LEADER.enough,
  );
  let target: { readonly foe: WeighedFoe; readonly approach: Approach; readonly score: number } | null = null;
  // The ways round are those of the fittest, who goes there first.
  const first = free.find((unit) => fitness.get(unit) === fittest);
  // Those who go round already are the ones that the way is to be short for.
  const isGoing = ({ c }: Unit): boolean => {
    const kind = was.get(c.id)?.kind;
    return kind === 'goRound' || kind === 'goIn';
  };
  const underWay = free.filter(isGoing);
  const onTheMove = new Set(plan.against.filter(({ comes }) => comes).map(({ combatant }) => combatant));
  const longestTo = (foe: WeighedFoe): number =>
    onTheMove.has(foe.unit.c.id)
      ? LEADER.longestTo[plan.kind === 'flank' ? 'flank' : 'attack']
      : LEADER.longest;
  /** The way of the one that is nearest to the end of its way round an opponent. */
  const wayTo = (foe: WeighedFoe): readonly number[] => {
    let shortest: readonly number[] = [];
    for (const { c } of underWay) {
      const before = was.get(c.id);
      if (
        before?.against === foe.unit.c.id &&
        (shortest.length === 0 || before.way.length < shortest.length)
      ) {
        shortest = before.way;
      }
    }
    return shortest;
  };
  const isGoingRound = (foe: WeighedFoe): boolean =>
    underWay.some(({ c }) => was.get(c.id)?.against === foe.unit.c.id);
  // In a large fight the leader takes the first way there is, looking first for one round whomever some go round already.
  const takesFirst = isCrowded(picture);
  const inOrder = takesFirst
    ? [...foes.filter(isGoingRound), ...foes.filter((foe) => !isGoingRound(foe))]
    : foes;
  // A Fire team that goes round keeps to its side, whomever it finds there, as long as there is a way.
  const sides = round === null ? [null] : [round, null];
  for (const side of sides) {
    if (first === undefined || target !== null) {
      break;
    }
    for (const foe of side === null
      ? inOrder.filter((each) => hard.includes(each) || isGoingRound(each))
      : inOrder) {
      if (takesFirst && target !== null) {
        break;
      }
      const approach = approachTo(picture, first, foe, foes, side, wayTo(foe));
      if (approach === null) {
        continue;
      }
      const nearest = (underWay.length > 0 ? underWay : free).reduce(
        (least, unit) => Math.min(least, phasesTo(picture, approach, unit.at)),
        Infinity,
      );
      if (nearest > longestTo(foe)) {
        continue;
      }
      const score = nearest - (isGoingRound(foe) ? LEADER.sameFoe : 0);
      if (target === null || score < target.score) {
        target = { foe, approach, score };
      }
    }
  }
  const going =
    target === null || flanked
      ? 0
      : plan.kind === 'flank'
        ? free.length
        : // One that is alone gets nowhere from the front either.
          Math.max(1, Math.floor(free.length * LEADER.round));
  const goes = new Set<Unit>();
  if (target !== null && going > 0) {
    const { approach, foe } = target;
    const middle = free.reduce((sum, unit) => sum + reachOf(picture, unit), 0) / free.length;
    const order = free
      .map((unit) => ({
        unit,
        score:
          phasesTo(picture, approach, unit.at) -
          (isGoing(unit) && was.get(unit.c.id)?.against === foe.unit.c.id ? LEADER.kept : 0) +
          2 * (reachOf(picture, unit) - middle) +
          LEADER.hurt * (1 - (fitness.get(unit) as number) / fittest),
      }))
      .sort((a, b) => a.score - b.score || a.unit.place - b.unit.place);
    for (const { unit } of order.slice(0, going)) {
      goes.add(unit);
      const kind = phasesTo(picture, approach, unit.at) <= LEADER.goesIn ? 'goIn' : 'goRound';
      jobs.push(newJob(unit, kind, foe.unit.c.id, wayBy(approach, unit.at)));
    }
  }
  /**
   * Whether they stand where they stood when they were last told what to do and have nobody in sight there: they help
   * nobody. One who made a Step in their last Phase, or makes one in this one, is on their way to where they do. In a
   * Simultaneous Tactical combat, where they are told time and again, this counts once they have stood there for some time.
   */
  const lastPhase = picture.turnBased
    ? plan.made - phasesApart(picture)
    : picture.time - LEADER.useless * phasesApart(picture);
  const isUseless = ({ c, at, sightRange }: Unit): boolean => {
    const before = was.get(c.id);
    return (
      (before?.kind === 'pin' || before?.kind === 'attack') &&
      before.way[0] === at &&
      (picture.turnBased
        ? c.lastStep === null || c.lastStep.at <= lastPhase
        : busyAt(c, before) <= lastPhase) &&
      !foes.some((foe) => hasSight(picture.ground, foe.at, at, sightRange))
    );
  };
  for (const unit of fit) {
    if (!free.includes(unit)) {
      jobs.push(newJob(unit, 'attack', attackedBy(unit, foes, was.get(unit.c.id))?.unit.c.id ?? null));
    }
  }
  const pinning = free.filter((unit) => !goes.has(unit));
  const pins = pinsOf(picture, pinning, hard.length > 0 ? hard : foes, target?.foe ?? null, was);
  for (const unit of pinning) {
    const pinned = pins.get(unit) ?? null;
    // Where nobody goes round, everybody fights as it sees best, and so does whoever found no place to pin anybody from.
    const attacks = pinned === null || (goes.size === 0 && !helped) || isUseless(unit);
    const foe = pinned ?? attackedBy(unit, foes, was.get(unit.c.id));
    jobs.push(newJob(unit, attacks ? 'attack' : 'pin', foe?.unit.c.id ?? null));
  }
  for (const unit of holding) {
    const foe = pinsOf(picture, [unit], foes, target?.foe ?? null, was).get(unit) ?? null;
    jobs.push(newJob(unit, 'hold', foe?.unit.c.id ?? null));
  }
  // Whoever goes round an opponent whom others pin comes out in front of them once they keep their head down.
  const pinned = new Set(jobs.filter(({ kind }) => kind === 'pin').map(({ against }) => against));
  return jobs.map((job) =>
    (job.kind === 'goRound' || job.kind === 'goIn') && pinned.has(job.against)
      ? { ...job, covered: true }
      : job,
  );
}

/**
 * What the leader settles for those that fall back. Where opponents have them in sight they go by turns: those with the
 * longest way go, and of the others, up to half of them all, whoever has an opponent in sight covers them. In the next
 * Phase it is mostly the others that have the longest way.
 */
function leavingJobs(
  picture: Sim,
  leaving: readonly Unit[],
  known: readonly Unit[],
  was: ReadonlyMap<string, TacticalJob>,
): TacticalJob[] {
  const { ground } = picture;
  const [first] = leaving;
  if (first === undefined) {
    return [];
  }
  const sees = (unit: Unit, foe: Unit): boolean => hasSight(ground, foe.at, unit.at, unit.sightRange);
  const foes = known.filter((foe) => leaving.some((unit) => sees(unit, foe)));
  const ways = new Map(leaving.map((unit) => [unit, waysFrom(ground, homeOf(ground, unit)).at(unit.at)]));
  // In a Simultaneous Tactical combat whoever has set out goes on until they are behind cover again, and then covers the others.
  const goesOn = (unit: Unit): boolean =>
    !picture.turnBased &&
    was.get(unit.c.id)?.kind === 'fallBack' &&
    ((unit.c.ai.play?.way.at(-1) ?? unit.at) !== unit.at ||
      foes.some(
        (foe) =>
          sees(unit, foe) &&
          seenShare(ground, foe.at, postureIndex(postureOf(foe)), unit.at, KNEELING) > IN_COVER,
      ));
  // Nobody need cover them while none of the opponents could shoot at them until they are home: then they all go.
  const longest = Math.max(...leaving.map((unit) => SPRINTS * (ways.get(unit) as number)));
  const isQuiet =
    !picture.turnBased && foes.every((foe) => quietFor(picture, foe) >= Math.min(longest, WEIGHTS.quiet));
  // In a Simultaneous Tactical combat whoever keeps their head down shoots at nobody, but may go: so the others cover them.
  const covering = leaving
    .filter((unit) => !isQuiet && !goesOn(unit) && (picture.turnBased || !unit.c.ducking) && mayShoot(unit.c))
    .sort((a, b) => (ways.get(a) as number) - (ways.get(b) as number) || b.place - a.place)
    .slice(0, Math.floor(leaving.length / 2))
    .filter((unit) => foes.some((foe) => sees(unit, foe)));
  const pins = pinsOf(picture, covering, weighedFoesOf(picture, foes), null, was);
  return leaving.map((unit) => {
    const foe = pins.get(unit) ?? null;
    return foe === null ? newJob(unit, 'fallBack', null) : newJob(unit, 'pin', foe.unit.c.id);
  });
}

/** What a Fire team of a side is to do in a Phase, and what of the side beside it matters to it. */
interface Team {
  readonly units: readonly Unit[];
  /** Whether others of the side fight the same opponents, and whether another Fire team goes round them. */
  readonly helped: boolean;
  readonly flanked: boolean;
  readonly round: Round | null;
}

/** TAI, Team leader: the Jobs of a Fire team for its Plan. `known` are the opponents that its side fights. */
export function jobsOfTeam(
  picture: Sim,
  plan: TacticalPlan,
  team: Team,
  known: readonly Unit[],
): TacticalJob[] {
  const { ground } = picture;
  const free: Unit[] = [];
  const holding: Unit[] = [];
  const leaving: Unit[] = [];
  for (const unit of team.units) {
    const { stance } = unit.c;
    (stance === 'fallBack' ? leaving : stance === 'holdPosition' ? holding : free).push(unit);
  }
  const was = new Map(plan.jobs.map((job) => [job.combatant, job]));
  const jobs = leavingJobs(picture, leaving, known, was);
  if (plan.kind === 'attack' || plan.kind === 'flank' || plan.kind === 'hold') {
    return [...jobs, ...fightingJobs(picture, plan, free, holding, known, team)];
  }
  const { goal } = plan;
  const kind = plan.kind === 'moveUp' ? 'moveUp' : 'search';
  const atDoor = new Map(
    kind === 'search' && goal !== null && ground.open[goal] && !picture.turnBased
      ? atClosedDoor(picture, free, [goal, ...viewsOf(ground, goal)], was).map((each) => [each.unit, each])
      : [],
  );
  for (const unit of free) {
    const at = atDoor.get(unit);
    if (at !== undefined && !at.goesIn) {
      const watches = newJob(unit, 'watch', null, [unit.at, at.tile]);
      jobs.push({ ...watches, kneeling: !at.opens, facing: at.facing, covered: at.opens });
      continue;
    }
    const goes =
      goal === null || !ground.open[goal]
        ? newJob(unit, kind, null)
        : newJob(unit, kind, null, [unit.at, goal]);
    // Whoever goes in by a Door that others cover need not fear so much who may wait behind it.
    jobs.push(at === undefined ? goes : { ...goes, covered: true });
  }
  for (const unit of holding) {
    jobs.push(newJob(unit, 'hold', null));
  }
  return jobs;
}
