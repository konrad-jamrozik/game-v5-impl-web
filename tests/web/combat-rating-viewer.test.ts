/**
 * Tests of CRVIEW, the Combat rating viewer: that each usual question asks for something that there is, that what is chosen is
 * kept and lets go of the Rating pairs of another run, that whatever is out of order shows with just its fights, and that the
 * groups of the table and the axes of the charts leave nothing out. Made-up results serve for all of it. That the screen shows
 * what a command has fought is tested in `e2e/combat-rating-viewer.spec.ts`.
 */
import { describe, expect, it } from 'vite-plus/test';
import { gdrsOfVariant } from '../../src/engine/index.ts';
import { judgedAsReported, judgedBy } from '../../src/simulators/rating-duels/comparing.ts';
import { seenFrom } from '../../src/simulators/rating-duels/counting.ts';
import { outOfOrder } from '../../src/simulators/rating-duels/out-of-order.ts';
import { JUDGED_KINDS, type JudgedKind } from '../../src/simulators/rating-duels/rating-duel-run.ts';
import { ratingPairsOf } from '../../src/simulators/rating-duels/rating-pairs.ts';
import { moreScale, ratioScale, wonScale, type Scale } from '../../src/web/rating-duels/charts.ts';
import { callsOf, watchedText } from '../../src/web/rating-duels/lines.ts';
import {
  ONLY_PAIRS,
  askedOf,
  notLeftOut,
  optionsFor,
  shownOf,
  usualQuestions,
  viewerOptionsOf,
  type ViewerOptions,
} from '../../src/web/rating-duels/options.ts';
import { rowsShown } from '../../src/web/rating-duels/rows.ts';
import { ok } from '../helpers/engine.ts';
import { GAME, runOf } from '../helpers/rating-duel-runs.ts';

const BY_GAME = judgedBy(GAME);
/** A run in which nobody is better than anybody else, whatever they have. */
const EVEN = ratingPairsOf(runOf(JUDGED_KINDS, () => 0.5));
const ofKind = (kind: JudgedKind) => EVEN.filter(({ differs }) => differs.kind === kind);

describe('CRVIEW: what is asked', () => {
  it.each(JUDGED_KINDS)('is by each usual question something that there is, %s', (kind) => {
    for (const { name, asked } of usualQuestions(kind).flatMap(({ questions }) => questions)) {
      const { wins, groups, lines, only } = askedOf(asked, kind, GAME);
      expect([wins.id, groups.map(({ id }) => id), lines?.id ?? ''], name).toEqual([
        asked.wins,
        asked.groups,
        asked.lines,
      ]);
      for (const { dimension, values } of only) {
        expect(
          dimension.values.map(({ id }) => id),
          name,
        ).toEqual(expect.arrayContaining([...values]));
      }
    }
  });

  it('is kept as it was, but for the Rating pairs of another run', () => {
    const options: ViewerOptions = {
      run: 'k3f9',
      asReported: true,
      tab: 'weapons',
      pair: 12,
      pairsOf: 'k3f9',
      asked: {
        weapons: {
          wins: 'price',
          groups: ['item', 'distance'],
          lines: 'mode',
          only: { distance: ['far'], [ONLY_PAIRS]: ['12'] },
        },
      },
    };
    const kept = viewerOptionsOf(JSON.stringify(options));
    expect(kept).toEqual(options);
    expect(optionsFor(kept, 'k3f9')).toEqual(options);
    expect(optionsFor(kept, 'aaaa')).toMatchObject({
      pair: null,
      asked: { weapons: { only: { distance: ['far'] } } },
    });
    expect(optionsFor(kept, 'aaaa').asked.weapons?.only).not.toHaveProperty(ONLY_PAIRS);
    expect(viewerOptionsOf('no JSON')).toEqual(viewerOptionsOf(''));
  });

  it('is for whatever is out of order just its own fights', () => {
    const all = outOfOrder(EVEN, BY_GAME);
    expect(new Set(all.map(({ what }) => what)).size).toBeGreaterThan(3);
    for (const each of all) {
      const { tab, pair, asked } = shownOf(each);
      expect(tab, each.what).not.toBe('run');
      const own = askedOf(asked, tab as JudgedKind, GAME);
      const fights = notLeftOut(seenFrom(ofKind(tab as JudgedKind), BY_GAME.ratingsOf, own.wins.whose), own);
      expect(fights.length, each.what).toBeGreaterThan(0);
      if (pair !== null) {
        expect(new Set(fights.map(({ of }) => of.pair.n))).toEqual(new Set([pair]));
      }
    }
  });
});

describe('CRVIEW: what shows', () => {
  it.each(JUDGED_KINDS)(
    'is every fight once, in groups that open down to a single Rating pair, %s',
    (kind) => {
      for (const { name, asked } of usualQuestions(kind).flatMap(({ questions }) => questions)) {
        const own = askedOf(asked, kind, GAME);
        const fights = notLeftOut(seenFrom(ofKind(kind), BY_GAME.ratingsOf, own.wins.whose), own);
        const open = new Set<string>();
        const known = new Map();
        const rows = () => rowsShown(fights, own.groups, open, null, GAME, known);
        for (let before = -1; before < open.size;) {
          before = open.size;
          for (const { path, opens } of rows()) {
            if (opens) {
              open.add(path);
            }
          }
        }
        const last = rows().filter(({ opens }) => !opens);
        expect(
          last.every(({ pair }) => pair !== null),
          name,
        ).toBe(true);
        expect(
          last.reduce((sum, { counted }) => sum + counted.fought, 0),
          name,
        ).toBe(fights.length);
      }
    },
  );

  it.each<readonly [string, Scale, readonly number[]]>([
    ['of Combat ratings that are close', ratioScale([1.04, 1.8]), [1, 1.04, 1.8]],
    ['of Combat ratings that are far apart', ratioScale([0.5, 14]), [0.5, 1, 14]],
    ['of wins', wonScale([0.36, 0.88]), [0.36, 0.5, 0.88]],
    ['of how many more are won', moreScale([-0.3, 0.1]), [-0.3, 0, 0.1]],
  ])('lies on an axis that reaches it and has its marks from end to end, %s', (_, { at, ticks }, values) => {
    for (const place of [...values.map(at), ...ticks.map((tick) => tick.at)]) {
      expect(place).toBeGreaterThanOrEqual(0);
      expect(place).toBeLessThanOrEqual(1);
    }
    const marks = ticks.map((tick) => tick.at);
    expect(Math.min(...marks)).toBeLessThan(0.2);
    expect(Math.max(...marks)).toBeGreaterThan(0.8);
  });

  it('is judged by the formula of today, or as it was reported', () => {
    const meeting = ofKind('weapons').flatMap(({ meetings }) => meetings)[0]!;
    const { weapon } = meeting.first;
    const tried = ok(
      gdrsOfVariant({ name: 'x', values: { [`weapons.${weapon}`]: { combat_rating: 1000 } } }),
    );
    expect(judgedBy(tried).ratingsOf(meeting)[0]).toBeGreaterThan(meeting.rated[0]);
    expect(judgedAsReported(tried).ratingsOf(meeting)).toEqual(meeting.rated);
  });

  it('names whoever is on the Agents’ side first in a fight that is watched', () => {
    const pair = ofKind('weapons')[0]!;
    const fought = (sidesExchanged: boolean) =>
      pair.fights.find(({ fight }) => fight.sidesExchanged === sidesExchanged)!;
    const [first, second] = callsOf(pair, [1, 2], GAME).map((call) => call.replace('The one with the ', ''));
    expect(watchedText(pair, fought(false), GAME)).toBe(`${first} against ${second}`);
    expect(watchedText(pair, fought(true), GAME)).toBe(`${second} against ${first}`);
  });
});
