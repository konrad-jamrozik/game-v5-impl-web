/**
 * QCOMBAT, Measured from Tactical combats: what the courses of many fights come to, so that Quick combats can be laid
 * beside Tactical combats. It reads fights as `sample-fights.ts` keeps them with `--course`, and adds up what each side
 * did from the first Fire of a fight on, because until then only a Tactical combat has something to tell: the way there.
 */
import type { GdrCatalog } from '../src/gdr/index.ts';
import type { Side } from '../src/engine/index.ts';
import { must } from '../src/kernel/index.ts';
import type { Deeds, FightCourse, KindCourse, RoundCourse } from './fight-course.ts';
import type { MissionFightJob, MissionFightResult } from './mission-fight-setup.ts';

/** A fight of either kind whose course is known. */
export type CoursedFight = Pick<MissionFightJob, 'site' | 'team'> &
  Pick<MissionFightResult, 'outcome'> & {
    readonly agents: { readonly dead: number; readonly incapacitated: number };
    readonly enemies: { readonly dead: number; readonly incapacitated: number };
    readonly course: FightCourse;
  };

export const otherSide = (side: Side): Side => (side === 'agents' ? 'enemies' : 'agents');

/** In which Combat round the first Fire of a fight came; 0 where nobody ever shot. */
const roundOfContact = ({ firstFire }: FightCourse): number => {
  const first = Math.min(firstFire.agents ?? Infinity, firstFire.enemies ?? Infinity);
  return Number.isFinite(first) ? Math.floor(first) : 0;
};

const OF_ROUNDS = [
  'able',
  'fell',
  'shooters',
  'targets',
  'ducking',
  'unnerved',
  'fires',
  'chance',
  'open',
  'distance',
  'squares',
  'hits',
  'harm',
  'releases',
  'hurt',
  'blastHarm',
  'blastStun',
  'blows',
] as const satisfies readonly (keyof RoundCourse)[];

/** What one side did and bore in some fights, as sums, so that they can be added up before anything is divided. */
export type Sums = Record<
  | (typeof OF_ROUNDS)[number]
  | 'fights'
  | 'rounds'
  /** How many of the side there were, and what became of them. */
  | 'people'
  | 'dead'
  | 'incapacitated'
  /** The armor and the Health they lost, and the exhaustion the fight cost them, over all Combat rounds. */
  | 'taken'
  | 'exhaustion'
  | 'allAble'
  /** The Explosives that leave flames which the side used, and the harm they did with the burns of the other side. */
  | 'burners'
  | 'burnerHarm',
  number
>;

export const noSums = (): Sums =>
  Object.fromEntries(
    [
      ...OF_ROUNDS,
      'fights',
      'rounds',
      'people',
      'dead',
      'incapacitated',
      'taken',
      'exhaustion',
      'allAble',
      'burners',
      'burnerHarm',
    ].map((name) => [name, 0]),
  ) as Sums;

export function addSums<K extends string>(into: Record<K, number>, from: Readonly<Record<K, number>>): void {
  for (const name of Object.keys(from) as K[]) {
    into[name] += from[name];
  }
}

/** The sums of one side of one fight. */
export function sumsOf({ team, course, ...fight }: CoursedFight, side: Side, gdrs: GdrCatalog): Sums {
  const sums = noSums();
  const rounds = course[side].slice(roundOfContact(course));
  sums.fights = 1;
  sums.rounds = rounds.length;
  sums.people = course[side][0]?.able ?? 0;
  sums.dead = fight[side].dead;
  sums.incapacitated = fight[side].incapacitated;
  for (const round of rounds) {
    for (const name of OF_ROUNDS) {
      sums[name] += round[name];
    }
  }
  for (const kind of course.kinds.filter((each) => each.side === side)) {
    const brought = side === 'agents' ? (team[Number(kind.kind)]?.exhaustion ?? 0) : 0;
    sums.exhaustion += kind.exhaustion - brought * kind.count;
    sums.allAble += kind.able;
    sums.taken += kind.taken;
  }
  for (const each of course.explosives.filter((one) => one.side === side)) {
    const explosive = gdrs.explosives.find(({ id }) => id === each.explosive);
    if (must(explosive, each.explosive).burnRadius !== null) {
      sums.burners += each.releases;
      sums.burnerHarm += each.harm;
    }
  }
  if (sums.burners > 0) {
    sums.burnerHarm += course.burnt[otherSide(side)];
  }
  return sums;
}

/** What the sums of a side come to, each with the words in which it is printed. */
export const RATES = {
  rounds: { text: 'Combat rounds from the first Fire on', of: (s) => s.rounds / s.fights },
  shooting: { text: 'Share of those Able to fight who shoot in a round', of: (s) => s.shooters / s.able },
  ducking: { text: 'Share who are Ducking as a round ends', of: (s) => s.ducking / (s.able - s.fell) },
  unnerved: { text: 'Share who are Unnerved', of: (s) => s.unnerved / (s.able - s.fell) },
  fires: { text: 'Fires of a shooter in a round', of: (s) => s.fires / s.shooters },
  distance: { text: 'Distance of a Fire, in Tiles', of: (s) => s.distance / s.fires },
  open: { text: 'Hit chance if the target stood in the open', of: (s) => s.open / s.fires },
  seen: { text: 'What cover and Ducking leave of it', of: (s) => s.chance / s.open },
  hits: { text: 'Hits for each hit foretold', of: (s) => s.hits / s.chance },
  harm: { text: 'Harm of a hit, in points', of: (s) => s.harm / s.hits },
  targets: { text: 'Targets for each shooter', of: (s) => s.targets / s.shooters },
  releases: { text: 'Explosives used by each in a round', of: (s) => s.releases / s.able },
  hurt: { text: 'Opponents hurt by a Blast', of: (s) => s.hurt / s.releases },
  blastHarm: { text: 'Harm of a Blast to each of them', of: (s) => s.blastHarm / s.hurt },
  blastStun: { text: 'Stun of a Blast to each of them', of: (s) => s.blastStun / s.hurt },
  burnHarm: { text: 'Harm of an Explosive that leaves flames', of: (s) => s.burnerHarm / s.burners },
  blows: { text: 'Blows of each in a round', of: (s) => s.blows / s.able },
  exhaustion: { text: 'Exhaustion of a round', of: (s) => s.exhaustion / s.allAble },
  taken: { text: 'Harm taken for each who fell', of: (s) => s.taken / (s.dead + s.incapacitated) },
} as const satisfies Record<string, { text: string; of: (sums: Sums) => number }>;
export type Rate = keyof typeof RATES;

/** How those with one Weapon shot: their Fires, in how many Combat rounds, and the Hit chance in the open. */
export type WeaponSums = Record<'fires' | 'shot' | 'open' | 'able', number>;

/** The sums of each Weapon in one fight, over those of one side or of both. */
export function weaponSumsOf(
  { site, team, course }: Pick<CoursedFight, 'site' | 'team' | 'course'>,
  gdrs: GdrCatalog,
  only: Side | null = null,
): Map<string, WeaponSums> {
  const all = new Map<string, WeaponSums>();
  const weaponOf = ({ side, kind }: KindCourse): string =>
    side === 'agents'
      ? must(team[Number(kind)], `Part ${kind} of the team at ${site}`).weapon
      : must(gdrs.enemyArchetypes.get(kind), kind).weapon;
  for (const kind of course.kinds) {
    if (only === null || kind.side === only) {
      const weapon = weaponOf(kind);
      const sums = all.get(weapon) ?? { fires: 0, shot: 0, open: 0, able: 0 };
      all.set(weapon, sums);
      addSums(sums, {
        fires: kind.fires,
        shot: kind.shot,
        open: (kind as Deeds).open,
        able: kind.able - kind.count * roundOfContact(course),
      });
    }
  }
  return all;
}
