/**
 * CRVIEW, Charts: the Detailed legend of each chart of the Combat rating viewer: what each line, each dot, and each axis
 * shows, and where it comes from. The names of the axes are those that the charts have. Nothing here reads a browser.
 */
import { PARTS } from '../../simulators/rating-duels/comparing.ts';
import { groupDigits } from '../format.ts';

export interface LegendRow {
  readonly drawn: string;
  readonly shows: string;
  readonly from: string;
  /** The exact place that says how. */
  readonly source?: LegendSource;
}
interface LegendSource {
  readonly name: string;
  readonly href: string;
}

const PAGES = 'https://konrad-jamrozik.github.io/game-v5/';
const EVALUATION = `${PAGES}specs/implementation/mandatory/combat-rating-evaluation.html`;

const COUNTING: LegendSource = {
  name: 'How the wins are counted',
  href: `${EVALUATION}#how-the-wins-are-counted`,
};
const FORMULA: LegendSource = {
  name: 'The formula of the Combat rating',
  href: `${PAGES}derived/formulas.html#combat-rating`,
};
const DIFFERENCES: LegendSource = {
  name: 'What each difference is worth',
  href: `${EVALUATION}#what-each-difference-is-worth`,
};
const DUELS: LegendSource = {
  name: 'List of the Rating duels',
  href: `${EVALUATION}#list-of-the-rating-duels`,
};

/** The names of the axes. */
export const AXES = {
  won: 'How often the one wins',
  ratio: 'How many times as high their Combat rating is',
  more: 'How many more of 100 fights are won',
} as const;

/** What a chart tells of the fights behind it. */
export interface LegendOf {
  /** The name of the run, e.g. "r-k3f9". */
  readonly run: string;
  /** How many of its Rating duels the charts show, and of how many Rating pairs. */
  readonly fights: number;
  readonly pairs: number;
  /** Whose wins are counted, in the words of the screen, and how the lines are told apart; empty for a single line. */
  readonly wins: string;
  readonly lines: string;
}

const inside = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

const measuredIn = ({ run, fights, pairs }: LegendOf): string =>
  `Measured in ${groupDigits(fights)} Rating duels of ${groupDigits(pairs)} Rating pairs, of the run ${run}`;

const wonAxis = (of: LegendOf): LegendRow => ({
  drawn: `Axis: ${AXES.won}`,
  shows: `The share of the fights that they win, where the wins of “${inside(of.wins)}” are counted. A fight that nobody won counts as half a win.`,
  from: measuredIn(of),
  source: COUNTING,
});
const HALF: LegendRow = {
  drawn: 'Dashed line: Half of the fights',
  shows: 'There the two win equally often.',
  from: 'Decided: whoever is better has to win more than that',
  source: {
    name: 'Balance targets',
    href: `${PAGES}specs/implementation/mandatory/balance-pass.html#balance-targets`,
  },
};
const CHOSEN: LegendRow = {
  drawn: 'Orange ring, or orange frame',
  shows: 'The Rating pair that is chosen.',
  from: 'Chosen by a press on this screen',
};
const TRUST = 'How far to trust it';

/** CRVIEW, Charts: a dot moves by chance; how far is told of the Rating pairs that show. */
const trustOfDots = (luck: number, more = ''): LegendRow => ({
  drawn: TRUST,
  shows: `Chance alone moves a dot by about ±${Math.round(100 * luck)} of 100 fights. ${more}`.trim(),
  from: 'Computed from how many fights each dot has',
  source: COUNTING,
});

export const worthLegend = (of: LegendOf, luck: number): readonly LegendRow[] => [
  {
    drawn: `Axis: ${AXES.ratio}`,
    shows:
      'The Combat rating of the one whose wins are counted, divided by that of the other. At 1 both have the same.',
    from: 'Computed by the formula of the Combat rating, with the values of the Result basis',
    source: FORMULA,
  },
  wonAxis(of),
  {
    drawn: 'A dot',
    shows:
      of.lines === ''
        ? 'One Rating pair: the share that the one wins in all of its fights together.'
        : `One Rating pair: the share that the one wins in all of its fights that belong to the line of the same colour, told apart by “${inside(of.lines)}”. Where there are more than three lines, a grey dot is one Rating pair in all of its fights.`,
    from: measuredIn(of),
    source: COUNTING,
  },
  {
    drawn: 'A line',
    shows: `How the wins rise. Each corner is the average of a group of Rating pairs: they are put in the order of the lower axis and divided into up to ${PARTS} groups of equal size.`,
    from: 'Computed from the dots',
    source: COUNTING,
  },
  HALF,
  CHOSEN,
  trustOfDots(luck, 'A line moves less, because each of its corners has many of them.'),
];

export const againstLegend = (of: LegendOf): readonly LegendRow[] => [
  {
    drawn: 'Rows and columns',
    shows: 'The Items in the order of their Combat ratings, the highest first.',
    from: 'Computed by the formula of the Combat rating, with the values of the Result basis',
    source: FORMULA,
  },
  {
    drawn: 'A number',
    shows:
      'How many of 100 fights the Item of the row wins against the Item of the column. Where the Combat ratings are right, every number right of the empty diagonal is above 50, and every number left of it below.',
    from: measuredIn(of),
    source: COUNTING,
  },
  {
    drawn: 'The colour of a number',
    shows: 'Green above 50, red below, and stronger the further away from it.',
    from: 'The same as the number',
  },
  CHOSEN,
];

export const whereGoodLegend = (of: LegendOf, luck: number): readonly LegendRow[] => [
  {
    drawn: 'Rows',
    shows: 'The Items in the order of their Combat ratings, each with its Combat rating and its price.',
    from: 'The Combat rating is computed by its formula, the price is a value of the game',
    source: FORMULA,
  },
  {
    drawn: `Axis: ${AXES.won}`,
    shows:
      'The share of its fights that the Item of the row wins against all others of its kind, each of which counts the same.',
    from: measuredIn(of),
    source: COUNTING,
  },
  {
    drawn: 'A dot',
    shows:
      of.lines === ''
        ? 'All fights of the Item together.'
        : `The fights of the Item with the same “${inside(of.lines)}”, in the colour that it has above. The grey line only joins the dots of one Item.`,
    from: measuredIn(of),
    source: COUNTING,
  },
  HALF,
  trustOfDots(luck),
];

export const helpsLegend = (of: LegendOf): readonly LegendRow[] => [
  {
    drawn: 'Rows and columns',
    shows: 'The twelve Attributes, and the Rating duels in which they were fought.',
    from: 'Decided by the Game designer',
    source: DUELS,
  },
  {
    drawn: 'A number',
    shows:
      'How many of 100 fights they win who have two levels more in the Attribute of the row, and are like the other in everything else.',
    from: measuredIn(of),
    source: COUNTING,
  },
  {
    drawn: 'A number in bold with a line under it',
    shows:
      'The Attribute helps there: it is above 50 by more than chance explains for the best of all Rating duels.',
    from: 'Computed from how many fights there were',
    source: {
      name: 'The check that every Attribute matters',
      href: `${EVALUATION}#the-check-that-every-attribute-matters`,
    },
  },
  {
    drawn: 'The colour of a number',
    shows: 'Green above 50, red below, and stronger the further away from it.',
    from: 'The same as the number',
  },
  CHOSEN,
];

export const twoLevelsLegend = (of: LegendOf, luck: number): readonly LegendRow[] => [
  {
    drawn: 'Rows',
    shows:
      'The Attributes, each with how many times as high two levels more of it make the Combat rating. The one that raises it the most stands first.',
    from: 'Computed by the formula of the Combat rating, with the values of the Result basis',
    source: FORMULA,
  },
  wonAxis(of),
  {
    drawn: 'A dot, with a line to both sides',
    shows:
      'One Attribute, over all Rating duels together. The line says how far chance alone may move the dot. Where the formula is right, each dot lies left of the one above it, or right below it.',
    from: measuredIn(of),
    source: COUNTING,
  },
  HALF,
  CHOSEN,
  trustOfDots(
    luck,
    'How much an Attribute brings also depends on the list of the Rating duels: one that helps in a single one of them lies low, however much it helps there.',
  ),
];

export const differencesLegend = (of: LegendOf): readonly LegendRow[] => [
  {
    drawn: 'Rows',
    shows: 'What somebody has more of than the other, by about as much as two who are drawn usually differ.',
    from: 'Decided, so that the rows can be compared',
    source: DIFFERENCES,
  },
  {
    drawn: `Axis: ${AXES.more}`,
    shows:
      'How many more of 100 fights somebody wins who has this more, and is like the other in everything else.',
    from: 'It has no fights of its own, because two who are drawn differ in everything at once',
    source: DIFFERENCES,
  },
  {
    drawn: 'Filled dot, with a line to both sides',
    shows: 'How many more they win in the fights. The line says how far chance alone may move the dot.',
    from: `Computed from all Rating pairs at once, by the method of least squares. ${measuredIn(of)}`,
    source: DIFFERENCES,
  },
  {
    drawn: 'Hollow dot',
    shows: 'How many more they should win by the Combat rating.',
    from: 'Computed in the same way, with the Combat ratings in place of the wins',
    source: DIFFERENCES,
  },
  {
    drawn: 'Red line between the two',
    shows:
      'They lie further apart than chance explains, so the Combat rating counts this for too much or too little.',
    from: 'Computed from both',
    source: DIFFERENCES,
  },
  {
    drawn: TRUST,
    shows:
      'It takes each difference to bring the same whatever else the two have. That is not quite so, e.g. Shooting accuracy brings more to somebody with a better Weapon. So it shows where to look, and the groups of the table show whether it holds.',
    from: 'None of these numbers may be taken over into the formula',
    source: DIFFERENCES,
  },
];

export const wholeRunLegend = (of: LegendOf, luck: number): readonly LegendRow[] => [
  {
    drawn: `Axis: ${AXES.won}`,
    shows:
      'The share of the fights that the one wins who is rated higher, and among the Attributes the one with two levels more.',
    from: measuredIn(of),
    source: COUNTING,
  },
  {
    drawn: 'A dot',
    shows:
      'One Rating pair in all of its fights. Dots with about the same share stand one above the other, which says nothing else. Green above a half, red below.',
    from: measuredIn(of),
    source: COUNTING,
  },
  HALF,
  CHOSEN,
  trustOfDots(
    luck,
    'So some dots lie left of the line by chance alone. The list beside the chart says of which that is not so.',
  ),
];
