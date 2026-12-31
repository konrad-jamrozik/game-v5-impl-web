/**
 * BPASS, Which Match-ups count: what a Player could have by an early, a middle, and a late Turn, and in which ways a team
 * can use it. All of this is assumed, and only the Game designer can say whether a Player would really have it and do so.
 * The Values screen shows it to them, and here is where it is changed. What could be bought by then, and which Mission
 * sites there are, is not assumed but follows from the operation levels. Nothing here reads a browser.
 */
import {
  initiativeOperationLevels,
  type GdrCatalog,
  type MissionSiteArchetypeGdr,
} from '../../engine/index.ts';
import { levelOfSite } from '../values/combat.ts';
import type { MomentId, WayId } from './match-up.ts';

/** What somebody has, and how many Missions they have survived. */
export interface Kit {
  readonly missions: number;
  readonly weapon: string;
  /** Null for the Fallback Armor, which costs nothing. */
  readonly armor: string | null;
  readonly explosives: Readonly<Record<string, number>>;
}

export interface Moment {
  readonly id: MomentId;
  readonly name: string;
  /** The Turn that is thought of. */
  readonly turn: number;
  /** From which to which operation level its Mission sites are; whatever a Lead up to there Unlocks can be bought. */
  readonly levels: readonly [least: number, most: number];
  /** What the equipment of the team may cost at the most. */
  readonly money: number;
  /** How many Agents can be Deployed at once. */
  readonly transportCap: number;
  /** What most of the Agents are like, and what the very good ones are like. */
  readonly most: Kit;
  readonly best: Kit;
}

export const MOMENTS: readonly Moment[] = [
  {
    id: 'early',
    name: 'Early',
    turn: 50,
    levels: [1, 2],
    money: 1_000,
    transportCap: 16,
    most: { missions: 1, weapon: 'combat_pistol', armor: null, explosives: {} },
    best: {
      missions: 5,
      weapon: 'combat_pistol',
      armor: 'padded_jacket',
      explosives: {},
    },
  },
  {
    id: 'middle',
    name: 'Middle',
    turn: 150,
    levels: [3, 4],
    money: 15_000,
    transportCap: 32,
    most: { missions: 5, weapon: 'rifle', armor: 'ballistic_vest', explosives: { frag_grenade: 1 } },
    best: {
      missions: 15,
      weapon: 'rifle',
      armor: 'battle_suit',
      explosives: { frag_grenade: 2 },
    },
  },
  {
    id: 'late',
    name: 'Late',
    turn: 250,
    levels: [5, 6],
    money: 100_000,
    transportCap: 64,
    most: {
      missions: 12,
      weapon: 'laser_rifle',
      armor: 'tactical_armor',
      explosives: { frag_grenade: 1 },
    },
    best: {
      missions: 30,
      weapon: 'laser_rifle',
      armor: 'augmented_battle_suit',
      explosives: { frag_grenade: 2 },
    },
  },
];

export interface Way {
  readonly id: WayId;
  readonly name: string;
  /** How many of the very good ones there are; all of them where this is null. */
  readonly best: number | null;
  /** The fewest Agents who are such a team. */
  readonly least: number;
  /** It is the smallest such team whose Odds of a Mission are at least these, in percent. */
  readonly odds: number;
  /** Whether it is tried at every other Mission site only, since it counts for less. */
  readonly isRarer: boolean;
}

export const WAYS: readonly Way[] = [
  { id: 'many', name: 'Many Agents, two of them very good', best: 2, least: 5, odds: 50, isRarer: false },
  { id: 'few', name: 'A few very good Agents', best: null, least: 2, odds: 50, isRarer: false },
  { id: 'more', name: 'Somewhat more Agents than needed', best: 2, least: 5, odds: 80, isRarer: true },
];

export const momentOf = (id: MomentId): Moment => MOMENTS.find((moment) => moment.id === id) as Moment;
export const wayOf = (id: WayId): Way => WAYS.find((way) => way.id === id) as Way;

/** The kinds of Mission sites that there are by a moment, those of the lowest level first. */
export const sitesBy = (
  { levels: [least, most] }: Moment,
  gdrs: GdrCatalog,
): readonly MissionSiteArchetypeGdr[] =>
  gdrs.missionSiteArchetypes
    .flatMap((site) => {
      const level = levelOfSite(site, gdrs);
      return level !== null && level >= least && level <= most ? [{ site, level }] : [];
    })
    .sort((a, b) => a.level - b.level)
    .map(({ site }) => site);

export interface ForSale {
  /** Null for what nobody can buy. */
  readonly price: number | null;
  /** The Leads of which any one Unlocks it; null for what is Unlocked from the start. */
  readonly unlockedBy: readonly string[] | null;
}

/** Whether an Agent of a Campaign can come by a Weapon, an Armor, or an Explosive at all. */
export const isSold = ({ price, unlockedBy }: ForSale): boolean => price !== null && unlockedBy?.length !== 0;

/** Of some Weapons, Armors, or Explosives, those that can be bought by a moment, the cheapest first. */
export function boughtBy<T extends ForSale>(
  items: Iterable<T>,
  { levels: [, most] }: Pick<Moment, 'levels'>,
  gdrs: GdrCatalog,
): readonly T[] {
  const { leads } = initiativeOperationLevels(gdrs);
  return [...items]
    .filter(
      ({ price, unlockedBy }) =>
        price !== null &&
        (unlockedBy === null || unlockedBy.some((lead) => (leads.get(lead) ?? Infinity) <= most)),
    )
    .sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
}
