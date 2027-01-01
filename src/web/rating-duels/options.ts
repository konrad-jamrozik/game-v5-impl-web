/**
 * CRVIEW, Groups and Values: what is chosen on the Combat rating viewer, which the Global configuration keeps as the text of
 * a JSON object, so that the screen opens as it was left: the run, the tab, the Rating pair, and for each kind of things
 * that is judged whose wins are counted, by what the fights are grouped, and which are left out. Also the usual questions,
 * each of which sets all of that at once. Nothing here reads a browser.
 */
import { ATTRIBUTES, ATTRIBUTE_NAMES, type GdrCatalog } from '../../engine/index.ts';
import type { SeenFight } from '../../simulators/rating-duels/counting.ts';
import {
  dimensionsOf,
  winsOf,
  type Dimension,
  type WinsOf,
} from '../../simulators/rating-duels/dimensions.ts';
import type { OutOfOrder } from '../../simulators/rating-duels/out-of-order.ts';
import { JUDGED_KINDS, type JudgedKind } from '../../simulators/rating-duels/rating-duel-run.ts';
import { JUDGED_NAMES } from './lines.ts';

/** The Global configuration setting that holds it. */
export const RATING_VIEWER_SETTING = 'combatRatingViewerOptions';

/** The whole run, or a kind of things that is judged. */
type ViewerTab = 'run' | JudgedKind;
export const VIEWER_TABS: readonly { readonly tab: ViewerTab; readonly label: string }[] = [
  { tab: 'run', label: 'The whole run' },
  ...JUDGED_KINDS.map((tab) => ({ tab, label: JUDGED_NAMES[tab] })),
];

/** So many steps of groups there are at most. */
export const MOST_GROUPS = 3;
/** So many lines a chart has at most, since there are no more colours that are told apart. */
const MOST_LINES = 6;
/** Narrows the fights down to some Rating pairs, by their numbers. No list offers it, since a run has hundreds of them. */
export const ONLY_PAIRS = 'pair';

/** What is asked of the fights that judge a kind of things, by the identifiers of `dimensions.ts`. */
export interface Asked {
  readonly wins: string;
  /** From the largest groups to the smallest. */
  readonly groups: readonly string[];
  /** What is not left out: of each thing that is narrowed down the values that stay, or all where there are none. */
  readonly only: Readonly<Record<string, readonly string[]>>;
  /** By what the lines of a chart are told apart; empty for a single line. */
  readonly lines: string;
}

export interface ViewerOptions {
  /** The identifier of the run that is loaded; empty for the one that was begun last. */
  readonly run: string;
  /** Whether it shows as it was reported, with all of its fights and the Combat ratings of its own day. */
  readonly asReported: boolean;
  readonly tab: ViewerTab;
  /** The number of the Rating pair that is chosen. */
  readonly pair: number | null;
  /** The identifier of the run to which the chosen Rating pair belongs, and those to which something is narrowed down. */
  readonly pairsOf: string;
  /** What was asked last of each kind; nothing before the first time. */
  readonly asked: Readonly<Partial<Record<JudgedKind, Asked>>>;
}

/* What the setting holds */

type Given = Readonly<Record<string, unknown>>;
const recordOf = (value: unknown): Given =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Given) : {};
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const textsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((each) => typeof each === 'string') : [];

function askedIn(value: unknown): Asked {
  const { wins, groups, only, lines } = recordOf(value);
  return {
    wins: textOf(wins),
    groups: textsOf(groups),
    only: Object.fromEntries(Object.entries(recordOf(only)).map(([id, values]) => [id, textsOf(values)])),
    lines: textOf(lines),
  };
}

export function viewerOptionsOf(stored: unknown): ViewerOptions {
  let held: Given = {};
  try {
    held = recordOf(JSON.parse(typeof stored === 'string' && stored !== '' ? stored : '{}'));
  } catch {
    // It opens as it does at first.
  }
  const { pair } = held;
  const asked = recordOf(held['asked']);
  return {
    run: textOf(held['run']),
    asReported: held['asReported'] === true,
    tab: VIEWER_TABS.find(({ tab }) => tab === held['tab'])?.tab ?? 'run',
    pair: typeof pair === 'number' && Number.isInteger(pair) ? pair : null,
    pairsOf: textOf(held['pairsOf']),
    asked: Object.fromEntries(
      JUDGED_KINDS.flatMap((kind) => (kind in asked ? [[kind, askedIn(asked[kind])]] : [])),
    ),
  };
}

/** What is chosen, without the Rating pairs of another run than the one that shows. */
export function optionsFor(options: ViewerOptions, run: string): ViewerOptions {
  if (options.pairsOf === run) {
    return options;
  }
  const everyPair = ({ only, ...own }: Asked): Asked => {
    const { [ONLY_PAIRS]: _, ...others } = only;
    return { ...own, only: others };
  };
  return {
    ...options,
    pair: null,
    pairsOf: run,
    asked: Object.fromEntries(Object.entries(options.asked).map(([kind, own]) => [kind, everyPair(own)])),
  };
}

/* The usual questions */

/** Questions that are asked again and again, under what their names have in common where there is such a thing. */
interface UsualQuestions {
  readonly lead?: string;
  readonly questions: readonly {
    /** The whole question. */
    readonly name: string;
    /** As it stands on its button, after what the names have in common. */
    readonly label: string;
    readonly asked: Asked;
  }[];
}

const asked = (wins: string, groups: readonly string[], lines: string, only: Asked['only'] = {}): Asked => ({
  wins,
  groups,
  lines,
  only,
});
const question = (name: string, of: Asked): UsualQuestions['questions'][number] => ({
  name,
  label: name,
  asked: of,
});

/** CRVIEW, Groups: about the same Combat rating, i.e. up to 1.25 times as high, by the groups of `dimensions.ts`. */
const ABOUT_THE_SAME = ['higher-0', 'same', 'lower-0'];

function sameRatingMore(wins: string, label: string, name: string): UsualQuestions['questions'][number] {
  const isAttribute = ATTRIBUTES.some((each) => each === wins);
  return {
    name,
    label,
    asked: asked(wins, isAttribute ? [wins, 'group'] : ['group', 'ratio'], 'group', {
      ratio: ABOUT_THE_SAME,
    }),
  };
}

/** What is usually asked of a kind of things, the first of which is asked until something else is. */
export function usualQuestions(kind: JudgedKind): readonly UsualQuestions[] {
  if (kind === 'attributes') {
    return [
      {
        questions: [
          question('Where does each Attribute help?', asked('more', ['attribute', 'duel'], 'mode')),
          question(
            'Which Attributes help in each Rating duel?',
            asked('more', ['duel', 'attribute'], 'mode'),
          ),
          question('Simultaneous or Turn-based?', asked('more', ['mode', 'attribute'], 'mode')),
          question('Does attacking first decide it?', asked('more', ['attacked', 'attribute'], 'attacked')),
        ],
      },
    ];
  }
  if (kind === 'combatants') {
    const better = [
      ['weapon', 'a better Weapon'],
      ['armor', 'a better Armor'],
      ['explosives', 'better Explosives'],
    ] as const;
    return [
      {
        questions: [
          question('Does the one rated higher win more?', asked('rated', ['ratio', 'group'], '')),
          question('Near or far?', asked('rated', ['distance', 'ratio'], 'distance')),
          question('In which Rating duels?', asked('rated', ['group', 'duel'], 'group')),
          question('Simultaneous or Turn-based?', asked('rated', ['mode', 'ratio'], 'mode')),
          question('Does the side matter?', asked('each', ['side', 'mode'], 'side')),
          question('Does attacking first decide it?', asked('rated', ['attacked', 'ratio'], 'attacked')),
        ],
      },
      {
        lead: 'Same Combat rating, more',
        questions: ATTRIBUTES.map((attribute) => {
          const label = ATTRIBUTE_NAMES[attribute];
          return sameRatingMore(attribute, label, `Same Combat rating, more ${label}`);
        }),
      },
      {
        lead: 'Same Combat rating, and',
        questions: better.map(([wins, label]) =>
          sameRatingMore(wins, label, `Same Combat rating, and ${label}`),
        ),
      },
    ];
  }
  // With an Explosive two fight at one distance alone, in the open and behind half-walls.
  const where = kind === 'explosives' ? 'cover' : 'distance';
  return [
    {
      questions: [
        question('Does the one rated higher win more?', asked('rated', ['ratio'], where)),
        question('Is the one that costs more the better one?', asked('price', ['ratio'], where)),
        question('Where is each one good?', asked('each', ['item', where], where)),
        question('How good is each against each other?', asked('each', ['item', 'otherItem'], where)),
        question('Simultaneous or Turn-based?', asked('rated', ['mode', 'ratio'], 'mode')),
        question('Does the side matter?', asked('each', ['side', 'mode'], 'side')),
        question('Does attacking first decide it?', asked('each', ['attacked', 'item'], 'attacked')),
      ],
    },
  ];
}

const firstAsked = (kind: JudgedKind): Asked => {
  const first = usualQuestions(kind)[0]?.questions[0];
  if (first === undefined) {
    throw new Error(`Nothing is usually asked of ${kind}.`);
  }
  return first.asked;
};

/* What is asked, with what it refers to */

export interface AskedOf {
  readonly kind: JudgedKind;
  readonly asked: Asked;
  readonly dimensions: readonly Dimension[];
  readonly wins: WinsOf;
  readonly groups: readonly Dimension[];
  readonly lines: Dimension | null;
  /** What is narrowed down, in the order in which it was chosen, with the values that stay. */
  readonly only: readonly { readonly dimension: Dimension; readonly values: readonly string[] }[];
  /** The numbers of the Rating pairs to which it is narrowed down; null for all. */
  readonly pairs: readonly number[] | null;
}

/** What is asked of a kind, without whatever this Game build does not know. */
export function askedOf(given: Asked | undefined, kind: JudgedKind, gdrs: GdrCatalog): AskedOf {
  const dimensions = dimensionsOf(kind, gdrs);
  const known = (id: string): Dimension | undefined => dimensions.find((each) => each.id === id);
  const own = given ?? firstAsked(kind);
  const whose = winsOf(kind, gdrs);
  const wins = whose.find(({ id }) => id === own.wins) ?? whose[0];
  if (wins === undefined) {
    throw new Error(`Nobody's wins are counted of ${kind}.`);
  }
  const groups = [...new Set(own.groups)].flatMap((id) => known(id) ?? []).slice(0, MOST_GROUPS);
  const pairs = own.only[ONLY_PAIRS];
  return {
    kind,
    asked: own,
    dimensions,
    wins,
    groups,
    lines: linesOffered(dimensions).find(({ id }) => id === own.lines) ?? null,
    only: Object.entries(own.only).flatMap(([id, values]) => {
      const dimension = known(id);
      return dimension === undefined ? [] : [{ dimension, values }];
    }),
    pairs: pairs === undefined ? null : pairs.map(Number),
  };
}

/** By what the lines of a chart can be told apart: whatever has few enough values. */
export const linesOffered = (dimensions: readonly Dimension[]): readonly Dimension[] =>
  dimensions.filter(({ values }) => values.length <= MOST_LINES);

/** The fights that are not left out; `but` names something by which none is left out this time. */
export function notLeftOut(
  fights: readonly SeenFight[],
  { only, pairs }: Pick<AskedOf, 'only' | 'pairs'>,
  but?: string,
): readonly SeenFight[] {
  const narrowed = only.filter(({ dimension, values }) => values.length > 0 && dimension.id !== but);
  const numbers = pairs === null ? null : new Set(pairs);
  return narrowed.length === 0 && numbers === null
    ? fights
    : fights.filter(
        (fight) =>
          (numbers === null || numbers.has(fight.of.pair.n)) &&
          narrowed.every(({ dimension, values }) => values.includes(dimension.of(fight))),
      );
}

/* Where something that is out of order is seen */

/** CRVIEW, The whole run: what is chosen so that something that is out of order is seen, with just its fights. */
export function shownOf(each: OutOfOrder): Pick<ViewerOptions, 'tab' | 'pair'> & { readonly asked: Asked } {
  switch (each.what) {
    case 'rated':
    case 'costsMore': {
      const { n, kind } = each.items;
      const where = kind === 'explosives' ? 'cover' : 'distance';
      return {
        tab: kind,
        pair: n,
        asked: asked(each.what === 'rated' ? 'rated' : 'price', ['duel'], where, {
          [ONLY_PAIRS]: [String(n)],
        }),
      };
    }
    case 'group':
      return {
        tab: 'combatants',
        pair: null,
        asked: asked('rated', ['group', 'ratio'], 'group', { [ONLY_PAIRS]: each.group.pairs.map(String) }),
      };
    case 'helpsNowhere':
      return {
        tab: 'attributes',
        pair: null,
        asked: asked('more', ['duel'], 'mode', { attribute: [each.attribute] }),
      };
    case 'worth': {
      const { id } = each.worth;
      const isAttribute = ATTRIBUTES.some((attribute) => attribute === id);
      return {
        tab: 'combatants',
        pair: null,
        asked: asked(id, isAttribute ? [id, 'group'] : ['group', 'ratio'], 'group'),
      };
    }
  }
}
