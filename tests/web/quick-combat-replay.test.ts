/**
 * CRPLAY: what the Quick combat replay shows of the report of a Quick combat, and how its playback steps through the
 * Attack list.
 */
import { describe, expect, it } from 'vite-plus/test';
import { enemyLook } from '../../src/web/enemy-look.ts';
import {
  BATTLEFIELD_COLUMNS,
  BATTLEFIELD_ROWS,
  MIDDLE_ROW,
  PACES,
  STANDING_TOP,
  advance,
  apartAt,
  buildReplay,
  distanceShown,
  jumpTo,
  namedFigures,
  newPlayback,
  paceSettings,
  phaseEnd,
  phaseStart,
  playAttack,
  playTo,
  ratingRanks,
  ratingShareText,
  ratingsAt,
  ratingsRatioText,
  roundEnd,
  roundShown,
  settledIndex,
  shortNameOf,
  shownRange,
  stepBack,
  volleysOf,
  type PlaybackSettings,
  type ReplayFigure,
} from '../../src/web/quick-combat/replay.ts';
import { rankInsignia, rankOf } from '../../src/web/rank.ts';
import { SOURCE, combatantOf, reportOf, smallReport, stateOf } from '../helpers/quick-combat.ts';

const small = () => buildReplay(smallReport(), SOURCE);

/** The figures of two sides with these Combat ratings at Combat start. */
function figuresOf(
  agents: readonly number[],
  enemies: readonly number[],
  seed = 'seed-7',
): readonly ReplayFigure[] {
  const report = reportOf({
    combatants: [
      ...agents.map((_, k) => combatantOf('agents', `Agent ${k}`, 500)),
      ...enemies.map((_, k) => combatantOf('enemies', `Initiate ${k}`, 200)),
    ],
    start: [...agents, ...enemies].map((rating) => stateOf({ rating })),
    seed,
  });
  return buildReplay(report, SOURCE).figures;
}
const alike = (count: number, rating = 100) => Array.from({ length: count }, () => rating);
const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

describe('GUI: Ranks, and CRPLAY: Rank on the Battlefield', () => {
  it('gives the Rank of the highest least Average level reached, whose Rank insignia is drawn if it has one', () => {
    // The Ranks in any order.
    const ranks = [
      { name: 'Rank III', abbreviation: 'R III', minLevel: 500, mark: 'bar', count: 1 },
      { name: 'Rank I', abbreviation: 'R I', minLevel: 100, mark: null, count: null },
      { name: 'Rank II', abbreviation: 'R II', minLevel: 400, mark: 'chevron', count: 2 },
    ] as const;
    expect(rankOf(99, ranks)).toBeNull();
    expect(rankOf(399, ranks)).toEqual({ name: 'Rank I', abbreviation: 'R I', insignia: null });
    expect(rankOf(400, ranks)).toEqual({
      name: 'Rank II',
      abbreviation: 'R II',
      insignia: { kind: 'chevron', count: 2 },
    });
    expect(rankInsignia(1300, ranks)).toEqual({ kind: 'bar', count: 1 });
    expect(rankInsignia(399, ranks)).toBeNull();
  });
});

describe('CRPLAY: Figures', () => {
  it('names each figure, ranks only an Agent, and gives an Enemy the look that goes with their level', () => {
    const { figures } = small();
    expect(figures.map(({ name, fullName }) => [name, fullName])).toEqual([
      ['Nowak', 'Ada Nowak'],
      ['Dyk', 'Jan van Dyk'],
      ['init-1', 'Initiate 1'],
      ['hcmd-1', 'High commander 1'],
    ]);
    expect(figures.map(({ rank }) => rank?.kind ?? null)).toEqual(['chevron', 'star', null, null]);
    // The look of the strongest EnemyArchetype that is no stronger than they are, by its place among all of them.
    expect(figures.map(({ look }) => look)).toEqual([null, null, enemyLook(0), enemyLook(4)]);
    const between = combatantOf('enemies', 'Somebody', 450);
    const [stranger] = buildReplay(reportOf({ combatants: [between] }), SOURCE).figures;
    expect(stranger?.look).toEqual(enemyLook(2));
  });

  it('shortens the name of an Enemy to that of their EnemyArchetype, and of an Agent to their last name', () => {
    const { enemyArchetypes } = SOURCE;
    expect(shortNameOf('High commander 12', enemyArchetypes)).toBe('hcmd-12');
    expect(shortNameOf('Ada Nowak', enemyArchetypes)).toBe('Nowak');
    expect(shortNameOf('Ada', enemyArchetypes)).toBe('Ada');
    // Whoever is numbered and of no EnemyArchetype keeps their whole name.
    expect(shortNameOf('Recruit 2', enemyArchetypes)).toBe('Recruit 2');
  });

  it('leaves out only a name that would lie over another figure or a name placed before it, or past the edge', () => {
    const figure = (x: number, y: number) => ({ ...small().figures[2], x, y }) as ReplayFigure;
    // Each name stands right of its figure, three cells wide and half a row high.
    const nameBox = (who: ReplayFigure) => ({
      left: who.x + 1,
      right: who.x + 4,
      top: who.y + 0.25,
      bottom: who.y + 0.75,
    });
    const figures = [
      figure(20, 10),
      // Two columns on, in the same row: the first name lies over it, so the first figure is unnamed, and this one named.
      figure(22, 10),
      // One row below, both are named.
      figure(20, 11),
      // Its name fits where the sides have met, but not where its side stands while they are far apart.
      figure(BATTLEFIELD_COLUMNS - 5, 20),
    ];
    expect([...namedFigures(figures, nameBox)]).toEqual([1, 2]);
  });
});

describe('CRPLAY: Battlefield layout', () => {
  it('stands the Agents on the left and the Enemies on the right, below the rows that tell the distance', () => {
    const { figures } = small();
    const columns = (side: ReplayFigure['side']) =>
      figures.filter((who) => who.side === side).map(({ x }) => x);
    expect(Math.max(...columns('agents'))).toBeLessThan(BATTLEFIELD_COLUMNS / 2);
    expect(Math.min(...columns('enemies'))).toBeGreaterThanOrEqual(BATTLEFIELD_COLUMNS / 2);
    for (const { y } of figures) {
      expect(y).toBeGreaterThanOrEqual(STANDING_TOP);
      expect(y).toBeLessThan(BATTLEFIELD_ROWS);
    }
  });

  it('ranks the Combat ratings of a side from 0 to 1, equal ones sharing the middle of their places', () => {
    expect(ratingRanks([30, 10, 20])).toEqual([1, 0, 0.5]);
    expect(ratingRanks([5, 5, 5])).toEqual([0.5, 0.5, 0.5]);
    expect(ratingRanks([7])).toEqual([0.5]);
    expect(ratingRanks([1, 9, 9])).toEqual([0, 0.75, 0.75]);
  });

  it('stands the people of a lower Combat rating nearer the other side, and the elite behind them', () => {
    // Every second of each side is weak, so that strength does not follow the order of the side.
    const mixed = Array.from({ length: 12 }, (_, k) => (k % 2 === 0 ? 50 : 900));
    const figures = figuresOf(mixed, mixed);
    const columns = (side: ReplayFigure['side'], weak: boolean) =>
      figures.filter((who, k) => who.side === side && (k % 2 === 0) === weak).map(({ x }) => x);
    // The Agents face right, so their front line is their highest column; the Enemies face left. Chance moves a
    // figure a little, so the weak and the elite may meet in one column, and never pass each other.
    expect(Math.min(...columns('agents', true))).toBeGreaterThanOrEqual(
      Math.max(...columns('agents', false)),
    );
    expect(mean(columns('agents', true))).toBeGreaterThan(mean(columns('agents', false)) + 1);
    expect(Math.max(...columns('enemies', true))).toBeLessThanOrEqual(Math.min(...columns('enemies', false)));
    expect(mean(columns('enemies', true))).toBeLessThan(mean(columns('enemies', false)) - 1);
    // The figures of one column stand evenly spaced around the middle row, weak and elite columns alike.
    for (const x of new Set(figures.map((who) => who.x))) {
      const rows = figures
        .filter((who) => who.x === x)
        .map(({ y }) => y)
        .sort((a, b) => a - b);
      const gaps = rows.slice(1).map((y, at) => y - (rows[at] ?? 0));
      expect(new Set(gaps).size).toBeLessThanOrEqual(1);
      expect(Math.abs(mean(rows) - MIDDLE_ROW)).toBeLessThanOrEqual(2);
    }
  });

  it('fills each column from the middle row outwards in order of Combat rating, whatever the order of the side', () => {
    // The side lists its weakest first and its single strongest last, as a Mission site does.
    const tiers = [...alike(30, 50), ...alike(12, 400), ...alike(4, 600), 2000];
    for (const seed of ['quick-nmzgi3', 'a', 'b', 'c', 'd']) {
      const enemies = figuresOf([100], tiers, seed).slice(1);
      const placed = enemies.map((who, k) => ({ ...who, rating: tiers[k] ?? 0 }));
      // The single strongest stands in the back column on the middle row, or beside it in a crowded column of an even
      // number.
      const leader = placed.at(-1);
      expect(Math.abs((leader?.y ?? 0) - MIDDLE_ROW)).toBeLessThanOrEqual(1);
      expect(leader?.x).toBe(Math.max(...enemies.map(({ x }) => x)));
      for (const x of new Set(enemies.map((who) => who.x))) {
        const column = placed
          .filter((who) => who.x === x)
          .sort((a, b) => Math.abs(a.y - MIDDLE_ROW) - Math.abs(b.y - MIDDLE_ROW) || a.y - b.y);
        const ratings = column.map(({ rating }) => rating);
        expect(ratings, `column ${x}`).toEqual([...ratings].sort((a, b) => b - a));
        // People of equal strength spread evenly above and below the column's strongest.
        const centre = column[0]?.y ?? MIDDLE_ROW;
        for (const rating of new Set(ratings)) {
          const rows = column.filter((who) => who.rating === rating).map(({ y }) => y);
          const above = rows.filter((y) => y < centre).length;
          const below = rows.filter((y) => y > centre).length;
          expect(Math.abs(above - below), `column ${x}, rating ${rating}`).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('leaves the eight cells around every figure free, even for the largest sides, at any distance', () => {
    const back = { agents: stepBack('agents', 1), enemies: stepBack('enemies', 1) };
    for (const [agents, enemies] of [
      [4, 12],
      [24, 30],
      [129, 129],
    ] as const) {
      const figures = figuresOf(
        Array.from({ length: agents }, (_, k) => 40 + (k % 7) * 60),
        Array.from({ length: enemies }, (_, k) => 40 + (k % 9) * 50),
      );
      expect(figures).toHaveLength(agents + enemies);
      figures.forEach((a, i) => {
        for (const x of [a.x, a.x + back[a.side]]) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThan(BATTLEFIELD_COLUMNS);
        }
        expect(a.y).toBeGreaterThanOrEqual(STANDING_TOP);
        expect(a.y).toBeLessThan(BATTLEFIELD_ROWS);
        for (const b of figures.slice(i + 1)) {
          expect(
            Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)),
            `${a.fullName} beside ${b.fullName}`,
          ).toBeGreaterThanOrEqual(2);
        }
      });
    }
  });

  it('gives a side with more people than its columns hold further columns, one figure to a cell, always the same', () => {
    const cellsOf = () => figuresOf([100], alike(220)).map(({ x, y }) => `${x},${y}`);
    const cells = cellsOf();
    expect(new Set(cells).size).toBe(cells.length);
    expect(cellsOf()).toEqual(cells);
  });

  it('has the sides come nearer each other as the first attack of a Combat round begins', () => {
    const replay = small();
    const playback = newPlayback();
    expect(distanceShown(replay, playback)).toBe(16);
    const settings = { speedMs: 1000, delayMs: 1000, overlap: false, instant: false };
    jumpTo(playback, replay, 4);
    expect([roundShown(replay, playback), distanceShown(replay, playback)]).toEqual([1, 16]);
    playTo(playback, replay, 5, true);
    advance(playback, replay, 0, settings);
    expect([roundShown(replay, playback), distanceShown(replay, playback)]).toEqual([2, 16]);
    advance(playback, replay, 100, settings);
    expect(distanceShown(replay, playback)).toBeLessThan(16);
    expect(distanceShown(replay, playback)).toBeGreaterThan(14);
    advance(playback, replay, 600, settings);
    expect(distanceShown(replay, playback)).toBe(14);
    // Each side stands farthest back at the first distance, and comes no nearer from some distance on.
    expect(apartAt(replay, 16)).toBe(1);
    expect(apartAt(replay, 14)).toBeLessThan(1);
    expect(apartAt(replay, 3)).toBe(0);
  });
});

describe('CRPLAY: Combat ratings', () => {
  it("gives the Agents' Combat rating as a whole percent of the Enemies', or a dash against none", () => {
    expect(ratingsRatioText({ agents: 115, enemies: 100 })).toBe('115%');
    expect(ratingsRatioText({ agents: 554, enemies: 112 })).toBe('495%');
    expect(ratingsRatioText({ agents: 1, enemies: 3 })).toBe('33%');
    expect(ratingsRatioText({ agents: 50, enemies: 0 })).toBe('–');
  });

  it('gives that of one person out of the one at Combat start, the share rounded down to one decimal', () => {
    expect(ratingShareText(150, 240)).toBe('150/240 (62.5%)');
    expect(ratingShareText(0, 240)).toBe('0/240 (0.0%)');
    expect(ratingShareText(0, 0)).toBe('0/0');
  });

  it('reads those of the sides as of the last Combat round completed', () => {
    const replay = small();
    expect(ratingsAt(replay, 0)).toEqual({ agents: 500, enemies: 400 });
    expect(ratingsAt(replay, 3)).toEqual({ agents: 500, enemies: 400 });
    expect(ratingsAt(replay, 4)).toEqual({ agents: 450, enemies: 300 });
    expect(ratingsAt(replay, 5)).toEqual({ agents: 440, enemies: 0 });
  });
});

describe('CRPLAY: Shots', () => {
  it('gives an attack the shot of the Weapon it is made with, and a Blow that of a blade', () => {
    // The Weapon of the last Enemy is not one of the Game build.
    expect(small().attacks.map(({ shot }) => shot)).toEqual([
      'rifle',
      'machine_gun',
      'rifle',
      'blade',
      'rifle',
    ]);
    const report = smallReport();
    const [first, ...others] = report.record.attacks;
    const attacks = [{ ...first!, kind: 'blows' as const }, ...others];
    const struck = buildReplay({ ...report, record: { ...report.record, attacks } }, SOURCE);
    expect(struck.attacks[0]?.shot).toBe('blade');
  });

  it('draws the shot of an attack up to four times, and those that hit last', () => {
    expect(volleysOf('rifle', 1, 0)).toEqual([false]);
    expect(volleysOf('rifle', 3, 1)).toEqual([false, false, true]);
    expect(volleysOf('rifle', 40, 40)).toEqual([true, true, true, true]);
    // Something hit, however small a part of all it was.
    expect(volleysOf('rifle', 40, 1).filter(Boolean)).toHaveLength(1);
    expect(volleysOf('rifle', 5, 0)).toEqual([false, false, false, false]);
    // One drawing of a `machine_gun` has five rounds already.
    expect(volleysOf('machine_gun', 5, 2)).toEqual([true]);
  });
});

describe('CRPLAY: the values a figure shows', () => {
  it('holds how everybody is at Combat start and after each attack, the last of a round with what its end changed', () => {
    const { frames } = small();
    expect(frames).toHaveLength(6);
    expect(frames[0]?.[2]).toEqual(stateOf({ armorPoints: 20 }));
    expect(frames[1]?.[2]).toMatchObject({ healthHundredths: 2500, armorPoints: 0 });
    // Somebody the last attack made Ducking gets up again as the round ends.
    expect(frames[3]?.[1]).toEqual(stateOf());
    expect(frames[4]?.[1]).toEqual(stateOf({ exhaustionHundredths: 71 }));
    expect(frames[5]?.[2]).toMatchObject({ healthHundredths: 0, condition: 'dead' });
  });
});

describe('CRPLAY: Playback', () => {
  const settings: PlaybackSettings = { speedMs: 1000, delayMs: 250, overlap: false, instant: false };

  it('finds the Phases and the Combat rounds in the Attack list', () => {
    const replay = small();
    expect(phaseEnd(replay, 0)).toBe(2);
    expect(phaseEnd(replay, 2)).toBe(4);
    expect(roundEnd(replay, 1)).toBe(4);
    expect(roundEnd(replay, 4)).toBe(5);
    expect(phaseStart(replay, 3)).toBe(2);
    expect(phaseStart(replay, 4)).toBe(4);
  });

  it('plays one attack after another, each for the Speed', () => {
    const replay = small();
    const playback = newPlayback();
    playTo(playback, replay, replay.attacks.length, false);
    advance(playback, replay, 16, settings);
    expect(playback.index).toBe(1);
    expect(playback.active).toHaveLength(1);
    advance(playback, replay, 500, settings);
    expect(playback.index).toBe(1);
    expect(settledIndex(playback)).toBe(0);
    advance(playback, replay, 500, settings);
    // The first attack has finished and the second has started in its place.
    expect(playback.index).toBe(2);
    expect(playback.active).toHaveLength(1);
    expect(settledIndex(playback)).toBe(1);
  });

  it('with Attacker mark off, starts each attack where its shot first shows and the next when it ends', () => {
    const replay = small();
    const playback = newPlayback();
    const leads = replay.attacks.map(() => 0.4);
    playTo(playback, replay, replay.attacks.length, false);
    advance(playback, replay, 16, settings, leads);
    expect(playback.active[0]?.t).toBeCloseTo(0.4);
    advance(playback, replay, 500, settings, leads);
    // The first attack, begun 40% of the way in, has ended after 600 ms, and the second has started in its place.
    expect(playback.index).toBe(1);
    advance(playback, replay, 100, settings, leads);
    expect(playback.index).toBe(2);
    expect(settledIndex(playback)).toBe(1);
  });

  it('stops at the target and when every step has finished', () => {
    const replay = small();
    const playback = newPlayback();
    playTo(playback, replay, 1, true);
    advance(playback, replay, 16, settings);
    expect(playback.playing).toBe(true);
    advance(playback, replay, 1000, settings);
    expect(playback.playing).toBe(false);
    expect(playback.index).toBe(1);
    expect(shownRange(playback, replay, false)).toEqual([0, 1]);
  });

  it('with Overlap on, starts the next attack a Delay after the last one started, across Phases', () => {
    const replay = small();
    const playback = newPlayback();
    const overlapping = { ...settings, overlap: true };
    playTo(playback, replay, replay.attacks.length, false);
    advance(playback, replay, 10, overlapping);
    advance(playback, replay, 250, overlapping);
    advance(playback, replay, 250, overlapping);
    // Three attacks play at once, the third of them in the Enemies' phase.
    expect(playback.index).toBe(3);
    expect(playback.active).toHaveLength(3);
    expect(settledIndex(playback)).toBe(0);
  });

  it('with a Delay longer than the Speed, waits out the Delay after an attack has finished', () => {
    const replay = small();
    const playback = newPlayback();
    const slow = { speedMs: 100, delayMs: 1000, overlap: true, instant: false };
    playTo(playback, replay, replay.attacks.length, false);
    advance(playback, replay, 10, slow);
    for (let passed = 0; passed < 200; passed += 100) {
      advance(playback, replay, 100, slow);
    }
    expect(playback.index).toBe(1);
    expect(playback.active).toHaveLength(0);
    expect(playback.playing).toBe(true);
    for (let passed = 0; passed < 800; passed += 100) {
      advance(playback, replay, 100, slow);
    }
    expect(playback.index).toBe(2);
  });

  it('with Instant on, plays a whole Phase as one step', () => {
    const replay = small();
    const playback = newPlayback();
    const instant = { ...settings, instant: true };
    playTo(playback, replay, phaseEnd(replay, 0), true);
    advance(playback, replay, 16, instant);
    expect(playback.active).toEqual([{ a: 0, b: 2, began: 0, t: 0 }]);
    expect(shownRange(playback, replay, true)).toEqual([0, 2]);
    advance(playback, replay, 1000, instant);
    expect(playback.playing).toBe(false);
    expect(shownRange(playback, replay, true)).toEqual([0, 2]);
  });

  it('with Instant on, plays one attack alone when the step stops after it, as the button for one attack does', () => {
    const replay = small();
    const playback = newPlayback();
    const instant = { ...settings, instant: true };
    playTo(playback, replay, 1, true);
    advance(playback, replay, 16, instant);
    expect(playback.active).toEqual([{ a: 0, b: 1, began: 0, t: 0 }]);
    advance(playback, replay, 1000, instant);
    expect(playback.playing).toBe(false);
    expect(shownRange(playback, replay, true)).toEqual([0, 1]);
  });

  it('names a whole Phase at rest after a jump with Instant on', () => {
    const replay = small();
    const playback = newPlayback();
    jumpTo(playback, replay, 2);
    expect(shownRange(playback, replay, true)).toEqual([0, 2]);
    expect(shownRange(playback, replay, false)).toEqual([1, 2]);
  });

  it('plays an attack picked with the slider or in the Attack list from right before it, alone and with its aim line', () => {
    const replay = small();
    const playback = newPlayback();
    playAttack(playback, replay, 4);
    expect(playback.index).toBe(3);
    expect(playback.picked).toBe(true);
    // Instant on still plays the attack alone.
    advance(playback, replay, 16, { ...settings, instant: true });
    expect(playback.active).toEqual([{ a: 3, b: 4, began: 0, t: 0 }]);
    advance(playback, replay, 1000, settings);
    expect(playback.playing).toBe(false);
    expect(playback.index).toBe(4);
    expect(playback.picked).toBe(true);
    // A step button or a pace plays on without the forced aim line.
    playTo(playback, replay, 5, true);
    expect(playback.picked).toBe(false);
    playAttack(playback, replay, 0);
    expect(playback.index).toBe(0);
    expect(playback.playing).toBe(false);
  });

  it('keeps a jump within the Attack list', () => {
    const replay = small();
    const playback = newPlayback();
    jumpTo(playback, replay, 99);
    expect(playback.index).toBe(5);
    jumpTo(playback, replay, -3);
    expect(playback.index).toBe(0);
    expect(shownRange(playback, replay, false)).toEqual([0, 0]);
  });
});

describe('CRPLAY: Transport buttons', () => {
  it('sets the Options of the four paces, slowest first, with one to four arrows', () => {
    expect(
      PACES.map((pace) => [
        pace.name,
        pace.arrows,
        pace.speedMs,
        pace.overlap,
        pace.delayMs,
        pace.instant,
        pace.aimLines,
      ]),
    ).toEqual([
      ['Slow', 1, 2000, false, null, false, true],
      ['Medium', 2, 1500, true, 1000, false, true],
      ['Fast', 3, 1000, true, 250, false, false],
      ['Very fast', 4, 2000, false, null, true, false],
    ]);
  });

  it('plays each pace with its own values, whatever the Options hold', () => {
    expect(PACES.map(paceSettings)).toEqual([
      { speedMs: 2000, delayMs: 2000, overlap: false, instant: false },
      { speedMs: 1500, delayMs: 1000, overlap: true, instant: false },
      { speedMs: 1000, delayMs: 250, overlap: true, instant: false },
      { speedMs: 2000, delayMs: 2000, overlap: false, instant: true },
    ]);
  });
});
