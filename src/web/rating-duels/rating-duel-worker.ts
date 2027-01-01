/// <reference lib="webworker" />
/**
 * CRVIEW, A Rating pair and its fights: a Web Worker that fights single Rating duels again from their seeds, with the same
 * code as the command that fought them, so that the screen never waits; see `rating-duel-fights.ts`.
 */
import type { RulesVariant } from '../../engine/index.ts';
import {
  duelRecording,
  endedOf,
  foughtRatingDuel,
  type DuelEnded,
  type DuelFight,
} from '../../simulators/rating-duels/fighting.ts';
import { areFoughtAlike, type FightAgain } from '../../simulators/rating-duels/still-counts.ts';
import type { TacticalRecording } from '../../simulators/recordings/recording.ts';
import { openArena, type Arena } from '../../simulators/tactics/test-fights.ts';

/** What the Worker is asked, always with the same Variant or, for null, with the game as it is. */
export type RatingDuelAsk = { readonly variant: RulesVariant | null } & (
  | {
      readonly kind: 'watch';
      readonly fight: DuelFight;
      readonly named: Pick<TacticalRecording, 'id' | 'begun'>;
    }
  | { readonly kind: 'alike'; readonly again: readonly FightAgain[] }
);

/** A Rating duel that was fought again: how it is watched, and what came of it. */
export interface DuelWatched {
  readonly recording: TacticalRecording;
  readonly ended: DuelEnded;
}

export type RatingDuelAnswer =
  | { readonly ok: true; readonly told: DuelWatched | boolean }
  | { readonly ok: false; readonly message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let opened: Promise<Arena> | null = null;

function told(arena: Arena, asked: RatingDuelAsk): DuelWatched | boolean {
  if (asked.kind === 'alike') {
    return areFoughtAlike(arena, asked.again);
  }
  const state = foughtRatingDuel(arena, asked.fight);
  return { recording: duelRecording(asked.fight, state, asked.named), ended: endedOf(asked.fight, state) };
}

scope.addEventListener('message', ({ data }: MessageEvent<RatingDuelAsk>) => {
  opened ??= openArena(data.variant);
  void opened
    .then((arena): RatingDuelAnswer => ({ ok: true, told: told(arena, data) }))
    .catch((error: unknown): RatingDuelAnswer => ({
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    }))
    .then((answer) => {
      scope.postMessage(answer);
    });
});
