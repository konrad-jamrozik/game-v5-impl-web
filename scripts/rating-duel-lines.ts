/** CREVAL: what a Rating duel run says of the Combat ratings, as the lines of a command. */
import { ATTRIBUTES, ATTRIBUTE_NAMES, type GdrCatalog } from '../src/engine/index.ts';
import {
  attributesChecked,
  combatantsCompared,
  itemsByPrice,
  itemsByRating,
  type ItemsCompared,
  type Share,
} from '../src/simulators/rating-duels/comparing.ts';
import {
  DUEL_GROUPS,
  RATING_DUELS,
  ratingDuelOf,
  type DuelGroup,
} from '../src/simulators/rating-duels/grounds.ts';
import { ratingDuelRunName } from '../src/simulators/rating-duels/rating-duel-files.ts';
import { ITEM_KINDS, type RatingDuelRun } from '../src/simulators/rating-duels/rating-duel-run.ts';
import { basisTable, ratingAnswer } from '../src/simulators/result-basis.ts';
import type { Variant } from '../src/simulators/variants/variant.ts';

import { shareText } from '../src/web/autopilot-runs/run-lines.ts';
import { KIND_NAMES, thingText } from '../src/web/match-ups/lines.ts';
import { columns, indented } from './text-columns.ts';

const withLuck = ({ won, luck }: Share): string => `${shareText(won)} ±${Math.round(100 * luck)}`;

/** The name of a Rating duel with that of its group, since Near, Middle, and Far are each there twice. */
function duelText(id: string): string {
  const { name, group } = ratingDuelOf(id);
  return group === 'inTheOpen' || group === 'behindHalfWalls' ? `${DUEL_GROUPS[group]}, ${name}` : name;
}

function attributeLines(run: RatingDuelRun): readonly string[] {
  const checked = attributesChecked(run);
  if (checked.length === 0) {
    return [];
  }
  const nowhere = ATTRIBUTES.filter(
    (each) => !checked.some(({ attribute, helpsIn }) => attribute === each && helpsIn.length > 0),
  );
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
              most === undefined ? '' : withLuck(most),
            ];
          }),
        ],
        [1, 3],
      ),
    ),
    nowhere.length === 0
      ? 'Every Attribute helps in at least one Rating duel, so Combatants can be judged.'
      : `It shows nowhere for ${nowhere.map((attribute) => ATTRIBUTE_NAMES[attribute]).join(', ')}. No Combatants are judged before that is settled with the Game designer.`,
    '',
  ];
}

const pairLine = ({ kind, better, other, share, byDuel }: ItemsCompared, gdrs: GdrCatalog): string[] => [
  `${thingText(kind, better, gdrs)} beside ${thingText(kind, other, gdrs)}`,
  withLuck(share),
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
        ['Pair', 'The first wins', ...duels.map(({ id }) => duelText(id))],
        ...[...pairs]
          .sort((a, b) => a.share.won - b.share.won)
          .map((pair) => {
            const [name = '', ...cells] = pairLine(pair, gdrs);
            return [`${name}${pair.isSure ? ' *' : pair.fails ? ' ?' : ''}`, ...cells];
          }),
      ]),
    ),
    '',
  ];
}

function combatantLines(run: RatingDuelRun, gdrs: GdrCatalog): readonly string[] {
  const parts = combatantsCompared(run, gdrs);
  if (parts.length === 0) {
    return [];
  }
  const times = (value: number): string => `${value.toFixed(2)}×`;
  return [
    'Combatants: how often the one with the higher Combat rating wins, by how many times it is the lower one',
    ...indented(
      columns([
        ['Combat rating', 'Pairs', 'Wins', ...Object.values(DUEL_GROUPS), ''],
        ...parts.map(({ from, to, pairs, share, byGroup, isSure, fails }) => [
          `${times(from)} to ${times(to)}`,
          String(pairs),
          withLuck(share),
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
  return [
    `${name}: ${run.head.why}`,
    ...indented(
      columns(
        basisTable([
          {
            part: 'Rating duels',
            combatMode: [
              'Tactical – Simultaneous',
              'half of them Turn-based',
              'Fixed behaviours on both sides',
              name,
            ],
            rating: ratingAnswer(tried),
            values:
              run.head.variant === undefined
                ? ['Baseline', run.head.gameBuild]
                : ['Variant', run.head.variant.name, run.head.gameBuild],
          },
        ]),
      ),
    ),
    '',
    ...attributeLines(run),
    ...ITEM_KINDS.flatMap((kind) => [
      ...itemTable(
        `${KIND_NAMES[kind]}: the one with the higher Combat rating first`,
        itemsByRating(run, kind, gdrs),
        gdrs,
      ),
      ...itemTable(`${KIND_NAMES[kind]}: the one that costs more first`, itemsByPrice(run, kind, gdrs), gdrs),
    ]),
    ...combatantLines(run, gdrs),
    '±: how far chance alone may move it, in 95 of 100 cases. ? It should win more and does not, perhaps only by chance. * Chance does not explain it.',
    `One fight in the game: npm run rating:duels -- ${name} --show <meeting>/<fight>`,
  ];
}
