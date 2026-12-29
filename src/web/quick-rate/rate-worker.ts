/// <reference lib="webworker" />
/** QCOMBAT, Quick win rate: a Web Worker that fights a part of the Quick combats; see `rate-fights.ts`. */
import type { RulesVariant } from '../../engine/index.ts';
import { foughtForRate, type RateSetup, type QuickPart } from '../../simulators/quick-rate.ts';
import { answerWith } from '../worker-tools.ts';

/** What the Worker is asked: to have two sides fight, with a Variant or, for null, with the game as it is. */
export interface RateAsk {
  readonly setup: RateSetup;
  readonly part: QuickPart;
  readonly variant: RulesVariant | null;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.addEventListener('message', ({ data: { setup, part, variant } }: MessageEvent<RateAsk>) => {
  scope.postMessage(answerWith(variant, (tools) => foughtForRate(tools, setup, part)));
});
