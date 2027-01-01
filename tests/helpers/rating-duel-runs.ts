/** Rating duel runs with made-up results, since no Balancing run is played for a test. */
import { gdrsOfVariant } from '../../src/engine/index.ts';
import { builtMeetings, type Amount } from '../../src/simulators/rating-duels/building.ts';
import type { DuelEnded, DuelFight } from '../../src/simulators/rating-duels/fighting.ts';
import {
  fightsOf,
  type JudgedKind,
  type MeetingToCome,
  type RatingDuelRun,
} from '../../src/simulators/rating-duels/rating-duel-run.ts';
import { ratingsOf } from '../../src/simulators/rating-duels/ratings.ts';
import { ok } from './engine.ts';

export const GAME = ok(gdrsOfVariant(null));
export const SEED = 'test';
export const FEW: Amount = { attributes: 1, items: 1, pairs: 10 };

type WonBy = (meeting: MeetingToCome, fight: DuelFight) => DuelEnded['won'];

/** A run in which each fight ended as `won` says for its first Combatant. */
export function runOf(judges: readonly JudgedKind[], won: WonBy, amount = FEW): RatingDuelRun {
  return {
    head: { id: 'k3f9', begun: '', gameBuild: '', by: '', why: '', judges, seed: SEED },
    meetings: builtMeetings(GAME, judges, amount, SEED).map((meeting) => ({
      ...meeting,
      rated: ratingsOf(meeting, GAME),
      ended: fightsOf(meeting, SEED).map((fight) => ({
        won: won(meeting, fight),
        time: 1,
        attacked: 0,
        shots: [2, 1],
        hits: [1, 0],
        health: [100, 0],
      })),
    })),
  };
}
