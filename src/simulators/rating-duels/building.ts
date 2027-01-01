/**
 * CREVAL: who meets whom in the Rating duels: two who are alike but for an Attribute, two who are alike but for an Item, and
 * two Agents whom a Player could have at the same time. Nothing here asks for a Combat rating, which is what they are to
 * check. Nothing here reads a browser.
 */
import {
  ATTRIBUTES,
  allAt,
  levelAfterMissions,
  type Attributes,
  type GdrCatalog,
} from '../../engine/index.ts';
import { hash } from '../hash.ts';
import { MOMENTS, boughtBy, type Moment } from '../match-ups/moments.ts';
import type { Fighter } from './fighting.ts';
import { DUELS_THAT_SHOOT, DUELS_THAT_THROW, RATING_DUELS } from './grounds.ts';
import type { Differs, ItemKind, JudgedKind, MeetingToCome } from './rating-duel-run.ts';

type Built = Omit<MeetingToCome, 'n' | 'pair'>;

const idsOf = (all: readonly { readonly id: string }[]): readonly string[] => all.map(({ id }) => id);
const ALL_DUELS = idsOf(RATING_DUELS);

/* The check that every Attribute matters */

/** By how many levels one of the two is better in a single Attribute, in hundredths. */
const LEVELS_MORE = 200;

/** Two average new Agents, who carry more than they can with ease, and Explosives. */
function attributeMeetings(gdrs: GdrCatalog, times: number): readonly Built[] {
  const second: Fighter = {
    attributes: allAt(gdrs.agentArchetype.level),
    weapon: 'machine_gun',
    armor: 'battle_suit',
    explosives: { frag_grenade: 2 },
  };
  return ATTRIBUTES.map((attribute) => ({
    differs: { kind: 'attributes', attribute },
    first: {
      ...second,
      attributes: { ...second.attributes, [attribute]: second.attributes[attribute] + LEVELS_MORE },
    },
    second,
    duels: ALL_DUELS,
    times,
  }));
}

/* Equipment */

/** The level of both in every Attribute, in hundredths: each in a third of the fights. */
const LEVELS = [300, 500, 800] as const;
const RIFLE = 'rifle';
const VEST = 'ballistic_vest';

/** The Items of a kind that are judged: no Weapon that only strikes, and no second Armor that gives no armor. */
function judgedItems(kind: ItemKind, gdrs: GdrCatalog): readonly string[] {
  switch (kind) {
    case 'weapons': {
      const shoots = new Set(
        gdrs.weaponHandlings.filter(({ shotTypes }) => shotTypes.length > 0).map(({ weapon }) => weapon),
      );
      return idsOf([...gdrs.weapons.values()].filter(({ id }) => shoots.has(id)));
    }
    case 'armors':
      return idsOf(
        [...gdrs.armors.values()].filter(({ id, armor }) => armor > 0 || id === gdrs.equipment.fallbackArmor),
      );
    case 'explosives':
      return idsOf(gdrs.explosives);
  }
}

function itemMeetings(kind: ItemKind, gdrs: GdrCatalog, times: number): readonly Built[] {
  const items = judgedItems(kind, gdrs);
  const clothes = kind === 'armors' ? [VEST] : [gdrs.equipment.fallbackArmor, VEST];
  const duels = idsOf(kind === 'explosives' ? DUELS_THAT_THROW : DUELS_THAT_SHOOT);
  const fighterWith = (item: string, level: number, armor: string): Fighter => ({
    attributes: allAt(level),
    weapon: kind === 'weapons' ? item : RIFLE,
    armor: kind === 'armors' ? item : armor,
    explosives: kind === 'explosives' ? { [item]: 1 } : {},
  });
  return items.flatMap((second, at) =>
    items.slice(0, at).flatMap((first) =>
      LEVELS.flatMap((level) =>
        clothes.map((armor) => ({
          differs: { kind, first, second },
          first: fighterWith(first, level, armor),
          second: fighterWith(second, level, armor),
          duels,
          times,
        })),
      ),
    ),
  );
}

/* Combatants */

/** By how many levels an Attribute of somebody lies above or below the others at the most. */
const UNEVEN = 3;
/** Nobody has less than this level in an Attribute, in hundredths. */
const LEAST_LEVEL = 100;
/** How many Explosives somebody carries at the most. */
const MOST_EXPLOSIVES = 2;

/** Numbers that look like chance, from 0 up to 1, one after another, and always the same for the same seed. */
function drawing(seed: string): () => number {
  const start = Array.from(seed).reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 100_003, 7);
  let drawn = 0;
  return () => {
    drawn += 1;
    return hash(start, drawn);
  };
}

function combatantMeetings(gdrs: GdrCatalog, pairs: number, seed: string): readonly Built[] {
  const draw = drawing(seed);
  const upTo = (most: number): number => Math.floor(draw() * (most + 1));
  const oneOf = <T>(all: readonly T[]): T => all[upTo(all.length - 1)] as T;
  const shoots = new Set(judgedItems('weapons', gdrs));
  const drawn = (moment: Moment): Fighter => {
    const level = levelAfterMissions(
      gdrs.attributeParameters,
      gdrs.agentArchetype.level,
      upTo(moment.best.missions),
    );
    const explosives = boughtBy(gdrs.explosives, moment, gdrs);
    const count = explosives.length === 0 ? 0 : upTo(MOST_EXPLOSIVES);
    return {
      attributes: Object.fromEntries(
        ATTRIBUTES.map((attribute) => [
          attribute,
          Math.max(LEAST_LEVEL, level + 100 * (upTo(2 * UNEVEN) - UNEVEN)),
        ]),
      ) as Attributes,
      weapon: oneOf(boughtBy(gdrs.weapons.values(), moment, gdrs).filter(({ id }) => shoots.has(id))).id,
      armor: oneOf([gdrs.equipment.fallbackArmor, ...idsOf(boughtBy(gdrs.armors.values(), moment, gdrs))]),
      explosives: count === 0 ? {} : { [oneOf(explosives).id]: count },
    };
  };
  return Array.from({ length: pairs }, (_, at) => {
    const moment = MOMENTS[at % MOMENTS.length] as Moment;
    return {
      differs: { kind: 'combatants', moment: moment.id },
      first: drawn(moment),
      second: drawn(moment),
      duels: ALL_DUELS,
      times: 1,
    };
  });
}

/** How much of each is fought. */
export interface Amount {
  /** How often two who differ in an Attribute meet in each way, and how often two with different Items do. */
  readonly attributes: number;
  readonly items: number;
  /** How many pairs of Combatants are drawn. */
  readonly pairs: number;
}

/** CREVAL: at least 200 pairs are drawn. */
export const FULL_AMOUNT: Amount = { attributes: 50, items: 1, pairs: 400 };

/** CREVAL, Rating pair: two Items are one, in however many ways they meet; any other two who meet are one by themselves. */
const pairOf = (differs: Differs, at: number): string =>
  'first' in differs ? `${differs.kind} ${differs.first} ${differs.second}` : String(at);

/** All who meet in a run that judges some kinds of things. */
export function builtMeetings(
  gdrs: GdrCatalog,
  judges: readonly JudgedKind[],
  { attributes, items, pairs }: Amount,
  seed: string,
): readonly MeetingToCome[] {
  const numbers = new Map<string, number>();
  return judges
    .flatMap((kind) =>
      kind === 'attributes'
        ? attributeMeetings(gdrs, attributes)
        : kind === 'combatants'
          ? combatantMeetings(gdrs, pairs, seed)
          : itemMeetings(kind, gdrs, items),
    )
    .map((meeting, at) => {
      const key = pairOf(meeting.differs, at);
      const pair = numbers.get(key) ?? numbers.size + 1;
      numbers.set(key, pair);
      return { ...meeting, n: at + 1, pair };
    });
}
