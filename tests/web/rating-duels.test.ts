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
  gdrsOfVariant,
  tacticalSetupSeedOf,
} from '../../src/engine/index.ts';
import { pricesOf, ratingOfItem } from '../../src/simulators/match-ups/comparing.ts';
import { builtMeetings } from '../../src/simulators/rating-duels/building.ts';
import {
  attributesChecked,
  combatantsCompared,
  itemsByPrice,
  itemsByRating,
} from '../../src/simulators/rating-duels/comparing.ts';
import {
  endedOf,
  foughtRatingDuel,
  type DuelEnded,
  type DuelFight,
  type Fighter,
} from '../../src/simulators/rating-duels/fighting.ts';
import { RATING_DUELS } from '../../src/simulators/rating-duels/grounds.ts';
import {
  JUDGED_KINDS,
  fightsOf,
  type JudgedKind,
  type Meeting,
  type RatingDuelRun,
} from '../../src/simulators/rating-duels/rating-duel-run.ts';
import { countedOf } from '../../src/simulators/rating-duels/still-counts.ts';
import { openArena } from '../../src/simulators/tactics/test-fights.ts';
import { ok } from '../helpers/engine.ts';

const GAME = ok(gdrsOfVariant(null));
const SEED = 'test';
const FEW = { attributes: 1, items: 1, pairs: 10 };

const fighter: Fighter = {
  attributes: allAt(500),
  weapon: 'rifle',
  armor: 'ballistic_vest',
  explosives: { frag_grenade: 1 },
};

/** A run in which each fight ended as `won` says for its first Combatant. */
function runOf(
  judges: readonly JudgedKind[],
  won: (meeting: Meeting, fight: DuelFight) => DuelEnded['won'],
): RatingDuelRun {
  return {
    head: { id: 'k3f9', begun: '', gameBuild: '', by: '', why: '', judges, seed: SEED },
    meetings: builtMeetings(GAME, judges, FEW, SEED).map((meeting) => ({
      ...meeting,
      ended: fightsOf(meeting, SEED).map((fight) => ({ won: won(meeting, fight), time: 1 })),
    })),
  };
}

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
    const winsBy = (isRight: boolean): RatingDuelRun =>
      runOf(['weapons'], ({ differs }) =>
        differs.kind === 'weapons' &&
        ratingOf('weapons', differs.first) > ratingOf('weapons', differs.second) === isRight
          ? 1
          : 0,
      );
    expect(itemsByRating(winsBy(true), 'weapons', GAME).filter(({ fails }) => fails)).toEqual([]);
    const wrong = itemsByRating(winsBy(false), 'weapons', GAME);
    expect(wrong.length).toBeGreaterThan(0);
    expect(wrong.every(({ fails, isSure }) => fails && isSure)).toBe(true);
  });

  it('judges by the price only what a Player can buy', () => {
    const prices = pricesOf('weapons', GAME);
    const pairs = itemsByPrice(
      runOf(['weapons'], () => 0.5),
      'weapons',
      GAME,
    );
    expect(pairs.length).toBeGreaterThan(0);
    for (const { better, other } of pairs) {
      expect(prices.get(better)).toBeGreaterThan(prices.get(other)!);
    }
  });

  it('is in which of them an Attribute helps', () => {
    const run = runOf(['attributes'], ({ differs }, { duel, sidesExchanged }) =>
      (differs.kind === 'attributes' && differs.attribute === 'stealth' && duel === 'creeping') ||
      sidesExchanged
        ? 1
        : 0,
    );
    const helps = attributesChecked({
      ...run,
      // So often that chance does not explain it.
      meetings: run.meetings.flatMap((meeting) => Array.from({ length: 20 }, () => meeting)),
    }).filter(({ helpsIn }) => helpsIn.length > 0);
    expect(helps.map(({ attribute, helpsIn }) => [attribute, helpsIn])).toEqual([['stealth', ['creeping']]]);
  });

  it('is that Combatants are rated wrongly where the one rated higher wins no more than the other', () => {
    const groups = combatantsCompared(
      runOf(['combatants'], () => 0.5),
      GAME,
    );
    expect(groups.map(({ fails }) => fails)).toEqual([false, true, true, true, true]);
  });

  it('no longer counts for two of whom a value has changed', () => {
    const run = runOf(['weapons'], () => 1);
    const counted = countedOf(run, { values: { 'weapons.shotgun': { base_weapon_damage: 1 } } });
    const hasShotgun = ({ first, second }: Meeting): boolean =>
      [first.weapon, second.weapon].includes('shotgun');
    expect(run.meetings.some(hasShotgun)).toBe(true);
    expect(counted.meetings).toEqual(run.meetings.filter((meeting) => !hasShotgun(meeting)));
  });
});
