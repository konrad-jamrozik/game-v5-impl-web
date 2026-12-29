/** The Autopilot AIs this Game build offers. */
import type { AutopilotAi } from '../engine/player-api.ts';
import { createBasicAutopilotAi } from './basic/basic-autopilot-ai.ts';
import { BASIC_AI_THRESHOLDS, type BasicAiThresholds } from './basic/tuning.ts';

export { createBasicAutopilotAi } from './basic/basic-autopilot-ai.ts';
export { makePlan } from './basic/strategy.ts';
export {
  BASIC_AI_THRESHOLDS,
  TUNING_PARAMETERS,
  type BasicAiThresholds,
  type TuningParameter,
} from './basic/tuning.ts';

/** The same Autopilot AIs with other Tuning parameters, for a simulator that tries them out. */
export const autopilotAisWith = (thresholds: BasicAiThresholds): AutopilotAi[] => [
  createBasicAutopilotAi(thresholds),
];

export const AUTOPILOT_AIS: readonly AutopilotAi[] = autopilotAisWith(BASIC_AI_THRESHOLDS);
