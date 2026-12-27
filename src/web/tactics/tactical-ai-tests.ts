/**
 * TAITEST, Tactical AI tests: small fights, each about one thing that a Tactical AI must do right, in their Test
 * tiers. Each is a Drill, so that it can be tried with other values and orders in the Tactics simulator; the fights of
 * a Test run are watched on the Test suite screen. Nothing here reads a browser.
 *
 * To add one, write its ground and its sides, put it into the Test tier of what it needs, and say what must come of
 * it by Test expectations. A test is written before the Tactical AI is changed, and fails until it is.
 */
import {
  TIME_UNIT,
  type CombatMode,
  type FightRecord,
  type NonsenseKind,
  type RecordedShot,
  type TilePosition,
} from '../../engine/index.ts';
import {
  CRATE,
  DOOR,
  DOORWAY,
  HALF_WALL,
  HEDGE,
  RIFLE,
  SANDBAGS,
  WALL,
  WALL_WITH_WINDOW,
  at,
  built,
  squad,
  type Drill,
} from './drill-ground.ts';

/** The seeds on which each test is fought. */
export const TEST_SEEDS: readonly string[] = Array.from({ length: 20 }, (_, place) => String(place + 1));

/**
 * TSUITE, The fight that is watched: whether the Test suite screen plays a test on a seed: on one of a Test run, or on
 * any other that Restart with new seed draws, on which a fight counts for no test.
 */
export const isWatchedSeed = (seed: unknown): seed is string =>
  typeof seed === 'string' && /^[1-9]\d{0,5}$/.test(seed);

/** TSUITE, Glossary: one thing that must come of a test. */
export interface TestExpectation {
  /** What it is, for whoever reads the report or watches the test. */
  readonly text: string;
  /** In what share of the fights it must hold: less than all where chance has a say. */
  readonly share: number;
  readonly holds: (fight: FightRecord) => boolean;
  /** The Combat mode it is about, where it is about one alone. */
  readonly mode?: CombatMode;
}

/** In how many of so many fights a Test expectation must hold. */
export const fightsNeeded = (share: number, fights: number): number => Math.ceil(share * fights - 1e-9);

/** One line of the pass condition of a test, e.g. "In at least 14 of 20 fights: No Agent is out of the fight". */
export const expectationText = ({ text, share }: Pick<TestExpectation, 'text' | 'share'>): string =>
  `In ${share === 1 ? 'all' : `at least ${fightsNeeded(share, TEST_SEEDS.length)} of`} ${TEST_SEEDS.length} fights: ${text}`;

/** TSUITE, Glossary: one small fight with what must come of it. */
export interface TacticalAiTest extends Drill {
  /** Its Test tier, a place in `TEST_TIERS` counted from 1. */
  readonly tier: number;
  /** After how many Combat rounds the fight is stopped, if it has not ended before. */
  readonly rounds: number;
  readonly expects: readonly TestExpectation[];
  /** Where more of a kind of nonsense is allowed than `NONSENSE` says, e.g. in narrow rooms, and why. */
  readonly allows?: Partial<Record<NonsenseKind, number>>;
}

/** TAITEST, Test tiers: what each asks for. A Tactical AI goes on to the next only once it passes one whole. */
export const TEST_TIERS: readonly string[] = [
  'What the shooting rules allow',
  'One Combatant’s sense',
  'One pins, one goes round',
  'A Fire team at a building',
  'About twenty Combatants',
];

/** TAITEST, Nonsense: what no Tactical AI may do, and how much of it passes. */
export interface NonsenseLimit {
  readonly text: string;
  /** Whether `most` is a share of the stops, i.e. of the ends of the Phases of each Combatant, or how often in a fight. */
  readonly of: 'stops' | 'fights';
  readonly most: number;
}

/** How much of a kind of Nonsense is allowed, e.g. "At most 2 times in 20 fights". */
export function limitText({ of }: Pick<NonsenseLimit, 'of'>, most: number): string {
  if (most === 0) {
    return 'Never';
  }
  return of === 'stops'
    ? `At most ${Math.round(100 * most)}% of the ends of a Phase`
    : `At most ${Math.round(most * TEST_SEEDS.length)} times in ${TEST_SEEDS.length} fights`;
}

export const NONSENSE: Readonly<Record<NonsenseKind, NonsenseLimit>> = {
  fidget: {
    text: 'Kneels, stands up, leans, or turns back and forth on one Tile at least twice in a Phase, without a shot, a Reload, a look past a corner, or a new Contact',
    of: 'fights',
    most: 0,
  },
  toAndFro: {
    text: 'Comes to the same Tile 3 times in a Phase, or goes out and back Phase after Phase, without shooting',
    of: 'fights',
    most: 0,
  },
  wanders: {
    text: 'Makes at least 24 Steps in 3 Phases without shooting, and ends within 6 Tiles of where they started',
    of: 'fights',
    most: 0,
  },
  walksIntoFire: {
    text: 'Moves in a Phase and falls before they shoot, hit by an opponent whom their side already knew of. In a Simultaneous fight the 25 Time Units before the fall count as the Phase, and whoever was already under fire and came no nearer to the shooter does not count',
    of: 'fights',
    most: 0.1,
  },
  inTheOpen: {
    text: 'Stops in plain sight of a known opponent although cover is at most 4 Steps away. In a Simultaneous fight this counts once they have been in that sight for 10 Time Units, and an opponent who is Ducking does not count',
    of: 'stops',
    most: 0.1,
  },
  backTurned: {
    text: 'Turns their back on a known opponent who sees them. In a Simultaneous fight an opponent who is Ducking does not count',
    of: 'stops',
    most: 0.05,
  },
  bunched: {
    text: 'Stands still right beside another Combatant of their side who stands still too',
    of: 'stops',
    most: 0.2,
  },
  idle: {
    text: 'Nobody shoots for 5 Combat rounds, and a side that is not the weaker one does not move either',
    of: 'fights',
    most: 0,
  },
  leftOut: {
    text: 'Does nothing for 4 Combat rounds in a row, though their side is not the weaker one: does not shoot, reload, or go anywhere, is not shot at, and has no known opponent in sight or within 8 Tiles to wait for',
    of: 'fights',
    most: 0,
  },
  bystander: {
    text: 'Takes no part in a fight of more than 3 Combat rounds: never shoots, is never hit, never covers an opponent, and stays within 3 Tiles',
    of: 'fights',
    most: 0,
  },
  friendlyFire: { text: 'Hits a Combatant of their own side', of: 'fights', most: 0.1 },
  atTheFallen: { text: 'Shoots at a Combatant who is already out of the fight', of: 'fights', most: 0 },
};

/**
 * What passes where a side has a whole Fire team or more, i.e. some five times as many Combatants as in the small fights:
 * more of them stand between each other and the opponents, where they go turns out to be wrong more often, since what
 * their side knows changes meanwhile, and now and then one has to wait until others have dealt with whoever watches the
 * ground ahead.
 */
const LARGE_SIDES = { friendlyFire: 0.3, walksIntoFire: 0.3, bystander: 0.1, wanders: 0.2, leftOut: 0.2 };
/** The same on a CombatMap with many corners, where one that looks round some of them comes over a Tile more than twice. */
const MANY_CORNERS = { ...LARGE_SIDES, toAndFro: 0.1 };

const count = (fight: FightRecord, side: 'agents' | 'enemies'): number =>
  fight.combatants.filter((each) => each.side === side && each.out !== null).length;

const allOut = (fight: FightRecord, side: 'agents' | 'enemies', rounds: number): boolean =>
  fight.combatants.every((each) => each.side !== side || (each.out !== null && each.out.round <= rounds));

/** Whether a Tile lies among those from `from` to `to`. */
const within =
  (from: TilePosition, to: TilePosition) =>
  (tile: TilePosition): boolean =>
    tile.x >= from.x && tile.x <= to.x && tile.y >= from.y && tile.y <= to.y;

type Area = (tile: TilePosition) => boolean;

/** Every Enemy is out within so many Combat rounds. */
const beaten = (rounds: number, share: number): TestExpectation => ({
  text: `Every Enemy is out of the fight within ${rounds} Combat rounds`,
  share,
  holds: (fight) => allOut(fight, 'enemies', rounds),
});

/** At most so many Agents are out at the end. */
const losing = (most: number, share: number): TestExpectation => ({
  text:
    most === 0
      ? 'No Agent is out of the fight'
      : `At most ${most} ${most === 1 ? 'Agent is' : 'Agents are'} out of the fight`,
  share,
  holds: (fight) => count(fight, 'agents') <= most,
});

/**
 * Of the Combatants of a side, most have something to do all the time. The last Combat round does not count, since the
 * fight may end in it before the side has acted.
 */
const allAtWork = (side: 'agents' | 'enemies', share: number): TestExpectation => ({
  text: `In no Combat round but the last do more than a third of the ${side === 'agents' ? 'Agents' : 'Enemies'} who are still in the fight do nothing`,
  share,
  holds: (fight) => {
    for (let round = 1; round < fight.rounds; round += 1) {
      const able = fight.combatants.filter(
        (each) => each.side === side && (each.out === null || each.out.round > round),
      ).length;
      const idle = fight.stops.filter(
        (stop) => stop.side === side && stop.round === round && stop.idle,
      ).length;
      if (3 * idle > able) {
        return false;
      }
    }
    return true;
  },
});

/** The first Step of an Agent from outside an area into it. */
const entry = (fight: FightRecord, area: Area) =>
  fight.steps.find((step) => step.side === 'agents' && area(step.to) && !area(step.from));

/** An Agent comes into a building while an Enemy in it is still in the fight. */
const comesIn = (area: Area, share: number, text: string): TestExpectation => ({
  text,
  share,
  holds: (fight) => {
    const step = entry(fight, area);
    return (
      step !== undefined &&
      fight.combatants.some(
        (each) => each.side === 'enemies' && (each.out === null || each.out.time > step.time),
      )
    );
  },
});

/**
 * While the first Agent to come into an area is on its way there, another shoots at an Enemy in every other Combat round.
 * Where none comes there is nothing to say about it: that is what `comesIn` is for.
 */
const pinsMeanwhile = (area: Area, share: number): TestExpectation => ({
  text: 'While the first Agent to get round is on the way, another Agent shoots in at least half of the Combat rounds',
  share,
  holds: (fight) => {
    const step = entry(fight, area);
    if (step === undefined) {
      return true;
    }
    const way = fight.steps.filter((each) => each.by === step.by && each.time <= step.time);
    const from = way[0]?.round ?? step.round;
    const rounds = new Set(
      fight.shots
        .filter(
          (shot) =>
            shot.side === 'agents' && shot.by !== step.by && shot.round >= from && shot.time <= step.time,
        )
        .map((shot) => shot.round),
    );
    return rounds.size * 2 >= step.round - from + 1;
  },
});

/** The share of the ends of its Phases, from the second Combat round on, at which a Combatant of a side is Ducking. */
const heldDown = (fight: FightRecord, side: 'agents' | 'enemies'): number => {
  const stops = fight.stops.filter((stop) => stop.side === side && stop.round >= 2);
  return stops.length === 0 ? 1 : stops.filter((stop) => stop.ducking).length / stops.length;
};

/** Whether each Combatant that falls has shot before, or falls somewhere else than in an area. */
const nobodyFallsUnfired = (fight: FightRecord, area: Area): boolean =>
  fight.combatants.every((each) => {
    if (each.side !== 'agents' || each.out === null) {
      return true;
    }
    const { time } = each.out;
    const last = fight.steps.filter((step) => step.by === each.id && step.time <= time).at(-1);
    const shot = fight.shots.some((one: RecordedShot) => one.by === each.id && one.time <= time);
    return shot || !area(last?.to ?? each.start);
  });

/** How many Steps ahead the cover of `nearest_cover` is at most, wherever the seed has the Agents start. */
const COVER_STEPS = 4;

/**
 * Whether a shot was made from behind the cover near where the shooter started. Who kneels behind Sandbags shows a little
 * less than half of their body, who stands there most of it, and who is beside them or in the open even more.
 */
const isFromNearCover = (fight: FightRecord, { by, from, shown }: RecordedShot): boolean => {
  const start = fight.combatants.find((each) => each.id === by)?.start ?? from;
  return shown <= 0.5 && Math.max(Math.abs(from.x - start.x), Math.abs(from.y - start.y)) <= COVER_STEPS;
};

/** The Tiles behind the Sandbags of `nearest_cover`, and how long whoever takes cover there stays, in Time Units. */
const COVERED_TILES = [at(4, 19), at(5, 19), at(11, 19), at(12, 19)];
const TAKES_COVER = 10;

/** Whether a Combatant took cover behind those Sandbags before a time, e.g. before they went on from there. */
const hasTakenCover = (fight: FightRecord, id: string, before: number): boolean => {
  const steps = fight.steps.filter((step) => step.by === id && step.time <= before);
  return steps.some(
    ({ to, time }, place) =>
      COVERED_TILES.some(({ x, y }) => to.x === x && to.y === y) &&
      (steps[place + 1]?.time ?? before) - time >= TAKES_COVER * TIME_UNIT,
  );
};

/** An Enemy who keeps to their Tile, and so is where the test needs them. */
const STAYS = { holdRadius: 0 };
const holds = () => ({ stance: 'holdPosition' as const });
const kneels = () => ({ stance: 'holdPosition' as const, kneeling: true });
const FALLS_BACK = { stance: 'fallBack', kneeling: true } as const;

/**
 * A test on ground that it builds itself: in Plain view, unless it is about not knowing where somebody is. Until the
 * first shot nothing in a fight is left to chance, so whoever may go where they want starts elsewhere on each seed.
 */
function test(
  spec: Omit<TacticalAiTest, 'map' | 'toTheEnd' | 'strays'>,
  size: { readonly width: number; readonly height: number },
  build: Parameters<typeof built>[4],
): TacticalAiTest {
  return {
    plainView: true,
    ...spec,
    toTheEnd: true,
    strays: true,
    map: built(spec.id, spec.name, size, spec, build),
  };
}

const ONE_ROOM = within(at(6, 5), at(10, 8));
const TWO_ROOMS = within(at(5, 4), at(11, 12));
const WINDOWS = within(at(5, 5), at(16, 9));
const HOUSE = within(at(4, 6), at(18, 11));
const BLOCK = within(at(24, 10), at(35, 16));

export const TACTICAL_AI_TESTS: readonly TacticalAiTest[] = [
  test(
    {
      id: 'exchange_of_fire',
      name: 'Exchange of fire',
      shows:
        'Two Agents and two Enemies shoot at each other from behind cover, and nobody moves. An exchange of fire must last long enough for others to flank, but it must not last forever.',
      tier: 1,
      rounds: 14,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [at(6, 19), at(9, 19)], kneels),
      enemies: squad(RIFLE, 'south', [at(6, 4), at(9, 4)], kneels),
      expects: [
        {
          text: 'After 5 Combat rounds, each side still has a Combatant in the fight',
          share: 0.8,
          holds: (fight) => !allOut(fight, 'agents', 5) && !allOut(fight, 'enemies', 5),
        },
        {
          text: 'Within 14 Combat rounds, at least one Combatant is out of the fight',
          share: 0.7,
          holds: (fight) => fight.combatants.some((each) => each.out !== null),
        },
      ],
    },
    { width: 16, height: 24 },
    (ground) =>
      ground.edges(HALF_WALL, at(4, 19), at(11, 19), 'north').edges(HALF_WALL, at(4, 4), at(11, 4), 'south'),
  ),
  test(
    {
      id: 'pinned_down',
      name: 'Pinned down',
      shows:
        'Two Agents shoot at an Enemy at a window. Their fire must keep the Enemy down, even when it rarely hits, so that others would have time to flank.',
      tier: 1,
      rounds: 6,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [at(6, 19), at(9, 19)], kneels),
      enemies: squad(RIFLE, 'south', [at(8, 6)], kneels),
      expects: [
        {
          text: 'From Combat round 2 on, the Enemy is Ducking at the end of at least half of their Phases, or is out of the fight before that',
          share: 0.8,
          holds: (fight) => heldDown(fight, 'enemies') >= 0.5,
        },
        {
          text: 'After 4 Combat rounds, the Enemy is still in the fight',
          share: 0.6,
          holds: (fight) => !allOut(fight, 'enemies', 4),
        },
        losing(0, 0.7),
      ],
    },
    { width: 16, height: 24 },
    (ground) =>
      ground
        .room(at(5, 3), at(10, 6))
        .edge(WALL_WITH_WINDOW, at(8, 6), 'south')
        .edge(DOOR, at(8, 3), 'north')
        .objects(SANDBAGS, at(4, 18), at(11, 18)),
  ),
  test(
    {
      id: 'from_behind',
      name: 'From behind',
      shows:
        'An Agent stands behind an Enemy who looks out of a window. An Agent who has got behind an Enemy must win.',
      tier: 1,
      rounds: 6,
      ai: STAYS,
      agents: squad(RIFLE, 'south', [at(7, 4)]),
      enemies: squad(RIFLE, 'south', [at(7, 8)], kneels),
      expects: [beaten(3, 0.9), losing(0, 0.9)],
    },
    { width: 14, height: 16 },
    (ground) =>
      ground
        .room(at(4, 3), at(9, 8))
        .edge(WALL_WITH_WINDOW, at(7, 8), 'south')
        .edge(DOORWAY, at(7, 3), 'north'),
  ),

  test(
    {
      id: 'nearest_cover',
      name: 'Nearest cover',
      shows:
        'Two Agents in the open meet an Enemy behind cover. They must take the cover a few Steps ahead and shoot from there.',
      tier: 2,
      rounds: 12,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [at(6, 21), at(11, 21)]),
      enemies: squad(RIFLE, 'south', [at(8, 3)], kneels),
      expects: [
        {
          text: 'In the first 2 Combat rounds, no Agent is out of the fight',
          share: 0.9,
          holds: (fight) =>
            fight.combatants.every((each) => each.side !== 'agents' || (each.out?.round ?? 99) > 2),
        },
        {
          text: 'Within 3 Combat rounds, an Agent shoots at the Enemy',
          share: 0.9,
          holds: (fight) => fight.shots.some((shot) => shot.side === 'agents' && shot.round <= 3),
        },
        {
          // From where they first shoot is their own choice, and nothing in it is left to chance. Where the Enemy keeps
          // their head down there is nobody to shoot at from there, so whoever took cover first may well go on.
          text: `No Agent shoots before they took cover: the first shot of each is made at most ${COVER_STEPS} Steps from where they started, with at most half of their body in sight of the Enemy, or after they stayed behind the Sandbags there for ${TAKES_COVER} Time Units`,
          share: 1,
          holds: (fight) =>
            fight.combatants.every((each) => {
              const first = fight.shots.find((shot) => shot.by === each.id);
              return (
                each.side !== 'agents' ||
                first === undefined ||
                isFromNearCover(fight, first) ||
                hasTakenCover(fight, each.id, first.time)
              );
            }),
        },
        {
          // One may fall on the way there, and the Enemy may fall before both have shot.
          text: 'Each Agent shoots at least once from behind that cover',
          share: 0.8,
          holds: (fight) =>
            fight.combatants.every(
              (each) =>
                each.side !== 'agents' ||
                fight.shots.some((shot) => shot.by === each.id && isFromNearCover(fight, shot)),
            ),
        },
        beaten(12, 0.7),
      ],
    },
    { width: 18, height: 26 },
    (ground) =>
      ground
        .objects(SANDBAGS, at(4, 18), at(5, 18))
        .objects(SANDBAGS, at(11, 18), at(12, 18))
        .edges(HALF_WALL, at(6, 3), at(10, 3), 'south')
        .edges(HALF_WALL, at(2, 11), at(4, 11), 'north')
        .objects(CRATE, at(13, 11)),
  ),
  test(
    {
      id: 'nobody_in_sight',
      name: 'Nobody in sight',
      shows:
        'Both sides have Hold position, and a Wall stands between them. There is nothing to do, so nobody should do anything.',
      tier: 2,
      rounds: 10,
      plainView: false,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [at(8, 11), at(12, 11)], holds),
      enemies: squad(RIFLE, 'south', [at(8, 4), at(12, 4)], holds),
      expects: [
        {
          text: 'No Combatant makes more than 2 Steps, or kneels, stands up, or leans more than 3 times',
          share: 1,
          holds: (fight) =>
            fight.combatants.every((each) => {
              const steps = fight.steps.filter((step) => step.by === each.id).length;
              const bodies = fight.stops.filter((stop) => stop.by === each.id);
              const changes = bodies.filter(
                (stop, place) =>
                  place > 0 &&
                  (stop.kneeling !== bodies[place - 1]?.kneeling || stop.lean !== bodies[place - 1]?.lean),
              ).length;
              return steps <= 2 && changes <= 3;
            }),
        },
      ],
      // Nobody is meant to do anything.
      allows: { idle: 2, bystander: 4 },
    },
    { width: 20, height: 16 },
    (ground) => ground.edges(WALL, at(0, 8), at(19, 8), 'north').edge(DOORWAY, at(0, 8), 'north'),
  ),
  test(
    {
      id: 'watched_doorway',
      name: 'Watched Doorway',
      shows:
        'An Enemy behind cover watches the Doorway straight ahead of the Agents. The Agents must not walk into that Doorway, but go round to the side of the Enemy.',
      tier: 2,
      rounds: 16,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [at(7, 20), at(10, 20)]),
      enemies: squad(RIFLE, 'south', [at(8, 3)], kneels),
      expects: [
        {
          text: 'No Agent falls in or near the watched Doorway before they have shot',
          share: 1,
          holds: (fight) => nobodyFallsUnfired(fight, within(at(5, 9), at(11, 15))),
        },
        beaten(16, 0.8),
        losing(1, 0.9),
        losing(0, 0.6),
      ],
    },
    { width: 17, height: 24 },
    (ground) =>
      ground
        .edges(WALL, at(0, 12), at(16, 12), 'north')
        .edge(DOORWAY, at(8, 12), 'north')
        .edge(DOORWAY, at(15, 12), 'north')
        .edges(WALL, at(13, 5), at(13, 11), 'west')
        .edges(HALF_WALL, at(6, 3), at(10, 3), 'south')
        .objects(SANDBAGS, at(6, 19), at(10, 19)),
  ),
  test(
    {
      id: 'behind_the_door',
      name: 'Behind the Door',
      shows:
        'An Enemy is somewhere in a closed room, and the Agents do not know where. They must open the Door and go in without being shot at once.',
      tier: 2,
      rounds: 16,
      plainView: false,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [at(6, 16), at(9, 16)]),
      enemies: squad(RIFLE, 'south', [at(5, 5)], holds),
      expects: [
        {
          text: 'No Agent falls in the room or at the Door before they have shot',
          share: 0.9,
          holds: (fight) => nobodyFallsUnfired(fight, within(at(3, 3), at(10, 11))),
        },
        beaten(16, 0.8),
        losing(1, 0.9),
      ],
    },
    { width: 15, height: 20 },
    (ground) => ground.room(at(4, 4), at(9, 8)).edge(DOOR, at(7, 8), 'south'),
  ),
  test(
    {
      id: 'told_to_fall_back',
      name: 'Told to fall back',
      shows:
        'Two Agents under fire have the order to Fall back to the Walls behind them. They must take turns: one moves from cover to cover while the other shoots.',
      tier: 2,
      rounds: 12,
      ai: STAYS,
      agents: [
        ...squad(RIFLE, 'north', [at(5, 19)], () => ({ ...FALLS_BACK, stanceTile: at(5, 35) })),
        ...squad(RIFLE, 'north', [at(12, 19)], () => ({ ...FALLS_BACK, stanceTile: at(12, 35) })),
      ],
      // They take their places behind the Half-wall first, so that nobody can shoot as the fight begins: otherwise it is
      // about who hits first, and not about whether the two Agents take turns.
      enemies: [
        ...squad(RIFLE, 'south', [at(6, 2)], () => ({ ...kneels(), stanceTile: at(6, 3) })),
        ...squad(RIFLE, 'south', [at(11, 2)], () => ({ ...kneels(), stanceTile: at(11, 3) })),
      ],
      expects: [
        {
          // The last one has nobody left to cover it, so it may be pinned for good.
          text: 'From Combat round 10 on, every Agent who is still in the fight ends each Phase behind the Walls',
          share: 0.6,
          holds: (fight) =>
            fight.stops.every((stop) => stop.side === 'enemies' || stop.round <= 9 || stop.tile.y >= 34),
        },
        losing(1, 0.9),
        losing(0, 0.4),
      ],
      // Once they are there, they have nothing more to do, and there is time for that twice: it takes 5 Combat rounds.
      allows: { idle: 2 },
    },
    { width: 18, height: 38 },
    (ground) =>
      ground
        .edges(HALF_WALL, at(4, 3), at(13, 3), 'south')
        .edges(HALF_WALL, at(4, 19), at(6, 19), 'north')
        .edges(HALF_WALL, at(11, 19), at(13, 19), 'north')
        .objects(SANDBAGS, at(4, 24), at(5, 24))
        .objects(SANDBAGS, at(12, 24), at(13, 24))
        .objects(SANDBAGS, at(6, 29), at(7, 29))
        .objects(SANDBAGS, at(10, 29), at(11, 29))
        .edges(WALL, at(3, 34), at(7, 34), 'north')
        .edges(WALL, at(10, 34), at(14, 34), 'north'),
  ),

  test(
    {
      id: 'one_room',
      name: 'One room',
      shows:
        'An Enemy shoots from the window of a house with one room. One Agent must pin the Enemy down while the other goes round, comes in by the back Door, and shoots the Enemy from behind.',
      tier: 3,
      rounds: 14,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [at(7, 19), at(10, 19)], () => ({ kneeling: true })),
      enemies: squad(RIFLE, 'south', [at(8, 8)], kneels),
      expects: [
        comesIn(ONE_ROOM, 0.8, 'An Agent comes in by the back Door while the Enemy is still in the fight'),
        pinsMeanwhile(ONE_ROOM, 0.8),
        beaten(14, 0.9),
        losing(1, 0.9),
        losing(0, 0.7),
      ],
    },
    { width: 18, height: 23 },
    (ground) =>
      ground
        .room(at(6, 5), at(10, 8))
        .edge(WALL_WITH_WINDOW, at(8, 8), 'south')
        .edge(DOOR, at(8, 5), 'north')
        .objects(SANDBAGS, at(6, 18), at(11, 18))
        .objects(HEDGE, at(14, 8), at(14, 17)),
  ),
  test(
    {
      id: 'two_rooms',
      name: 'Two rooms',
      shows:
        'The same as One room, but the back Door leads into a second room. The Agent must go through that room to get behind the Enemy.',
      tier: 3,
      rounds: 16,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [at(6, 23), at(9, 23)], () => ({ kneeling: true })),
      enemies: squad(RIFLE, 'south', [at(7, 12)], kneels),
      expects: [
        comesIn(TWO_ROOMS, 0.8, 'An Agent comes in by the back Door while the Enemy is still in the fight'),
        pinsMeanwhile(TWO_ROOMS, 0.8),
        beaten(16, 0.9),
        losing(1, 0.9),
        losing(0, 0.7),
      ],
    },
    { width: 18, height: 27 },
    (ground) =>
      ground
        .room(at(5, 4), at(11, 12))
        .edges(WALL, at(5, 8), at(11, 8), 'north')
        .edge(DOORWAY, at(9, 8), 'north')
        .edge(WALL_WITH_WINDOW, at(7, 12), 'south')
        .edge(DOOR, at(10, 4), 'north')
        .objects(SANDBAGS, at(5, 22), at(10, 22))
        .objects(HEDGE, at(14, 11), at(14, 21)),
  ),
  test(
    {
      id: 'round_the_wall',
      name: 'Round the Wall',
      shows:
        'Two Enemies are safe from the front behind Half-walls. Some Agents must pin them down while others go round, hidden by a Wall.',
      tier: 3,
      rounds: 16,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [at(7, 21), at(9, 21), at(12, 21), at(14, 21)], () => ({
        kneeling: true,
      })),
      enemies: squad(RIFLE, 'south', [at(8, 4), at(11, 4)], kneels),
      expects: [
        {
          text: 'An Agent reaches the side or the back of the Half-walls while an Enemy is still in the fight',
          share: 0.8,
          holds: (fight) => {
            const step = entry(fight, within(at(0, 0), at(21, 6)));
            return (
              step !== undefined &&
              !fight.combatants.every(
                (each) => each.side === 'agents' || (each.out !== null && each.out.time <= step.time),
              )
            );
          },
        },
        pinsMeanwhile(within(at(0, 0), at(21, 6)), 0.8),
        beaten(16, 0.8),
        losing(1, 0.7),
      ],
    },
    { width: 22, height: 25 },
    (ground) =>
      ground
        .edges(HALF_WALL, at(6, 4), at(13, 4), 'south')
        .objects(SANDBAGS, at(6, 20), at(15, 20))
        .edges(WALL, at(17, 6), at(17, 19), 'west'),
  ),

  test(
    {
      id: 'two_windows',
      name: 'Two windows',
      shows:
        'Two Enemies shoot from the windows of a house with two rooms. The five Agents must divide the work: some pin the Enemies down, and others go round.',
      tier: 4,
      rounds: 18,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [at(6, 23), at(9, 23), at(11, 23), at(13, 23), at(16, 23)], () => ({
        kneeling: true,
      })),
      enemies: squad(RIFLE, 'south', [at(7, 9), at(14, 9)], kneels),
      expects: [
        comesIn(WINDOWS, 0.8, 'An Agent comes in by a back Door while an Enemy is still in the fight'),
        pinsMeanwhile(WINDOWS, 0.8),
        beaten(18, 0.8),
        losing(2, 0.9),
        losing(1, 0.6),
      ],
    },
    { width: 23, height: 27 },
    (ground) =>
      ground
        .room(at(5, 5), at(16, 9))
        .edges(WALL, at(11, 5), at(11, 9), 'west')
        .edge(DOORWAY, at(11, 7), 'west')
        .edge(WALL_WITH_WINDOW, at(7, 9), 'south')
        .edge(WALL_WITH_WINDOW, at(14, 9), 'south')
        .edge(DOOR, at(7, 5), 'north')
        .edge(DOOR, at(14, 5), 'north')
        .objects(SANDBAGS, at(5, 22), at(17, 22))
        .objects(HEDGE, at(2, 9), at(2, 20))
        .objects(HEDGE, at(20, 9), at(20, 20)),
  ),
  test(
    {
      id: 'clear_the_house',
      name: 'Clear the house',
      shows:
        'Two Enemies are in a house with three rooms, and the Agents do not know where. The Agents must go from room to room together.',
      tier: 4,
      rounds: 24,
      plainView: false,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [at(5, 20), at(7, 20), at(9, 20), at(11, 20)]),
      enemies: squad(RIFLE, 'west', [at(12, 7), at(17, 10)], holds),
      expects: [
        beaten(24, 0.8),
        {
          text: 'No Agent falls in the house or at the Door before they have shot',
          share: 0.8,
          holds: (fight) => nobodyFallsUnfired(fight, within(at(3, 5), at(19, 14))),
        },
        {
          text: 'An Agent goes into the house, and another Agent is within 6 Tiles when the first one does',
          share: 0.8,
          holds: (fight) => {
            const step = entry(fight, HOUSE);
            if (step === undefined) {
              return false;
            }
            return fight.combatants.some((each) => {
              if (
                each.side !== 'agents' ||
                each.id === step.by ||
                (each.out !== null && each.out.time <= step.time)
              ) {
                return false;
              }
              const last = fight.steps.filter((one) => one.by === each.id && one.time <= step.time).at(-1);
              const tile = last?.to ?? each.start;
              return (tile.x - step.to.x) ** 2 + (tile.y - step.to.y) ** 2 <= 6 ** 2;
            });
          },
        },
        losing(2, 0.8),
      ],
    },
    { width: 24, height: 24 },
    (ground) =>
      ground
        .room(at(4, 6), at(18, 11))
        .edges(WALL, at(9, 6), at(9, 11), 'west')
        .edges(WALL, at(14, 6), at(14, 11), 'west')
        .edge(DOORWAY, at(9, 8), 'west')
        .edge(DOORWAY, at(14, 9), 'west')
        .edge(DOOR, at(6, 11), 'south')
        .edge(DOOR, at(16, 6), 'north'),
  ),
  test(
    {
      id: 'hold_the_house',
      name: 'Hold the house',
      shows:
        'Four Agents hold a house with a window on each side. The six Enemies attack, and they must do so from more than one side.',
      tier: 4,
      rounds: 30,
      plainView: false,
      agents: [
        ...squad(RIFLE, 'south', [at(14, 16)], kneels),
        ...squad(RIFLE, 'north', [at(15, 11)], kneels),
        ...squad(RIFLE, 'west', [at(11, 14)], kneels),
        ...squad(RIFLE, 'east', [at(18, 13)], kneels),
      ],
      enemies: squad(RIFLE, 'north', [at(9, 28), at(12, 28), at(14, 28), at(16, 28), at(18, 28), at(21, 28)]),
      expects: [
        {
          text: 'The Enemies come to at least two sides of the house',
          share: 0.7,
          holds: (fight) => {
            const sides = new Set<string>();
            for (const stop of fight.stops) {
              if (stop.side === 'enemies') {
                const { x, y } = stop.tile;
                sides.add(
                  y > 17 && x >= 9 && x <= 20
                    ? 'south'
                    : x < 11
                      ? 'west'
                      : x > 18
                        ? 'east'
                        : y < 11
                          ? 'north'
                          : 'in',
                );
              }
            }
            sides.delete('in');
            return sides.size >= 2;
          },
        },
        {
          text: 'One side wins within 30 Combat rounds',
          share: 0.8,
          holds: (fight) => fight.won !== null,
        },
      ],
    },
    { width: 30, height: 32 },
    (ground) =>
      ground
        .room(at(11, 11), at(18, 16))
        .edge(WALL_WITH_WINDOW, at(14, 16), 'south')
        .edge(WALL_WITH_WINDOW, at(15, 11), 'north')
        .edge(WALL_WITH_WINDOW, at(11, 14), 'west')
        .edge(WALL_WITH_WINDOW, at(18, 13), 'east')
        .edge(DOOR, at(12, 16), 'south')
        .edge(DOOR, at(17, 11), 'north')
        .objects(SANDBAGS, at(8, 26), at(10, 26))
        .objects(SANDBAGS, at(15, 26), at(17, 26))
        .objects(SANDBAGS, at(20, 26), at(22, 26))
        .objects(HEDGE, at(6, 14), at(6, 22))
        .objects(HEDGE, at(23, 14), at(23, 22))
        .objects(CRATE, at(4, 11))
        .objects(CRATE, at(25, 11))
        .edges(HALF_WALL, at(9, 6), at(12, 6), 'north'),
  ),

  test(
    {
      id: 'both_sides',
      name: 'From both sides',
      shows:
        'Twenty Agents attack a building held by six Enemies. They must spread out, pin the Enemies down from the front, and go round both sides of the building.',
      tier: 5,
      rounds: 24,
      ai: STAYS,
      agents: squad(RIFLE, 'north', [
        ...Array.from({ length: 10 }, (_, place) => at(20 + 2 * place, 38)),
        ...Array.from({ length: 10 }, (_, place) => at(21 + 2 * place, 40)),
      ]),
      enemies: [
        ...squad(RIFLE, 'south', [at(25, 16), at(28, 16), at(31, 16), at(34, 16)], kneels),
        ...squad(RIFLE, 'west', [at(24, 13)], kneels),
        ...squad(RIFLE, 'east', [at(35, 13)], kneels),
      ],
      expects: [
        {
          text: 'At least 3 Agents get round one side of the building, and at least 3 round the other side',
          share: 0.9,
          holds: (fight) => {
            const west = new Set<string>();
            const east = new Set<string>();
            for (const step of fight.steps) {
              if (step.side === 'agents' && step.to.y <= 18) {
                if (step.to.x < 24) {
                  west.add(step.by);
                } else if (step.to.x > 35) {
                  east.add(step.by);
                }
              }
            }
            return west.size >= 3 && east.size >= 3;
          },
        },
        comesIn(BLOCK, 0.7, 'An Agent comes into the building while an Enemy is still in the fight'),
        beaten(24, 0.8),
        losing(8, 0.8),
      ],
      allows: LARGE_SIDES,
    },
    { width: 60, height: 44 },
    (ground) =>
      ground
        .room(at(24, 10), at(35, 16))
        .edges(WALL, at(28, 10), at(28, 16), 'west')
        .edges(WALL, at(32, 10), at(32, 16), 'west')
        .edge(DOORWAY, at(28, 12), 'west')
        .edge(DOORWAY, at(32, 14), 'west')
        .edge(WALL_WITH_WINDOW, at(25, 16), 'south')
        .edge(WALL_WITH_WINDOW, at(28, 16), 'south')
        .edge(WALL_WITH_WINDOW, at(31, 16), 'south')
        .edge(WALL_WITH_WINDOW, at(34, 16), 'south')
        .edge(WALL_WITH_WINDOW, at(24, 13), 'west')
        .edge(WALL_WITH_WINDOW, at(35, 13), 'east')
        .edge(DOOR, at(26, 10), 'north')
        .edge(DOOR, at(33, 10), 'north')
        .edge(DOOR, at(30, 16), 'south')
        .objects(SANDBAGS, at(22, 34), at(25, 34))
        .objects(SANDBAGS, at(28, 33), at(31, 33))
        .objects(SANDBAGS, at(35, 34), at(38, 34))
        .objects(SANDBAGS, at(26, 27), at(27, 27))
        .objects(SANDBAGS, at(33, 28), at(34, 28))
        .objects(HEDGE, at(15, 16), at(15, 33))
        .objects(HEDGE, at(44, 16), at(44, 33))
        .edges(HALF_WALL, at(16, 12), at(18, 12), 'south')
        .edges(HALF_WALL, at(41, 12), at(43, 12), 'south')
        .edges(HALF_WALL, at(18, 6), at(21, 6), 'south')
        .edges(HALF_WALL, at(37, 6), at(40, 6), 'south')
        .objects(CRATE, at(20, 24))
        .objects(CRATE, at(40, 25)),
  ),
  test(
    {
      id: 'two_houses',
      name: 'Attack on two houses',
      shows:
        'Sixteen Enemies come from far away and attack six Agents, whom they first have to find, in two houses. All of the Enemies must take part: whoever stays behind cover while others fight helps nobody.',
      tier: 5,
      rounds: 24,
      plainView: false,
      ai: STAYS,
      agents: [
        ...squad(RIFLE, 'south', [at(9, 11), at(22, 10)], kneels),
        ...squad(RIFLE, 'east', [at(13, 8), at(26, 7)], kneels),
        ...squad(RIFLE, 'west', [at(6, 8), at(19, 7)], kneels),
      ],
      enemies: squad(RIFLE, 'north', [
        ...Array.from({ length: 8 }, (_, place) => at(20 + 3 * place, 36)),
        ...Array.from({ length: 8 }, (_, place) => at(21 + 3 * place, 38)),
      ]),
      expects: [
        allAtWork('enemies', 0.8),
        {
          text: 'Every Agent is out of the fight within 24 Combat rounds',
          share: 0.8,
          holds: (fight) => allOut(fight, 'agents', 24),
        },
      ],
      allows: LARGE_SIDES,
    },
    { width: 48, height: 42 },
    (ground) =>
      ground
        .house(at(6, 6), at(13, 11), 'north')
        .house(at(19, 5), at(26, 10), 'north')
        .objects(HEDGE, at(4, 17), at(9, 17))
        .objects(HEDGE, at(20, 16), at(25, 16))
        .objects(HEDGE, at(33, 6), at(33, 13))
        .objects(CRATE, at(15, 14))
        .objects(CRATE, at(30, 15))
        .objects(CRATE, at(17, 21))
        .objects(CRATE, at(29, 22))
        .edges(HALF_WALL, at(8, 25), at(13, 25), 'north')
        .edges(HALF_WALL, at(20, 26), at(27, 26), 'north')
        .edges(HALF_WALL, at(34, 24), at(39, 24), 'north')
        .objects(SANDBAGS, at(22, 33), at(24, 33))
        .objects(SANDBAGS, at(30, 32), at(32, 32))
        .objects(SANDBAGS, at(38, 33), at(40, 33)),
  ),
  test(
    {
      id: 'meeting',
      name: 'Meeting in the field',
      shows:
        'Ten Agents and ten Enemies meet on open ground with some cover. Both sides must move from cover to cover, stay spread out, and bring the fight to an end.',
      tier: 5,
      rounds: 24,
      plainView: false,
      agents: squad(RIFLE, 'north', [
        ...Array.from({ length: 5 }, (_, place) => at(12 + 4 * place, 36)),
        ...Array.from({ length: 5 }, (_, place) => at(14 + 4 * place, 38)),
      ]),
      enemies: squad(RIFLE, 'south', [
        ...Array.from({ length: 5 }, (_, place) => at(12 + 4 * place, 3)),
        ...Array.from({ length: 5 }, (_, place) => at(14 + 4 * place, 1)),
      ]),
      expects: [
        {
          text: 'One side wins within 24 Combat rounds',
          share: 0.7,
          holds: (fight) => fight.won !== null,
        },
      ],
      allows: LARGE_SIDES,
    },
    { width: 44, height: 40 },
    (ground) =>
      ground
        .objects(SANDBAGS, at(8, 30), at(10, 30))
        .objects(SANDBAGS, at(19, 31), at(21, 31))
        .objects(SANDBAGS, at(31, 29), at(33, 29))
        .edges(HALF_WALL, at(13, 26), at(16, 26), 'north')
        .edges(HALF_WALL, at(25, 27), at(28, 27), 'north')
        .objects(HEDGE, at(5, 20), at(9, 20))
        .objects(CRATE, at(20, 23))
        .objects(CRATE, at(24, 17))
        .edges(WALL, at(14, 18), at(14, 21), 'west')
        .edges(WALL, at(30, 18), at(30, 21), 'west')
        .objects(HEDGE, at(34, 19), at(38, 19))
        .edges(HALF_WALL, at(15, 13), at(18, 13), 'south')
        .edges(HALF_WALL, at(27, 12), at(30, 12), 'south')
        .objects(SANDBAGS, at(10, 10), at(12, 10))
        .objects(SANDBAGS, at(22, 8), at(24, 8))
        .objects(SANDBAGS, at(33, 9), at(35, 9)),
  ),
];

/** TAITEST, Normal maps: a fight between two TacticalCombatTeams on a CombatMap of the Game build. */
export interface NormalMap {
  readonly id: string;
  readonly name: string;
  readonly map: string;
  readonly agents: string;
  readonly enemies: string;
  readonly rounds: number;
  readonly expects: readonly TestExpectation[];
  readonly allows?: Partial<Record<NonsenseKind, number>>;
}

const decided = (rounds: number, share: number): TestExpectation => ({
  text: `The fight is over within ${rounds} Combat rounds`,
  share,
  holds: (fight) => fight.ended,
});

export const NORMAL_MAPS: readonly NormalMap[] = [
  {
    id: 'normal_compound',
    name: 'Compound',
    map: 'compound',
    agents: 'field_team',
    enemies: 'patrol_team',
    rounds: 40,
    expects: [decided(40, 0.7)],
    allows: MANY_CORNERS,
  },
  {
    id: 'normal_town_block',
    name: 'Town block',
    map: 'town_block',
    agents: 'recruit_team',
    enemies: 'cell_team',
    rounds: 40,
    expects: [decided(40, 0.7)],
    allows: MANY_CORNERS,
  },
];

/** TSUITE, Glossary: a Tactical AI test or a Normal map, i.e. what the Tactical AI test suite is made of. */
export type SuiteTest = TacticalAiTest | NormalMap;

/**
 * TAITEST, Test run, In order: what a Test run goes through one after another, i.e. each Test tier and then the Normal
 * maps. It stops after the first that is not passed whole.
 */
export const SUITE_STEPS: readonly { readonly heading: string; readonly tests: readonly SuiteTest[] }[] = [
  ...TEST_TIERS.map((asks, place) => ({
    heading: `Test tier ${place + 1}: ${asks}`,
    tests: TACTICAL_AI_TESTS.filter((test) => test.tier === place + 1),
  })),
  { heading: 'Normal maps', tests: NORMAL_MAPS },
];

/** TSUITE, Glossary: the Tactical AI test suite, in the order of a Test run. */
export const TEST_SUITE: readonly SuiteTest[] = SUITE_STEPS.flatMap(({ tests }) => tests);
