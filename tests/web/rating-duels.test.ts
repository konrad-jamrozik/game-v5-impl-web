/**
 * Tests of CREVAL: that each Rating duel of the list can be fought and watched again, that nothing but what is judged
 * differs between the two, and what is told of fights that were won and lost. Made-up results serve for the last, since no
 * Balancing run is played for a test.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  ATTRIBUTES,
  COMBAT_MODES,
  allAt,
  decodeTacticalSetupSeed,
  encodeTacticalSetupSeed,
  fightAgain,
  tacticalSetupSeedOf,
} from '../../src/engine/index.ts';
import { pricesOf, ratingOfItem } from '../../src/simulators/match-ups/comparing.ts';
import { builtMeetings } from '../../src/simulators/rating-duels/building.ts';
import {
  attributesChecked,
  combatantsCompared,
  itemsByPrice,
  itemsByRating,
  judgedBy,
} from '../../src/simulators/rating-duels/comparing.ts';
import { ratedHigher, seenFrom, shareOf } from '../../src/simulators/rating-duels/counting.ts';
import { dimensionsOf, groupsOf } from '../../src/simulators/rating-duels/dimensions.ts';
import {
  endedOf,
  foughtRatingDuel,
  type DuelFight,
  type Fighter,
} from '../../src/simulators/rating-duels/fighting.ts';
import { RATING_DUELS } from '../../src/simulators/rating-duels/grounds.ts';
import { outOfOrder } from '../../src/simulators/rating-duels/out-of-order.ts';
import {
  JUDGED_KINDS,
  fightsOf,
  type MeetingToCome,
} from '../../src/simulators/rating-duels/rating-duel-run.ts';
import {
  addressOfDuels,
  duelsByAddress,
  nameOfPair,
  ratingPairsOf,
  type RatingPair,
} from '../../src/simulators/rating-duels/rating-pairs.ts';
import { countingWith } from '../../src/simulators/rating-duels/still-counts.ts';
import { openArena } from '../../src/simulators/tactics/test-fights.ts';
import { ok } from '../helpers/engine.ts';
import { FEW, GAME, SEED, runOf } from '../helpers/rating-duel-runs.ts';

const BY_GAME = judgedBy(GAME);

const fighter: Fighter = {
  attributes: allAt(500),
  weapon: 'rifle',
  armor: 'ballistic_vest',
  explosives: { frag_grenade: 1 },
};

const pairsOf = (...of: Parameters<typeof runOf>): readonly RatingPair[] => ratingPairsOf(runOf(...of));

describe('CREVAL: a Rating duel', () => {
  it.each(COMBAT_MODES)('is decided on every ground, and can be watched again, %s', async (mode) => {
    const arena = await openArena();
    for (const { id } of RATING_DUELS) {
      const fight: DuelFight = {
        duel: id,
        first: fighter,
        second: fighter,
        sidesExchanged: false,
        partsExchanged: false,
        mode,
        seed: SEED,
      };
      const state = foughtRatingDuel(arena, fight);
      expect(state.outcome, id).not.toBeNull();
      const text = encodeTacticalSetupSeed(ok(tacticalSetupSeedOf(state)));
      const again = ok(fightAgain(ok(decodeTacticalSetupSeed(text)), { until: state.time }));
      expect(again.log, id).toEqual(state.log);
      const { won } = endedOf(fight, state);
      expect(endedOf({ ...fight, sidesExchanged: true }, state).won).toBe(1 - won);
    }
  });

  it('is fought equally often from each side and with each part, in both Combat modes', () => {
    for (const meeting of builtMeetings(GAME, JUDGED_KINDS, FEW, SEED)) {
      const fights = fightsOf(meeting, SEED);
      const shareOf = (holds: (fight: DuelFight) => boolean, of = fights): number =>
        of.filter(holds).length / of.length;
      expect(shareOf(({ sidesExchanged }) => sidesExchanged)).toBe(0.5);
      expect(shareOf(({ mode }) => mode === 'turnBased')).toBe(0.5);
      for (const { id, isUneven } of RATING_DUELS) {
        const own = fights.filter(({ duel }) => duel === id);
        if (isUneven === true && own.length > 0) {
          expect(shareOf(({ partsExchanged }) => partsExchanged, own)).toBe(0.5);
        }
      }
    }
  });

  it('is fought by two who differ only in what is judged', () => {
    for (const { differs, first, second } of builtMeetings(GAME, JUDGED_KINDS, FEW, SEED)) {
      const parts = Object.keys(first) as (keyof Fighter)[];
      const different = parts.filter((part) => JSON.stringify(first[part]) !== JSON.stringify(second[part]));
      if (differs.kind === 'attributes') {
        expect(different).toEqual(['attributes']);
        expect(ATTRIBUTES.filter((each) => first.attributes[each] !== second.attributes[each])).toEqual([
          differs.attribute,
        ]);
      } else if (differs.kind !== 'combatants') {
        expect(different).toEqual([differs.kind === 'explosives' ? 'explosives' : differs.kind.slice(0, -1)]);
      }
    }
  });
});

describe('CREVAL: what Rating duels tell', () => {
  const ratingOf = (kind: 'weapons', item: string): number => ratingOfItem(kind, item, GAME) ?? 0;

  it('is that no Item is rated wrongly where the one rated higher always wins, and that all are where it never does', () => {
    const winsBy = (isRight: boolean): readonly RatingPair[] =>
      pairsOf(['weapons'], ({ differs }) =>
        differs.kind === 'weapons' &&
        ratingOf('weapons', differs.first) > ratingOf('weapons', differs.second) === isRight
          ? 1
          : 0,
      );
    expect(itemsByRating(winsBy(true), 'weapons', BY_GAME).filter(({ fails }) => fails)).toEqual([]);
    const wrong = itemsByRating(winsBy(false), 'weapons', BY_GAME);
    expect(wrong.length).toBeGreaterThan(0);
    expect(wrong.every(({ fails, isSure }) => fails && isSure)).toBe(true);
  });

  it('is that an Item is rated wrongly where each of the two wins exactly half, however that is spread over the Rating duels', () => {
    // In the computer, 6, 20, and 10 of 24 fights come to a little more than a half.
    const wins = new Map([
      ['near', 6],
      ['middle', 20],
      ['far', 10],
    ]);
    const fought = new Map<string, number>();
    const pairs = pairsOf(['weapons'], ({ pair }, { duel }) => {
      const key = `${pair} ${duel}`;
      const before = fought.get(key) ?? 0;
      fought.set(key, before + 1);
      return before < wins.get(duel.replace(/^.*-/u, ''))! ? 1 : 0;
    });
    const compared = itemsByRating(pairs, 'weapons', BY_GAME);
    expect(compared.length).toBeGreaterThan(0);
    expect(compared.filter(({ share, fails }) => share.won !== 0.5 || !fails)).toEqual([]);
  });

  it('judges by the price only what a Player can buy', () => {
    const prices = pricesOf('weapons', GAME);
    const pairs = itemsByPrice(
      pairsOf(['weapons'], () => 0.5),
      'weapons',
      BY_GAME,
    );
    expect(pairs.length).toBeGreaterThan(0);
    for (const { better, other } of pairs) {
      expect(prices.get(better)).toBeGreaterThan(prices.get(other)!);
    }
  });

  it('is in which of them an Attribute helps', () => {
    const pairs = pairsOf(
      ['attributes'],
      ({ differs }, { duel, sidesExchanged }) =>
        (differs.kind === 'attributes' && differs.attribute === 'stealth' && duel === 'creeping') ||
        sidesExchanged
          ? 1
          : 0,
      // So often that chance does not explain it.
      { ...FEW, attributes: 20 },
    );
    const helps = attributesChecked(pairs).filter(({ helpsIn }) => helpsIn.length > 0);
    expect(helps.map(({ attribute, helpsIn }) => [attribute, helpsIn])).toEqual([['stealth', ['creeping']]]);
  });

  it('is that Combatants are rated wrongly where the one rated higher wins no more than the other', () => {
    const groups = combatantsCompared(
      pairsOf(['combatants'], () => 0.5),
      BY_GAME,
    );
    expect(groups.map(({ fails }) => fails)).toEqual([false, true, true, true, true]);
  });

  it('no longer counts for two of whom a value has changed', () => {
    const run = runOf(['weapons'], () => 1);
    const counts = countingWith(run, { values: { 'weapons.shotgun': { base_weapon_damage: 1 } } });
    const hasShotgun = ({ first, second }: MeetingToCome): boolean =>
      [first.weapon, second.weapon].includes('shotgun');
    expect(run.meetings.some(hasShotgun)).toBe(true);
    expect(run.meetings.filter(counts)).toEqual(run.meetings.filter((meeting) => !hasShotgun(meeting)));
  });

  it('is what is out of order, and for what the Combat rating counts a difference too much or too little', () => {
    // Whoever has more Stealth wins, whatever else they have.
    const pairs = pairsOf(
      ['combatants'],
      ({ first, second }) => (first.attributes.stealth > second.attributes.stealth ? 1 : 0),
      { ...FEW, pairs: 100 },
    );
    const [surest] = outOfOrder(pairs, BY_GAME);
    expect(surest).toMatchObject({ what: 'worth', worth: { id: 'stealth', isOff: true } });
  });
});

describe('CREVAL: a Rating pair', () => {
  it('is two Items in all ways in which they met, and two Combatants who met', () => {
    const run = runOf(['weapons', 'combatants'], () => 1);
    const pairs = ratingPairsOf(run);
    expect(pairs.reduce((sum, { fights }) => sum + fights.length, 0)).toBe(
      run.meetings.reduce((sum, { ended }) => sum + ended.length, 0),
    );
    for (const { differs, fights } of pairs) {
      expect(new Set(fights.map(({ n }) => n)).size).toBe(fights.length);
      const own = pairs.filter((each) => JSON.stringify(each.differs) === JSON.stringify(differs));
      expect(own.length === 1 || differs.kind === 'combatants').toBe(true);
    }
  });

  it('is found again by its name in an address', () => {
    const named = duelsByAddress(
      new URL(addressOfDuels(nameOfPair('2027-01-01_1200-k3f9', 12)), 'http://x').hash,
    );
    expect(named).toEqual({ run: 'r-k3f9', pair: 12, fight: null });
    expect(duelsByAddress('#run=k3f9-7')).toBeNull();
  });

  it('is counted for each of the two so that both together won all, whatever they are put into groups by', () => {
    const pairs = pairsOf(JUDGED_KINDS, (_, { sidesExchanged, mode }) =>
      sidesExchanged && mode === 'turnBased' ? 1 : 0,
    );
    const ratings = BY_GAME.ratingsOf;
    for (const kind of JUDGED_KINDS) {
      const own = pairs.filter(({ differs }) => differs.kind === kind);
      const fights = seenFrom(own, ratings, 'each');
      expect(shareOf(fights)?.won).toBeCloseTo(0.5);
      expect(shareOf(seenFrom(own, ratings, ratedHigher))?.fought).toBeLessThanOrEqual(fights.length / 2);
      for (const dimension of dimensionsOf(kind, GAME)) {
        const groups = groupsOf(fights, dimension);
        expect(
          groups.reduce((sum, group) => sum + group.fights.length, 0),
          `${kind} by ${dimension.id}`,
        ).toBe(fights.length);
      }
    }
  });
});
