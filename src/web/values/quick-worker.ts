/// <reference lib="webworker" />
/**
 * VALUES, The Test team: a Web Worker in which one team after the other fights its Quick combats at a Mission site; see
 * `quick-fights.ts`.
 */
import { createCombatTools, type RulesVariant } from '../../engine/index.ts';
import {
  foughtBy,
  type Probe,
  type SiteFight,
  type TeamFought,
} from '../../simulators/values/site-fights.ts';

/** What the Worker is asked: to have a team fight, with a Variant or, for null, with the game as it is. */
export interface ProbeAsk {
  readonly fight: SiteFight;
  readonly probe: Probe;
  readonly variant: RulesVariant | null;
}

export type ProbeAnswer =
  | { readonly ok: true; readonly fought: TeamFought }
  | { readonly ok: false; readonly message: string };

/** The Combats of the Variant that was asked for last, which is the same for many teams. */
let last: { readonly text: string; readonly tools: Parameters<typeof foughtBy>[0] } | null = null;

function toolsOf(variant: RulesVariant | null): Parameters<typeof foughtBy>[0] {
  const text = JSON.stringify(variant);
  if (last?.text !== text) {
    const tools = createCombatTools(variant);
    if (!tools.ok) {
      throw new Error(tools.error.message);
    }
    last = { text, tools: tools.value };
  }
  return last.tools;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.addEventListener('message', ({ data }: MessageEvent<ProbeAsk>) => {
  const { fight, probe, variant } = data;
  let answer: ProbeAnswer;
  try {
    const fought = foughtBy(toolsOf(variant), fight, fight.sought, probe.agents, probe.whole);
    answer = { ok: true, fought };
  } catch (error) {
    answer = { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  scope.postMessage(answer);
});
