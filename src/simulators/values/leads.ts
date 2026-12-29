/**
 * VALUES, What follows from the values, Leads: how many Turns a team investigates for each Lead, for all Leads of a Faction,
 * and for the whole way to a Victory. How much a team adds in a Turn, and when a Lead is done, are rules of a Campaign.
 * Nothing here reads a browser.
 */
import {
  leadCreditedToInvestigation,
  progressGain,
  progressOf,
  reachesActualRequiredProgress,
  requiredProgressRange,
  type GdrCatalog,
  type LeadGdr,
} from '../../engine/index.ts';
import { workerAt } from './economy.ts';

/** Some Agents who investigate together, each of one level in each of the twelve Attributes, in hundredths. */
export interface InvestigatingTeam {
  readonly agents: number;
  readonly level: number;
}

/** What a team adds to the progress of an Investigation in a Turn, in hundredths of a progress point; rested, or tired. */
export function gainOf({ agents, level }: InvestigatingTeam, gdrs: GdrCatalog, exhaustion = 0): number {
  const brought = agents * progressOf(workerAt(level, gdrs, exhaustion), gdrs);
  return progressGain(agents, brought, gdrs.investigationParameters);
}

/**
 * How many Turns a Lead takes a team on average, over every progress that it can need; null where the team makes no
 * progress at all.
 */
export function turnsOfLead(lead: LeadGdr, gain: number, gdrs: GdrCatalog): number | null {
  if (gain === 0) {
    return null;
  }
  const { min, max } = requiredProgressRange(lead.requiredProgress, gdrs.investigationParameters);
  let turns = 0;
  let sum = 0;
  for (let actual = min; actual <= max; actual += 1) {
    while (!reachesActualRequiredProgress(turns * gain, actual)) {
      turns += 1;
    }
    sum += turns;
  }
  return sum / (max - min + 1);
}

/** The Leads that are the same step for each Faction, e.g. those that locate a member, or one that concerns none. */
export interface LeadStep {
  /** One for each Faction, in the order of the Factions, or only one. */
  readonly leads: readonly [LeadGdr, ...LeadGdr[]];
  /** The name without that of the Faction, e.g. "Locate member". */
  readonly name: string;
  readonly ofFactions: boolean;
}

/** The Leads as steps, in the order in which the game has them. */
export function leadSteps(gdrs: Pick<GdrCatalog, 'leads' | 'factionArchetypes'>): readonly LeadStep[] {
  const steps = new Map<string, LeadStep>();
  for (const lead of gdrs.leads) {
    const faction = gdrs.factionArchetypes.find(({ id }) => id === lead.faction);
    const step = faction === undefined ? lead.id : lead.id.replace(faction.id, '');
    const before = steps.get(step);
    const name = lead.name
      .replace(faction?.name ?? '', '')
      .replaceAll(/\s+/g, ' ')
      .trim();
    steps.set(
      step,
      before === undefined
        ? {
            leads: [lead],
            name: name.slice(0, 1).toUpperCase() + name.slice(1),
            ofFactions: faction !== undefined,
          }
        : { ...before, leads: [...before.leads, lead] },
    );
  }
  return [...steps.values()];
}

/** The Leads on the way to a Victory: those of the Factions, and the ones that come before the first and after the last. */
interface VictoryWay {
  /** Those that concern no Faction, but for which a Lead of a Faction waits. */
  readonly before: readonly LeadGdr[];
  /** Those of each Faction, in the order of the Factions. */
  readonly ofFactions: readonly (readonly LeadGdr[])[];
  /** Those that win the Campaign. */
  readonly after: readonly LeadGdr[];
}

export function victoryWay({ leads, factionArchetypes }: GdrCatalog): VictoryWay {
  const ofNone = leads.filter(({ faction }) => faction === null);
  return {
    before: ofNone.filter(
      (lead) =>
        !lead.onCompletion.winCampaign && leads.some((other) => leadCreditedToInvestigation(other, lead.id)),
    ),
    // A Lead that nothing waits for is on no way, e.g. one that only Unlocks an Item.
    ofFactions: factionArchetypes.map(({ id }) =>
      leads.filter(
        ({ id: lead, faction, onCompletion }) =>
          faction === id &&
          (onCompletion.createMissionSite !== null ||
            onCompletion.eliminateFaction ||
            leads.some((other) => leadCreditedToInvestigation(other, lead))),
      ),
    ),
    after: ofNone.filter(({ onCompletion }) => onCompletion.winCampaign),
  };
}

/** What the values of the Leads and of the Investigations come to for a team. */
export interface LeadAnswers {
  /** What the team adds in a Turn, and what one of its Agents adds who investigates alone, in progress points. */
  readonly gain: number;
  readonly alone: number;
  /** The Turns of investigating for all Leads of the Faction that takes the longest. */
  readonly forFaction: number | null;
  /** The Turns for the whole way to a Victory with one team, and with one team for each Faction, all at once. */
  readonly withOneTeam: number | null;
  readonly withTeamForEach: number | null;
}

export function leadAnswers(team: InvestigatingTeam, gdrs: GdrCatalog): LeadAnswers {
  const gain = gainOf(team, gdrs);
  const together = (leads: readonly LeadGdr[]): number =>
    leads.reduce((sum, lead) => sum + (turnsOfLead(lead, gain, gdrs) ?? Number.POSITIVE_INFINITY), 0);
  const way = victoryWay(gdrs);
  const ofFactions = way.ofFactions.map(together);
  const others = together([...way.before, ...way.after]);
  const longest = Math.max(...ofFactions);
  const told = (turns: number): number | null => (Number.isFinite(turns) ? turns : null);
  return {
    gain: gain / 100,
    alone: gainOf({ ...team, agents: 1 }, gdrs) / 100,
    forFaction: told(longest),
    withOneTeam: told(others + ofFactions.reduce((sum, turns) => sum + turns, 0)),
    withTeamForEach: told(others + longest),
  };
}
