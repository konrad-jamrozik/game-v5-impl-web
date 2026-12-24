/**
 * TBENCH, Benchmark run: plays one fight of a Tactical AI benchmark, or of a Normal map, and writes down what whoever
 * judges a Tactical AI reads of it: who shot at whom, who went where, where each stopped and with what cover, and every
 * bit of nonsense. It looks at the fight from outside, through the Session API, so it judges any Tactical AI in either
 * Combat mode.
 */
import {
  MemoryStorage,
  createEngine,
  prepareTacticalCombats,
  type CombatMode,
  type Side,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalLogEntry,
  type TilePosition,
} from '../src/engine/index.ts';
import { COVER_DIRECTIONS, directionOf, shownShare } from '../src/engine/mechanics/combat-v2/estimate.ts';
import { facingStep } from '../src/engine/mechanics/combat-v2/geometry.ts';
import { POSTURES, hasSight, postureIndex, type Ground } from '../src/engine/mechanics/combat-v2/ground.ts';
import { tacticalContentOf } from '../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { simOf } from '../src/engine/mechanics/combat-v2/tactical-sim.ts';
import { isDucking } from '../src/engine/mechanics/combat-v2/tactical-state.ts';
import { RAW_GDR_FILES, buildGdrCatalog } from '../src/gdr/index.ts';
import { pieceCatalogOfTools } from '../src/web/combat-v2/map-model.ts';
import { rowsOfTeam, setupContentOf, tacticalSetupOf } from '../src/web/combat-v2/team-rows.ts';
import { drillBeginInputs, drillMap, drillPlaceInputs, drillSetup } from '../src/web/tactics/drills.ts';
import type { Drill } from '../src/web/tactics/drill-ground.ts';
import type {
  FightRecord,
  NonsenseKind,
  RecordedCombatant,
  RecordedNonsense,
  RecordedShot,
  RecordedStep,
  RecordedStop,
} from '../src/web/tactics/fight-record.ts';
import { value } from './tactical-benchmark.ts';

/** A fight on a CombatMap of the Game build between two of its TacticalCombatTeams. */
export interface MapFight {
  readonly map: string;
  readonly agents: string;
  readonly enemies: string;
}

/** What plays the fights: an engine with the Game build. */
export type Arena = Awaited<ReturnType<typeof openArena>>;

export async function openArena() {
  prepareTacticalCombats(Infinity);
  let id = 0;
  const engine = await createEngine({
    storage: new MemoryStorage(),
    newId: () => `id-${(id += 1)}`,
    randomNumbers: (n) => new Array<number>(n).fill(7),
  });
  const tools = engine.session.combatSimulator;
  const content = setupContentOf(tools);
  if (content === null) {
    throw new Error('An operation that the setup of a Tactical combat is filled from was rejected.');
  }
  return {
    tools,
    content,
    pieces: pieceCatalogOfTools(tools),
    maps: value(tools.getCombatMaps()),
    values: {
      ai: value(tools.getTacticalAiParameters()),
      detection: value(tools.getTacticalDetectionParameters()),
      strain: value(tools.getTacticalStrainParameters()),
    },
    build: tacticalContentOf(buildGdrCatalog(RAW_GDR_FILES)),
  };
}

/** A Tactical combat of a Drill, with Begin made. */
export function beginDrill(arena: Arena, drill: Drill, mode: CombatMode, seed: string): TacticalCombatState {
  const { tools, content, pieces, maps, values } = arena;
  const map = drillMap(drill, pieces, maps);
  if (map === null) {
    throw new Error(`The Drill ${drill.id} has no Combat map.`);
  }
  let state = value(
    tools.startTacticalCombat(
      drillSetup(content, drill, map, { mode, seed, plainView: drill.plainView === true, values }),
    ),
  );
  for (const input of drillPlaceInputs(drill, state)) {
    state = value(tools.applyTacticalInput(state, input));
  }
  state = value(tools.applyTacticalInput(state, { kind: 'begin' }));
  for (const input of drillBeginInputs(drill, state)) {
    state = value(tools.applyTacticalInput(state, input));
  }
  return state;
}

/** A Tactical combat on a CombatMap of the Game build, with Begin made. */
export function beginOnMap(
  arena: Arena,
  fight: MapFight,
  mode: CombatMode,
  seed: string,
): TacticalCombatState {
  const { tools, content, maps } = arena;
  const map = maps.find((item) => item.id === fight.map);
  if (map === undefined) {
    throw new Error(`The Game build has no CombatMap ${fight.map}.`);
  }
  const team = (id: string) => ({ team: id, rows: rowsOfTeam(content, id) });
  const setup = tacticalSetupOf(
    content,
    map,
    { agents: team(fight.agents), enemies: team(fight.enemies) },
    { mode, seed },
  );
  return value(tools.applyTacticalInput(value(tools.startTacticalCombat(setup)), { kind: 'begin' }));
}

const isAble = (combatant: TacticalCombatant): boolean =>
  combatant.condition !== 'dead' && combatant.condition !== 'incapacitated' && !combatant.unconscious;

const far = (a: TilePosition, b: TilePosition): number => Math.hypot(a.x - b.x, a.y - b.y);

/** From how much of its body a Combatant counts as standing in plain sight, and up to how much as sheltered. */
const PLAIN = 0.6;
const SHELTERED = 0.35;
/** How many Steps away cover counts as near. */
const NEAR_STEPS = 4;
/** An attack from this near, in Tiles, on somebody that is being shot at is worth standing in plain sight for. */
const CLOSE = 8;
const IDLE_ROUNDS = 5;
/** How many Steps in 3 Phases of its side are a long way, and how near where it was, in Tiles, a Combatant ends for nothing. */
const LONG_WAY = 24;
const BACK_AGAIN = 6;
/** How long after somebody fell a shot at it is still one of the same moment in a Simultaneous fight, in Ticks. */
const SAME_MOMENT = 50;
/** Nobody counts as a bystander in a fight that is over before it could do anything. */
const TAKES_PART_AFTER = 3;
/** What of a Phase a Combatant must have left to be able to shoot at whoever shows itself. */
const TIME_TO_SHOOT = 0.35;

/** What of its body a Combatant would show on a Tile to those that a side takes to stand on others. */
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
      // Whoever shoots stands anywhere on its Tile, so what little lies beside the line counts too.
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
  /** The bodies and Facings it has had since something last came of what it did, and the Tiles it has been on. */
  bodies: string[];
  facings: string[];
  tiles: string[];
  told: boolean;
  shotInPhase: boolean;
  steppedInPhase: boolean;
  duckedAtStart: boolean;
  shots: number;
  /** Whether it has been hit, or has covered where an opponent is: who draws or holds back fire takes part in the fight. */
  hit: boolean;
  covers: boolean;
  furthest: number;
  /** Where it stopped at the ends of its Phases, whether it had shot in them, and how many Steps it had made. */
  ends: { readonly tile: TilePosition; readonly shot: boolean; readonly steps: number }[];
  steps: number;
}

/**
 * Plays a fight from the state after Begin until it ends or `rounds` Combat rounds are over, and records it. `still`
 * names the sides that hold their Tiles, of which nobody expects that they take cover or go anywhere.
 */
export function recordFight(
  arena: Arena,
  begun: TacticalCombatState,
  options: { readonly seed: string; readonly rounds: number; readonly still?: readonly Side[] },
): FightRecord {
  const { tools } = arena;
  const started = performance.now();
  let state = begun;
  const { mode, rules } = state;
  const { phaseTime } = rules;
  const turnBased = mode === 'turnBased';
  const { width } = state.map;
  const still = new Set(options.still ?? []);
  const roundOf = (now: TacticalCombatState): number =>
    now.turn === null ? Math.floor(now.time / phaseTime) + 1 : Math.ceil(now.turn.number / 2);
  const names = new Map(state.combatants.map((each) => [each.id, each.name]));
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
        told: false,
        shotInPhase: false,
        steppedInPhase: false,
        duckedAtStart: false,
        shots: 0,
        hit: false,
        covers: false,
        furthest: 0,
        ends: [],
        steps: 0,
      },
    ]),
  );
  /** Whom each side knew of when the Phase started, or half a second ago. */
  let knownBefore = new Set<string>();
  /** Where everybody was at the end of each Combat round, and the last one in which somebody shot. */
  const places: Map<string, TilePosition>[] = [starts];
  let lastShot = 0;
  let idleSince = 0;

  const isKnown = (combatant: TacticalCombatant): boolean =>
    isAble(combatant) && (combatant.spotted || combatant.contact !== null);
  const note = (kind: NonsenseKind, who: TacticalCombatant, what: string): void => {
    nonsense.push({ kind, round: roundOf(state), who: names.get(who.id) ?? who.id, side: who.side, what });
  };
  const tileText = ({ x, y }: TilePosition): string => `(${x}, ${y})`;

  /** Something has come of what a Combatant did, or it knows more than before, so what it does next is new. */
  const anew = (track: Track, combatant: TacticalCombatant): void => {
    track.bodies = [`${combatant.kneeling} ${combatant.lean}`];
    track.facings = [combatant.facing];
    track.tiles = [`${combatant.tile.x},${combatant.tile.y}`];
    track.told = false;
  };
  for (const each of state.combatants) {
    anew(tracks.get(each.id) as Track, each);
  }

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
            note('atTheFallen', shooter, `shoots at ${names.get(entry.target)} on ${tileText(entry.to)}`);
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
            hits: [],
            fell: [],
          };
          shots.push(shot);
          lastShot = round;
          const track = tracks.get(entry.shooter) as Track;
          track.shotInPhase = true;
          track.shots += 1;
          for (const who of [entry.shooter, entry.target]) {
            const combatant = now.combatants.find((each) => each.id === who) as TacticalCombatant;
            anew(tracks.get(who) as Track, combatant);
          }
        }
        for (const one of entry.shots) {
          if (one.combatant === null) {
            continue;
          }
          shot.hits = [...shot.hits, one.combatant];
          const hit = tracks.get(one.combatant) as Track;
          hit.hit = true;
          if (hit.side === side) {
            const shooter = now.combatants.find((each) => each.id === entry.shooter) as TacticalCombatant;
            note('friendlyFire', shooter, `hits ${names.get(one.combatant)} from ${tileText(entry.from)}`);
          }
          if (one.fell) {
            shot.fell = [...shot.fell, one.combatant];
            outs.set(one.combatant, { round, time: entry.time, by: entry.shooter });
          }
        }
      } else if (entry.kind === 'blow') {
        const track = tracks.get(entry.striker) as Track;
        track.shotInPhase = true;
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
          track.shots += 1;
          anew(track, by);
        }
      } else if (entry.kind === 'cameTo') {
        // It was only Unconscious.
        outs.delete(entry.combatant);
      } else if (entry.kind === 'contact') {
        // Whoever knows of one more may have been looking for it.
        for (const each of now.combatants) {
          if (each.side === entry.side) {
            anew(tracks.get(each.id) as Track, each);
          }
        }
      }
    }
  };

  /** Compares two states of one Combatant. */
  const follow = (before: TacticalCombatant, after: TacticalCombatant, now: TacticalCombatState): void => {
    const track = tracks.get(after.id) as Track;
    if (isAble(before) && !isAble(after)) {
      if (!outs.has(after.id)) {
        outs.set(after.id, { round: roundOf(now), time: now.time, by: null });
      }
      const { by } = outs.get(after.id) as { by: string | null };
      const own = !turnBased || now.turn?.side === after.side;
      const moving = turnBased
        ? track.steppedInPhase
        : after.lastStep !== null && now.time - after.lastStep.at <= 60 && after.lastStep.at > 0;
      if (own && moving && !track.shotInPhase && by !== null && knownBefore.has(by)) {
        note('walksIntoFire', after, `falls on ${tileText(after.tile)} to ${names.get(by)}`);
      }
      return;
    }
    if (!isAble(after)) {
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
      track.steps += 1;
      track.furthest = Math.max(track.furthest, far(after.tile, starts.get(after.id) as TilePosition));
      track.bodies = [`${after.kneeling} ${after.lean}`];
      track.facings = [after.facing];
      const tile = `${after.tile.x},${after.tile.y}`;
      const returns = track.tiles.filter((each, at) => each === tile && at < track.tiles.length - 1).length;
      track.tiles.push(tile);
      if (returns >= 2 && !track.told) {
        track.told = true;
        note('toAndFro', after, `is on ${tileText(after.tile)} for the ${returns + 1}th time in a row`);
      }
      return;
    }
    const body = `${after.kneeling} ${after.lean}`;
    if (body !== track.bodies.at(-1)) {
      const again = track.bodies.filter((each) => each === body).length;
      track.bodies.push(body);
      if (again >= 2 && !track.told && after.unnerved === null) {
        track.told = true;
        note('fidget', after, `changes its body to and fro on ${tileText(after.tile)}`);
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

  /** Writes down where the Combatants of a side stop, by the state at the end of their Phase. */
  const stop = (now: TacticalCombatState, side: Side, ground: Ground, round = roundOf(now)): void => {
    const own = now.combatants.filter((each) => each.side === side && isAble(each));
    const known = now.combatants.filter((each) => each.side !== side && isKnown(each));
    const taken = new Set(now.combatants.filter(isAble).map((each) => each.tile.y * width + each.tile.x));
    for (const each of own) {
      const track = tracks.get(each.id) as Track;
      if (!turnBased && each.lastStep !== null && each.lastStep.at > 0 && now.time - each.lastStep.at < 100) {
        continue;
      }
      const at = each.tile.y * width + each.tile.x;
      const watchers = known.map((foe) => {
        const tile = foe.spotted ? foe.tile : (foe.contact?.tile ?? foe.tile);
        return { foe, tile, at: tile.y * width + tile.x, range: rules.sightRange };
      });
      const posture = postureIndex({ kneeling: each.kneeling, lean: each.lean, ducking: false, figure: 0 });
      const shown = watchers.length === 0 ? null : shownOn(ground, at, posture, watchers);
      let shelter: number | null = null;
      if (shown !== null) {
        shelter = shownOn(ground, at, KNEELING, watchers);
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
                shelter = Math.min(shelter, shownOn(ground, to, KNEELING, watchers));
              }
            }
          }
          edge = next;
        }
      }
      const seesIt = watchers
        .filter((watcher) => hasSight(ground, watcher.at, at, watcher.range))
        .sort((a, b) => far(a.tile, each.tile) - far(b.tile, each.tile));
      const [nearest] = seesIt;
      track.covers ||=
        nearest !== undefined && (!turnBased || (each.timeLeft ?? 0) >= TIME_TO_SHOOT * phaseTime);
      const { x, y } = facingStep(each.facing);
      const backTurned =
        nearest !== undefined &&
        (nearest.tile.x - each.tile.x) * x + (nearest.tile.y - each.tile.y) * y < 0 &&
        shown !== null &&
        shown > SHELTERED;
      // Whoever attacks from close by, together with others or alone, need not think of cover first.
      const attacks =
        nearest !== undefined &&
        far(nearest.tile, each.tile) <= CLOSE &&
        shots.some((shot) => shot.side === side && shot.target === nearest.foe.id && shot.round >= round - 1);
      const others = own.filter((other) => other !== each).map((other) => far(other.tile, each.tile));
      stops.push({
        round,
        by: each.id,
        side,
        tile: each.tile,
        kneeling: each.kneeling,
        lean: each.lean,
        facing: each.facing,
        ducking: turnBased ? track.duckedAtStart : isDucking(each),
        // One that fire stopped on its way did not choose to stop there.
        shown:
          shown !== null && (attacks || (isDucking(each) && !track.duckedAtStart))
            ? Math.min(shown, PLAIN - 0.01)
            : shown,
        shelter,
        backTurned: backTurned && !attacks,
        nearest: others.length === 0 ? null : Math.min(...others),
      });
      track.ends.push({ tile: each.tile, shot: track.shotInPhase, steps: track.steps });
      track.steps = 0;
      const [d, c, b, a] = track.ends.slice(-4).reverse();
      const from = a ?? { tile: starts.get(each.id) as TilePosition };
      if (
        b !== undefined &&
        c !== undefined &&
        d !== undefined &&
        [b, c, d].every((end) => !end.shot && end.steps > 0 && far(end.tile, from.tile) === 0)
      ) {
        note('toAndFro', each, `steps out of ${tileText(d.tile)} and back, Phase after Phase`);
        track.ends = [];
        continue;
      }
      if (
        b !== undefined &&
        c !== undefined &&
        d !== undefined &&
        // Whoever falls back goes back to where it came from: that is what it is told to do.
        each.stance !== 'fallBack' &&
        ![b, c, d].some((end) => end.shot) &&
        b.steps + c.steps + d.steps >= LONG_WAY &&
        far(from.tile, d.tile) <= BACK_AGAIN
      ) {
        note(
          'wanders',
          each,
          `goes from ${tileText(from.tile)} by ${tileText(b.tile)} and ${tileText(c.tile)} to ${tileText(d.tile)}`,
        );
        track.ends = [];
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
        note('toAndFro', each, `goes between ${tileText(c.tile)} and ${tileText(d.tile)}, Phase after Phase`);
        track.ends = [];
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
      // The weaker side may well wait for the other.
      const strengthOf = (of: Side): number =>
        now.combatants.reduce(
          (sum, each) => sum + (each.side === of && isAble(each) ? each.healthHundredths : 0),
          0,
        );
      if (
        strengthOf(side) >= strengthOf(side === 'agents' ? 'enemies' : 'agents') &&
        !moved &&
        !still.has(side)
      ) {
        nonsense.push({
          kind: 'idle',
          round,
          who: null,
          side,
          what: `nobody of the ${side === 'agents' ? 'Agents’' : 'Enemies’'} side shoots or goes anywhere for ${IDLE_ROUNDS} Combat rounds`,
        });
        idleSince = round;
      }
    }
  };

  const groundOf = (now: TacticalCombatState): Ground => simOf(now, arena.build).ground;
  let ground = groundOf(state);
  let opened = state.openDoors.length;
  startPhase(state, state.turn?.side ?? 'agents');
  if (!turnBased) {
    startPhase(state, 'enemies');
  }
  while (state.stage === 'fight' && roundOf(state) <= options.rounds) {
    const before = state;
    // In a Turn-based Tactical combat a Phase ends between two Ticks, and in the other nothing takes under 10 of them.
    state = value(tools.advanceTacticalCombat(state, turnBased ? 1 : 5));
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
      note('bystander', each, `stays round ${tileText(each.tile)} and never shoots`);
    }
  }
  const ableOf = (side: Side): boolean => state.combatants.some((each) => each.side === side && isAble(each));
  return {
    mode,
    seed: options.seed,
    rounds: Math.min(options.rounds, roundOf(state)),
    ended: state.stage === 'ended',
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
    took: performance.now() - started,
  };
}

/** Whether a stop is one in plain sight with cover near. */
export const isInTheOpen = ({ shown, shelter }: RecordedStop): boolean =>
  shown !== null && shelter !== null && shown >= PLAIN && shelter <= SHELTERED;

/** Whether a stop is one right beside another of the side. */
export const isBunched = ({ nearest }: RecordedStop): boolean => nearest !== null && nearest < 1.5;
