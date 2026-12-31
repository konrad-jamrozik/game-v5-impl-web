/**
 * VALUES, What follows from the values, Agents: for how long an Agent works, rests, and recovers, and how fast they get
 * better. The rules of a Campaign are asked Turn after Turn, so none of them is written here once more. Nothing here reads
 * a browser.
 */
import {
  applyWorkExhaustion,
  isFitForWork,
  levelAfter,
  levelAfterMissions,
  missionExhaustion,
  mostHealthOf,
  recoverAgent,
  recoveryTurnsRemaining,
  upgradedRates,
  workCapacity,
  type GdrCatalog,
} from '../../engine/index.ts';

/** What does not come about within so many Turns, or so many Missions, counts as never. */
const MOST = 10_000;

/** After how many times something has come about, asked after the first, the second, and so on; null for never. */
export function countUntil(hasComeAbout: (count: number) => boolean): number | null {
  for (let count = 1; count <= MOST; count += 1) {
    if (hasComeAbout(count)) {
      return count;
    }
  }
  return null;
}

/** An Agent on Standby who has nothing left to recover from but their exhaustion. */
const tiredBy = (exhaustion: number): Parameters<typeof recoverAgent>[0] => ({
  assignment: { kind: 'Standby' },
  status: 'AtAssignment',
  healthLostHundredths: 0,
  exactExhaustionHundredths: 100 * exhaustion,
});

/** After how many Missions the level of an Agent is told. */
const MISSIONS_TOLD = [1, 4, 10, 25] as const;

/** What the values of the Agents, of their Attributes, and of their Recovery come to for an average new Agent. */
export interface AgentAnswers {
  /** The Work capacity, in percent, at each exhaustion from 0 to 100. */
  readonly workCapacity: readonly number[];
  /** For how many Turns in a row a rested Agent works on Contracting; null where they never tire of it. */
  readonly contractingTurns: number | null;
  /** The Turns until nothing is left of the exhaustion that a Mission in which nobody was killed brings. */
  readonly restAfterMission: number | null;
  /** The Turns until somebody who has worked for as long as they can may work again. */
  readonly restAfterWork: number | null;
  /** The Turns on Recovery for somebody who has lost half of their Health, or nearly all of it. */
  readonly recoveryFromHalf: number;
  readonly recoveryFromNearlyAll: number;
  /** The level of an average new Agent, in hundredths. */
  readonly newLevel: number;
  /** How many Turns of Training, all of them with a gain, and how many Missions bring an average new Agent to the next level. */
  readonly trainingToNextLevel: number | null;
  readonly missionsToNextLevel: number | null;
  /** The level of an average new Agent after some Missions, in hundredths. */
  readonly levelsAfter: readonly { readonly missions: number; readonly level: number }[];
}

/** What the values of a game come to for its Agents, before the Agency buys any Upgrade. */
export function agentAnswers(gdrs: GdrCatalog): AgentAnswers {
  const { agentParameters, attributeParameters, recoveryParameters, tacticalCombatParameters } = gdrs;
  const { level } = gdrs.agentArchetype;
  const most = mostHealthOf(tacticalCombatParameters, level);
  const rates = upgradedRates(agentParameters, recoveryParameters, gdrs.upgrades, {});
  /** The Turns of rest until something holds for somebody who starts with an exhaustion. */
  const restUntil = (
    exhaustion: number,
    isRested: (agent: ReturnType<typeof tiredBy>) => boolean,
  ): number | null => {
    const agent = tiredBy(exhaustion);
    return isRested(agent)
      ? 0
      : countUntil(() => {
          recoverAgent(agent, rates, most);
          return isRested(agent);
        });
  };
  const recovery = (healthLost: number): number =>
    recoveryTurnsRemaining(healthLost, most, rates.healthRecoveryPctHundredths);
  const working = tiredBy(0);
  return {
    workCapacity: Array.from({ length: 101 }, (_, exhaustion) => workCapacity(exhaustion, agentParameters)),
    contractingTurns: countUntil(() =>
      applyWorkExhaustion(working, agentParameters.exhaustionPerContractingTurn, agentParameters),
    ),
    restAfterMission: restUntil(
      missionExhaustion(0, 1, agentParameters),
      ({ exactExhaustionHundredths }) => exactExhaustionHundredths === 0,
    ),
    restAfterWork: restUntil(agentParameters.exhaustionWorkLimit, (agent) =>
      isFitForWork(agent, agentParameters),
    ),
    recoveryFromHalf: recovery(most / 2),
    recoveryFromNearlyAll: recovery(most - 1),
    newLevel: level,
    trainingToNextLevel: countUntil(
      (turns) => levelAfter(attributeParameters, level, rates.trainingPoints * turns) >= level + 100,
    ),
    missionsToNextLevel: countUntil(
      (missions) => levelAfterMissions(attributeParameters, level, missions) >= level + 100,
    ),
    levelsAfter: MISSIONS_TOLD.map((missions) => ({
      missions,
      level: levelAfterMissions(attributeParameters, level, missions),
    })),
  };
}
