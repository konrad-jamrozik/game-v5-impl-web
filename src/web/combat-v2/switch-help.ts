/**
 * CSIM2, Help of one View switch: what the Help dialog of one View switch says in words, under the entries that the
 * View switch shows: whatever of Pointer and keys tells of the same, and, for the Tile scores and the Task symbols, why
 * a Combatant does what it does, by the values of the Tactical AI in force.
 */
import type { TacticalAiRules } from '../../engine/index.ts';
import {
  KNOWLEDGE_HELP_LINE,
  POV_HELP_LINE,
  SCORE_HELP_PARTS,
  SCORE_HELP_TERMS,
  SIGHT_HELP_LINE,
  STRAIN_HELP_LINE,
  hundredthsText,
  timeUnitsText,
} from './combat-model.ts';
import type { SwitchId } from './view-switches.ts';

/** One row of the sum of a Tile score: a term as it adds to the Tile score, in hundredths, with what it tells. */
export interface SumRow {
  readonly name: string;
  readonly value: number;
  readonly text: string;
}

export interface HelpSection {
  readonly title: string;
  /** Paragraphs, each after its heading in bold where it has one. */
  readonly parts?: readonly { readonly heading: string | null; readonly text: string }[];
  /** The rows of a sum, the last of which is the sum. */
  readonly sum?: readonly SumRow[];
}

const words = (title: string, text: string): readonly HelpSection[] => [
  { title, parts: [{ heading: null, text }] },
];

/** The terms of the Tile score of one Tile, e.g. a Risk of Caution 0.70 × Exposure 0.50 = 0.35. */
const SUM_TERMS: readonly SumRow[] = [
  { name: 'Offence', value: 60, text: 'what the Combatant would deal from there to its best target' },
  { name: 'Risk', value: -35, text: 'what it would take there: Caution 0.70 × Exposure 0.50' },
  { name: 'Travel', value: -12, text: 'the time and the danger of the way there' },
  { name: 'Pull', value: 30, text: 'how much nearer the Tile lies to where its Task sends it' },
  { name: 'Spacing', value: -6, text: 'how close others of its side are' },
  { name: 'Shelter', value: 100, text: 'cover against the opponents' },
  { name: 'Field of fire', value: 24, text: 'how much of the ground ahead it would see' },
];
const TILE_SCORE_SUM: readonly SumRow[] = [
  ...SUM_TERMS,
  {
    name: 'Tile score',
    value: SUM_TERMS.reduce((sum, term) => sum + term.value, 0),
    text: 'the sum, by which the Candidate Tiles are compared',
  },
];

const tileScoresHelp = (ai: TacticalAiRules): readonly HelpSection[] => [
  {
    title: 'How a Combatant picks a Tile',
    parts: [
      {
        heading: 'When',
        text: 'on a side whose Tactical AI has the version Tile scores. On a side that makes Plans, the Tactician picks the Tiles.',
      },
      {
        heading: '1. The Tiles in reach',
        text: `the Combatant starts from every Tile to which a Path of at most ${timeUnitsText(ai.reachTime)} Time Units leads. It leaves out those that its situation rules out, e.g. a Tile that another of its side is going to, a Burning Tile, one that lies more than ${ai.teamRadius} Tiles from its Team leader, or, while it makes its move of the Bound, one without cover where another has cover.`,
      },
      {
        heading: '2. The Rough score',
        text: 'it sorts the Tiles that are left by their Rough score, which is the part of the Tile score that is quick to work out: Pull, the time of the Path, Spacing, and Shelter. So it asks whether the Tile lies nearer to where its Task sends it, how long the way is, whether others of its side are close by, and whether there is cover. The Rough score leaves out Offence, Exposure, and Field of fire, i.e. whom the Combatant could shoot at from there, who could shoot at it, and how much ground it would see.',
      },
      {
        heading: '3. The Candidate Tiles',
        text: `the ${ai.mostCandidateTiles} Tiles with the greatest Rough score are its Candidate Tiles, and that is the cutoff. The Tile that it is going to is one too, and so, as a rule, is the Tile it stands on. There are fewer where the first step leaves fewer, e.g. for a Combatant that keeps its Tile, until the Bound ends or since it has a good shot there: it weighs that Tile and, unless it has cover there, the Tiles close by with more cover. It does not weigh those either while it has a good shot at an opponent without cover against it that looks away or is at most ${ai.flankHaltDistance} Tiles from it.`,
      },
      {
        heading: '4. The greatest Tile score',
        text: `it works out the whole Tile score of the Candidate Tiles alone, and takes the one with the greatest. But it keeps the Tile that it is on, or is going to, unless another has a Tile score at least ${hundredthsText(ai.commitmentMargin)} greater, so that it does not go back and forth between two Tiles that are nearly as good. One that keeps its Tile in the open does not compare: it goes to cover from which it has a good shot, if there is any. Neither does one that cannot shoot past the others of its side in front of it: it goes to a Tile close by from which it can, if there is any.`,
      },
      {
        heading: 'Is any of it random?',
        text: 'No. The same situation always gives the same Candidate Tiles, and the same one of them. Of two with the same Tile score, the Combatant takes the one that it reaches sooner.',
      },
      {
        heading: 'Why is a bright green Tile without a frame no Candidate Tile?',
        text: 'The first step ruled it out, or its Rough score was too small for the third. The Combatant never works out the Tile score of such a Tile: the Map view does that for you alone. E.g. a Tile in the open with a clear shot at an opponent may have a great Offence, and so a bright green, but it has no Shelter, so its Rough score is small.',
      },
      {
        heading: 'Why does the Combatant not weigh every Tile?',
        text: 'The whole Tile score of a Tile takes a check against every opponent, which is too much work to do for every Tile in reach. The price is that a Combatant may miss a better Tile.',
      },
    ],
  },
  { title: 'What a Tile score is made of, e.g. on one Tile', sum: TILE_SCORE_SUM },
  { title: 'Each term in full', parts: [...SCORE_HELP_PARTS, ...SCORE_HELP_TERMS] },
];

const taskSymbolsHelp = (ai: TacticalAiRules): readonly HelpSection[] => [
  {
    title: 'Which Task a Combatant has',
    parts: [
      {
        heading: 'With Plans',
        text: 'the Tactician makes a Plan for each Fire team, and gives each of its Combatants a Job in it: the Tile that it takes, the way there, and where it waits for the others. Its Task tells how far it is: Advancing or Flanking on its way, and Overwatching or Holding on its Tile.',
      },
      {
        heading: 'With Tile scores',
        text: 'a Combatant has the first of these Tasks whose conditions hold: Falling back, Holding, Flanking, Bounding, and Overwatching, and otherwise Advancing. E.g. one that is badly wounded is Falling back even while its Fire team makes the Bound.',
      },
      {
        heading: 'Firing position, with Tile scores',
        text: `a Combatant that is Advancing, Bounding, or Overwatching stops where it has a good shot, i.e. where it would deal at least ${hundredthsText(ai.firingPositionOffence)} health in each Time Unit, and shoots from there. One that is Flanking stops so only once it has got round the cover of an opponent, and goes past the others until then. The Task of a Combatant, and so its symbol, stays as it is, so a Bounding or a Flanking Combatant may well stand still and shoot.`,
      },
    ],
  },
];

/** CSIM2, Help of one View switch: the sections of words of one View switch, in their order; none for most. */
export function switchHelp(id: SwitchId, ai: TacticalAiRules): readonly HelpSection[] {
  switch (id) {
    case 'tileScoresOn':
      return tileScoresHelp(ai);
    case 'taskSymbolsOn':
      return taskSymbolsHelp(ai);
    case 'contactsOn':
      return words('What each side knows', KNOWLEDGE_HELP_LINE);
    case 'sightOf':
      return words('What the select shades', SIGHT_HELP_LINE);
    case 'povOn':
      return words('How to use it', POV_HELP_LINE);
    case 'strainBarsOn':
      return words('What a fight does to a Combatant', STRAIN_HELP_LINE);
    default:
      return [];
  }
}
