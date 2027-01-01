/** CREVAL: what a Rating duel run says of the Combat ratings, and what one of its Rating pairs does, as the lines of a command. */
import { ATTRIBUTE_NAMES, type GdrCatalog } from '../src/engine/index.ts';
import {
  attributesChecked,
  combatantsCompared,
  helpNowhere,
  itemsByPrice,
  itemsByRating,
  judgedBy,
  type ItemsCompared,
  type JudgedBy,
} from '../src/simulators/rating-duels/comparing.ts';
import { seenFrom, shareOf } from '../src/simulators/rating-duels/counting.ts';
import {
  DUEL_GROUPS,
  RATING_DUELS,
  duelText,
  type DuelGroup,
} from '../src/simulators/rating-duels/grounds.ts';
import { ratingDuelRunName } from '../src/simulators/rating-duels/rating-duel-files.ts';
import {
  ITEM_KINDS,
  type Meeting,
  type RatingDuelRun,
} from '../src/simulators/rating-duels/rating-duel-run.ts';
import {
  addressOfDuels,
  nameOfPair,
  ratingPairsOf,
  type RatingPair,
} from '../src/simulators/rating-duels/rating-pairs.ts';
import { basisTable } from '../src/simulators/result-basis.ts';
import type { Variant } from '../src/simulators/variants/variant.ts';
import { shareText } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { thingText } from '../src/web/match-ups/lines.ts';
import {
  JUDGED_NAMES,
  basisOfDuels,
  besideOf,
  bothText,
  callsOf,
  courseText,
  headsOf,
  pairText,
  placeText,
  timesText,
  wonText,
} from '../src/web/rating-duels/lines.ts';
import { columns, indented } from './text-columns.ts';

/** Where the game is played, which also shows a Rating duel run on its Combat rating viewer. */
export const GAME = 'https://konrad-jamrozik.github.io/game-v5-impl-web/';

function attributeLines(pairs: readonly RatingPair[]): readonly string[] {
  const checked = attributesChecked(pairs);
  if (checked.length === 0) {
    return [];
  }
  const nowhere = helpNowhere(checked);
  return [
    'Whether every Attribute matters: how often whoever has two levels more in one wins',
    ...indented(
      columns(
        [
          ['Attribute', 'Helps in', 'The most in', 'Wins there'],
          ...checked.map(({ attribute, byDuel, helpsIn }) => {
            const [most] = [...byDuel].sort((a, b) => b.won - a.won);
            return [
              ATTRIBUTE_NAMES[attribute],
              `${helpsIn.length} of ${byDuel.length}`,
              most === undefined ? '' : duelText(most.duel),
              most === undefined ? '' : wonText(most),
            ];
          }),
        ],
        [1, 3],
      ),
    ),
    nowhere.length === 0
      ? 'Each of them helps in at least one Rating duel, so Combatants can be judged.'
      : `It shows nowhere for ${nowhere.map((attribute) => ATTRIBUTE_NAMES[attribute]).join(', ')}. No Combatants are judged before that is settled with the Game designer.`,
    '',
  ];
}

const itemsLine = (
  { kind, better, other, share, byDuel, isSure, fails }: ItemsCompared,
  gdrs: GdrCatalog,
): string[] => [
  `${thingText(kind, better, gdrs)} against ${thingText(kind, other, gdrs)}${isSure ? ' *' : fails ? ' ?' : ''}`,
  wonText(share),
  ...RATING_DUELS.flatMap(({ id }) => {
    const own = byDuel.find(({ duel }) => duel === id);
    return own === undefined ? [] : [shareText(own.won)];
  }),
];

function itemTable(title: string, pairs: readonly ItemsCompared[], gdrs: GdrCatalog): readonly string[] {
  const [first] = pairs;
  if (first === undefined) {
    return [];
  }
  const duels = RATING_DUELS.filter(({ id }) => first.byDuel.some(({ duel }) => duel === id));
  return [
    title,
    ...indented(
      columns([
        ['Rating pair', 'The first wins', ...duels.map(({ id }) => duelText(id))],
        ...[...pairs].sort((a, b) => a.share.won - b.share.won).map((pair) => itemsLine(pair, gdrs)),
      ]),
    ),
    '',
  ];
}

function combatantLines(pairs: readonly RatingPair[], judged: JudgedBy): readonly string[] {
  const parts = combatantsCompared(pairs, judged);
  if (parts.length === 0) {
    return [];
  }
  return [
    'Combatants: how often the one who is rated higher wins, by how many times the higher Combat rating is the lower one',
    ...indented(
      columns([
        ['Combat ratings', 'Rating pairs', 'Wins', ...Object.values(DUEL_GROUPS), ''],
        ...parts.map(({ from, to, pairs: { length: count }, share, byGroup, isSure, fails }) => [
          `${timesText(from)} to ${timesText(to)}`,
          String(count),
          wonText(share),
          ...(Object.keys(DUEL_GROUPS) as DuelGroup[]).map((group) => {
            const own = byGroup.find((each) => each.group === group);
            return own === undefined ? '' : shareText(own.won);
          }),
          isSure ? '*' : fails ? '?' : '',
        ]),
      ]),
    ),
    '',
  ];
}

/** All that a run says, judged by the Combat ratings of some values. */
export function ratingDuelLines(
  run: RatingDuelRun,
  gdrs: GdrCatalog,
  tried: Variant | undefined,
): readonly string[] {
  const name = ratingDuelRunName(run.head.id);
  const pairs = ratingPairsOf(run);
  const judged = judgedBy(gdrs);
  return [
    `${name}: ${run.head.why}`,
    ...indented(columns(basisTable([basisOfDuels(run.head, tried)]))),
    '',
    ...attributeLines(pairs),
    ...ITEM_KINDS.flatMap((kind) => [
      ...itemTable(
        `${JUDGED_NAMES[kind]}: the one that is rated higher first`,
        itemsByRating(pairs, kind, judged),
        gdrs,
      ),
      ...itemTable(
        `${JUDGED_NAMES[kind]}: the one that costs more first`,
        itemsByPrice(pairs, kind, judged),
        gdrs,
      ),
    ]),
    ...combatantLines(pairs, judged),
    '±: how far chance alone may move it, in 95 of 100 cases. ? It should win more and does not, perhaps only by chance. * Chance does not explain it.',
    `All of it in the game: ${GAME}${addressOfDuels(name)}`,
    `One Rating pair: npm run rating:duels -- ${name}/<number>`,
  ];
}

/** What one Rating pair says: in what the two differ, who won how often, and how each of their fights went. */
export function ratingPairLines(
  { head: { id } }: Pick<RatingDuelRun, 'head'>,
  pair: RatingPair,
  gdrs: GdrCatalog,
): readonly string[] {
  const name = nameOfPair(id, pair.n);
  const { ratingsOf } = judgedBy(gdrs);
  const ratings = ratingsOf(pair.meetings[0] as Meeting);
  const heads = headsOf(pair, ratings, gdrs);
  const calls = callsOf(pair, ratings, gdrs);
  const fights = seenFrom([pair], ratingsOf, () => 0);
  const both = bothText(pair, gdrs);
  const wins = (own: typeof fights): string => {
    const share = shareOf(own);
    return share === null ? '–' : wonText(share);
  };
  return [
    `${name}: ${pairText(pair, 0, gdrs)}`,
    ...indented(
      columns([
        ['', ...heads, ''],
        ...besideOf(pair, ratings, gdrs).map(({ name: what, texts, more, by }) => [
          what,
          ...texts,
          more === null ? '' : `${heads[more]} ${by}`,
        ]),
      ]),
    ),
    ...(both === '' ? [] : ['', `Both: ${both}`]),
    '',
    `${calls[0]} wins ${wins(fights)} of ${groupDigits(fights.length)} Rating duels`,
    ...indented(
      columns(
        RATING_DUELS.flatMap(({ id: duel }) => {
          const own = fights.filter(({ fight }) => fight.fight.duel === duel);
          return own.length === 0 ? [] : [[duelText(duel), wins(own), groupDigits(own.length)]];
        }),
        [2],
      ),
    ),
    '',
    ...pair.fights.map((fight) => `${fight.n}. ${placeText(fight)}. ${courseText(fight, calls)}`),
    '',
    `In the game: ${GAME}${addressOfDuels(name)}`,
    `One of the fights: npm run rating:duels -- ${name}/<number>`,
  ];
}
