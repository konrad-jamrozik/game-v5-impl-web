/// <reference lib="webworker" />
/**
 * VALUES, The Test team: a Web Worker in which one team after the other fights its Quick combats at a Mission site; see
 * `quick-fights.ts`.
 */
import type { RulesVariant } from '../../engine/index.ts';
import { foughtBy, type Probe, type SiteFight } from '../../simulators/values/site-fights.ts';
import { answerWith } from '../worker-tools.ts';

/** What the Worker is asked: to have a team fight, with a Variant or, for null, with the game as it is. */
export interface ProbeAsk {
  readonly fight: SiteFight;
  readonly probe: Probe;
  readonly variant: RulesVariant | null;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.addEventListener('message', ({ data: { fight, probe, variant } }: MessageEvent<ProbeAsk>) => {
  scope.postMessage(
    answerWith(variant, (tools) => foughtBy(tools, fight, fight.sought, probe.agents, probe.whole)),
  );
});
