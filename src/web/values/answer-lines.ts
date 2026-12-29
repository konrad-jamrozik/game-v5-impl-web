/**
 * VALUES, What follows from the values: the answers of each tab as lines for a reader, each with its question. What they say
 * is worked out in `src/simulators/values/`. Nothing here reads a browser.
 */
import type { GdrCatalog } from '../../engine/index.ts';
import type { AgentAnswers } from '../../simulators/values/agents.ts';
import type { EconomyAnswers } from '../../simulators/values/economy.ts';
import type { FactionForecast, TurnsForecast } from '../../simulators/values/factions.ts';
import type { LeadAnswers } from '../../simulators/values/leads.ts';
import { groupDigits, signedNumber } from '../format.ts';

export interface AnswerLine {
  /** Names it for a test. */
  readonly key: string;
  readonly question: string;
  readonly answer: string;
  /** What else is to be known of it, for a tooltip. */
  readonly note?: string;
}

/** A number with so many decimals at most. */
export const rounded = (value: number, decimals = 1): number => Number(value.toFixed(decimals));
export const roundedText = (value: number, decimals = 1): string => groupDigits(rounded(value, decimals));
/** A share, from 0 to 1, in percent. */
export const shareText = (share: number, decimals = 0): string => `${roundedText(100 * share, decimals)}%`;

/** So many Turns, where nobody knows of null whether it ever comes to an end. */
const turnsText = (turns: number | null, never = 'Never'): string =>
  turns === null ? never : `${roundedText(turns)} ${turns === 1 ? 'Turn' : 'Turns'}`;
const levelText = (level: number): string => String(rounded(level / 100, 2));

export const agentLines = (answers: AgentAnswers): readonly AnswerLine[] => [
  {
    key: 'contracting',
    question: 'Contracting in a row until they are too tired',
    answer: turnsText(answers.contractingTurns, 'They never tire'),
  },
  {
    key: 'rest-mission',
    question: 'Rest after a Mission',
    answer: turnsText(answers.restAfterMission),
    note: 'On Standby, until nothing is left of the exhaustion of a Mission in which no Agent was Killed',
  },
  {
    key: 'rest-work',
    question: 'Rest after they have worked for as long as they can',
    answer: turnsText(answers.restAfterWork),
    note: 'On Standby, until they may start to work again',
  },
  {
    key: 'recovery-half',
    question: 'Recovery of somebody who has lost half of their Health',
    answer: turnsText(answers.recoveryFromHalf),
  },
  {
    key: 'recovery-all',
    question: 'Recovery of somebody who has lost nearly all of their Health',
    answer: turnsText(answers.recoveryFromNearlyAll),
  },
  {
    key: 'training',
    question: `Training from level ${levelText(answers.recruitLevel)} to the next`,
    answer: turnsText(answers.trainingToNextLevel),
  },
  {
    key: 'missions',
    question: `Missions from level ${levelText(answers.recruitLevel)} to the next`,
    answer: answers.missionsToNextLevel === null ? 'Never' : groupDigits(answers.missionsToNextLevel),
  },
  ...answers.levelsAfter.map(({ missions, level }) => ({
    key: `level-${missions}`,
    question: `Level after ${missions} ${missions === 1 ? 'Mission' : 'Missions'}`,
    answer: levelText(level),
  })),
];

export const moneyLines = (answers: EconomyAnswers, roster: number): readonly AnswerLine[] => [
  ...answers.net.map(({ level, money }) => ({
    key: `net-${level / 100}`,
    question: `An Agent of level ${levelText(level)} on Contracting, in a Turn`,
    answer: signedNumber(money),
    note: 'What they bring, less their own upkeep',
  })),
  {
    key: 'repay',
    question: 'Contracting until they have earned what it cost to hire them',
    answer: turnsText(answers.turnsToRepayHire),
    note: 'For an Agent as they are hired',
  },
  {
    key: 'idle',
    question: 'Agents on Standby whom one on Contracting pays for',
    answer: answers.idlePaidFor === null ? 'Any number' : roundedText(Math.max(0, answers.idlePaidFor)),
  },
  {
    key: 'start-idle',
    question: 'A new Campaign in a Turn with nobody on Contracting',
    answer: signedNumber(answers.startIdle),
  },
  {
    key: 'start-cap',
    question: `A new Campaign in a Turn with ${groupDigits(answers.contractingCap)} on Contracting, the cap at first`,
    answer: signedNumber(answers.startAtCap),
  },
  {
    key: 'start-working',
    question: `A new Campaign in a Turn with all ${groupDigits(roster)} on Contracting`,
    note: 'As the Contracting cap at first does not allow',
    answer: signedNumber(answers.startWorking),
  },
  {
    key: 'bankrupt',
    question: 'The starting money lasts with nobody on Contracting',
    answer: turnsText(answers.bankruptAfter, 'Forever'),
  },
  {
    key: 'hires',
    question: 'Agents whom the starting money hires',
    answer: groupDigits(answers.hires),
  },
  {
    key: 'full-cap',
    question: `Agents on Contracting who pay for all ${groupDigits(answers.agentCap)} of the Agent cap`,
    answer: answers.workersForFullCap === null ? 'Never enough' : groupDigits(answers.workersForFullCap),
    note: 'Together with the starting Funding',
  },
];

export const leadLines = (answers: LeadAnswers): readonly AnswerLine[] => [
  {
    key: 'gain',
    question: 'Investigation progress of the team in a Turn',
    answer: roundedText(answers.gain, 2),
  },
  {
    key: 'alone',
    question: 'Investigation progress of one of them alone',
    answer: roundedText(answers.alone, 2),
  },
  {
    key: 'faction',
    question: 'All Leads of a Faction',
    answer: turnsText(answers.forFaction),
    note: 'Of the Faction whose Leads take the longest. Missions are not counted in',
  },
  {
    key: 'one-team',
    question: 'The whole way to a Victory with one team',
    answer: turnsText(answers.withOneTeam),
    note: 'Missions are not counted in',
  },
  {
    key: 'team-each',
    question: 'The whole way with a team for each Faction',
    answer: turnsText(answers.withTeamForEach),
    note: 'Missions are not counted in',
  },
];

const inTurn = (turn: number | null, never: string): string =>
  turn === null ? never : `Turn ${groupDigits(turn)}`;

/** `last` is the last of the Turns that show. */
export const factionLines = (
  forecast: FactionForecast,
  last: TurnsForecast,
  factions: GdrCatalog['factionArchetypes'],
): readonly AnswerLine[] => [
  {
    key: 'panic-limit',
    question: `Panic reaches its limit of ${groupDigits(forecast.panicLimit)}%`,
    answer: inTurn(forecast.panicAtLimit, `Not in ${groupDigits(forecast.turns.at(-1)?.to ?? 0)} Turns`),
  },
  {
    key: 'existential',
    question: 'Operations that can end the Campaign begin',
    note: 'They end it unless the Response Mission is Won',
    answer: inTurn(forecast.existentialFrom, 'Never'),
  },
  {
    key: 'half-ended',
    question: 'Such operations have ended half of all Campaigns',
    answer: inTurn(forecast.halfEnded, 'Never'),
  },
  ...forecast.wayDone.map((turn, at) => ({
    key: `way-${factions[at]?.id ?? at}`,
    question: `The last Initiative Mission against ${factions[at]?.name ?? 'a Faction'}`,
    answer: inTurn(turn, 'Never'),
  })),
  {
    key: 'panic',
    question: `Panic at Turn ${groupDigits(last.to)}`,
    answer: `${roundedText(last.panic, 2)}%`,
  },
  {
    key: 'funding-change',
    question: `The Funding has changed by Turn ${groupDigits(last.to)}`,
    answer: signedNumber(
      rounded(
        forecast.turns
          .filter(({ to }) => to <= last.to)
          .reduce((sum, { fundingChange }) => sum + fundingChange, 0),
      ),
    ),
  },
  {
    key: 'funding',
    question: `The Funding at Turn ${groupDigits(last.to)}`,
    answer: roundedText(last.funding),
  },
  {
    key: 'money',
    question: `Response Missions bring in Turns ${groupDigits(last.from)} to ${groupDigits(last.to)}`,
    answer: roundedText(last.money),
  },
];
