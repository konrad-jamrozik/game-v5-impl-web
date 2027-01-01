/**
 * CRVIEW and CREVAL: what the Combat rating viewer and `npm run rating:duels` say of a Rating duel run: who met whom, in
 * what the two differ, how each of their fights went, and what is out of order. Nothing here reads a browser.
 */
import {
  ATTRIBUTES,
  ATTRIBUTE_NAMES,
  COMBAT_MODE_NAMES,
  type Attribute,
  type GdrCatalog,
} from '../../engine/index.ts';
import { pricesOf } from '../../simulators/match-ups/comparing.ts';
import { helpNowhere, type attributesChecked } from '../../simulators/rating-duels/comparing.ts';
import type { OneOfTwo, Share } from '../../simulators/rating-duels/counting.ts';
import { explosivesText } from '../../simulators/rating-duels/dimensions.ts';
import type { Both, Fighter } from '../../simulators/rating-duels/fighting.ts';
import { DUEL_GROUPS, duelText, ratingDuelOf } from '../../simulators/rating-duels/grounds.ts';
import type { OutOfOrder } from '../../simulators/rating-duels/out-of-order.ts';
import { ratingDuelRunName } from '../../simulators/rating-duels/rating-duel-files.ts';
import type {
  Differs,
  ItemKind,
  JudgedKind,
  RatingDuelRun,
} from '../../simulators/rating-duels/rating-duel-run.ts';
import type { PairFight, RatingPair } from '../../simulators/rating-duels/rating-pairs.ts';
import { armorPointsOf, explosivesPartOf, weaponPartOf } from '../../simulators/rating-duels/ratings.ts';
import { TOLD_OF, type DifferenceId } from '../../simulators/rating-duels/worth.ts';
import { ratingAnswer, valuesAnswer, type ResultBasis } from '../../simulators/result-basis.ts';
import type { Changes } from '../../simulators/variants/variant.ts';
import { shareText } from '../autopilot-runs/run-lines.ts';
import { groupDigits } from '../format.ts';
import { kitText, thingText } from '../match-ups/lines.ts';
import { momentText } from '../recordings/recording-lines.ts';

/** What the things of each kind are called that Rating duels judge. */
export const JUDGED_NAMES: Readonly<Record<JudgedKind, string>> = {
  attributes: 'Attributes',
  weapons: 'Weapons',
  armors: 'Armors',
  explosives: 'Explosives',
  combatants: 'Combatants',
};

/** A share, and how far chance alone may move it, e.g. "64% ±3". */
export const luckText = (luck: number): string => `±${Math.round(100 * luck)}`;
export const wonText = ({ won, luck }: Pick<Share, 'won' | 'luck'>): string =>
  `${shareText(won)} ${luckText(luck)}`;

/** How many times as high something is, e.g. "1.25×". */
export const timesText = (times: number): string => `${times.toFixed(2)}×`;

/** RBASIS: how what a run tells came about; `tried` is the Variant whose formula gives the Combat ratings, or none. */
export const basisOfDuels = (
  { id, variant, gameBuild }: RatingDuelRun['head'],
  tried: Changes | null | undefined,
): ResultBasis => ({
  part: ratingDuelRunName(id),
  combatMode: ['Tactical – Simultaneous', 'half of them Turn-based', 'Fixed behaviours on both sides'],
  rating: ratingAnswer(tried),
  values: valuesAnswer(variant, gameBuild),
});

/** CREVAL, The check that every Attribute matters: what came of it. */
export function attributesText(checked: ReturnType<typeof attributesChecked>): string {
  const nowhere = helpNowhere(checked);
  return nowhere.length === 0
    ? 'Each helps in at least one, so Combatants can be judged'
    : nowhere.map((attribute) => ATTRIBUTE_NAMES[attribute]).join(', ');
}

/* A Rating pair */

type PairTold = Pick<RatingPair, 'differs' | 'meetings'>;

/** The same words within a sentence. */
const within = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);

const fightersOf = ({ meetings }: PairTold): Both<Fighter> => {
  const [meeting] = meetings;
  if (meeting === undefined) {
    throw new Error('Nobody met in a Rating pair.');
  }
  return [meeting.first, meeting.second];
};

/** What the two are called where both are named: by the Item that is judged, or by all that they carry. */
function namesOf(pair: PairTold, gdrs: GdrCatalog): Both<string> {
  const { differs } = pair;
  if (differs.kind === 'attributes') {
    return [`Two levels more ${ATTRIBUTE_NAMES[differs.attribute]}`, 'As everybody else'];
  }
  if (differs.kind === 'combatants') {
    const [first, second] = fightersOf(pair);
    return [kitText(first, gdrs), kitText(second, gdrs)];
  }
  return [thingText(differs.kind, differs.first, gdrs), thingText(differs.kind, differs.second, gdrs)];
}

/** What the two are called above a column of each. Two Combatants differ in so much that only their Combat ratings name them. */
export function headsOf(pair: PairTold, [first, second]: Both, gdrs: GdrCatalog): Both<string> {
  if (pair.differs.kind !== 'combatants') {
    return namesOf(pair, gdrs);
  }
  if (first === second) {
    return ['The first', 'The second'];
  }
  return first > second ? ['Rated higher', 'Rated lower'] : ['Rated lower', 'Rated higher'];
}

/** What the one is called of whom a sentence tells, which begins with it. */
export function callsOf(pair: PairTold, ratings: Both, gdrs: GdrCatalog): Both<string> {
  const { differs } = pair;
  const [first, second] = headsOf(pair, ratings, gdrs);
  switch (differs.kind) {
    case 'attributes':
      return [`The one with more ${ATTRIBUTE_NAMES[differs.attribute]}`, 'The other'];
    case 'combatants':
      return ratings[0] === ratings[1]
        ? [first, second]
        : [`The one ${within(first)}`, `The one ${within(second)}`];
    default:
      return [`The one with the ${first}`, `The one with the ${second}`];
  }
}

/** A Rating pair as seen from one of the two, e.g. "Rifle against Shotgun". */
export function pairText(pair: PairTold, one: OneOfTwo, gdrs: GdrCatalog): string {
  const { differs } = pair;
  if (differs.kind === 'attributes') {
    return ATTRIBUTE_NAMES[differs.attribute];
  }
  const names = namesOf(pair, gdrs);
  return `${names[one]} against ${names[one === 0 ? 1 : 0]}`;
}

/** Something that each of the two has, e.g. their level of Stealth. */
interface Beside {
  readonly key: string;
  readonly name: string;
  readonly help?: string;
  readonly texts: Both<string>;
  /** Who of the two has more of it; null where both have as much. */
  readonly more: OneOfTwo | null;
  /** How much more that is, e.g. "+3". */
  readonly by: string;
}

/** A line of two numbers; `by` tells of the larger and of the smaller one how far they are apart. */
function numbersBeside(
  key: string,
  name: string,
  [first, second]: Both,
  textOf: (value: number) => string,
  by: (more: number, less: number) => string,
  help?: string,
): Beside {
  const more = first === second ? null : first > second ? 0 : 1;
  return {
    key,
    name,
    ...(help === undefined ? {} : { help }),
    texts: [textOf(first), textOf(second)],
    more,
    by: more === null ? '' : by(Math.max(first, second), Math.min(first, second)),
  };
}

const wholeText = (value: number): string => groupDigits(Math.round(value));
const byTimes = (more: number, less: number): string => (less === 0 ? '' : timesText(more / less));
const byPoints = (more: number, less: number): string => `+${groupDigits(more - less)}`;

const levelsBeside = (attribute: Attribute, [first, second]: Both<Fighter>): Beside =>
  numbersBeside(
    attribute,
    ATTRIBUTE_NAMES[attribute],
    [first.attributes[attribute] / 100, second.attributes[attribute] / 100],
    String,
    (more, less) => `+${Math.round(100 * (more - less)) / 100}`,
    'Level',
  );

/** Everything in which the two can differ, with their Combat ratings first. */
export function besideOf(pair: PairTold, ratings: Both, gdrs: GdrCatalog): readonly Beside[] {
  const { differs } = pair;
  const fighters = fightersOf(pair);
  const [first, second] = fighters;
  const rating = numbersBeside('rating', 'Combat rating', ratings, wholeText, byTimes);
  if (differs.kind === 'attributes') {
    return [rating, levelsBeside(differs.attribute, fighters)];
  }
  if (differs.kind !== 'combatants') {
    return [{ ...rating, help: 'That of a Standard Agent with it' }, ...ofItems(differs, gdrs)];
  }
  const part = (
    key: 'weapon' | 'armor' | 'explosives',
    name: string,
    help: string,
    of: (fighter: Fighter) => number,
    textOf: (fighter: Fighter) => string,
    by: typeof byTimes,
  ): Beside => ({
    ...numbersBeside(key, name, [of(first), of(second)], String, by, help),
    texts: [textOf(first), textOf(second)],
  });
  return [
    rating,
    part(
      'weapon',
      'Weapon',
      'How many times as high the Combat rating becomes by it',
      (fighter) => weaponPartOf(fighter, gdrs),
      ({ weapon }) => thingText('weapons', weapon, gdrs),
      byTimes,
    ),
    part(
      'armor',
      'Armor',
      'Armor points',
      (fighter) => armorPointsOf(fighter, gdrs),
      ({ armor }) => thingText('armors', armor, gdrs),
      byPoints,
    ),
    part(
      'explosives',
      'Explosives',
      'How many times as high the Combat rating becomes by them',
      (fighter) => explosivesPartOf(fighter, gdrs),
      (fighter) => explosivesText(fighter, gdrs),
      byTimes,
    ),
    ...ATTRIBUTES.map((attribute) => levelsBeside(attribute, fighters)),
  ];
}

/** What two Items have besides their Combat ratings: their prices, and the armor points of two Armors. */
function ofItems(
  { kind, first, second }: Extract<Differs, { readonly kind: ItemKind }>,
  gdrs: GdrCatalog,
): readonly Beside[] {
  const prices = pricesOf(kind, gdrs);
  const [one, other] = [prices.get(first), prices.get(second)];
  const textOf = (price: number | undefined): string =>
    price === undefined ? 'Not for sale' : groupDigits(price);
  return [
    one === undefined || other === undefined
      ? { key: 'price', name: 'Price', texts: [textOf(one), textOf(other)], more: null, by: '' }
      : numbersBeside('price', 'Price', [one, other], groupDigits, byTimes),
    ...(kind === 'armors'
      ? [
          numbersBeside(
            'armorPoints',
            'Armor points',
            [armorPointsOf({ armor: first }, gdrs), armorPointsOf({ armor: second }, gdrs)],
            groupDigits,
            byPoints,
          ),
        ]
      : []),
  ];
}

const anyOf = (all: readonly string[]): string =>
  all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} or ${all.at(-1) ?? ''}`;

/** What both of them have in the same way, over all ways in which they met; nothing where they differ in everything. */
export function bothText(pair: PairTold, gdrs: GdrCatalog): string {
  const { differs, meetings } = pair;
  if (differs.kind === 'combatants') {
    return '';
  }
  const different = (textOf: (fighter: Fighter) => string): string =>
    anyOf([...new Set(meetings.map(({ second }) => textOf(second)))]);
  const isNot = (kind: JudgedKind): boolean => differs.kind !== kind;
  const isAttribute = differs.kind === 'attributes';
  return [
    `Level ${different(({ attributes }) =>
      String(Math.min(...Object.values(attributes)) / 100),
    )} in every ${isAttribute ? 'other ' : ''}Attribute`,
    ...(isNot('weapons') ? [different(({ weapon }) => thingText('weapons', weapon, gdrs))] : []),
    ...(isNot('armors') ? [different(({ armor }) => thingText('armors', armor, gdrs))] : []),
    ...(isNot('explosives') ? [different((fighter) => explosivesText(fighter, gdrs))] : []),
  ].join(' · ');
}

/* A fight */

/** Where a fight was fought and how, e.g. "In the open, Near · Turn-based". */
export const placeText = ({ fight: { duel, mode } }: Pick<PairFight, 'fight'>): string =>
  `${duelText(duel)} · ${COMBAT_MODE_NAMES[mode]}`;

/** How a fight went, in a few words, by what each of the two is called. */
export function courseText({ ended }: Pick<PairFight, 'ended'>, calls: Both<string>): string {
  const { won, time, attacked, shots, hits, health } = ended;
  const after = `after ${momentText(time)}`;
  const winner = won === 1 ? 0 : 1;
  const shotsText = (at: OneOfTwo): string => `${hits[at]} of ${shots[at]} by ${within(calls[at])}`;
  return [
    won === 0.5
      ? `Nobody had won ${after}`
      : `${calls[winner]} won ${after}, with ${health[winner]}% of their Health left`,
    attacked === null ? 'Nobody attacked' : `${calls[attacked]} attacked first`,
    `Shots that hit: ${shotsText(0)}, ${shotsText(1)}`,
  ].join('. ');
}

/** Which of the two fights on the Agents' side, and so who is who on the map. */
const onAgentsSide = ({ fight: { sidesExchanged } }: Pick<PairFight, 'fight'>): OneOfTwo =>
  sidesExchanged ? 1 : 0;

/** Who meets whom in a fight that is watched, with whoever is on the Agents' side first. */
export function watchedText(pair: PairTold, fight: Pick<PairFight, 'fight'>, gdrs: GdrCatalog): string {
  const { differs } = pair;
  const one = onAgentsSide(fight);
  if (differs.kind !== 'attributes') {
    return pairText(pair, one, gdrs);
  }
  const name = ATTRIBUTE_NAMES[differs.attribute];
  return one === 0 ? `More ${name} against less` : `Less ${name} against more`;
}

export const sidesText = (fight: Pick<PairFight, 'fight'>, calls: Both<string>): string =>
  `${calls[onAgentsSide(fight)]} is on the Agents' side`;

/** The Specification page on which every map of the Rating duels is drawn. */
const PAGE =
  'https://konrad-jamrozik.github.io/game-v5/specs/implementation/mandatory/combat-rating-evaluation.html';

/** The address of the map of a Rating duel there. */
export const duelPage = (duel: string): string =>
  `${PAGE}#${DUEL_GROUPS[ratingDuelOf(duel).group].toLowerCase().replaceAll(' ', '-')}`;

/* What is out of order */

/** A difference of a certain size, e.g. "3 levels more Stealth". */
export function differenceText(id: DifferenceId): string {
  switch (id) {
    case 'weapon':
      return `A Weapon that is rated ${TOLD_OF.times} times as high`;
    case 'armor':
      return `${TOLD_OF.armorPoints} armor points more`;
    case 'explosives':
      return `Explosives that are rated ${TOLD_OF.times} times as high`;
    default:
      return `${TOLD_OF.attribute / 100} levels more ${ATTRIBUTE_NAMES[id]}`;
  }
}

/** How many more of 100 fights are won, e.g. "+12". */
export function moreText(share: number): string {
  const more = Math.round(100 * share);
  return more === 0 ? '0' : `${more < 0 ? '−' : '+'}${Math.abs(more)}`;
}

/** What is out of order, in a sentence. */
export function outOfOrderText(each: OutOfOrder, gdrs: GdrCatalog): string {
  switch (each.what) {
    case 'rated':
    case 'costsMore': {
      const { kind, better, other, share } = each.items;
      const by = each.what === 'rated' ? 'is rated higher than' : 'costs more than';
      return `${thingText(kind, better, gdrs)} ${by} ${thingText(kind, other, gdrs)}, and wins only ${wonText(share)}`;
    }
    case 'group': {
      const { from, to, share } = each.group;
      const less = share.won <= each.before.share.won;
      return (
        `Combatants who are rated ${timesText(from)} to ${timesText(to)} as high win only ${wonText(share)}` +
        (less ? `, and those who are rated less far above the other ${wonText(each.before.share)}` : '')
      );
    }
    case 'helpsNowhere':
      return `Two levels more ${ATTRIBUTE_NAMES[each.attribute]} help in no Rating duel`;
    case 'worth': {
      const { id, fought, luck, rated } = each.worth;
      return (
        `${differenceText(id)}: ${moreText(fought)} ${luckText(luck)} of 100 fights won, and the Combat rating counts it ` +
        `for ${moreText(rated)}`
      );
    }
  }
}
