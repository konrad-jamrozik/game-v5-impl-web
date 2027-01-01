/**
 * CRVIEW, Groups: by what the fights of a Rating duel run are put into groups and narrowed down, i.e. whatever can decide
 * one: the ground, how the fight went, what both have, and how the two differ; and whose wins can be counted. Everything is
 * told as seen from the one whose wins are counted. Nothing here reads a browser.
 */
import { ATTRIBUTES, ATTRIBUTE_NAMES, type Attribute, type GdrCatalog } from '../../engine/index.ts';
import { byKey } from '../by-key.ts';
import { pricesOf, ratingOfItem } from '../match-ups/comparing.ts';
import { MOMENTS } from '../match-ups/moments.ts';
import { hasMoreOfIt, itemThatCostsMore, itemsIn, whoHasMore } from './comparing.ts';
import { ratedHigher, type SeenFight, type WhoseWins } from './counting.ts';
import type { Fighter } from './fighting.ts';
import {
  DISTANCES,
  DUEL_GROUPS,
  RATING_DUELS,
  coverOf,
  distanceOf,
  duelText,
  type CoverOfDuel,
} from './grounds.ts';
import type { ItemKind, JudgedKind } from './rating-duel-run.ts';
import { armorPointsOf, explosivesPartOf, weaponPartOf } from './ratings.ts';

/** CRVIEW: under which heading a list of them shows each. */
export const HEADINGS = {
  ground: 'The ground',
  course: 'The fight',
  both: 'What both have',
  two: 'How the two differ',
  levels: 'How many levels more one of them has',
} as const;

interface DimensionValue {
  readonly id: string;
  readonly name: string;
}

/** Something by which fights are told apart. */
export interface Dimension {
  readonly id: string;
  readonly name: string;
  readonly heading: keyof typeof HEADINGS;
  /** What it is, where its name does not say it all. */
  readonly note?: string;
  /** The `id` of what it is in a fight. */
  readonly of: (seen: SeenFight) => string;
  /** All that it can be, in their order. */
  readonly values: readonly DimensionValue[];
}

const named = (values: Readonly<Record<string, string>>): readonly DimensionValue[] =>
  Object.entries(values).map(([id, name]) => ({ id, name }));

/* The ground, and how the fight went */

const COVERS: Readonly<Record<CoverOfDuel, string>> = {
  none: 'No cover',
  halfWalls: 'A half-wall before each',
  onTheWay: 'Cover on the way',
};
const COVER_OF = new Map(RATING_DUELS.map((duel) => [duel.id, coverOf(duel)]));
const GROUP_OF = new Map(RATING_DUELS.map(({ id, group }) => [id, group]));
const DISTANCE_OF = new Map(RATING_DUELS.map(({ id }) => [id, distanceOf(id)?.id ?? 'other']));
const UNEVEN = new Set(RATING_DUELS.filter(({ isUneven }) => isUneven === true).map(({ id }) => id));

const ofDuel = ({ fight }: SeenFight): string => fight.fight.duel;

const DUEL: Dimension = {
  id: 'duel',
  name: 'Rating duel',
  heading: 'ground',
  of: ofDuel,
  values: RATING_DUELS.map(({ id }) => ({ id, name: duelText(id) })),
};
const GROUP: Dimension = {
  id: 'group',
  name: 'Group of Rating duels',
  heading: 'ground',
  of: (seen) => GROUP_OF.get(ofDuel(seen)) ?? '',
  values: named(DUEL_GROUPS),
};
const DISTANCE: Dimension = {
  id: 'distance',
  name: 'Distance',
  heading: 'ground',
  note: 'In the open and Behind half-walls; every other Rating duel is there for something else',
  of: (seen) => DISTANCE_OF.get(ofDuel(seen)) ?? '',
  values: [
    ...DISTANCES.map(({ id, name, apart }) => ({ id, name: `${name}, ${apart} Tiles` })),
    { id: 'other', name: 'Another Rating duel' },
  ],
};
const COVER: Dimension = {
  id: 'cover',
  name: 'Cover',
  heading: 'ground',
  of: (seen) => COVER_OF.get(ofDuel(seen)) ?? '',
  values: named(COVERS),
};
const MODE: Dimension = {
  id: 'mode',
  name: 'Combat mode',
  heading: 'ground',
  of: ({ fight }) => fight.fight.mode,
  values: named({ simultaneous: 'Simultaneous', turnBased: 'Turn-based' }),
};
const SIDE: Dimension = {
  id: 'side',
  name: 'Side',
  heading: 'ground',
  note: 'On which side the one is whose wins are counted. In Turn-based fights the Agents’ side has the first Phase',
  of: ({ fight, of: { one } }) => (fight.fight.sidesExchanged === (one === 1) ? 'agents' : 'enemies'),
  values: named({ agents: 'On the Agents’ side', enemies: 'On the Enemies’ side' }),
};
const PART: Dimension = {
  id: 'part',
  name: 'Part',
  heading: 'ground',
  note: 'What the one does whose wins are counted, in the Rating duel in which the two do different things',
  of: ({ fight, of: { one } }) =>
    UNEVEN.has(fight.fight.duel) ? (fight.fight.partsExchanged === (one === 1) ? 'first' : 'second') : 'same',
  values: named({ first: 'Creeps up', second: 'Keeps watch', same: 'Does the same as the other' }),
};
const ATTACKED: Dimension = {
  id: 'attacked',
  name: 'Who attacked first',
  heading: 'course',
  of: ({ fight: { ended }, of: { one } }) =>
    ended.attacked === null ? 'nobody' : ended.attacked === one ? 'own' : 'other',
  values: named({ own: 'Attacked first', other: 'Was attacked first', nobody: 'Nobody attacked' }),
};

/* How the two differ */

/** CRVIEW, Groups: how many times as high one of the two Combat ratings is as the other, from one of these to the next. */
const TIMES: Readonly<Record<'items' | 'people', readonly number[]>> = {
  // Items of a kind lie closer together than people who differ in everything.
  items: [1.05, 1.1, 1.2, 1.35, 1.5],
  people: [1.1, 1.25, 1.5, 2, 3],
};

function ratioOf(kind: JudgedKind): Dimension {
  const bounds = TIMES[kind === 'combatants' ? 'people' : 'items'];
  const [about = 1] = bounds;
  const steps = bounds.map((from, at) => {
    const to = bounds[at + 1];
    return { from, text: to === undefined ? `Over ${from} times` : `${from} to ${to} times` };
  });
  const place = (times: number): number => steps.findLastIndex(({ from }) => times > from);
  return {
    id: 'ratio',
    name: 'Combat ratings',
    heading: 'two',
    note: 'How many times as high the Combat rating of the one is whose wins are counted, beside that of the other',
    of: ({ of: { ratings } }) => {
      const [own, other] = ratings;
      const at = place(Math.max(own, other) / Math.min(own, other));
      return at < 0 ? 'same' : `${own > other ? 'higher' : 'lower'}-${at}`;
    },
    values: [
      ...steps.map(({ text }, at) => ({ id: `higher-${at}`, name: `${text} higher` })).toReversed(),
      { id: 'same', name: `About the same, up to ${about} times` },
      ...steps.map(({ text }, at) => ({ id: `lower-${at}`, name: `${text} lower` })),
    ],
  };
}

interface Thing {
  readonly id: string;
  readonly name: string;
}

/** The Items of a kind, that with the highest Combat rating first. */
const itemsByTheirRating = (kind: ItemKind, gdrs: GdrCatalog): readonly Thing[] =>
  [...(kind === 'explosives' ? gdrs.explosives : gdrs[kind].values())]
    .map(({ id, name }) => ({ id, name, rating: ratingOfItem(kind, id, gdrs) }))
    .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));

function dimensionsOfItems(kind: ItemKind, gdrs: GdrCatalog): readonly Dimension[] {
  const prices = pricesOf(kind, gdrs);
  const things = itemsByTheirRating(kind, gdrs);
  const one = { weapons: 'Weapon', armors: 'Armor', explosives: 'Explosive' }[kind];
  return [
    {
      id: 'item',
      name: one,
      heading: 'two',
      note: `The ${one} of the one whose wins are counted`,
      of: (seen) => itemsIn(seen)[0],
      values: things,
    },
    {
      id: 'otherItem',
      name: `${one} of the other`,
      heading: 'two',
      of: (seen) => itemsIn(seen)[1],
      values: things,
    },
    {
      id: 'price',
      name: 'Price',
      heading: 'two',
      of: (seen) => {
        const [own, other] = itemsIn(seen).map((item) => prices.get(item));
        return own === undefined || other === undefined
          ? 'none'
          : own > other
            ? 'more'
            : own < other
              ? 'less'
              : 'same';
      },
      values: named({
        more: 'Costs more',
        same: 'Costs the same',
        less: 'Costs less',
        none: 'Nobody can buy one of the two',
      }),
    },
    {
      id: 'level',
      name: 'Level of both',
      heading: 'both',
      note: 'Both have it in every Attribute',
      of: ({ of: { own } }) => String(own.attributes.toughness),
      values: Array.from({ length: 27 }, (_, at) => ({ id: String(50 * at), name: `Level ${at / 2}` })),
    },
    ...(kind === 'armors'
      ? []
      : [
          {
            id: 'armorOfBoth',
            name: 'Armor of both',
            heading: 'both',
            of: ({ of: { own } }) => own.armor,
            values: itemsByTheirRating('armors', gdrs),
          } satisfies Dimension,
        ]),
  ];
}

/* Combatants */

/** How many levels more, in hundredths, from one of these to the next. */
const LEVELS = { much: 300, some: 100 } as const;
const LEVELS_APART = {
  muchMore: 'At least 3 levels more',
  more: '1 to 3 levels more',
  same: 'Less than 1 level apart',
  fewer: '1 to 3 levels fewer',
  muchFewer: 'At least 3 levels fewer',
} as const;

const levelsOf = (attribute: Attribute): Dimension => ({
  id: attribute,
  name: ATTRIBUTE_NAMES[attribute],
  heading: 'levels',
  of: ({ of: { own, other } }): keyof typeof LEVELS_APART => {
    const more = own.attributes[attribute] - other.attributes[attribute];
    return more >= LEVELS.much
      ? 'muchMore'
      : more >= LEVELS.some
        ? 'more'
        : more > -LEVELS.some
          ? 'same'
          : more > -LEVELS.much
            ? 'fewer'
            : 'muchFewer';
  },
  values: named(LEVELS_APART),
});

/** What somebody carries of Explosives, e.g. "2 × Frag grenade". */
export function explosivesText({ explosives }: Pick<Fighter, 'explosives'>, gdrs: GdrCatalog): string {
  const carried = Object.entries(explosives).filter(([, count]) => count > 0);
  return carried.length === 0
    ? 'No Explosives'
    : carried
        .map(([id, count]) => `${count} × ${gdrs.explosives.find((each) => each.id === id)?.name ?? id}`)
        .join(', ');
}

function dimensionsOfCombatants(gdrs: GdrCatalog): readonly Dimension[] {
  const weapons = itemsByTheirRating('weapons', gdrs);
  const armors = itemsByTheirRating('armors', gdrs);
  const explosives = ['', ...itemsByTheirRating('explosives', gdrs).map(({ id }) => id)].flatMap((id) =>
    (id === '' ? [0] : [1, 2]).map((count) => {
      const name = explosivesText({ explosives: { [id]: count } }, gdrs);
      return { id: name, name };
    }),
  );
  const ofBoth = (
    id: string,
    name: string,
    values: readonly Thing[],
    of: (fighter: Fighter) => string,
  ): readonly Dimension[] => [
    { id, name, heading: 'two', values, of: (seen) => of(seen.of.own) },
    {
      id: `${id}OfOther`,
      name: `${name} of the other`,
      heading: 'two',
      values,
      of: (seen) => of(seen.of.other),
    },
  ];
  return [
    {
      id: 'moment',
      name: 'Moment of the Campaign',
      heading: 'both',
      note: 'When an Agent could have all of this',
      of: ({ of: { pair } }) => (pair.differs.kind === 'combatants' ? pair.differs.moment : ''),
      values: MOMENTS,
    },
    ...ofBoth('weapon', 'Weapon', weapons, ({ weapon }) => weapon),
    ...ofBoth('armor', 'Armor', armors, ({ armor }) => armor),
    ...ofBoth('explosives', 'Explosives', explosives, (fighter) => explosivesText(fighter, gdrs)),
    ...ATTRIBUTES.map(levelsOf),
  ];
}

const OF_ATTRIBUTES: Dimension = {
  id: 'attribute',
  name: 'Attribute',
  heading: 'two',
  note: 'Of which the one has two levels more',
  of: ({ of: { pair } }) => (pair.differs.kind === 'attributes' ? pair.differs.attribute : ''),
  values: ATTRIBUTES.map((id) => ({ id, name: ATTRIBUTE_NAMES[id] })),
};

/** By what the fights that judge a kind of things are told apart. */
export function dimensionsOf(kind: JudgedKind, gdrs: GdrCatalog): readonly Dimension[] {
  const ground = [DUEL, GROUP, DISTANCE, COVER, MODE, SIDE];
  switch (kind) {
    case 'attributes':
      return [...ground, PART, ATTACKED, OF_ATTRIBUTES];
    case 'combatants':
      return [...ground, PART, ATTACKED, ratioOf(kind), ...dimensionsOfCombatants(gdrs)];
    default:
      return [...ground, ATTACKED, ratioOf(kind), ...dimensionsOfItems(kind, gdrs)];
  }
}

/** The fights of each value of a dimension that there are any of, in the order of its values. */
export function groupsOf(
  fights: readonly SeenFight[],
  { of, values }: Pick<Dimension, 'of' | 'values'>,
): readonly { readonly value: DimensionValue; readonly fights: readonly SeenFight[] }[] {
  const byValue = byKey(fights, of);
  return values.flatMap((value) => {
    const own = byValue.get(value.id);
    return own === undefined ? [] : [{ value, fights: own }];
  });
}

/* Whose wins are counted */

/** CREVAL, Whose wins: the one of the two whose wins are counted, or each of them, one after the other. */
export interface WinsOf {
  readonly id: string;
  readonly name: string;
  readonly whose: WhoseWins | 'each';
}

/** CRVIEW, Groups: whose wins can be counted where a kind of things is judged, the usual one first. */
export function winsOf(kind: JudgedKind, gdrs: GdrCatalog): readonly WinsOf[] {
  const each: WinsOf = { id: 'each', name: 'Each of the two, one after the other', whose: 'each' };
  const higher: WinsOf = { id: 'rated', name: 'The one rated higher', whose: ratedHigher };
  if (kind === 'attributes') {
    return [{ id: 'more', name: 'The one with two levels more', whose: hasMoreOfIt }, each];
  }
  if (kind !== 'combatants') {
    return [
      higher,
      { id: 'price', name: 'The one that costs more', whose: itemThatCostsMore(kind, gdrs) },
      each,
    ];
  }
  const by = (id: string, name: string, of: (fighter: Fighter) => number): WinsOf => ({
    id,
    name,
    whose: whoHasMore((meeting, which) => of(meeting[which])),
  });
  return [
    higher,
    ...ATTRIBUTES.map((attribute) =>
      by(
        attribute,
        `The one with more ${ATTRIBUTE_NAMES[attribute]}`,
        ({ attributes }) => attributes[attribute],
      ),
    ),
    by('weapon', 'The one whose Weapon is rated higher', (fighter) => weaponPartOf(fighter, gdrs)),
    by('armor', 'The one with more armor points', (fighter) => armorPointsOf(fighter, gdrs)),
    by('explosives', 'The one whose Explosives count for more', (fighter) => explosivesPartOf(fighter, gdrs)),
    each,
  ];
}
