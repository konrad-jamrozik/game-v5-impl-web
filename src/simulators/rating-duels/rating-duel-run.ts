/**
 * CREVAL, Rating duel run: what a run of Rating duels is: who met whom, and who won each of their fights. Nothing here reads
 * a browser.
 */
import type { Attribute } from '../../engine/index.ts';
import type { MomentId } from '../match-ups/match-up.ts';
import type { PassOfRuns } from '../runs/run.ts';
import type { Variant } from '../variants/variant.ts';
import type { Both, DuelEnded, DuelFight, Fighter } from './fighting.ts';
import { ratingDuelOf } from './grounds.ts';

/** CREVAL: the kinds of Items that are judged. */
export const ITEM_KINDS = ['weapons', 'armors', 'explosives'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** What a run can judge: whether every Attribute matters, a kind of Item, or Combatants. */
export const JUDGED_KINDS = ['attributes', ...ITEM_KINDS, 'combatants'] as const;
export type JudgedKind = (typeof JUDGED_KINDS)[number];

/** What two of a run differ in. */
export type Differs =
  /** The first has two levels more in an Attribute. */
  | { readonly kind: 'attributes'; readonly attribute: Attribute }
  /** Each has another Item of a kind, by its identifier. */
  | { readonly kind: ItemKind; readonly first: string; readonly second: string }
  /** They are two different people. */
  | { readonly kind: 'combatants'; readonly moment: MomentId };

/** Two who meet, before they have fought. */
export interface MeetingToCome {
  /** Its number in the run, from 1 on. */
  readonly n: number;
  /** The number of its Rating pair: two Items meet in several ways, e.g. at another level, and are one Rating pair. */
  readonly pair: number;
  readonly differs: Differs;
  readonly first: Fighter;
  readonly second: Fighter;
  /** The Rating duels in which they meet. */
  readonly duels: readonly string[];
  /** How often they meet on each ground, with each part, side, and Combat mode. */
  readonly times: number;
}

/** Two who met, and who won each of their fights. */
export interface Meeting extends MeetingToCome {
  /** Their Combat ratings when they fought; where an Item is judged, those of the two Items. */
  readonly rated: Both;
  /** What came of each of `fightsOf`, in the same order; null for one that was not fought, as the time was up. */
  readonly ended: readonly (DuelEnded | null)[];
}

export interface RatingDuelRun {
  readonly head: {
    readonly id: string;
    /** When it was begun, as an ISO time. */
    readonly begun: string;
    readonly gameBuild: string;
    /** Who had it fought, e.g. "Claude", and what it is to show. */
    readonly by: string;
    readonly why: string;
    /** VARIANT: absent for the game as it is. */
    readonly variant?: Variant;
    /** Absent for what was fought for no Balance pass. */
    readonly pass?: PassOfRuns;
    readonly judges: readonly JudgedKind[];
    /** By which its luck, and the Combatants who are drawn, differ from those of another run. */
    readonly seed: string;
  };
  readonly meetings: readonly Meeting[];
}

/** CREVAL, Rules of every Rating duel: every fight of two who meet: both Combat modes, sides exchanged, and parts too. */
export const fightsOf = (
  { first, second, duels, times, n }: Omit<MeetingToCome, 'differs' | 'pair'>,
  seed: string,
): readonly DuelFight[] =>
  Array.from({ length: times }, (_, at) => at + 1).flatMap((time) =>
    duels.flatMap((duel) =>
      (ratingDuelOf(duel).isUneven === true ? [false, true] : [false]).flatMap((partsExchanged) =>
        (['simultaneous', 'turnBased'] as const).flatMap((mode) =>
          [false, true].map((sidesExchanged) => ({
            duel,
            first,
            second,
            sidesExchanged,
            partsExchanged,
            mode,
            // Each fight has luck of its own, so that many of them tell more than one. Only the two Combat modes share it,
            // which use it in different ways. Never change a seed, because a kept run is shown again by it.
            seed: `${seed}-${n}-${time}-${duel}-${[partsExchanged, sidesExchanged].map(Number).join('')}`,
          })),
        ),
      ),
    ),
  );
