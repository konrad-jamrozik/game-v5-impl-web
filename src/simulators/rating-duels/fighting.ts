/**
 * CREVAL, Rules of every Rating duel: how one is fought: a Tactical combat of one against one on the ground of the Rating
 * duel, with the Tactical AI of both sides off, in which each of the two follows their Fixed behaviour. What is given to
 * them are Tactical orders like those of a Player, so the Tactical setup seed of a fight shows it again in the game. Nothing
 * here reads a browser.
 */
import {
  TIME_UNIT,
  encodeTacticalSetupSeed,
  isWaiting,
  tacticalSetupSeedOf,
  type Attributes,
  type CombatMap,
  type CombatMode,
  type Side,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalInput,
} from '../../engine/index.ts';
import {
  RECORDING_FORMAT,
  markOf,
  recordingAddress,
  recordingOf,
  type TacticalRecording,
} from '../recordings/recording.ts';
import { built, type Drill, type DrillCombatant } from '../tactics/drill-ground.ts';
import { drillMap, drillPlaceInputs, drillSetup } from '../tactics/drills.ts';
import { answered, type Arena } from '../tactics/test-fights.ts';
import { breaksOff, nextOrder, remembers, takeNote, type Remembered, type Situation } from './behaviours.ts';
import { duelText, ratingDuelOf, type DuelPart, type RatingDuel } from './grounds.ts';

/** CREVAL: one of the two, by all in which they may differ. */
export interface Fighter {
  /** Their level in each Attribute, in hundredths. */
  readonly attributes: Attributes;
  readonly weapon: string;
  readonly armor: string;
  /** How many of each Explosive they carry, by its identifier. */
  readonly explosives: Readonly<Record<string, number>>;
}

/** One fight of a Rating duel. */
export interface DuelFight {
  /** The `id` of the Rating duel. */
  readonly duel: string;
  readonly first: Fighter;
  readonly second: Fighter;
  /** Whether the second of the two is on the Agents' side, which also has the first Phase. */
  readonly sidesExchanged: boolean;
  /** Whether the second of the two has the first part of a Rating duel in which these differ. */
  readonly partsExchanged: boolean;
  readonly mode: CombatMode;
  readonly seed: string;
}

/** Something of each of the two: of the first, and of the second. */
export type Both<T = number> = readonly [first: T, second: T];

/** What came of it, with what helps to explain it. */
export interface DuelEnded {
  /** What the first of the two has of the win: 1, or 0 where the second won, or a half where nobody did. */
  readonly won: 0 | 0.5 | 1;
  /** When it ended, in Ticks. */
  readonly time: number;
  /** Who shot, struck, or threw first: 0 for the first of the two, and 1 for the second; null where nobody did. */
  readonly attacked: 0 | 1 | null;
  /** How many shots each of them made, and how many of these hit the other. */
  readonly shots: Both;
  readonly hits: Both;
  /** How much of all their Health each of them had left, in percent. */
  readonly health: Both;
}

/** CREVAL: after so many Combat rounds nobody has won. */
const DUEL_ROUNDS = 40;
/** More Tactical orders than this nobody can carry out in a Phase. */
const ORDERS_A_PHASE = 100;

type DuelArena = Pick<Arena, 'tools' | 'content' | 'pieces' | 'grounds'>;

/** Who is on a side, and with which part. */
interface Placed {
  readonly fighter: Fighter;
  readonly part: DuelPart;
}

function placedOn(fight: DuelFight, duel: RatingDuel): Readonly<Record<Side, Placed>> {
  const { first, second, sidesExchanged, partsExchanged } = fight;
  const [agents, enemies] = sidesExchanged ? [second, first] : [first, second];
  // On ground that is the same from both ends, the Agents' side always begins at the left.
  const isFirstPartWithAgents = duel.isUneven === true ? sidesExchanged === partsExchanged : true;
  const [left, right] = duel.parts;
  return {
    agents: { fighter: agents, part: isFirstPartWithAgents ? left : right },
    enemies: { fighter: enemies, part: isFirstPartWithAgents ? right : left },
  };
}

/** A Rating duel as a Drill, so that its ground and its setup are made as those of every other small fight. */
function drillOf(duel: RatingDuel, placed: Readonly<Record<Side, Placed>>): Drill {
  const one = ({ fighter, part }: Placed): readonly DrillCombatant[] => [
    {
      weapon: fighter.weapon,
      attributes: fighter.attributes,
      tile: part.tile,
      facing: part.facing,
      ...(part.kneeling === true ? { kneeling: true } : {}),
      own: {
        armor: fighter.armor,
        explosives: fighter.explosives,
        ...(duel.exhaustion === undefined ? {} : { exhaustion: duel.exhaustion }),
      },
    },
  ];
  const sides = { agents: one(placed.agents), enemies: one(placed.enemies) };
  const name = duel.name;
  return {
    id: duel.id,
    name,
    shows: name,
    map: built(`rating_${duel.id.replaceAll('-', '_')}`, name, duel.size, sides, duel.build),
    ...sides,
    byHand: ['agents', 'enemies'],
  };
}

/** The Combat map of a Rating duel, which is built once for all that are fought with the same parts on each side. */
function groundOf(arena: DuelArena, drill: Drill, placed: Readonly<Record<Side, Placed>>): CombatMap {
  const key = `${drill.id} ${placed.agents.part.tile.x}`;
  const map = arena.grounds.get(key) ?? drillMap(drill, arena.pieces, []);
  if (map === null) {
    throw new Error(`The Rating duel ${drill.id} has no Combat map.`);
  }
  arena.grounds.set(key, map);
  return map;
}

const apply = (arena: DuelArena, state: TacticalCombatState, input: TacticalInput): TacticalCombatState =>
  answered(arena.tools.applyTacticalInput(state, input));

/** What one of the two goes by in a state. */
function situationOf(
  arena: DuelArena,
  state: TacticalCombatState,
  side: Side,
  part: DuelPart,
  memory: Remembered,
): Situation | null {
  const me = state.combatants.find((each) => each.side === side);
  const other = state.combatants.find((each) => each.side !== side);
  return me === undefined || other === undefined || me.condition !== 'ableToFight'
    ? null
    : {
        state,
        me,
        other,
        part,
        memory,
        shots: () => answered(arena.tools.getTacticalShots(whoIsUp(state, me), me.id, me.tile)),
      };
}

/**
 * TCOMBAT, Phases: in a Turn-based Tactical combat whoever is Ducking comes up as soon as they shoot, so their shots are
 * those that they have once they are up.
 */
const whoIsUp = (state: TacticalCombatState, me: TacticalCombatant): TacticalCombatState =>
  state.mode === 'turnBased' && me.ducking
    ? {
        ...state,
        combatants: state.combatants.map((each) => (each.id === me.id ? { ...each, ducking: false } : each)),
      }
    : state;

/** Fights a Rating duel to its end, and gives the state in which it ended. */
export function foughtRatingDuel(arena: DuelArena, fight: DuelFight): TacticalCombatState {
  const duel = ratingDuelOf(fight.duel);
  const placed = placedOn(fight, duel);
  const drill = drillOf(duel, placed);
  const { tools, content } = arena;
  const map = groundOf(arena, drill, placed);
  const setup = {
    ...drillSetup(content, drill, map, {
      mode: fight.mode,
      seed: fight.seed,
      plainView: duel.canOverlook !== true,
    }),
    trace: false,
  };
  let state = answered(tools.startTacticalCombat(setup));
  for (const input of drillPlaceInputs(drill, state)) {
    state = apply(arena, state, input);
  }
  state = apply(arena, state, { kind: 'begin' });
  for (const side of ['agents', 'enemies'] as const) {
    state = apply(arena, state, { kind: 'setTacticalAi', side, on: false });
  }
  const memories = {
    agents: remembers(placed.agents.part, placed.enemies.part),
    enemies: remembers(placed.enemies.part, placed.agents.part),
  };
  const situationIn = (now: TacticalCombatState, side: Side): Situation | null =>
    situationOf(arena, now, side, placed[side].part, memories[side]);
  const end = DUEL_ROUNDS * state.rules.phaseTime * (fight.mode === 'turnBased' ? 2 : 1);
  return fight.mode === 'turnBased'
    ? foughtByTurns(arena, state, situationIn)
    : foughtAtOnce(arena, state, situationIn, end);
}

type SituationIn = (state: TacticalCombatState, side: Side) => Situation | null;

/** A Simultaneous one: whoever has nothing to do is given the next Tactical order in the same Tick. */
function foughtAtOnce(
  arena: DuelArena,
  begun: TacticalCombatState,
  situationIn: SituationIn,
  end: number,
): TacticalCombatState {
  let state = begun;
  /** Until when each of them waits before they look again what to do, so that a long wait takes little to work out. */
  const waits = { agents: 0, enemies: 0 };
  while (state.stage === 'fight' && state.time < end) {
    for (const side of ['agents', 'enemies'] as const) {
      if (state.time < waits[side]) {
        continue;
      }
      const situation = situationIn(state, side);
      if (situation === null) {
        continue;
      }
      takeNote(situation);
      const { me } = situation;
      // Whoever has lost their nerve does what that has them do.
      if (me.unnerved !== null || (me.order !== null && !breaksOff(situation))) {
        continue;
      }
      const order = nextOrder(situation);
      if (order === null) {
        waits[side] = state.time + TIME_UNIT;
        continue;
      }
      const given = arena.tools.applyTacticalInput(state, { kind: 'order', combatant: me.id, order });
      if (given.ok) {
        state = given.value;
      } else if (order.kind === 'bomb') {
        situation.memory.cannotSend.add(order.explosive);
      }
    }
    state = answered(arena.tools.advanceTacticalCombat(state, 1));
  }
  return state;
}

/** A Turn-based one: whoever has the Phase is given one Tactical order after another until they can do no more in it. */
function foughtByTurns(
  arena: DuelArena,
  begun: TacticalCombatState,
  situationIn: SituationIn,
): TacticalCombatState {
  let state = begun;
  /** Time goes on until a Phase waits for whoever plays its side. */
  const goOn = (): void => {
    while (state.stage === 'fight' && !isWaiting(state)) {
      state = answered(arena.tools.advanceTacticalCombat(state, state.rules.phaseTime));
    }
  };
  goOn();
  while (state.stage === 'fight' && state.turn !== null && state.turn.number <= 2 * DUEL_ROUNDS) {
    const { side } = state.turn;
    for (let orders = 0; orders < ORDERS_A_PHASE && state.stage === 'fight'; orders += 1) {
      const situation = situationIn(state, side);
      if (situation === null || situation.me.unnerved !== null) {
        break;
      }
      takeNote(situation);
      const { me, memory } = situation;
      const order = nextOrder(situation);
      const given =
        order === null
          ? null
          : arena.tools.applyTacticalInput(state, { kind: 'order', combatant: me.id, order });
      if (given === null || !given.ok) {
        // One Release is allowed in a Phase, so an Explosive that is refused after one is sent in the next.
        if (order?.kind === 'bomb' && me.released !== true) {
          memory.cannotSend.add(order.explosive);
          continue;
        }
        break;
      }
      state = given.value;
      goOn();
    }
    if (state.stage === 'fight') {
      state = apply(arena, state, { kind: 'endPhase' });
      goOn();
    }
  }
  return state;
}

/** Who made an attack that the Tactical log tells of; undefined for everything else in it. */
function attackerIn(entry: TacticalCombatState['log'][number]): string | undefined {
  switch (entry.kind) {
    case 'fire':
      return entry.shots.length === 0 ? undefined : entry.shooter;
    case 'blow':
      return entry.striker;
    case 'release':
      return entry.combatant;
    default:
      return undefined;
  }
}

/** What came of a Rating duel, by the state in which it ended. */
export function endedOf(
  { sidesExchanged }: Pick<DuelFight, 'sidesExchanged'>,
  { outcome, time, log, combatants }: TacticalCombatState,
): DuelEnded {
  const agents = outcome === 'Won' ? 1 : outcome === 'Wiped' ? 0 : 0.5;
  const sides: Both<Side> = sidesExchanged ? ['enemies', 'agents'] : ['agents', 'enemies'];
  const [first, second] = sides.map((side) => combatants.find((each) => each.side === side)) as [
    TacticalCombatant,
    TacticalCombatant,
  ];
  const attacker = log.map(attackerIn).find((each) => each !== undefined);
  const shotsOf = ({ id }: TacticalCombatant) =>
    log.flatMap((entry) => (entry.kind === 'fire' && entry.shooter === id ? entry.shots : []));
  const hitsOn = (shots: ReturnType<typeof shotsOf>, other: TacticalCombatant): number =>
    shots.filter(({ combatant }) => combatant === other.id).length;
  const shots = [shotsOf(first), shotsOf(second)] as const;
  const healthOf = ({ healthHundredths, mostHealthHundredths }: TacticalCombatant): number =>
    Math.round((100 * healthHundredths) / mostHealthHundredths);
  return {
    won: sidesExchanged ? ((1 - agents) as DuelEnded['won']) : agents,
    time,
    attacked: attacker === undefined ? null : attacker === first.id ? 0 : 1,
    shots: [shots[0].length, shots[1].length],
    hits: [hitsOn(shots[0], second), hitsOn(shots[1], first)],
    health: [healthOf(first), healthOf(second)],
  };
}

/** The Tactical recording with which the game shows a Rating duel again, as whoever fought it saw it. */
export function duelRecording(
  fight: DuelFight,
  state: TacticalCombatState,
  { id, begun }: Pick<TacticalRecording, 'id' | 'begun'>,
): TacticalRecording {
  const recording = recordingOf({
    format: RECORDING_FORMAT,
    id,
    begun,
    screen: 'combatSimulator',
    ground: `Rating duel: ${duelText(fight.duel)}`,
    setup: encodeTacticalSetupSeed(answered(tacticalSetupSeedOf(state))),
    time: state.time,
    mark: markOf(state),
    outcome: state.outcome,
    flags: [],
    findings: null,
    otherwise: null,
  });
  if (recording === null) {
    throw new Error('The game would not read its own recording of a Rating duel.');
  }
  return recording;
}

/** The end of the address at which the game shows it. */
export const duelAddress = (...of: Parameters<typeof duelRecording>): string =>
  recordingAddress(duelRecording(...of), 0);
