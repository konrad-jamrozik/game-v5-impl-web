/// <reference lib="webworker" />
/** QCOMBAT, Odds of a Mission: a Web Worker that fights a part of the Quick combats; see `odds-fights.ts`. */
import type { RulesVariant } from '../../engine/index.ts';
import { foughtForOdds, type OddsSetup, type QuickPart } from '../../simulators/odds.ts';
import { answerWith } from '../worker-tools.ts';

/** What the Worker is asked: to have two sides fight, with a Variant or, for null, with the game as it is. */
export interface OddsAsk {
  readonly setup: OddsSetup;
  readonly part: QuickPart;
  readonly variant: RulesVariant | null;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.addEventListener('message', ({ data: { setup, part, variant } }: MessageEvent<OddsAsk>) => {
  scope.postMessage(answerWith(variant, (tools) => foughtForOdds(tools, setup, part)));
});
