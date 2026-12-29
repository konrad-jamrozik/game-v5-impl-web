/** The Autopilot AIs this Game build offers. */
import type { AutopilotAi } from '../engine/player-api.ts';
import { createBasicAutopilotAi } from './basic/basic-autopilot-ai.ts';

export { createBasicAutopilotAi } from './basic/basic-autopilot-ai.ts';
export { makePlan } from './basic/strategy.ts';
export { BASIC_AI_THRESHOLDS, type BasicAiThresholds } from './basic/tuning.ts';

export const AUTOPILOT_AIS: readonly AutopilotAi[] = [createBasicAutopilotAi()];
