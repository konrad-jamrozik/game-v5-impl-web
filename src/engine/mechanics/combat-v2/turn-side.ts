/**
 * TAI, Which Fire team goes round: what the Tactician of a side has each of its Fire teams do, i.e. their Plans, in either
 * Combat mode: at the start of a Phase, and in a Simultaneous Tactical combat whenever that is due (`live-ai.ts`). A side
 * that knows of no opponent searches, and one that does fights: the Fire team that faces the opponents attacks them, and
 * the others go round them, one to each side, so that the opponents have cover from some of them and not from the others.
 * What each Combatant of a Fire team does for that is up to its leader (`turn-team.ts`).
 */
import { hypot } from '../../../kernel/index.ts';
import { isInFight } from './fire-teams.ts';
import { hasSight } from './ground.ts';
import { goalTile } from './plan-goal.ts';
import { watchedGround } from './plan-ground.ts';
import { isLookedFor, isMarked, keepSearch } from './search.ts';
import { pictureOf, traced, type Sim, type Unit } from './tactical-sim.ts';
import {
  TRAIL,
  type FireTeam,
  type FlankSide,
  type PlanKind,
  type TacticalJob,
  type TacticalPlan,
} from './tactical-state.ts';
import type { Course } from './turn-changes.ts';
import { foesOf, ownOf, squareOf } from './turn-play.ts';
import { jobsOfTeam } from './turn-team.ts';
import { asideOf, type Round } from './turn-weigh.ts';

/** How near a known opponent draws a Fire team into the fight, in Tiles. */
export const FIGHTS = 32;
/** How near the nearest opponent another counts as one of those that are fought, in Tiles. */
const TOGETHER = 24;
/** How far beside the middle of the opponents a Tile lies round them at the least, in Tiles. */
const OUTSIDE = 2.5;

/** From how far off where it was, in Tiles, an opponent has gone somewhere, and has not just stepped behind cover. */
const MOVED = 2.5;

/** How far apart two Tiles are, by their indexes on a Combat map of some width. */
const tilesApart = (width: number, a: number, b: number): number =>
  hypot((a % width) - (b % width), Math.floor(a / width) - Math.floor(b / width));

/** The middle of where some Combatants stand. */
function middleOf(units: readonly Unit[]): { readonly x: number; readonly y: number } {
  let x = 0;
  let y = 0;
  for (const { c } of units) {
    x += c.tile.x;
    y += c.tile.y;
  }
  return { x: x / units.length, y: y / units.length };
}

/** The side on which to go round some opponents, seen from where the others are. */
function roundTo(side: FlankSide, from: Round['from'], fought: readonly Unit[]): Round {
  const round = { side, from, middle: middleOf(fought) };
  const outermost = fought.reduce((most, { c }) => Math.max(most, asideOf(round, c.tile.x, c.tile.y)), 0);
  return { ...round, least: Math.max(OUTSIDE, 0.75 * outermost) };
}

/** Of some opponents the one nearest to some Combatants. */
function nearestTo(own: readonly Unit[], foes: readonly Unit[]): Unit {
  let nearest = foes[0] as Unit;
  let least = Infinity;
  for (const foe of foes) {
    for (const unit of own) {
      const square = squareOf(unit, foe);
      if (square < least) {
        least = square;
        nearest = foe;
      }
    }
  }
  return nearest;
}

/** One Fire team as the Tactician sees it. */
interface Seen {
  readonly fireTeam: FireTeam;
  readonly units: readonly Unit[];
  readonly was: TacticalPlan | undefined;
  readonly fights: boolean;
}

/** What the Tactician has a Fire team do: the Plan kind, and round which side of the opponents. */
interface Told {
  readonly kind: PlanKind;
  readonly round: Round | null;
}

/** TAI, Which Fire team goes round: which attacks the opponents that the side fights, and which go round, and where. */
function divideFight(teams: readonly Seen[], known: readonly Unit[]): Map<FireTeam, Told> {
  const told = new Map<FireTeam, Told>();
  const free = teams.filter(({ units }) => units.some(({ c }) => c.stance !== 'holdPosition'));
  for (const { fireTeam } of teams) {
    told.set(fireTeam, { kind: 'attack', round: null });
  }
  if (teams.length < 2 || free.length === 0) {
    return told;
  }
  const own = teams.flatMap(({ units }) => units);
  const nearest = nearestTo(own, known);
  const fought = known.filter((foe) => squareOf(foe, nearest) <= TOGETHER ** 2);
  const middle = middleOf(fought);
  const farOf = ({ units }: Seen): number => {
    const at = middleOf(units);
    return hypot(at.x - middle.x, at.y - middle.y);
  };
  // The one that faces them stays the one that does.
  const facing =
    teams.find(({ units }) => units.every(({ c }) => c.stance === 'holdPosition')) ??
    teams.find(({ was }) => was?.kind === 'attack') ??
    [...teams].sort((a, b) => farOf(a) - farOf(b))[0];
  if (facing === undefined) {
    return told;
  }
  const from = middleOf(facing.units);
  const others = free.filter((team) => team !== facing);
  const sides: Record<FlankSide, number> = { left: 0, right: 0 };
  for (const { was } of others) {
    if (was?.kind === 'flank' && was.round !== null) {
      sides[was.round] += 1;
    }
  }
  const offOf = ({ units }: Seen): number => {
    const { x, y } = middleOf(units);
    return asideOf({ side: 'left', from, middle }, x, y);
  };
  for (const team of [...others].sort((a, b) => Math.abs(offOf(b)) - Math.abs(offOf(a)))) {
    let side = team.was?.kind === 'flank' ? team.was.round : null;
    if (side === null) {
      const near: FlankSide = offOf(team) >= 0 ? 'left' : 'right';
      const far: FlankSide = near === 'left' ? 'right' : 'left';
      side = sides[near] > sides[far] ? far : near;
      sides[side] += 1;
    }
    told.set(team.fireTeam, { kind: 'flank', round: roundTo(side, from, fought) });
  }
  return told;
}

/** The Goal Tile of a Fire team that has nobody to fight yet; null where it stays. */
function goalOf(
  picture: Sim,
  { fireTeam, units, was }: Seen,
  searching: boolean,
  foes: readonly Unit[],
): number | null {
  const [first] = units;
  if (foes.length === 0 || first === undefined) {
    return null;
  }
  const { harm } = watchedGround(picture, []);
  const goal = goalTile({
    sim: picture,
    side: first.c.side,
    fireTeam,
    own: units,
    foes,
    searching,
    was: was?.goal ?? null,
    harm,
    quiet: 20,
  });
  return goal ?? (searching ? nearestTo(units, foes).at : null);
}

/**
 * The Tiles on which a Combatant was at the start of its last Phases in which it went somewhere, the latest first. Whoever
 * has come back to where it was went somewhere as well, so the first of them is then the one on which it is.
 */
function trailOf(
  job: TacticalJob,
  was: TacticalPlan | undefined,
  start: number,
  lastStep: number,
): readonly number[] {
  const before = was?.jobs.find(({ combatant }) => combatant === job.combatant);
  if (was === undefined || before === undefined) {
    return [];
  }
  const [from] = before.way;
  return was.made === start || from === undefined || (from === job.way[0] && lastStep <= was.made)
    ? before.trail
    : [from, ...before.trail.filter((tile) => tile !== from)].slice(0, TRAIL);
}

/** When a Combatant last had something to do, by where it is at the start of a Phase. */
function busyOf(
  { ground }: Sim,
  unit: Unit | undefined,
  was: TacticalPlan | undefined,
  start: number,
  known: readonly Unit[],
): number {
  const before = was?.jobs.find(({ combatant }) => combatant === unit?.c.id);
  return unit === undefined ||
    before === undefined ||
    unit.c.ducking ||
    known.some((foe) => hasSight(ground, foe.at, unit.at, unit.sightRange))
    ? start
    : Math.max(before.busy, unit.c.lastStep?.at ?? 0);
}

/** What tells whether the Jobs of a Fire team are others than those it had. */
const jobsText = ({ jobs }: TacticalPlan): string =>
  jobs.map(({ combatant, kind, against }) => `${combatant} ${kind} ${against ?? ''}`).join(',');

/**
 * TAI, Layers of command: settles what each Fire team of the side that acts does, and has its leader settle the Jobs, of
 * all of them or, in a Simultaneous Tactical combat, where a side thinks while the fight goes on, of those in `only`.
 */
export function settleSide(course: Course, only: readonly FireTeam[] | null = null): void {
  const { sim, side } = course;
  const start = (course.number - 1) * sim.rules.phaseTime;
  const tactician = sim.tacticians[side];
  if (tactician.tokensBack.some((at) => at <= start)) {
    tactician.tokensBack = tactician.tokensBack.filter((at) => at > start);
  }
  const own = ownOf(sim, side);
  if (sim.turnBased) {
    keepSearch(sim, side, own, course.looked);
  }
  const picture = pictureOf(sim, side);
  const foes = foesOf(picture, side);
  const known = foes.filter((foe) => !isLookedFor(picture, foe));
  const units = new Map<FireTeam, Unit[]>();
  for (const unit of own) {
    units.set(unit.c.fireTeam, [...(units.get(unit.c.fireTeam) ?? []), unit]);
  }
  const teams = [...units]
    .sort(([a], [b]) => a - b)
    .map(([fireTeam, team]): Seen => ({
      fireTeam,
      units: team,
      was: tactician.plans.find((plan) => plan.fireTeam === fireTeam),
      fights:
        known.length > 0 &&
        (isInFight(picture, team, known) ||
          team.some((unit) => known.some((foe) => squareOf(unit, foe) <= FIGHTS ** 2))),
    }));
  // An opponent that went somewhere since the last Phase of the side is taken to go on.
  const [last] = tactician.plans;
  const against = known.map((foe): TacticalPlan['against'][number] => {
    const before = last?.against.find(({ combatant }) => combatant === foe.c.id);
    const goes =
      last?.made === start
        ? before?.comes === true
        : before !== undefined && tilesApart(picture.ground.width, before.tile, foe.at) > MOVED;
    return { combatant: foe.c.id, tile: foe.at, comes: goes, health: Math.max(0, foe.c.healthHundredths) };
  });
  const fighting = teams.filter(({ fights }) => fights);
  const told = divideFight(fighting, known);
  // The Goal Tiles of the others count for each, so the Plans are settled one after another.
  tactician.plans = tactician.plans.filter((plan) => units.has(plan.fireTeam));
  for (const team of teams) {
    const { fireTeam, was } = team;
    if (only !== null && !only.includes(fireTeam)) {
      continue;
    }
    const mine = told.get(fireTeam);
    let kind: PlanKind;
    let goal: number | null = null;
    if (team.units.every(({ c }) => c.stance === 'fallBack')) {
      kind = 'fallBack';
    } else if (team.units.every(({ c }) => c.stance === 'holdPosition')) {
      kind = 'hold';
    } else if (mine !== undefined) {
      ({ kind } = mine);
    } else {
      kind = known.length === 0 ? 'search' : 'moveUp';
      const { search } = tactician;
      // In a Simultaneous Tactical combat it is settled time and again on the way to a Goal Tile, which stays the same.
      const keeps =
        !sim.turnBased &&
        was?.made === start &&
        was.kind === kind &&
        was.goal !== null &&
        !(kind === 'search' && search !== null && isMarked(search.seen, was.goal));
      goal = keeps ? was.goal : goalOf(picture, team, kind === 'search', kind === 'search' ? foes : known);
      if (goal === null && kind === 'moveUp') {
        kind = 'attack';
      }
    }
    const plan: TacticalPlan = {
      fireTeam,
      kind,
      goal,
      round: kind === 'flank' ? (mine?.round?.side ?? null) : null,
      made: start,
      looked: sim.turnBased ? start : sim.time,
      engaged: was?.engaged ?? 0,
      against,
      jobs: was?.jobs ?? [],
    };
    const jobs = jobsOfTeam(
      picture,
      plan,
      {
        units: team.units,
        helped: fighting.length > 1,
        // One alone that goes round needs the others to do the same.
        flanked:
          kind === 'attack' &&
          fighting.some((other) => other.units.length > 1 && told.get(other.fireTeam)?.kind === 'flank'),
        round: mine?.round ?? null,
      },
      known,
    ).map((job) => {
      const unit = sim.byId.get(job.combatant);
      return {
        ...job,
        trail: trailOf(job, was, start, unit?.c.lastStep?.at ?? -1),
        busy: busyOf(picture, unit, was, start, known),
      };
    });
    const goes = jobs.find((job) => job.kind === 'goRound' || job.kind === 'goIn');
    const settled: TacticalPlan = {
      ...plan,
      goal: goal ?? (kind === 'flank' && goes !== undefined ? (goes.way[goes.way.length - 1] ?? null) : null),
      jobs,
    };
    if (was === undefined || was.kind !== settled.kind || jobsText(was) !== jobsText(settled)) {
      traced(sim, course.time, side, settled);
    }
    tactician.plans = [...tactician.plans.filter((each) => each.fireTeam !== fireTeam), settled].sort(
      (a, b) => a.fireTeam - b.fireTeam,
    );
  }
}

/** Whether the opponents that a side knows of are others than those a Plan of it was made against. */
export function isOutdated(
  { sim, side }: Course,
  plan: TacticalPlan | undefined = sim.tacticians[side].plans[0],
): boolean {
  const picture = pictureOf(sim, side);
  const known = foesOf(picture, side).filter((foe) => !isLookedFor(picture, foe));
  return (
    plan !== undefined &&
    (plan.against.length !== known.length ||
      known.some((foe) => !plan.against.some(({ combatant }) => combatant === foe.c.id)))
  );
}

/** The side on which a Fire team goes round, with from where; null where it goes round on none. */
export function roundOf({ sim, side }: Course, plan: TacticalPlan): Round | null {
  if (plan.round === null) {
    return null;
  }
  const picture = pictureOf(sim, side);
  const known = foesOf(picture, side).filter((foe) => !isLookedFor(picture, foe));
  const facing = sim.tacticians[side].plans.find((other) => other.kind === 'attack' || other.kind === 'hold');
  const own = ownOf(sim, side).filter(({ c }) => c.fireTeam === facing?.fireTeam);
  if (known.length === 0 || own.length === 0) {
    return null;
  }
  const nearest = nearestTo(own, known);
  return roundTo(
    plan.round,
    middleOf(own),
    known.filter((foe) => squareOf(foe, nearest) <= TOGETHER ** 2),
  );
}
