/**
 * ESTIM: what the Campaign estimator tells, as lines and tables for a reader, on the Values screen and in the terminal
 * alike. What they say is worked out in `src/simulators/values/campaign-estimate.ts`. Nothing here reads a browser.
 */
import type { GdrCatalog } from '../../engine/index.ts';
import {
  initiativeSites,
  type CampaignAssumptions,
  type CampaignEstimates,
  type EstimatedTurn,
} from '../../simulators/values/campaign-estimate.ts';
import { RATING_SHARES } from '../../simulators/values/factions.ts';
import { groupDigits } from '../format.ts';
import { kitText } from '../match-ups/lines.ts';
import { roundedText, shareText, type AnswerLine } from './answer-lines.ts';

/** What is assumed, as a line for each, in the order in which they are set. */
export const ASSUMED: readonly {
  readonly key: keyof CampaignAssumptions;
  readonly name: string;
  readonly help: string;
}[] = [
  {
    key: 'won',
    name: 'Missions won, %',
    help: 'Of the Missions on which they go. The others are Lost',
  },
  {
    key: 'margin',
    name: 'Combat rating they need, %',
    help: 'Of average Agents, in percent of that of the Enemies. They go nowhere with less, so such a Response Mission site Expires. The best go, so in truth they have more',
  },
  {
    key: 'team',
    name: 'Agents on each Mission, %',
    help: 'Of all Agents, as far as the Transport cap and the Team limit let them go',
  },
  {
    key: 'initiativeEvery',
    name: 'Turns between Initiative Missions',
    help: 'They Win one kind of Mission site after the other for each Faction. While they are not strong enough for the next kind, they go to the strongest one before it again',
  },
  { key: 'killedWon', name: 'Killed in a Won Mission, %', help: 'Of those who went' },
  {
    key: 'killedLost',
    name: 'Killed in a Lost Mission, %',
    help: 'Of those who went. Their equipment is lost with them',
  },
  {
    key: 'contracting',
    name: 'Agents on Contracting, %',
    help: 'Of all Agents, at most the Contracting cap',
  },
  { key: 'training', name: 'Agents in Training, %', help: 'Of all Agents, at most the Training cap' },
  { key: 'investigators', name: 'Agents who investigate', help: 'They investigate together' },
  {
    key: 'hiring',
    name: 'Money for new Agents, %',
    help: 'Of all that is left after the upkeep. They hire no more Agents than the Funding and Contracting can pay',
  },
  {
    key: 'equipment',
    name: 'Money for equipment, %',
    help: 'Of all that is left after the upkeep. The rest buys Upgrades, each kind as often as the others',
  },
];

/** What stands in a column of the table of some Turns. */
interface CampaignColumn {
  readonly head: string;
  readonly note?: string;
  /** Whether it holds words, which begin below each other. */
  readonly isText?: boolean;
  readonly of: (each: EstimatedTurn) => string;
}

export function campaignColumns(gdrs: GdrCatalog): readonly CampaignColumn[] {
  const whole = (value: number): string => roundedText(value, 0);
  const siteName = (site: string): string =>
    gdrs.missionSiteArchetypes.find(({ id }) => id === site)?.name ?? site;
  return [
    { head: 'Agents', note: 'All Serving Agents', of: ({ agents }) => whole(agents) },
    { head: 'Level', note: 'Their Average level', of: ({ level }) => (level / 100).toFixed(1) },
    { head: 'On a Mission', note: 'How many of them go', of: ({ team }) => whole(team) },
    {
      head: 'What most of them carry',
      note: 'What gives them the highest Combat rating for the money, of all that is Unlocked by then',
      isText: true,
      of: ({ kit }) => kitText(kit, gdrs),
    },
    {
      head: 'Money each',
      note: 'What the equipment of each of them costs on average, bought or out of the Spoils of war',
      of: ({ equipmentEach }) => whole(equipmentEach),
    },
    { head: 'Combat rating', note: 'Of all who go', of: ({ rating }) => whole(rating) },
    ...RATING_SHARES.map((share, at) => ({
      head: `${share}% up to`,
      note: `The Combat rating that the Enemies of ${share}% of the Response Missions do not exceed`,
      of: ({ enemies }: EstimatedTurn): string => {
        const rating = enemies[at] ?? null;
        return rating === null ? '–' : groupDigits(rating);
      },
    })),
    {
      head: 'Strong enough',
      note: 'For so many of the Response Missions of the Turn',
      of: ({ inReach }) => (inReach === null ? '–' : shareText(inReach)),
    },
    { head: 'Won', note: 'All Missions so far', of: ({ won }) => whole(won) },
    { head: 'Lost', note: 'All Missions so far', of: ({ lost }) => whole(lost) },
    { head: 'Expired', note: 'All Response Mission sites so far', of: ({ expired }) => whole(expired) },
    { head: 'Killed', note: 'All Agents so far', of: ({ killed }) => whole(killed) },
    { head: 'Panic', of: ({ panic }) => `${whole(panic)}%` },
    {
      head: 'Money in a Turn',
      note: 'The Funding, Contracting, the Won Missions, and what is sold of their Spoils of war, less the upkeep',
      of: ({ income }) => whole(income),
    },
    { head: 'Funding', of: ({ funding }) => whole(funding) },
    { head: 'Transport cap', of: ({ transportCap }) => whole(transportCap) },
    {
      head: 'Attribute points',
      note: 'Of a Turn of Training',
      of: ({ trainingPoints }) => whole(trainingPoints),
    },
    {
      head: 'Next Initiative Mission',
      note: 'The first kind that is not Won yet for each Faction',
      isText: true,
      of: ({ next }) => (next === null ? 'All are Won' : siteName(next)),
    },
  ];
}

/** The Turns of which the table tells, up to the last one that there is. */
export const turnsTold = (turns: readonly EstimatedTurn[]): readonly EstimatedTurn[] => {
  const round = new Set([10, 20, 35, 50, 75, 100]);
  return turns.filter(
    ({ turn }, at) => round.has(turn) || (turn > 100 && turn % 50 === 0) || at === turns.length - 1,
  );
};

/** The Turn by which something has come about; null where it has not. */
const turnOf = (
  turns: readonly EstimatedTurn[],
  hasComeAbout: (each: EstimatedTurn) => boolean,
): number | null => turns.find(hasComeAbout)?.turn ?? null;

/**
 * From which Turn on something holds, and in brackets for whoever wins more Missions, and for whoever wins fewer, where that
 * is another Turn.
 */
function turnText(
  { usual, better, worse }: CampaignEstimates,
  hasComeAbout: (each: EstimatedTurn) => boolean,
): string {
  const text = (turn: number | null): string => (turn === null ? 'never' : groupDigits(turn));
  const own = turnOf(usual, hasComeAbout);
  const best = turnOf(better, hasComeAbout);
  const worst = turnOf(worse, hasComeAbout);
  const others =
    best !== null && worst !== null
      ? [`${text(Math.min(best, worst))}–${text(Math.max(best, worst))}`]
      : [
          ...(best === own ? [] : [`${text(best)} at best`]),
          ...(worst === own ? [] : [`${text(worst)} at worst`]),
        ];
  const said = own === null ? 'Never' : `Turn ${text(own)}`;
  return best === own && worst === own ? said : `${said} (${others.join(', ')})`;
}

/** When what matters most comes about, within the Turns that are worked out. */
export function campaignAnswers(estimates: CampaignEstimates, gdrs: GdrCatalog): readonly AnswerLine[] {
  const note = 'In brackets for a Player who wins more of the Missions, and for one who wins fewer of them';
  const limit = groupDigits(gdrs.endingParameters.defeatAtPanicPct);
  return [
    ...initiativeSites(gdrs).map((site, at) => ({
      key: `won-${site}`,
      question: `${gdrs.missionSiteArchetypes.find(({ id }) => id === site)?.name ?? site} is Won for the first time`,
      answer: turnText(estimates, ({ initiativeWon }) => (initiativeWon[at] ?? 0) >= 1),
      note,
    })),
    {
      key: 'victory',
      question: 'The Campaign is won',
      answer: turnText(estimates, ({ ending }) => ending === 'victory'),
      note,
    },
    {
      key: 'panic-limit',
      question: `The Campaign is lost, with Panic at its limit of ${limit}%`,
      answer: turnText(estimates, ({ ending }) => ending === 'panic'),
      note,
    },
  ];
}
