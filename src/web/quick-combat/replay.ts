/**
 * CRPLAY: what the Quick combat replay shows of one Quick combat and how its playback moves through the Attack list. Pure
 * presentation: it reads only the report of the Quick combat and fights nothing again, and where a figure stands decides
 * nothing.
 */
import type {
  Attributes,
  CombatSimulatorContent,
  Explosive,
  QuickAttack,
  QuickCombatReport,
  QuickState,
  Side,
} from '../../engine/index.ts';
import { enemyLook, type EnemyLook } from '../enemy-look.ts';
import { groupDigits } from '../format.ts';
import { rankInsignia, type RankInsignia } from '../rank.ts';
import { KINETIC, type ShotKind } from '../shots.ts';

/** CRPLAY, Battlefield layout: the Battlefield is a grid this many cells wide and this many high. */
export const BATTLEFIELD_COLUMNS = 40;
export const BATTLEFIELD_ROWS = 32;
/** The topmost row in which a figure stands: above it the Battlefield tells how far apart the sides are. */
export const STANDING_TOP = 2;
const STANDING_ROWS = BATTLEFIELD_ROWS - STANDING_TOP;
export const MIDDLE_ROW = STANDING_TOP + STANDING_ROWS / 2;

/** What the replay reads beside the report of a Quick combat: the Display content of the Game build. */
export interface ReplaySource extends Pick<
  CombatSimulatorContent,
  'weapons' | 'armors' | 'ranks' | 'enemyArchetypes'
> {
  readonly explosives: readonly Explosive[];
}

// ---- The replay of one Quick combat --------------------------------------------------------------

export interface ReplayFigure {
  readonly side: Side;
  /** GUI, Enemy labels: the name beside the figure: an Agent by their last name, an Enemy by their short Enemy label. */
  readonly name: string;
  /** The name its tooltip gives. */
  readonly fullName: string;
  /** The cell of the Battlefield the figure stands in once the sides have met. */
  readonly x: number;
  readonly y: number;
  readonly attributes: Attributes;
  readonly averageLevel: number;
  readonly mostHealthHundredths: number;
  /** The current armor at Combat start, i.e. the effective armor. */
  readonly startArmor: number;
  /** COMBAT, Combat rating: their own at Combat start. */
  readonly startRating: number;
  /** The names of what they carry and wear. */
  readonly weapon: string;
  readonly armor: string;
  readonly rank: RankInsignia | null;
  /** Null for an Agent, which is a circle in Positive. */
  readonly look: EnemyLook | null;
}

/** One attack as the replay draws it; `by`, `target`, and `harmed` name figures by their places. */
export interface ReplayAttack extends QuickAttack {
  /** The side whose Phase the attack belongs to, i.e. its attacker's. */
  readonly side: Side;
  readonly shot: ShotKind;
  /** The damage of the attacker's Weapon, which makes a streak longer and a beam thicker. */
  readonly strength: number;
  /** For each time the shot is drawn, whether it hits: the last of them lands as the attack does. */
  readonly volleys: readonly boolean[];
  /** The Explosive it is made with; null for shots and for Blows. */
  readonly used: Explosive | null;
}

export interface Replay {
  readonly figures: readonly ReplayFigure[];
  readonly attacks: readonly ReplayAttack[];
  /** `frames[n]` holds how everybody is after the first n attacks, so `frames[0]` is Combat start. */
  readonly frames: readonly (readonly QuickState[])[];
  /** The Combat rounds, of which `rounds[r - 1]` is Combat round r. */
  readonly rounds: QuickCombatReport['record']['rounds'];
  /** The Combat ratings of the two sides: `ratings[0]` at Combat start and `ratings[r]` after Combat round r. */
  readonly ratings: QuickCombatReport['ratings'];
}

/** The most times that the shot of a Weapon is drawn for one attack, however many Fires the attack has. */
const VOLLEYS_MOST = 4;
/** When the first shot of an attack fires at the earliest, as a fraction of the attack. */
const T_FIRST = 0.05;

/** The time from one drawing of the shot of an attack to the next, as a fraction of the attack. */
export function volleyLag(shot: ShotKind): number {
  const kinetic = KINETIC[shot];
  return Math.max(0.07, kinetic === undefined ? 0 : kinetic.rounds * kinetic.lag);
}

/**
 * CRPLAY, Shots: how many times the shot of a Weapon is drawn for an attack of so many Fires, and which of them hit. As
 * large a part of them hits as of the Fires, at least one where anything hit, and those that hit come last.
 */
export function volleysOf(shot: ShotKind, fires: number, hits: number): readonly boolean[] {
  const kinetic = KINETIC[shot];
  const room =
    kinetic === undefined ? VOLLEYS_MOST : 1 + Math.floor((kinetic.fire - T_FIRST) / volleyLag(shot));
  const count = Math.min(VOLLEYS_MOST, room, Math.max(1, Math.round(fires / (kinetic?.rounds ?? 1))));
  const hitting = hits === 0 ? 0 : Math.max(1, Math.round(count * Math.min(1, hits / Math.max(1, fires))));
  return Array.from({ length: count }, (_, k) => k >= count - hitting);
}

/**
 * GUI, Enemy labels: the name beside a figure. An Enemy is named after their EnemyArchetype and their place among all of
 * it, e.g. "Initiate 3", which stands as `init-3`; an Agent of a Campaign stands by their last name. Whoever is named
 * after another Combatant archetype, e.g. "Recruit 2" in the Quick combat simulator, stands by their whole name.
 */
export function shortNameOf(
  name: string,
  archetypes: readonly { readonly name: string; readonly abbreviation: string }[],
): string {
  const [, kind, place] = /^(.+) (\d+)$/.exec(name) ?? [];
  if (kind === undefined || place === undefined) {
    return name.slice(name.lastIndexOf(' ') + 1);
  }
  const archetype = archetypes.find((each) => each.name === kind);
  return archetype === undefined ? name : `${archetype.abbreviation}-${place}`;
}

/** COMBAT, Combat rating: out of the one at Combat start, with the share in percent, e.g. "150/240 (62.5%)". */
export function ratingShareText(rating: number, startRating: number): string {
  if (startRating <= 0) {
    return `${groupDigits(rating)}/${groupDigits(startRating)}`;
  }
  const tenths = Math.floor((rating * 1000) / startRating);
  return `${groupDigits(rating)}/${groupDigits(startRating)} (${groupDigits(Math.floor(tenths / 10))}.${tenths % 10}%)`;
}

/** A small seeded generator, for positions only: the same seed always gives the same Battlefield. */
function seeded(seed: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
  }
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The columns of the Battlefield each side stands in once the sides have met, from its front column, the one nearest
 * the other side, away from it, two cells apart so that no figure has another beside it.
 */
const SIDE_COLUMNS = { agents: { front: 18, away: -2 }, enemies: { front: 21, away: 2 } } as const;
/** How many cells farther back a side stands while the sides are as far apart as in the first Combat round. */
const STEP_BACK = 2;
/** How many columns deep a side stands, and the most it may take when it has more Combatants than those hold. */
const SIDE_DEPTH = 7;
const SIDE_DEPTH_MAX = 9;
/** The fewest rows apart two neighbours of one column stand, so that no figure has another above or below it. */
const ROW_GAP_MIN = 2;
/** How far chance moves a figure from the depth its Combat rating alone gives it, as a share of the side's depth. */
const DEPTH_CHANCE = 0.3;
/**
 * The most rows apart two neighbours of one column stand, when the column has room to spare. Columns that stand so
 * are staggered, each one row below the column before it, so that a name beside a figure has that many cells free.
 */
const ROW_GAP_MAX = 4;

/** A rectangle of the Battlefield, in cells. */
export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** How many cells to the right of its cell a figure stands while its side is `apart` of the way back, from 0 to 1. */
export const stepBack = (side: Side, apart: number): number =>
  (side === 'agents' ? -STEP_BACK : STEP_BACK) * apart;

/**
 * CRPLAY, Figures, Name: which figures are named beside them. A name that would lie over another figure or a name
 * placed before it, or reach past the Battlefield while its side stands farthest back, is left out; names are placed in
 * the order of the figures, i.e. in each side's fixed order. `nameBox` gives where a figure's name would stand, in cells.
 */
export function namedFigures(
  figures: readonly ReplayFigure[],
  nameBox: (figure: ReplayFigure) => Box,
): Set<number> {
  const body = (figure: ReplayFigure): Box => ({
    left: figure.x + 0.05,
    right: figure.x + 0.95,
    top: figure.y + 0.05,
    bottom: figure.y + 0.95,
  });
  const placed: Box[] = [];
  const named = new Set<number>();
  figures.forEach((figure, index) => {
    const box = nameBox(figure);
    const back = stepBack(figure.side, 1);
    const inside =
      box.left + back >= 0 &&
      box.right + back <= BATTLEFIELD_COLUMNS &&
      box.top >= 0 &&
      box.bottom <= BATTLEFIELD_ROWS;
    const clear =
      inside &&
      figures.every((other, k) => k === index || !overlaps(box, body(other))) &&
      placed.every((other) => !overlaps(box, other));
    if (clear) {
      placed.push(box);
      named.add(index);
    }
  });
  return named;
}

/**
 * CRPLAY, Battlefield layout: where among the Combat ratings of its side each one stands, from 0 for the lowest to 1
 * for the highest; equal ones share the middle of their places, and a side of one stands in the middle.
 */
export function ratingRanks(ratings: readonly number[]): number[] {
  const sorted = [...ratings].sort((a, b) => a - b);
  return ratings.map((rating) =>
    ratings.length < 2
      ? 0.5
      : (sorted.indexOf(rating) + sorted.lastIndexOf(rating)) / 2 / (ratings.length - 1),
  );
}

/**
 * CRPLAY, Battlefield layout: the cell of each Combatant of one side, by their Combat rating at Combat start, given in
 * the side's fixed order. Their column follows their Combat rating: the lower, the nearer the other side, and chance
 * moves them a little, so that a side of equal Combatants does not stand in one line. The Combatants of one column stand
 * evenly spaced around the middle row, and fill it from the middle outwards in order of Combat rating.
 */
function sideCells(side: Side, ratings: readonly number[], random: () => number): { x: number; y: number }[] {
  const count = ratings.length;
  const columns = SIDE_COLUMNS[side];
  const xOf = (back: number) => columns.front + columns.away * back;
  // How many figures one column holds with its neighbours the given number of rows apart, and so how many a side does.
  const holds = (gap: number) => Math.floor((STANDING_ROWS - 1) / gap) + 1;
  const room = (depth: number, gap: number) => depth * holds(gap);
  // A side stands with free neighbours whenever its columns hold it so; a side larger than that, which no Mission has,
  // stands closer rather than two figures in one cell.
  const minGap = count <= room(SIDE_DEPTH_MAX, ROW_GAP_MIN) ? ROW_GAP_MIN : 1;
  const depth = count <= room(SIDE_DEPTH, minGap) ? SIDE_DEPTH : SIDE_DEPTH_MAX;
  const ranks = ratingRanks(ratings);
  // Who stands in each column, from the front one. A column that is full sends a Combatant to the nearest with room.
  const members: number[][] = Array.from({ length: depth }, () => []);
  for (let k = 0; k < count; k += 1) {
    const place = (ranks[k] ?? 0.5) + (random() - 0.5) * DEPTH_CHANCE;
    const wanted = Math.min(depth - 1, Math.max(0, Math.floor(place * depth)));
    const roomy = members
      .map((_, column) => column)
      .filter((column) => (members[column]?.length ?? 0) < holds(minGap))
      .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted) || b - a);
    members[roomy[0] ?? wanted]?.push(k);
  }
  const cells: { x: number; y: number }[] = Array.from({ length: count }, () => ({ x: 0, y: 0 }));
  members.forEach((column, back) => {
    // Each column stands one row below the column before it, and the back column, holding the strongest, unshifted.
    const stagger = (((back - (depth - 1)) % ROW_GAP_MAX) + ROW_GAP_MAX) % ROW_GAP_MAX;
    // A column with room to spare takes the staggered rows nearest the middle, so that its places lie evenly on both
    // sides of its middle one; a crowded column spans the Battlefield evenly.
    const spare = rowsFromMiddleOut(
      Array.from({ length: STANDING_ROWS }, (_, row) => STANDING_TOP + row).filter(
        (row) => (row - MIDDLE_ROW - stagger) % ROW_GAP_MAX === 0,
      ),
    );
    const gap = STANDING_ROWS / Math.max(1, column.length);
    const first = MIDDLE_ROW - ((column.length - 1) / 2) * gap;
    const rows =
      column.length <= spare.length
        ? spare.slice(0, column.length)
        : column.map((_, place) =>
            Math.min(BATTLEFIELD_ROWS - 1, Math.max(STANDING_TOP, Math.floor(first + place * gap))),
          );
    for (const [k, y] of zip(fromMiddleOut(column, ratings), rowsFromMiddleOut(rows))) {
      cells[k] = { x: xOf(back), y };
    }
  });
  return cells;
}

/**
 * CRPLAY, Battlefield layout: the Combatants of one column in the order they take its places, the highest Combat
 * rating first, and equal ones in the fixed order of their side.
 */
function fromMiddleOut(column: readonly number[], ratings: readonly number[]): number[] {
  return [...column].sort((a, b) => (ratings[b] ?? 0) - (ratings[a] ?? 0) || a - b);
}

/**
 * CRPLAY, Battlefield layout: the rows of one column from the middle row outwards, the nearest first, and of two as
 * near, the upper one first.
 */
function rowsFromMiddleOut(rows: readonly number[]): number[] {
  return [...rows].sort((a, b) => Math.abs(a - MIDDLE_ROW) - Math.abs(b - MIDDLE_ROW) || a - b);
}

function zip<A, B>(as: readonly A[], bs: readonly B[]): [A, B][] {
  return as.map((a, i) => [a, bs[i] as B]);
}

/** The attacks as the replay draws them. */
function replayAttacksOf(report: QuickCombatReport, source: ReplaySource): readonly ReplayAttack[] {
  const { combatants, record } = report;
  const weaponOf = (by: number) => source.weapons.find(({ id }) => id === combatants[by]?.weapon);
  return record.attacks.map((attack) => {
    const weapon = weaponOf(attack.by);
    // A Weapon that the Game build does not hold strikes like a blade, and so does whoever shoots no more.
    const shot = attack.kind === 'shots' ? (weapon?.shot ?? 'blade') : 'blade';
    const hits = attack.harmed.reduce((sum, harm) => sum + harm.hits, 0);
    return {
      ...attack,
      side: combatants[attack.by]?.side ?? 'agents',
      shot,
      strength: weapon?.damage ?? 0,
      volleys: attack.kind === 'shots' ? volleysOf(shot, attack.fires, hits) : [hits > 0],
      used: source.explosives.find(({ id }) => id === attack.explosive) ?? null,
    };
  });
}

/** How everybody is at Combat start and after each attack, i.e. what each attack and the end of each round changed. */
function framesOf({
  start,
  attacks,
  rounds,
}: QuickCombatReport['record']): readonly (readonly QuickState[])[] {
  let current = start;
  const apply = (changes: QuickAttack['changed']): void => {
    if (changes.length > 0) {
      const next = [...current];
      for (const { combatant, now } of changes) {
        next[combatant] = now;
      }
      current = next;
    }
  };
  const frames = [current];
  let made = 0;
  rounds.forEach((round, before) => {
    for (; attacks[made]?.round === before + 1; made += 1) {
      apply(attacks[made]?.changed ?? []);
      frames.push(current);
    }
    // What the end of a Combat round changes, e.g. who gets up again, is seen once its last attack has been played.
    apply(round.changed);
    if (frames.length > 1) {
      frames[frames.length - 1] = current;
    }
  });
  return frames;
}

/** CRPLAY: everything the replay draws of one Quick combat. */
export function buildReplay(report: QuickCombatReport, source: ReplaySource): Replay {
  const random = seeded(report.seed);
  const { combatants, record } = report;
  const nameIn = (items: readonly { readonly id: string; readonly name: string }[], id: string): string =>
    items.find((item) => item.id === id)?.name ?? id;
  const figures = (['agents', 'enemies'] as const).flatMap((side): ReplayFigure[] => {
    const members = combatants.flatMap((who, index) => (who.side === side ? [{ who, index }] : []));
    const ratings = members.map(({ index }) => record.start[index]?.rating ?? 0);
    const cells = sideCells(side, ratings, random);
    return members.map(({ who, index }, place) => ({
      side,
      name: shortNameOf(who.name, source.enemyArchetypes),
      fullName: who.name,
      x: cells[place]?.x ?? 0,
      y: cells[place]?.y ?? 0,
      attributes: who.attributes,
      averageLevel: who.averageLevel,
      mostHealthHundredths: who.mostHealthHundredths,
      startArmor: record.start[index]?.armorPoints ?? 0,
      startRating: ratings[place] ?? 0,
      weapon: nameIn(source.weapons, who.weapon),
      armor: nameIn(source.armors, who.armor),
      // CRPLAY, Rank on the Battlefield: an Enemy's shape says how strong they are, so they have no Rank insignia.
      rank: side === 'agents' ? rankInsignia(who.averageLevel, source.ranks) : null,
      // CRPLAY, Enemy figures: the look of the strongest EnemyArchetype that is no stronger than they are.
      look:
        side === 'enemies'
          ? enemyLook(
              Math.max(0, source.enemyArchetypes.filter(({ level }) => level <= who.averageLevel).length - 1),
            )
          : null,
    }));
  });
  return {
    figures,
    attacks: replayAttacksOf(report, source),
    frames: framesOf(record),
    rounds: record.rounds,
    ratings: report.ratings,
  };
}

/**
 * CRPLAY, Attack being played: the Combat ratings of the two sides as of the last Combat round completed once `settled`
 * attacks have been played: those of Combat start during the first Combat round, and the final ones at the end.
 */
export function ratingsAt(replay: Replay, settled: number): Readonly<Record<Side, number>> {
  const next = replay.attacks[settled];
  const completed = next === undefined ? replay.rounds.length : next.round - 1;
  return replay.ratings[completed] ?? { agents: 0, enemies: 0 };
}

/**
 * CRPLAY, Attack being played: the Agents' Combat rating as a percentage of the Enemies', rounded to a whole percent,
 * or "–" when the Enemies' Combat rating is 0.
 */
export function ratingsRatioText(ratings: Readonly<Record<Side, number>>): string {
  return ratings.enemies === 0
    ? '–'
    : `${groupDigits(Math.round((100 * ratings.agents) / ratings.enemies))}%`;
}

// ---- How far apart the sides are -----------------------------------------------------------------

/** How far a step has played when the two sides have come as near as its Combat round has them. */
const T_CLOSE = 0.35;
/** The share of their first distance at which the two sides stand as near each other as the Battlefield ever has them. */
const MET_SHARE = 0.75;

/** The Combat round that the replay shows: that of the attack begun last, and the first before any has begun. */
export const roundShown = (replay: Replay, playback: Playback): number =>
  replay.attacks[playback.index - 1]?.round ?? 1;

/**
 * CRPLAY, Battlefield layout: how far apart the two sides are, in Tiles. As the first attack of a Combat round begins,
 * they go from where the round before had them to where this one does.
 */
export function distanceShown(replay: Replay, playback: Playback): number {
  const distanceIn = (round: number) => replay.rounds[round - 1]?.distance ?? 0;
  const round = roundShown(replay, playback);
  const to = distanceIn(round);
  const opening = playback.active.find(
    ({ a }) => a > 0 && replay.attacks[a]?.round === round && replay.attacks[a - 1]?.round !== round,
  );
  if (opening === undefined) {
    return to;
  }
  const from = distanceIn(replay.attacks[opening.a - 1]?.round ?? 1);
  const left = 1 - Math.min(1, Math.max(0, (opening.t - opening.began) / T_CLOSE));
  return to + (from - to) * left ** 3;
}

/** How much of the way back from where they meet the sides stand at that distance, from 0 to 1. */
export function apartAt(replay: Replay, distance: number): number {
  const first = replay.rounds[0]?.distance ?? 0;
  return first <= 0 ? 0 : Math.min(1, Math.max(0, (distance / first - MET_SHARE) / (1 - MET_SHARE)));
}

// ---- Stepping ------------------------------------------------------------------------------------

const samePhase = (a: ReplayAttack | undefined, b: ReplayAttack | undefined) =>
  a !== undefined && b !== undefined && a.round === b.round && a.side === b.side;

/** The index after the last attack of the Phase that the attack at `index` belongs to. */
export function phaseEnd(replay: Replay, index: number): number {
  let end = index;
  while (samePhase(replay.attacks[end], replay.attacks[index])) {
    end += 1;
  }
  return end;
}

/** The index after the last attack of the Combat round that the attack at `index` belongs to. */
export function roundEnd(replay: Replay, index: number): number {
  const round = replay.attacks[index]?.round;
  let end = index;
  while (round !== undefined && replay.attacks[end]?.round === round) {
    end += 1;
  }
  return end;
}

/** The index of the first attack of the Phase that the attack at `index` belongs to. */
export function phaseStart(replay: Replay, index: number): number {
  let start = index;
  while (start > 0 && samePhase(replay.attacks[start - 1], replay.attacks[index])) {
    start -= 1;
  }
  return start;
}

// ---- Playback ------------------------------------------------------------------------------------

/**
 * One step being played: the attacks `a` to `b - 1` together, `t` of the way through, from 0 to 1. It `began` that far
 * into them, which is 0 with the Attacker mark on.
 */
export interface PlaybackStep {
  readonly a: number;
  readonly b: number;
  readonly began: number;
  t: number;
}

export interface Playback {
  /** How many attacks have started. */
  index: number;
  /** The steps still playing, oldest first. */
  active: PlaybackStep[];
  /** The milliseconds since the last step started. */
  since: number;
  /** Playing stops once this many attacks have started and every step has finished. */
  target: number;
  playing: boolean;
  /** The attacks of the step started last, as a range, or null after a jump. */
  last: readonly [number, number] | null;
  /** CRPLAY, Options, Aim lines: the attack being played was picked with the slider or in the Attack list. */
  picked: boolean;
  /** CRPLAY, Options, Attacker mark: how far into its attacks the step started last began, 0 with the mark on. */
  lead: number;
}

/** CRPLAY, Transport buttons: a pace, i.e. the values a pace button sets the Options to. */
export interface Pace {
  readonly id: 'slow' | 'medium' | 'fast' | 'very-fast';
  readonly name: string;
  /** How many arrows its button shows. */
  readonly arrows: number;
  readonly speedMs: number;
  readonly overlap: boolean;
  /** The Delay, or null for a pace that leaves it as it is. */
  readonly delayMs: number | null;
  readonly instant: boolean;
  readonly aimLines: boolean;
}

/** CRPLAY, Transport buttons: the four paces, slowest first. */
export const PACES: readonly Pace[] = [
  {
    id: 'slow',
    name: 'Slow',
    arrows: 1,
    speedMs: 2000,
    overlap: false,
    delayMs: null,
    instant: false,
    aimLines: true,
  },
  {
    id: 'medium',
    name: 'Medium',
    arrows: 2,
    speedMs: 1500,
    overlap: true,
    delayMs: 1000,
    instant: false,
    aimLines: true,
  },
  {
    id: 'fast',
    name: 'Fast',
    arrows: 3,
    speedMs: 1000,
    overlap: true,
    delayMs: 250,
    instant: false,
    aimLines: false,
  },
  {
    id: 'very-fast',
    name: 'Very fast',
    arrows: 4,
    speedMs: 2000,
    overlap: false,
    delayMs: null,
    instant: true,
    aimLines: false,
  },
];

/**
 * CRPLAY, Transport buttons: how a pace plays, whatever the Options hold. A pace without Overlap has no Delay; the next
 * attack then waits for the Speed, so the Delay it is given is never read.
 */
export function paceSettings(pace: Pace): PlaybackSettings {
  return {
    speedMs: pace.speedMs,
    delayMs: pace.delayMs ?? pace.speedMs,
    overlap: pace.overlap,
    instant: pace.instant,
  };
}

export interface PlaybackSettings {
  /** CRPLAY, Playback, Speed: how long one attack takes to play. */
  readonly speedMs: number;
  /** CRPLAY, Playback, Overlap: the Delay from one start to the next. */
  readonly delayMs: number;
  readonly overlap: boolean;
  /** CRPLAY, Playback, Instant: a step is a whole Phase. */
  readonly instant: boolean;
}

/** CRPLAY, Playback: the values the Player picks the Speed and the Delay from, in milliseconds. */
export const SPEEDS_MS = [
  6000, 5500, 5000, 4500, 4000, 3500, 3000, 2500, 2000, 1750, 1500, 1250, 1000, 750, 500, 250, 100,
] as const;
export const DELAYS_MS = [2000, 1750, 1500, 1250, 1000, 750, 500, 250, 100] as const;

export function newPlayback(): Playback {
  return { index: 0, active: [], since: 0, target: 0, playing: false, last: null, picked: false, lead: 0 };
}

/** How many attacks have finished playing: those before the oldest step still playing. */
export function settledIndex(playback: Playback): number {
  return playback.active[0]?.a ?? playback.index;
}

/**
 * The attacks that the replay names and marks in the Attack list, as a range: those of the newest step playing, or, at
 * rest, the last step played.
 */
export function shownRange(playback: Playback, replay: Replay, instant: boolean): readonly [number, number] {
  const newest = playback.active[playback.active.length - 1];
  if (newest !== undefined) {
    return [newest.a, newest.b];
  }
  if (playback.index === 0) {
    return [0, 0];
  }
  if (playback.last !== null && playback.last[1] === playback.index) {
    return playback.last;
  }
  return [instant ? phaseStart(replay, playback.index - 1) : playback.index - 1, playback.index];
}

/**
 * Plays on until `target` attacks have started. `now` starts the next step at once, as a step button does; otherwise
 * a step still playing keeps its pace.
 */
export function playTo(playback: Playback, replay: Replay, target: number, now: boolean): void {
  playback.picked = false;
  playback.target = Math.min(replay.attacks.length, target);
  if (playback.target <= playback.index && playback.active.length === 0) {
    return;
  }
  if (now || playback.active.length === 0) {
    playback.since = Number.POSITIVE_INFINITY;
  }
  playback.playing = true;
}

/** Shows the Quick combat right after its first `index` attacks, at rest. */
export function jumpTo(playback: Playback, replay: Replay, index: number): void {
  playback.playing = false;
  playback.active = [];
  playback.last = null;
  playback.picked = false;
  playback.index = Math.min(replay.attacks.length, Math.max(0, index));
}

/**
 * CRPLAY, Playback, From any attack: shows the Quick combat right before its attack number `attack`, counted from 1, and
 * plays that attack alone, with its aim line; 0 shows Combat start.
 */
export function playAttack(playback: Playback, replay: Replay, attack: number): void {
  const index = Math.min(replay.attacks.length, Math.max(0, attack));
  if (index === 0) {
    jumpTo(playback, replay, 0);
    return;
  }
  jumpTo(playback, replay, index - 1);
  playTo(playback, replay, index, true);
  playback.picked = true;
}

/**
 * CRPLAY, Playback: moves the playback on by `dtMs`. Every step playing advances by the Speed; a new step starts once
 * the gap since the last start has passed, which is the Delay with Overlap on and otherwise the Speed, i.e. when the
 * last step ends. A step is one attack, or with Instant on the rest of the Phase, and never goes past the target, so
 * that the button for one attack plays one also with Instant on.
 *
 * CRPLAY, Options, Attacker mark: `leads`, given while the mark is off, holds how far into each attack its shot first
 * shows; a step then starts at the least lead of its attacks, and without Overlap the next one follows when it ends.
 */
export function advance(
  playback: Playback,
  replay: Replay,
  dtMs: number,
  settings: PlaybackSettings,
  leads: readonly number[] | null = null,
): void {
  if (!playback.playing) {
    return;
  }
  for (const step of playback.active) {
    step.t += dtMs / settings.speedMs;
  }
  while (playback.active[0] !== undefined && playback.active[0].t >= 1) {
    playback.active.shift();
  }
  playback.since += dtMs;
  const gap = settings.overlap ? settings.delayMs : settings.speedMs * (1 - playback.lead);
  if (playback.index < playback.target && playback.since >= gap) {
    const end = settings.instant
      ? Math.min(phaseEnd(replay, playback.index), playback.target)
      : playback.index + 1;
    const lead = leads === null ? 0 : Math.min(...leads.slice(playback.index, end));
    playback.lead = lead;
    playback.active.push({ a: playback.index, b: end, began: lead, t: lead });
    playback.last = [playback.index, end];
    playback.index = end;
    const over = playback.since - gap;
    playback.since = over < gap ? over : 0;
  }
  if (playback.index >= playback.target && playback.active.length === 0) {
    playback.playing = false;
  }
}
