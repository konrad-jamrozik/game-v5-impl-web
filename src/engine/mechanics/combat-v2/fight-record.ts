/**
 * TAITEST, Test run: plays one Tactical combat from right after Begin until it is over, and writes down what whoever
 * judges a Tactical AI reads of it: who shot at whom, who went where, where each stopped and with what cover, and every
 * bit of nonsense. It looks at the fight from outside, by its states alone, so it judges any Tactical AI in either
 * Combat mode. The Test run and the game play the fights of the Tactical AI tests through it, so that what is watched
 * in the game is what the Test run judged.
 *
 * A Combat round is one of the Turn-based Tactical combat; in a Simultaneous one, as much time as a Phase has counts as
 * one, since that is what each Combatant can do in either.
 */
import { hypot } from '../../../kernel/index.ts';
import type { CombatOutcome } from '../../state/types.ts';
import { sightRangeOfLevel } from './attributes.ts';
import { COVER_DIRECTIONS, directionOf, shownShare } from './estimate.ts';
import { facingStep, type Facing } from './geometry.ts';
import { POSTURES, hasSight, postureIndex, type Ground } from './ground.ts';
import type { Direction, Side, TilePosition } from './map.ts';
import { simOf } from './tactical-sim.ts';
import {
  isDucking,
  type CombatMode,
  type TacticalBuild,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalLogEntry,
} from './tactical-state.ts';

/** One Combatant of the fight. */
export interface RecordedCombatant {
  readonly id: string;
  readonly side: Side;
  readonly name: string;
  readonly start: TilePosition;
  /** The Combat round in which they stopped being Able to fight, and who brought them down; null where nobody did. */
  readonly out: { readonly round: number; readonly time: number; readonly by: string | null } | null;
}

/** One shot of a Shot type, with all its Fires. */
export interface RecordedShot {
  readonly round: number;
  readonly time: number;
  readonly by: string;
  readonly side: Side;
  readonly from: TilePosition;
  readonly target: string;
  readonly to: TilePosition;
  readonly reaction: boolean;
  /** What of the body of the shooter, from 0 to 1, the target could see as it was made: little of one behind cover. */
  readonly shown: number;
  /** The Combatants it hit, and those who fell by it. */
  readonly hits: readonly string[];
  readonly fell: readonly string[];
}

/** One Step. */
export interface RecordedStep {
  readonly round: number;
  readonly time: number;
  readonly by: string;
  readonly side: Side;
  readonly from: TilePosition;
  readonly to: TilePosition;
}

/** Where a Combatant Able to fight stood at the end of a Phase of their side, or of a Combat round where they then stood still. */
export interface RecordedStop {
  readonly round: number;
  readonly time: number;
  readonly by: string;
  readonly side: Side;
  readonly tile: TilePosition;
  readonly kneeling: boolean;
  readonly lean: Direction | null;
  readonly facing: Facing;
  readonly ducking: boolean;
  /** What of their body, from 0 to 1, the known opponent sees who sees the most of it; null where their side knows of none. */
  readonly shown: number | null;
  /** The least that a Kneeling body would show to the same opponents on a Tile that they reach with a few Steps. */
  readonly shelter: number | null;
  /** Whether the nearest known opponent who has them in sight stands behind their back. */
  readonly backTurned: boolean;
  /** How far off the nearest of their own side stood still as well, in Tiles; null where nobody did. */
  readonly nearest: number | null;
  /** Whether they did nothing in the Phase that ends there, though nobody told them to wait; see `leftOut`. */
  readonly idle: boolean;
}

/** What no Tactical AI may do in any fight, whatever the test; `NONSENSE` says what each is. */
export type NonsenseKind =
  | 'fidget'
  | 'toAndFro'
  | 'wanders'
  | 'walksIntoFire'
  | 'inTheOpen'
  | 'backTurned'
  | 'bunched'
  | 'idle'
  | 'leftOut'
  | 'bystander'
  | 'friendlyFire'
  | 'atTheFallen';

/** One time that a Combatant did something of that kind. */
export interface RecordedNonsense {
  readonly kind: NonsenseKind;
  readonly round: number;
  readonly time: number;
  /** The Combatant, and their name; null where it was a whole side. */
  readonly by: string | null;
  readonly who: string | null;
  readonly side: Side;
  /** Where and what, for whoever looks it up in the fight. */
  readonly what: string;
}

/** What a fight came to. */
export interface FightRecord {
  readonly mode: CombatMode;
  readonly seed: string;
  /** The Combat round in which it ended or was stopped. */
  readonly rounds: number;
  /** Whether it ended by itself, e.g. by a retreat, and was not stopped, and its Combat outcome; null where it was. */
  readonly ended: boolean;
  readonly outcome: CombatOutcome | null;
  /** The side that had somebody Able to fight left when the other had nobody; null where it was stopped. */
  readonly won: Side | null;
  readonly combatants: readonly RecordedCombatant[];
  readonly shots: readonly RecordedShot[];
  readonly steps: readonly RecordedStep[];
  readonly stops: readonly RecordedStop[];
  readonly nonsense: readonly RecordedNonsense[];
}

/** A fight that was played, with the state in which it was over. */
export interface RecordedFight {
  readonly record: FightRecord;
  readonly state: TacticalCombatState;
}

const isAble = (combatant: TacticalCombatant): boolean =>
  combatant.condition !== 'dead' && combatant.condition !== 'incapacitated' && !combatant.unconscious;

const far = (a: TilePosition, b: TilePosition): number => hypot(a.x - b.x, a.y - b.y);

/** Whether the other side knows of a Combatant. */
const isKnown = (combatant: TacticalCombatant): boolean =>
  isAble(combatant) && (combatant.spotted || combatant.contact !== null);

/** The body of a Combatant, to be compared with another. */
const bodyText = ({ kneeling, lean }: TacticalCombatant): string => `${kneeling} ${lean ?? 'upright'}`;

/** Whether a Combatant leans out only for a moment, to look past a corner on their way. */
const looksPast = ({ lean, ai: { play } }: TacticalCombatant): boolean =>
  lean !== null && play !== null && play.ahead !== null && play.lean === lean;

/** From how much of their body a Combatant counts as standing in plain sight, and up to how much as sheltered. */
const PLAIN = 0.6;
const SHELTERED = 0.35;
/** How many Steps away cover counts as near. */
const NEAR_STEPS = 4;
/**
 * An attack from this near, in Tiles, on somebody that is being shot at is worth standing in plain sight for, and an
 * opponent this near is worth waiting for.
 */
const CLOSE = 8;
const IDLE_ROUNDS = 5;
/** For how many Phases of their side in a row a Combatant may do nothing. */
const IDLE_PHASES = 4;
/** How many Steps in 3 Phases of their side are a long way, and how near where they were, in Tiles, a Combatant ends for nothing. */
const LONG_WAY = 24;
const BACK_AGAIN = 6;
/** How long after somebody fell a shot at them is still one of the same moment in a Simultaneous fight, in Ticks. */
const SAME_MOMENT = 50;
/** Nobody counts as a bystander in a fight that is over before they could do anything. */
const TAKES_PART_AFTER = 3;
/** What of a Phase a Combatant must have left to be able to shoot at whoever comes in sight. */
const TIME_TO_SHOOT = 0.35;
/**
 * For how long a Combatant must have stood still in a Simultaneous fight, and an opponent have had them in sight, to count
 * as one who chose to stand there, in Ticks: whoever a Door has just been opened to had no time yet to do anything about it.
 */
const STANDS = 100;
/** What of a Phase before a Combatant falls counts as the same moment in a Simultaneous fight, where nothing ends for anybody. */
const BEFORE_FALL = 0.5;
/**
 * For how long after a shot at them a Combatant who sets out in a Simultaneous fight does so to get out of the fire, in
 * Ticks, unless they come nearer to the shooter than by so many Tiles.
 */
const UNDER_FIRE = 300;
const NO_NEARER = 1;

/** What of their body a Combatant would show on a Tile to those whom a side takes to stand on others. */
function shownOn(
  ground: Ground,
  tile: number,
  posture: number,
  watchers: readonly { at: number; range: number }[],
): number {
  const { width } = ground;
  let most = 0;
  for (const { at, range } of watchers) {
    if (at !== tile && hasSight(ground, at, tile, range)) {
      const dx = (at % width) - (tile % width);
      const dy = Math.floor(at / width) - Math.floor(tile / width);
      const toward = directionOf(dx, dy);
      // Whoever shoots stands anywhere on their Tile, so what little lies beside the line counts too.
      let sum = 0;
      for (const aside of [-1, 0, 1]) {
        sum += shownShare(ground, tile, (toward + aside + COVER_DIRECTIONS) % COVER_DIRECTIONS, posture);
      }
      most = Math.max(most, sum / 300);
    }
  }
  return most;
}

const KNEELING = POSTURES.findIndex((posture) => posture.kneeling && posture.lean === null);

/** What the recorder keeps of one Combatant while the fight goes on. */
interface Track {
  readonly id: string;
  readonly side: Side;
  /** The bodies and Facings they have had since something last came of what they did, and the Tiles they have been on. */
  bodies: string[];
  facings: string[];
  tiles: string[];
  /** How they lean out only to look past a corner, until they are back; null where they do not. */
  looksPast: Direction | null;
  told: boolean;
  shotInPhase: boolean;
  steppedInPhase: boolean;
  duckedAtStart: boolean;
  shots: number;
  /** When they last shot, when somebody last shot at them, and since when the other side has known of them. */
  shotAt: number;
  underFireAt: number;
  knownSince: number;
  /** When they last made a Step, from which Tile they set out before it, and whether they did so under fire. */
  steppedAt: number;
  setOut: { readonly tile: TilePosition; readonly underFire: boolean } | null;
  /** Whether they have been hit, or have covered where an opponent is: who draws or holds back fire takes part in the fight. */
  hit: boolean;
  covers: boolean;
  furthest: number;
  /**
   * Where they were at the ends of their Phases, whether they had shot in them, and how many Steps they had made, since the
   * count of them began, and where they were then.
   */
  ends: { readonly tile: TilePosition; readonly shot: boolean; readonly steps: number }[];
  from: TilePosition;
  steps: number;
  /**
   * Whether they have made a Step, shot, or refilled their Magazine in this Phase, or have been shot at; and for how many
   * Phases before it they have done nothing.
   */
  busy: boolean;
  idles: number;
}

/**
 * Plays a fight from the state after Begin until it ends or `rounds` Combat rounds are over, and records it. `advance`
 * takes it on by a number of Ticks, and `still` names the sides that hold their Tiles, of which nobody expects that
 * they take cover or go anywhere.
 */
export function recordFight(
  build: TacticalBuild,
  advance: (state: TacticalCombatState, ticks: number) => TacticalCombatState,
  begun: TacticalCombatState,
  options: { readonly rounds: number; readonly still?: readonly Side[]; readonly until?: number },
): RecordedFight {
  let state = begun;
  const { mode, rules } = state;
  const { phaseTime } = rules;
  const turnBased = mode === 'turnBased';
  const { width } = state.map;
  const still = new Set(options.still ?? []);
  const roundOf = (now: TacticalCombatState): number =>
    now.turn === null ? Math.floor(now.time / phaseTime) + 1 : Math.ceil(now.turn.number / 2);
  const names = new Map(state.combatants.map((each) => [each.id, each.name]));
  const nameOf = (id: string): string => names.get(id) ?? id;
  const starts = new Map(state.combatants.map((each) => [each.id, each.tile]));
  const outs = new Map<string, NonNullable<RecordedCombatant['out']>>();
  const shots: { -readonly [Key in keyof RecordedShot]: RecordedShot[Key] }[] = [];
  const steps: RecordedStep[] = [];
  const stops: RecordedStop[] = [];
  const nonsense: RecordedNonsense[] = [];
  const tracks = new Map<string, Track>(
    state.combatants.map((each) => [
      each.id,
      {
        id: each.id,
        side: each.side,
        bodies: [],
        facings: [],
        tiles: [],
        looksPast: null,
        told: false,
        shotInPhase: false,
        steppedInPhase: false,
        duckedAtStart: false,
        shots: 0,
        shotAt: -Infinity,
        underFireAt: -Infinity,
        steppedAt: -Infinity,
        setOut: null,
        // Nobody could do anything about an opponent before the fight began.
        knownSince: isKnown(each) ? begun.time : Infinity,
        hit: false,
        covers: false,
        furthest: 0,
        ends: [],
        from: each.tile,
        steps: 0,
        busy: false,
        idles: 0,
      },
    ]),
  );
  /** Whom each side knew of when the Phase started. */
  let knownBefore = new Set<string>();
  /** Whom a known opponent had in sight `STANDS` Ticks before the end of a Combat round of a Simultaneous fight. */
  const seenBefore = new Set<string>();
  /** Where everybody was at the end of each Combat round, and the last one in which somebody shot. */
  const places: Map<string, TilePosition>[] = [starts];
  let lastShot = 0;
  let idleSince = 0;

  const note = (
    kind: NonsenseKind,
    who: TacticalCombatant,
    what: string,
    round = roundOf(state),
    time = state.time,
  ): void => {
    nonsense.push({
      kind,
      round,
      time,
      by: who.id,
      who: nameOf(who.id),
      side: who.side,
      what,
    });
  };
  const tileText = ({ x, y }: TilePosition): string => `(${x}, ${y})`;

  /** Something has come of what a Combatant did, or they know more than before, so what they do next is new. */
  const anew = (track: Track, combatant: TacticalCombatant): void => {
    track.bodies = [bodyText(combatant)];
    track.facings = [combatant.facing];
    track.tiles = [`${combatant.tile.x},${combatant.tile.y}`];
    track.told = false;
  };
  for (const each of state.combatants) {
    anew(tracks.get(each.id) as Track, each);
  }

  /** What of the body of a Combatant on a Tile somebody on another would see, by how they hold it at the time. */
  const shownTo = (now: TacticalCombatState, id: string, from: TilePosition, to: TilePosition): number => {
    const { kneeling, lean } = now.combatants.find((each) => each.id === id) as TacticalCombatant;
    const posture = postureIndex({ kneeling, lean });
    return shownOn(ground, from.y * width + from.x, posture, [
      { at: to.y * width + to.x, range: ground.sightRange },
    ]);
  };

  const readLog = (entries: readonly TacticalLogEntry[], now: TacticalCombatState): void => {
    const round = roundOf(now);
    for (const entry of entries) {
      if (entry.kind === 'fire') {
        const side = tracks.get(entry.shooter)?.side as Side;
        let shot = shots.at(-1);
        for (let at = shots.length - 1; at >= 0 && entry.fire > 0; at -= 1) {
          if (shots[at]?.by === entry.shooter) {
            shot = shots[at];
            break;
          }
        }
        if (entry.fire === 0 || shot === undefined || shot.by !== entry.shooter) {
          const out = outs.get(entry.target);
          if (out !== undefined && (turnBased || entry.time - out.time > SAME_MOMENT)) {
            const shooter = now.combatants.find((each) => each.id === entry.shooter) as TacticalCombatant;
            note(
              'atTheFallen',
              shooter,
              `shoots at ${nameOf(entry.target)} on ${tileText(entry.to)}`,
              round,
              entry.time,
            );
          }
          shot = {
            round,
            time: entry.time,
            by: entry.shooter,
            side,
            from: entry.from,
            target: entry.target,
            to: entry.to,
            reaction: entry.reaction === true,
            shown: shownTo(now, entry.shooter, entry.from, entry.to),
            hits: [],
            fell: [],
          };
          shots.push(shot);
          lastShot = round;
          const track = tracks.get(entry.shooter) as Track;
          track.shotInPhase = true;
          track.shotAt = entry.time;
          track.shots += 1;
          for (const who of [entry.shooter, entry.target]) {
            const combatant = now.combatants.find((each) => each.id === who) as TacticalCombatant;
            anew(tracks.get(who) as Track, combatant);
            (tracks.get(who) as Track).busy = true;
          }
          (tracks.get(entry.target) as Track).underFireAt = entry.time;
        }
        for (const one of entry.shots) {
          if (one.combatant === null) {
            continue;
          }
          shot.hits = [...shot.hits, one.combatant];
          const hit = tracks.get(one.combatant) as Track;
          hit.hit = true;
          hit.busy = true;
          if (hit.side === side) {
            const shooter = now.combatants.find((each) => each.id === entry.shooter) as TacticalCombatant;
            note(
              'friendlyFire',
              shooter,
              `hits ${nameOf(one.combatant)} from ${tileText(entry.from)}`,
              round,
              entry.time,
            );
          }
          if (one.fell) {
            shot.fell = [...shot.fell, one.combatant];
            outs.set(one.combatant, { round, time: entry.time, by: entry.shooter });
          }
        }
      } else if (entry.kind === 'blow') {
        const track = tracks.get(entry.striker) as Track;
        track.shotInPhase = true;
        track.shotAt = entry.time;
        track.busy = true;
        track.shots += 1;
        lastShot = round;
        const fell = entry.harm?.fell === true ? [entry.target] : [];
        shots.push({
          round,
          time: entry.time,
          by: entry.striker,
          side: track.side,
          from: entry.from,
          target: entry.target,
          to: entry.to,
          reaction: false,
          shown: shownTo(now, entry.striker, entry.from, entry.to),
          hits: entry.harm === null ? [] : [entry.target],
          fell,
        });
        if (fell.length > 0) {
          outs.set(entry.target, { round, time: entry.time, by: entry.striker });
        }
        anew(track, now.combatants.find((each) => each.id === entry.striker) as TacticalCombatant);
      } else if (entry.kind === 'release') {
        lastShot = round;
        const by = now.combatants.find((each) => each.id === entry.combatant);
        if (by !== undefined) {
          const track = tracks.get(by.id) as Track;
          track.shotInPhase = true;
          track.shotAt = entry.time;
          track.busy = true;
          track.shots += 1;
          anew(track, by);
        }
      } else if (entry.kind === 'cameTo') {
        // It was only Unconscious.
        outs.delete(entry.combatant);
      } else if (entry.kind === 'contact') {
        // Whoever knows of one more may have been looking for them.
        for (const each of now.combatants) {
          if (each.side === entry.side) {
            anew(tracks.get(each.id) as Track, each);
          }
        }
      }
    }
  };

  /** Notes who refills their Magazine from one state to the next. */
  const noteRefills = (before: TacticalCombatState, after: TacticalCombatState): void => {
    after.combatants.forEach((is, place) => {
      const was = before.combatants[place] as TacticalCombatant;
      if (is.action?.kind === 'refill' || is.refilled !== was.refilled || is.magazine > was.magazine) {
        (tracks.get(is.id) as Track).busy = true;
      }
      if (is.magazine > was.magazine) {
        // Whoever leaned out goes back behind their cover to reload, and out again.
        anew(tracks.get(is.id) as Track, is);
      }
    });
  };

  /** Compares two states of one Combatant. */
  const follow = (before: TacticalCombatant, after: TacticalCombatant, now: TacticalCombatState): void => {
    const track = tracks.get(after.id) as Track;
    if (isAble(after) && isKnown(before) !== isKnown(after)) {
      track.knownSince = isKnown(after) ? now.time : Infinity;
    }
    if (isAble(before) && !isAble(after)) {
      if (!outs.has(after.id)) {
        outs.set(after.id, { round: roundOf(now), time: now.time, by: null });
      }
      const { by } = outs.get(after.id) as { by: string | null };
      const since = now.time - BEFORE_FALL * phaseTime;
      const shooter = now.combatants.find(({ id }) => id === by);
      // Whoever was under fire where they were and goes no nearer to the shooter does not walk into fire but out of it.
      const getsOut =
        track.setOut?.underFire === true &&
        shooter !== undefined &&
        far(after.tile, shooter.tile) >= far(track.setOut.tile, shooter.tile) - NO_NEARER;
      const walksIn = turnBased
        ? now.turn?.side === after.side &&
          track.steppedInPhase &&
          !track.shotInPhase &&
          by !== null &&
          knownBefore.has(by)
        : after.lastStep !== null &&
          now.time - after.lastStep.at <= 60 &&
          after.lastStep.at > 0 &&
          track.shotAt < since &&
          !getsOut &&
          by !== null &&
          (tracks.get(by) as Track).knownSince < since;
      if (walksIn) {
        note('walksIntoFire', after, `falls on ${tileText(after.tile)} to ${nameOf(by as string)}`);
      }
      return;
    }
    if (!isAble(after)) {
      return;
    }
    if (!isAble(before)) {
      // Whoever comes to finds themself in another body than before.
      anew(track, after);
      return;
    }
    if (before.tile.x !== after.tile.x || before.tile.y !== after.tile.y) {
      steps.push({
        round: roundOf(now),
        time: now.time,
        by: after.id,
        side: after.side,
        from: before.tile,
        to: after.tile,
      });
      track.steppedInPhase = true;
      if (now.time - track.steppedAt >= STANDS) {
        track.setOut = { tile: before.tile, underFire: now.time - track.underFireAt <= UNDER_FIRE };
      }
      track.steppedAt = now.time;
      track.busy = true;
      track.steps += 1;
      track.furthest = Math.max(track.furthest, far(after.tile, starts.get(after.id) as TilePosition));
      track.bodies = [bodyText(after)];
      track.facings = [after.facing];
      const tile = `${after.tile.x},${after.tile.y}`;
      if (track.tiles.at(-1) === tile) {
        // Something new happened in the very Tick in which they came there, so this is counted already.
        return;
      }
      const returns = track.tiles.filter((each) => each === tile).length;
      track.tiles.push(tile);
      if (returns >= 2 && !track.told) {
        track.told = true;
        note('toAndFro', after, `is on ${tileText(after.tile)} for the ${returns + 1}th time in a row`);
      }
      return;
    }
    if (after.lean === null || looksPast(after)) {
      track.looksPast = after.lean;
    }
    const body = bodyText(after);
    if (body !== track.bodies.at(-1) && (after.lean === null || after.lean !== track.looksPast)) {
      const again = track.bodies.filter((each) => each === body).length;
      track.bodies.push(body);
      if (again >= 2 && !track.told && after.unnerved === null) {
        track.told = true;
        note('fidget', after, `changes their body to and fro on ${tileText(after.tile)}`);
      }
    }
    if (after.facing !== track.facings.at(-1)) {
      const again = track.facings.filter((each) => each === after.facing).length;
      track.facings.push(after.facing);
      if (again >= 3 && !track.told && after.unnerved === null) {
        track.told = true;
        note('fidget', after, `turns to and fro on ${tileText(after.tile)}`);
      }
    }
  };

  /** What a side has left to fight with. */
  const strengthOf = (now: TacticalCombatState, side: Side): number =>
    now.combatants.reduce(
      (sum, each) => sum + (each.side === side && isAble(each) ? each.healthHundredths : 0),
      0,
    );
  /** Whether a side is the weaker one, which may well wait for the other. */
  const isWeaker = (now: TacticalCombatState, side: Side): boolean =>
    strengthOf(now, side) < strengthOf(now, side === 'agents' ? 'enemies' : 'agents');

  /**
   * Whether a Combatant did nothing in the Phase that ends, though nobody told them to wait and their side is not the
   * weaker one. Notes whoever has done nothing for long.
   */
  const idles = (
    now: TacticalCombatState,
    each: TacticalCombatant,
    waitsForOne: boolean,
    round: number,
  ): boolean => {
    const track = tracks.get(each.id) as Track;
    const does =
      track.busy ||
      waitsForOne ||
      isDucking(each) ||
      each.unnerved !== null ||
      each.stance === 'holdPosition' ||
      each.stance === 'fallBack' ||
      still.has(each.side) ||
      isWeaker(now, each.side);
    track.idles = does ? 0 : track.idles + 1;
    if (track.idles === IDLE_PHASES) {
      track.idles = 0;
      note('leftOut', each, `does nothing on ${tileText(each.tile)} for ${IDLE_PHASES} Combat rounds`, round);
    }
    return !does;
  };

  /** The opponents that a side knows of, where it takes them to be. */
  const watchersOf = (now: TacticalCombatState, side: Side) =>
    now.combatants
      .filter((each) => each.side !== side && isKnown(each))
      .map((foe) => {
        const tile = foe.spotted ? foe.tile : (foe.contact?.tile ?? foe.tile);
        const range = sightRangeOfLevel(rules, foe.attributes.perception);
        return { foe, tile, at: tile.y * width + tile.x, range };
      });

  /**
   * Those of them who could shoot at whoever stands in plain sight. In a Simultaneous fight one who keeps their head down
   * could not: whoever goes past them meanwhile, or stops on the way to shoot at them, does what they should.
   */
  const lookingOut = (watchers: ReturnType<typeof watchersOf>) =>
    turnBased ? watchers : watchers.filter(({ foe }) => !isDucking(foe));

  /** Writes down whom a known opponent has in sight. */
  const lookRound = (now: TacticalCombatState, ground: Ground): void => {
    seenBefore.clear();
    for (const side of ['agents', 'enemies'] as const) {
      const watchers = lookingOut(watchersOf(now, side));
      for (const { id, side: own, tile } of now.combatants) {
        const at = tile.y * width + tile.x;
        if (own === side && watchers.some((watcher) => hasSight(ground, watcher.at, at, watcher.range))) {
          seenBefore.add(id);
        }
      }
    }
  };

  /** Whether a Combatant is on their way in a Simultaneous fight, in which nothing ends for anybody. */
  const isOnTheWay = ({ lastStep }: TacticalCombatant, time: number): boolean =>
    !turnBased && lastStep !== null && lastStep.at > 0 && time - lastStep.at < STANDS;

  /** Begins the count of where a Combatant goes from where they are now. */
  const countAnew = (track: Track, { tile }: TacticalCombatant): void => {
    track.ends = [];
    track.from = tile;
  };

  /** Writes down where the Combatants of a side stop, by the state at the end of their Phase. */
  const stop = (now: TacticalCombatState, side: Side, ground: Ground, round = roundOf(now)): void => {
    const own = now.combatants.filter((each) => each.side === side && isAble(each));
    const taken = new Set(now.combatants.filter(isAble).map((each) => each.tile.y * width + each.tile.x));
    const watchers = watchersOf(now, side);
    const eyes = lookingOut(watchers);
    for (const each of own) {
      const track = tracks.get(each.id) as Track;
      const at = each.tile.y * width + each.tile.x;
      const seesIt = watchers
        .filter((watcher) => hasSight(ground, watcher.at, at, watcher.range))
        .sort((a, b) => far(a.tile, each.tile) - far(b.tile, each.tile));
      // Whoever has a known opponent in sight, or so near that they may come at any moment, does well to wait for them.
      const waitsForOne = watchers.some(
        (watcher) => seesIt.includes(watcher) || far(watcher.tile, each.tile) <= CLOSE,
      );
      const idle = idles(now, each, waitsForOne, round);
      if (each.unnerved === null) {
        track.ends.push({ tile: each.tile, shot: track.shotInPhase, steps: track.steps });
      } else {
        // Whoever has lost their nerve does not choose where to go, and comes back from there once they are calm again.
        countAnew(track, each);
      }
      track.steps = 0;
      if (isOnTheWay(each, now.time)) {
        continue;
      }
      const isNew = !turnBased && !seenBefore.has(each.id);
      const posture = postureIndex({ kneeling: each.kneeling, lean: each.lean, ducking: false, figure: 0 });
      const shown = eyes.length === 0 ? null : shownOn(ground, at, posture, eyes);
      let shelter: number | null = null;
      if (shown !== null) {
        shelter = shownOn(ground, at, KNEELING, eyes);
        const seen = new Set([at]);
        let edge = [at];
        for (let step = 0; step < NEAR_STEPS && shelter > SHELTERED; step += 1) {
          const next: number[] = [];
          for (const tile of edge) {
            for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
              const to = ground.stepTo[place] as number;
              if (to >= 0 && !seen.has(to) && !taken.has(to)) {
                seen.add(to);
                next.push(to);
                shelter = Math.min(shelter, shownOn(ground, to, KNEELING, eyes));
              }
            }
          }
          edge = next;
        }
      }
      const [nearest] = seesIt;
      track.covers ||=
        nearest !== undefined && (!turnBased || (each.timeLeft ?? 0) >= TIME_TO_SHOOT * phaseTime);
      const { x, y } = facingStep(each.facing);
      const seer = seesIt.find((watcher) => eyes.includes(watcher));
      const backTurned =
        seer !== undefined &&
        (seer.tile.x - each.tile.x) * x + (seer.tile.y - each.tile.y) * y < 0 &&
        shown !== null &&
        shown > SHELTERED;
      // Whoever attacks from close by, together with others or alone, need not think of cover first.
      const attacks =
        nearest !== undefined &&
        far(nearest.tile, each.tile) <= CLOSE &&
        shots.some((shot) => shot.side === side && shot.target === nearest.foe.id && shot.round >= round - 1);
      // Whoever goes past them does not stand beside them.
      const others = own
        .filter((other) => other !== each && !isOnTheWay(other, now.time))
        .map((other) => far(other.tile, each.tile));
      stops.push({
        round,
        time: now.time,
        by: each.id,
        side,
        tile: each.tile,
        kneeling: each.kneeling,
        lean: each.lean,
        facing: each.facing,
        ducking: turnBased ? track.duckedAtStart : isDucking(each),
        // One whom fire stopped on their way did not choose to stop there.
        shown:
          shown !== null && (attacks || isNew || (isDucking(each) && !track.duckedAtStart))
            ? Math.min(shown, PLAIN - 0.01)
            : shown,
        shelter,
        backTurned: backTurned && !attacks,
        nearest: others.length === 0 ? null : Math.min(...others),
        idle,
      });
      const [d, c, b, a] = track.ends.slice(-4).reverse();
      const from = a ?? { tile: track.from };
      if (
        b !== undefined &&
        c !== undefined &&
        d !== undefined &&
        [b, c, d].every((end) => !end.shot && end.steps > 0 && far(end.tile, from.tile) === 0)
      ) {
        note('toAndFro', each, `steps out of ${tileText(d.tile)} and back, Phase after Phase`, round);
        countAnew(track, each);
        continue;
      }
      if (
        b !== undefined &&
        c !== undefined &&
        d !== undefined &&
        // Whoever falls back goes back to where they came from: that is what they are told to do.
        each.stance !== 'fallBack' &&
        ![b, c, d].some((end) => end.shot) &&
        b.steps + c.steps + d.steps >= LONG_WAY &&
        far(from.tile, d.tile) <= BACK_AGAIN
      ) {
        note(
          'wanders',
          each,
          `goes from ${tileText(from.tile)} by ${tileText(b.tile)} and ${tileText(c.tile)} to ${tileText(d.tile)}`,
          round,
        );
        countAnew(track, each);
        continue;
      }
      if (
        a !== undefined &&
        b !== undefined &&
        c !== undefined &&
        d !== undefined &&
        ![a, b, c, d].some((end) => end.shot) &&
        far(a.tile, c.tile) <= 1.5 &&
        far(b.tile, d.tile) <= 1.5 &&
        far(a.tile, b.tile) >= 3 &&
        far(c.tile, d.tile) >= 3
      ) {
        note(
          'toAndFro',
          each,
          `goes between ${tileText(c.tile)} and ${tileText(d.tile)}, Phase after Phase`,
          round,
        );
        countAnew(track, each);
      }
    }
  };

  /** Starts a new count of what each Combatant of a side does. */
  const startPhase = (now: TacticalCombatState, side: Side): void => {
    for (const each of now.combatants) {
      if (each.side === side) {
        const track = tracks.get(each.id) as Track;
        track.shotInPhase = false;
        track.steppedInPhase = false;
        track.busy = false;
        track.duckedAtStart = isDucking(each);
        anew(track, each);
      }
    }
    knownBefore = new Set(now.combatants.filter(isKnown).map((each) => each.id));
  };

  /** At the end of a Combat round: whether a side has done nothing for long. */
  const endRound = (now: TacticalCombatState): void => {
    places.push(new Map(now.combatants.map((each) => [each.id, each.tile])));
    const round = places.length - 1;
    const before = places[round - IDLE_ROUNDS];
    if (before === undefined || round - lastShot < IDLE_ROUNDS || round - idleSince < IDLE_ROUNDS) {
      return;
    }
    for (const side of ['agents', 'enemies'] as const) {
      const own = now.combatants.filter((each) => each.side === side && isAble(each));
      const moved = own.some((each) => far(each.tile, before.get(each.id) as TilePosition) >= 3);
      if (!isWeaker(now, side) && !moved && !still.has(side)) {
        nonsense.push({
          kind: 'idle',
          round,
          time: now.time,
          by: null,
          who: null,
          side,
          what: `nobody of the ${side === 'agents' ? 'Agents’' : 'Enemies’'} side shoots or goes anywhere for ${IDLE_ROUNDS} Combat rounds`,
        });
        idleSince = round;
      }
    }
  };

  const groundOf = (now: TacticalCombatState): Ground => simOf(now, build).ground;
  let ground = groundOf(state);
  let opened = state.openDoors.length;
  startPhase(state, state.turn?.side ?? 'agents');
  if (!turnBased) {
    startPhase(state, 'enemies');
  }
  const until = options.until ?? Infinity;
  while (state.stage === 'fight' && roundOf(state) <= options.rounds && state.time < until) {
    const before = state;
    // In a Turn-based Tactical combat a Phase ends between two Ticks, and in the other nothing takes under 10 of them.
    state = advance(state, Math.min(turnBased ? 1 : 5, until - state.time));
    if (state.time === before.time) {
      // It stands still: a side that no Tactical AI plays waits for its Tactical orders.
      break;
    }
    noteRefills(before, state);
    if (state.openDoors.length !== opened) {
      opened = state.openDoors.length;
      ground = groundOf(state);
    }
    if (turnBased) {
      const was = before.turn;
      const is = state.turn;
      if (was !== null && is !== null && was.number !== is.number) {
        readLog(
          state.log.slice(before.log.length).filter((entry) => entry.kind !== 'phase'),
          before,
        );
        // The last that was done in the Phase is shown in the Tick in which the next Phase starts.
        stop(state, was.side, ground, Math.ceil(was.number / 2));
        if (is.number % 2 === 1) {
          endRound(state);
        }
        startPhase(state, is.side);
        continue;
      }
    }
    readLog(state.log.slice(before.log.length), state);
    state.combatants.forEach((after, place) => {
      const was = before.combatants[place] as TacticalCombatant;
      if (after !== was) {
        follow(was, after, state);
      }
    });
    if (
      !turnBased &&
      Math.floor((before.time + STANDS) / phaseTime) !== Math.floor((state.time + STANDS) / phaseTime)
    ) {
      lookRound(state, ground);
    }
    if (!turnBased && Math.floor(before.time / phaseTime) !== Math.floor(state.time / phaseTime)) {
      for (const side of ['agents', 'enemies'] as const) {
        stop(state, side, ground);
        startPhase(state, side);
      }
      endRound(state);
    }
  }
  if (turnBased && state.turn !== null && state.stage !== 'fight') {
    stop(state, state.turn.side, ground);
  }

  const rounds = Math.min(options.rounds, roundOf(state));
  for (const each of state.combatants) {
    const track = tracks.get(each.id) as Track;
    if (
      roundOf(state) > TAKES_PART_AFTER &&
      !still.has(each.side) &&
      track.shots === 0 &&
      !track.hit &&
      !track.covers &&
      track.furthest < 3 &&
      !outs.has(each.id)
    ) {
      note('bystander', each, `stays round ${tileText(each.tile)} and never shoots`, rounds);
    }
  }
  const ableOf = (side: Side): boolean => state.combatants.some((each) => each.side === side && isAble(each));
  const record: FightRecord = {
    mode,
    seed: state.seed,
    rounds,
    ended: state.stage === 'ended',
    outcome: state.outcome,
    won:
      ableOf('agents') && !ableOf('enemies')
        ? 'agents'
        : ableOf('enemies') && !ableOf('agents')
          ? 'enemies'
          : null,
    combatants: state.combatants.map((each) => ({
      id: each.id,
      side: each.side,
      name: each.name,
      start: starts.get(each.id) as TilePosition,
      out: outs.get(each.id) ?? null,
    })),
    shots,
    steps,
    stops,
    nonsense,
  };
  return { record, state };
}

/** Whether a stop is one in plain sight with cover near. */
export const isInTheOpen = ({ shown, shelter }: RecordedStop): boolean =>
  shown !== null && shelter !== null && shown >= PLAIN && shelter <= SHELTERED;

/** Whether a stop is one right beside another of the side. */
export const isBunched = ({ nearest }: RecordedStop): boolean => nearest !== null && nearest < 1.5;
