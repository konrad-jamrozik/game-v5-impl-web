/** BASICAI, Tuning parameters and the Required odds they set. */

/**
 * BASICAI, Tuning parameters: `TUNING_PARAMETERS` says what each of them sets. Percent values are whole percentages, e.g.
 * 110 for 110%.
 */
export interface BasicAiThresholds {
  readonly leastOddsPct: number;
  readonly lossOddsStepPct: number;
  readonly enemiesPerAgent: number;
  readonly recoveryLookaheadTurns: number;
  readonly threatWindowTurns: number;
  readonly threatLevelsAhead: number;
  readonly researchTeamSize: number;
  readonly lateResearchTeamSize: number;
  readonly mostInvestigations: number;
  readonly farmingPanicPct: number;
  readonly ammoReserve: number;
  readonly sidearmPrice: number;
  readonly explosivesEach: number;
  readonly spareItems: number;
  readonly restSharePct: number;
  readonly leastNetIncome: number;
  readonly recoverySharePct: number;
  readonly savingsFloorTurns: number;
  readonly moneyOutlookTurns: number;
}

/** BASICAI, Tuning parameters: one of them, as whoever changes it reads it. */
export interface TuningParameter {
  readonly key: keyof BasicAiThresholds;
  /** Its name in the table of BASICAI. */
  readonly name: string;
  /** What of its play it is about, by which a screen sorts them. */
  readonly about: 'Missions' | 'Research' | 'Purchases';
  readonly sets: string;
  /** Its value is a multiple of this. */
  readonly step: number;
  readonly least: number;
}

const parameter = (
  key: TuningParameter['key'],
  name: string,
  about: TuningParameter['about'],
  sets: string,
  { step = 1, least = 0 }: Partial<Pick<TuningParameter, 'step' | 'least'>> = {},
): TuningParameter => ({ key, name, about, sets, step, least });

/** BASICAI, Glossary, Required odds: they are never higher, because no team is ever sure to win. */
const MOST_ODDS_PCT = 95;

export const TUNING_PARAMETERS: readonly TuningParameter[] = [
  parameter(
    'leastOddsPct',
    'Least odds',
    'Missions',
    'The Required odds, in percent, before any Mission at a Mission site of the same MissionSiteArchetype is Lost, and the odds that the Strike goal is to give. Higher ones deploy stronger teams, and later',
  ),
  parameter(
    'lossOddsStepPct',
    'Loss odds step',
    'Missions',
    `How many percentage points each Lost Mission at a Mission site of the same MissionSiteArchetype adds to the Required odds, which are never above ${MOST_ODDS_PCT}%`,
  ),
  parameter(
    'enemiesPerAgent',
    'Enemies per Agent',
    'Missions',
    'How many Enemies one Agent of a Winning team answers for. A higher one sends smaller teams against many Enemies',
    { step: 0.5, least: 0.5 },
  ),
  parameter(
    'recoveryLookaheadTurns',
    'Recovery lookahead',
    'Missions',
    'Over how many Advance turns of recovery a Projected Agent is projected',
  ),
  parameter(
    'threatWindowTurns',
    'Threat window',
    'Missions',
    'Over how many past Turns the Threat reads the operations of the Factions',
  ),
  parameter(
    'threatLevelsAhead',
    'Threat levels ahead',
    'Missions',
    'How many Faction operation levels above those seen the Threat looks',
  ),
  parameter(
    'researchTeamSize',
    'Research team size',
    'Research',
    'How many Agents each Investigation is given while the Strength gap is open',
  ),
  parameter(
    'lateResearchTeamSize',
    'Late research team size',
    'Research',
    'How many Agents each Investigation is given once the Strength gap is closed',
  ),
  parameter(
    'mostInvestigations',
    'Most Investigations',
    'Research',
    'The most Investigations that run at once',
  ),
  parameter(
    'farmingPanicPct',
    'Farming Panic',
    'Research',
    'The Panic, in percent, from which a Won rung is farmed even while a new rung is in reach',
  ),
  parameter(
    'ammoReserve',
    'Ammo reserve',
    'Purchases',
    'How many rounds of each AmmoType are kept bought, as a multiple of the Ammo need',
    { step: 0.5 },
  ),
  parameter(
    'sidearmPrice',
    'Sidearm price',
    'Purchases',
    'The most that a Weapon bought for an Agent with the Fallback Weapon may cost, in money',
  ),
  parameter(
    'explosivesEach',
    'Explosives each',
    'Purchases',
    'How many Explosives everybody who could be deployed together is to carry',
  ),
  parameter(
    'spareItems',
    'Spare Items',
    'Purchases',
    'How many Items of each Weapon and Armor that no Agent is to wear are kept rather than sold',
  ),
  parameter(
    'restSharePct',
    'Rest share',
    'Purchases',
    'The share of the Serving Agents, in percent, expected to be resting or on Recovery. A higher one hires more Agents for the same work',
  ),
  parameter(
    'leastNetIncome',
    'Least net income',
    'Purchases',
    'The least income in money each Turn, after upkeep, that a hire may leave',
  ),
  parameter(
    'recoverySharePct',
    'Recovery share',
    'Purchases',
    'The share of the Serving Agents on Recovery, in percent, above which a faster recovery of their Health is bought',
  ),
  parameter(
    'savingsFloorTurns',
    'Savings floor',
    'Purchases',
    'How many Turns of the projected upkeep after a purchase are kept as money',
    { step: 0.5 },
  ),
  parameter(
    'moneyOutlookTurns',
    'Money outlook',
    'Purchases',
    'Over how many Turns the money has to last. Where it does not, some of the Strike team go to Contracting, and then the weakest who are without work are dismissed',
  ),
];

/** BASICAI, Game designer values. */
export const BASIC_AI_THRESHOLDS: BasicAiThresholds = {
  leastOddsPct: 70,
  lossOddsStepPct: 3,
  enemiesPerAgent: 2,
  recoveryLookaheadTurns: 2,
  threatWindowTurns: 20,
  threatLevelsAhead: 1,
  researchTeamSize: 3,
  lateResearchTeamSize: 6,
  mostInvestigations: 3,
  farmingPanicPct: 30,
  ammoReserve: 2,
  sidearmPrice: 10,
  explosivesEach: 2,
  spareItems: 4,
  restSharePct: 20,
  leastNetIncome: 25,
  recoverySharePct: 20,
  savingsFloorTurns: 2,
  moneyOutlookTurns: 10,
};

/**
 * BASICAI, Glossary, Required odds: the Least odds plus the Loss odds step for each Lost Mission at a Mission site of the
 * MissionSiteArchetype, in percent. Every Lost Mission counts, whoever deployed its team, because the Player-visible
 * Missions do not say who did.
 */
export function requiredOddsPct(
  thresholds: Pick<BasicAiThresholds, 'leastOddsPct' | 'lossOddsStepPct'>,
  missionSites: readonly { readonly id: string; readonly archetype: string }[],
  missions: readonly { readonly missionSite: string; readonly lifecycle: string }[],
  archetype: string,
): number {
  const archetypeOf = new Map(missionSites.map((site) => [site.id, site.archetype] as const));
  const lost = missions.filter(
    (mission) => mission.lifecycle === 'Lost' && archetypeOf.get(mission.missionSite) === archetype,
  ).length;
  return Math.min(
    Math.max(MOST_ODDS_PCT, thresholds.leastOddsPct),
    thresholds.leastOddsPct + thresholds.lossOddsStepPct * lost,
  );
}

/** BASICAI, Glossary, Winning team: the least number of Agents for `enemyCount` Enemies. */
export function agentsNeeded(enemyCount: number, enemiesPerAgent: number): number {
  return Math.max(1, Math.ceil(enemyCount / enemiesPerAgent - 1e-9));
}
