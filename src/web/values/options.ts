/**
 * VALUES: what the controls of the Values screen were last set to, which the Global configuration keeps as the text of a
 * JSON object, so that the screen opens as it was left: the tab, the Test team and how many Combats it fights, and what is
 * assumed of the Player. Nothing here reads a browser.
 */
import type { GdrCatalog } from '../../engine/index.ts';
import { USUAL_CAMPAIGN, type CampaignAssumptions } from '../../simulators/values/campaign-estimate.ts';
import type { TestTeam } from '../../simulators/values/combat.ts';
import type { FactionAssumptions } from '../../simulators/values/factions.ts';
import type { InvestigatingTeam } from '../../simulators/values/leads.ts';
import { within } from '../autopilot-runs/choices.ts';

/** The Global configuration setting that holds them. */
export const VALUES_OPTIONS_SETTING = 'valuesScreenOptions';

export const VALUES_TABS = [
  { tab: 'combat', label: 'Combat' },
  { tab: 'rating', label: 'Combat rating' },
  { tab: 'matchUps', label: 'Match-ups' },
  { tab: 'agents', label: 'Agents' },
  { tab: 'money', label: 'Money' },
  { tab: 'leads', label: 'Leads' },
  { tab: 'factions', label: 'Factions' },
  { tab: 'campaign', label: 'Campaign' },
  { tab: 'all', label: 'All values' },
] as const;
export type ValuesTab = (typeof VALUES_TABS)[number]['tab'];

export interface ValuesOptions {
  readonly tab: ValuesTab;
  readonly team: TestTeam;
  /** How many Quick combats each team fights at a Mission site, and how many Tactical combats the Test team. */
  readonly quickCombats: number;
  readonly tacticalCombats: number;
  /** Whether the smallest team is looked for that wins so many of a hundred. */
  readonly seeks: boolean;
  readonly wins: number;
  /** The identifier of the Match-up run that shows; empty for the one that was begun last. */
  readonly matchUps: string;
  /** Who investigates on the tab of the Leads. */
  readonly investigators: InvestigatingTeam;
  readonly factions: FactionAssumptions;
  /** How many Turns the tab of the Factions shows. */
  readonly turns: number;
  readonly campaign: CampaignAssumptions;
  /** How many Turns the tab of the Campaign shows. */
  readonly campaignTurns: number;
  /** The kind of values that the last tab shows. */
  readonly kind: string;
}

/** From where to where a number may be set, and by which steps its arrows change it. */
export interface NumberLimits {
  readonly least: number;
  readonly most: number;
  readonly step?: number;
}

/** The limits of each number that can be set; levels are as they are typed, e.g. 3.5. */
export const LIMITS = {
  agents: { least: 1, most: 80 },
  level: { least: 0.5, most: 13, step: 0.5 },
  explosives: { least: 0, most: 4 },
  exhaustion: { least: 0, most: 99 },
  quickCombats: { least: 10, most: 2_000, step: 10 },
  tacticalCombats: { least: 1, most: 100 },
  wins: { least: 1, most: 99 },
  won: { least: 0, most: 100, step: 5 },
  teams: { least: 1, most: 3 },
  turns: { least: 10, most: 1_500, step: 50 },
  share: { least: 0, most: 100, step: 5 },
  killed: { least: 0, most: 100 },
  margin: { least: 0, most: 500, step: 10 },
  every: { least: 1, most: 1_000 },
} as const satisfies Readonly<Record<string, NumberLimits>>;

/** The limits of what the Campaign estimator assumes. */
export const CAMPAIGN_LIMITS: Readonly<Record<keyof CampaignAssumptions, NumberLimits>> = {
  won: LIMITS.won,
  margin: LIMITS.margin,
  team: LIMITS.share,
  initiativeEvery: LIMITS.every,
  killedWon: LIMITS.killed,
  killedLost: LIMITS.killed,
  contracting: LIMITS.share,
  training: LIMITS.share,
  investigators: LIMITS.agents,
  hiring: LIMITS.share,
  equipment: LIMITS.share,
};

/** The nearest whole number that the limits allow; `otherwise` for what is no number. */
export const numberWithin = (given: unknown, { least, most }: NumberLimits, otherwise: number): number =>
  within(given, least, most, otherwise);

const levelKept = (given: unknown, otherwise: number): number =>
  within(given, 100 * LIMITS.level.least, 100 * LIMITS.level.most, otherwise);

/** A level as it is kept, in hundredths, of what was typed. */
export const levelTyped = (text: string, otherwise: number): number =>
  text.trim() === '' ? otherwise : levelKept(100 * Number(text), otherwise);

/** How the screen opens at first: the Test team are eight Agents a little better than a Recruit, with what one has. */
function opening({ agentArchetype: { weapon, armor } }: Pick<GdrCatalog, 'agentArchetype'>): ValuesOptions {
  return {
    tab: 'combat',
    team: { agents: 8, level: 400, weapon, armor, explosives: {}, exhaustion: 0 },
    quickCombats: 200,
    tacticalCombats: 10,
    seeks: true,
    wins: 80,
    matchUps: '',
    investigators: { agents: 4, level: 300 },
    factions: { won: 70, withStartingFunding: false, teams: 3, team: { agents: 4, level: 300 } },
    turns: 200,
    campaign: USUAL_CAMPAIGN,
    campaignTurns: 400,
    kind: '',
  };
}

type Given = Readonly<Record<string, unknown>>;
const recordOf = (value: unknown): Given =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Given) : {};
const onOff = (value: unknown, otherwise: boolean): boolean =>
  typeof value === 'boolean' ? value : otherwise;

const teamKept = (given: unknown, otherwise: InvestigatingTeam): InvestigatingTeam => {
  const { agents, level } = recordOf(given);
  return {
    agents: numberWithin(agents, LIMITS.agents, otherwise.agents),
    level: levelKept(level, otherwise.level),
  };
};

/** What the stored text holds, and how the screen opens at first for whatever of it this Game build does not have. */
export function valuesOptionsOf(
  stored: unknown,
  gdrs: Pick<GdrCatalog, 'agentArchetype' | 'weapons' | 'armors' | 'explosives'>,
): ValuesOptions {
  const first = opening(gdrs);
  let held: Given = {};
  try {
    held = recordOf(JSON.parse(typeof stored === 'string' && stored !== '' ? stored : '{}'));
  } catch {
    // It opens as it does at first.
  }
  const team = recordOf(held['team']);
  const { weapon, armor } = team;
  const carried = recordOf(team['explosives']);
  const factions = recordOf(held['factions']);
  const campaign = recordOf(held['campaign']);
  return {
    tab: VALUES_TABS.find(({ tab }) => tab === held['tab'])?.tab ?? first.tab,
    team: {
      ...teamKept(team, first.team),
      weapon: typeof weapon === 'string' && gdrs.weapons.has(weapon) ? weapon : first.team.weapon,
      armor: typeof armor === 'string' && gdrs.armors.has(armor) ? armor : first.team.armor,
      explosives: Object.fromEntries(
        gdrs.explosives
          .map(({ id }) => [id, numberWithin(carried[id], LIMITS.explosives, 0)] as const)
          .filter(([, count]) => count > 0),
      ),
      exhaustion: numberWithin(team['exhaustion'], LIMITS.exhaustion, first.team.exhaustion),
    },
    quickCombats: numberWithin(held['quickCombats'], LIMITS.quickCombats, first.quickCombats),
    tacticalCombats: numberWithin(held['tacticalCombats'], LIMITS.tacticalCombats, first.tacticalCombats),
    seeks: onOff(held['seeks'], first.seeks),
    wins: numberWithin(held['wins'], LIMITS.wins, first.wins),
    matchUps: typeof held['matchUps'] === 'string' ? held['matchUps'] : first.matchUps,
    investigators: teamKept(held['investigators'], first.investigators),
    factions: {
      won: numberWithin(factions['won'], LIMITS.won, first.factions.won),
      withStartingFunding: onOff(factions['withStartingFunding'], first.factions.withStartingFunding),
      teams: numberWithin(factions['teams'], LIMITS.teams, first.factions.teams),
      team: teamKept(factions['team'], first.factions.team),
    },
    turns: numberWithin(held['turns'], LIMITS.turns, first.turns),
    campaign: (Object.keys(CAMPAIGN_LIMITS) as (keyof CampaignAssumptions)[]).reduce<CampaignAssumptions>(
      (all, key) => ({ ...all, [key]: numberWithin(campaign[key], CAMPAIGN_LIMITS[key], all[key]) }),
      first.campaign,
    ),
    campaignTurns: numberWithin(held['campaignTurns'], LIMITS.turns, first.campaignTurns),
    kind: typeof held['kind'] === 'string' ? held['kind'] : first.kind,
  };
}
