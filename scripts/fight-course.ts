/**
 * QCOMBAT, Measured from Tactical combats: the course of a Tactical combat, i.e. what each side did in each Combat round
 * of it, and what the Combatants of each kind did in all of it. `sample-fights.ts` keeps it with `--course`, and
 * `quick-fit.ts` reads from it what a Quick combat on the same Combat map has to come to, e.g. from how far off the
 * sides shoot, and how many of a side do so at once.
 *
 * Every number is a sum, so that courses can be added up before anything is divided. Harm is the armor and the Health
 * that is lost, in points.
 */
import type { Side } from '../src/engine/index.ts';
import {
  lengthPlaceOf,
  openChance,
  spreadPlace,
  tableInTheOpen,
} from '../src/engine/mechanics/tactical-combat/tactical-ai/estimate.ts';
import type { TacticalCombatResult } from '../src/engine/mechanics/tactical-combat/combat-result.ts';
import {
  isDucking,
  type TacticalCombatState,
  type TacticalHarmRecord,
} from '../src/engine/mechanics/tactical-combat/tactical-state.ts';
import type { QuickRecord } from '../src/engine/mechanics/quick-combat/quick-combat.ts';
import { must } from '../src/kernel/index.ts';

/** What is summed up over the Fires, the Blasts, and the Blows of somebody. */
const DEEDS = [
  /** The Fires, the Hit chances of these, what these would have been at somebody standing in the open, and how far off
   * the targets were, in Tiles, with the squares of that. */
  'fires',
  'chance',
  'open',
  'distance',
  'squares',
  /** How many shots hit an opponent, and the harm they did. */
  'hits',
  'harm',
  /** How many Explosives were used, how many opponents the Blasts hurt, the harm they did, and the Stun. */
  'releases',
  'hurt',
  'blastHarm',
  'blastStun',
  /** The Blows, how many of them hit, and the harm and the Stun they did. */
  'blows',
  'blowHits',
  'blowHarm',
  'blowStun',
  /** What shots, Blasts, and Blows did to the own side. */
  'ownHarm',
] as const;
type Deed = (typeof DEEDS)[number];
export type Deeds = Readonly<Record<Deed, number>>;

/** What was counted as a Combat round began or ended, or over all that was done in it. */
export interface RoundCourse extends Deeds {
  /** How many were Able to fight as it began. */
  readonly able: number;
  /** How many shot in it, and at how many. */
  readonly shooters: number;
  readonly targets: number;
  /** How many of those still Able to fight were Ducking as it ended, and how many were Unnerved. */
  readonly ducking: number;
  readonly unnerved: number;
  /** How many stopped being Able to fight in it. */
  readonly fell: number;
}

/** The Combatants of one kind: the Agents of one part of the team, or the Enemies of one EnemyArchetype. */
export interface KindCourse extends Deeds {
  readonly side: Side;
  readonly kind: string;
  readonly count: number;
  /** In how many Combat rounds they were Able to fight, in how many of these they shot, and were left Ducking. */
  readonly able: number;
  readonly shot: number;
  readonly ducked: number;
  /** The Fires by their Shot type. */
  readonly shotTypes: Readonly<Record<string, number>>;
  /** The harm they took, the exhaustion the fight cost them, and what became of them. */
  readonly taken: number;
  readonly exhaustion: number;
  readonly dead: number;
  readonly incapacitated: number;
  readonly unconscious: number;
}

/** What the Explosives of one kind did that one side used: how many there were, and what they did to opponents. */
interface ExplosiveCourse {
  readonly side: Side;
  readonly explosive: string;
  readonly releases: number;
  readonly hurt: number;
  readonly harm: number;
  readonly stun: number;
}

export interface FightCourse {
  readonly agents: readonly RoundCourse[];
  readonly enemies: readonly RoundCourse[];
  readonly kinds: readonly KindCourse[];
  readonly explosives: readonly ExplosiveCourse[];
  /** The harm that burns did to each side. */
  readonly burnt: Readonly<Record<Side, number>>;
  /** When each side first shot, in Combat rounds from Begin on; null where it never did. */
  readonly firstFire: Readonly<Record<Side, number | null>>;
}

type Counts<K extends string> = Record<K, number>;
type ExplosiveCount = 'releases' | 'hurt' | 'harm' | 'stun';
const noDeeds = (): Counts<Deed> => Object.fromEntries(DEEDS.map((deed) => [deed, 0])) as Counts<Deed>;
const rounded = <T extends object>(counts: T): T =>
  Object.fromEntries(
    Object.entries(counts).map(([name, value]) => [
      name,
      typeof value === 'number' ? Math.round(100 * value) / 100 : value,
    ]),
  ) as T;

/** Watches a Tactical combat as it goes, and tells its course once it has ended. */
export function courseWatcher(kindOf: (side: Side, place: number) => string): {
  /** To be called with the state after each Tick. */
  readonly each: (state: TacticalCombatState) => void;
  readonly course: (ended: TacticalCombatState) => FightCourse;
} {
  const ends: RoundEnd[] = [];
  const seenAt = ({ combatants }: TacticalCombatState): RoundEnd => ({
    able: combatants.map(({ condition, unconscious }) => condition === 'ableToFight' && !unconscious),
    ducking: combatants.map(isDucking),
    unnerved: combatants.map(({ unnerved }) => unnerved !== null),
  });
  return {
    each: (state) => {
      if (state.time % state.rules.phaseTime === 0) {
        ends.push(seenAt(state));
      }
    },
    course: (ended) => courseOf(ended, [...ends, seenAt(ended)], kindOf),
  };
}

/** The course of a Quick combat, in the same form, so that both can be laid side by side. */
export function courseOfQuickCombat(
  { attacks, rounds }: QuickRecord,
  { agents, enemies }: Pick<TacticalCombatResult, 'agents' | 'enemies'>,
  kindOf: (side: Side, place: number) => string,
): FightCourse {
  const all = [...agents, ...enemies];
  const sideOf = (place: number): Side => (place < agents.length ? 'agents' : 'enemies');
  const held = Math.max(1, rounds.length);
  const did = all.map(() => Array.from({ length: held }, noDeeds));
  const deedsOf = (who: number, at: number): Counts<Deed> => must(did[who]?.[at], 'What somebody did');
  const taken = all.map(() => 0);
  const shotAt = Array.from({ length: held }, () => ({
    agents: new Set<number>(),
    enemies: new Set<number>(),
  }));
  const explosives = new Map<string, { side: Side; explosive: string } & Counts<ExplosiveCount>>();
  const firstFire: Record<Side, number | null> = { agents: null, enemies: null };
  for (const attack of attacks) {
    const at = attack.round - 1;
    const side = sideOf(attack.by);
    const deeds = deedsOf(attack.by, at);
    const harm = attack.harmed.reduce(
      (sum, each) => sum + each.armorRemoved + each.healthRemovedHundredths / 100,
      0,
    );
    const stun = attack.harmed.reduce((sum, each) => sum + each.stun, 0);
    for (const each of attack.harmed) {
      taken[each.combatant] =
        (taken[each.combatant] as number) + each.armorRemoved + each.healthRemovedHundredths / 100;
    }
    const hits = attack.harmed.reduce((sum, each) => sum + each.hits, 0);
    if (attack.kind === 'shots') {
      firstFire[side] ??= at;
      deeds.fires += attack.fires;
      deeds.chance += attack.fires * attack.chance;
      deeds.open += attack.fires * attack.open;
      deeds.distance += attack.fires * attack.distance;
      deeds.squares += attack.fires * attack.distance ** 2;
      deeds.hits += hits;
      deeds.harm += harm;
      shotAt[at]?.[side].add(attack.target);
    } else if (attack.kind === 'blast') {
      deeds.releases += 1;
      deeds.hurt += attack.harmed.length;
      deeds.blastHarm += harm;
      deeds.blastStun += stun;
      const explosive = must(attack.explosive ?? undefined, 'The Explosive of a Blast');
      const key = `${side}:${explosive}`;
      const of = explosives.get(key) ?? { side, explosive, releases: 0, hurt: 0, harm: 0, stun: 0 };
      explosives.set(key, of);
      of.releases += 1;
      of.hurt += attack.harmed.length;
      of.harm += harm;
      of.stun += stun;
    } else {
      deeds.blows += attack.fires;
      deeds.blowHits += hits;
      deeds.blowHarm += harm;
      deeds.blowStun += stun;
    }
  }
  return summedUp({
    rounds: held,
    sides: all.map((_, place) => sideOf(place)),
    ends: rounds,
    did,
    shotTypes: all.map(() => ({})),
    targets: (round, side) => shotAt[round]?.[side].size ?? 0,
    taken,
    left: all,
    explosives: [...explosives.values()],
    burnt: { agents: 0, enemies: 0 },
    firstFire,
    kindOf,
  });
}

/** As a Combat round ends: whether each Combatant is Able to fight, is Ducking, and is Unnerved. */
interface RoundEnd {
  readonly able: readonly boolean[];
  readonly ducking: readonly boolean[];
  readonly unnerved: readonly boolean[];
}

function courseOf(
  ended: TacticalCombatState,
  ends: readonly RoundEnd[],
  kindOf: (side: Side, place: number) => string,
): FightCourse {
  const { combatants, log, rules } = ended;
  const rounds = Math.max(1, Math.ceil(ended.time / rules.phaseTime));
  const roundAt = (time: number): number => Math.min(rounds - 1, Math.floor(time / rules.phaseTime));
  const placeOf = new Map(combatants.map(({ id }, place) => [id, place]));
  const place = (id: string): number => must(placeOf.get(id), `Combatant ${id}`);
  const standing = tableInTheOpen(0);

  /** What each Combatant did in each Combat round, and by which Shot types. */
  const did = combatants.map(() => Array.from({ length: rounds }, noDeeds));
  const deedsOf = (who: number, at: number): Counts<Deed> => must(did[who]?.[at], 'What somebody did');
  const shotTypes = combatants.map((): Record<string, number> => ({}));
  /** Whom each side shot at in each Combat round. */
  const shotAt = Array.from({ length: rounds }, () => ({
    agents: new Set<string>(),
    enemies: new Set<string>(),
  }));
  const explosives = new Map<string, { side: Side; explosive: string } & Counts<ExplosiveCount>>();
  const explosivesOf = (by: number, explosive: string): Counts<ExplosiveCount> => {
    const { side } = must(combatants[by], 'Who used an Explosive');
    const key = `${side}:${explosive}`;
    const held = explosives.get(key) ?? { side, explosive, releases: 0, hurt: 0, harm: 0, stun: 0 };
    explosives.set(key, held);
    return held;
  };
  const burnt: Record<Side, number> = { agents: 0, enemies: 0 };
  const taken = combatants.map(() => 0);
  const harmed = (by: number, at: number, to: string, harm: number, stun: number): boolean => {
    const target = place(to);
    taken[target] = (taken[target] as number) + harm;
    const own = combatants[target]?.side === combatants[by]?.side;
    if (own) {
      deedsOf(by, at).ownHarm += harm + stun;
    }
    return !own;
  };
  const harmOf = (harm: Pick<TacticalHarmRecord, 'armorRemoved' | 'healthRemovedHundredths'>): number =>
    harm.armorRemoved + harm.healthRemovedHundredths / 100;
  const firstFire: Record<Side, number | null> = { agents: null, enemies: null };
  for (const entry of log) {
    const at = roundAt(entry.time);
    if (entry.kind === 'fire') {
      const by = place(entry.shooter);
      const deeds = deedsOf(by, at);
      if (entry.spread === null || entry.hitChance === null) {
        continue;
      }
      const side = must(combatants[by], entry.shooter).side;
      firstFire[side] ??= entry.time / rules.phaseTime;
      const square = (entry.from.x - entry.to.x) ** 2 + (entry.from.y - entry.to.y) ** 2;
      deeds.fires += 1;
      deeds.chance += entry.hitChance / 1000;
      deeds.open += openChance(standing, spreadPlace(entry.spread) + lengthPlaceOf(square)) / 1000;
      deeds.distance += Math.sqrt(square);
      deeds.squares += square;
      shotAt[at]?.[side].add(entry.target);
      const types = shotTypes[by] as Record<string, number>;
      types[entry.shotType] = (types[entry.shotType] ?? 0) + 1;
      for (const shot of entry.shots) {
        if (shot.combatant !== null && harmed(by, at, shot.combatant, harmOf(shot), 0)) {
          deeds.hits += 1;
          deeds.harm += harmOf(shot);
        }
      }
    } else if (entry.kind === 'release') {
      deedsOf(place(entry.combatant), at).releases += 1;
      explosivesOf(place(entry.combatant), entry.explosive).releases += 1;
    } else if (entry.kind === 'blast') {
      const by = place(entry.by);
      const deeds = deedsOf(by, at);
      for (const harm of entry.harmed) {
        if (harmed(by, at, harm.combatant, harmOf(harm), harm.stun)) {
          deeds.hurt += 1;
          deeds.blastHarm += harmOf(harm);
          deeds.blastStun += harm.stun;
          const of = explosivesOf(by, entry.explosive);
          of.hurt += 1;
          of.harm += harmOf(harm);
          of.stun += harm.stun;
        }
      }
    } else if (entry.kind === 'blow') {
      const by = place(entry.striker);
      const deeds = deedsOf(by, at);
      deeds.blows += 1;
      if (entry.harm !== null && harmed(by, at, entry.harm.combatant, harmOf(entry.harm), entry.harm.stun)) {
        deeds.blowHits += 1;
        deeds.blowHarm += harmOf(entry.harm);
        deeds.blowStun += entry.harm.stun;
      }
    } else if (entry.kind === 'burn') {
      const target = place(entry.combatant);
      taken[target] = (taken[target] as number) + harmOf(entry);
      burnt[must(combatants[target], entry.combatant).side] += harmOf(entry);
    }
  }

  return summedUp({
    rounds,
    sides: combatants.map(({ side }) => side),
    ends,
    did,
    shotTypes,
    targets: (round, side) => shotAt[round]?.[side].size ?? 0,
    taken,
    left: combatants,
    explosives: [...explosives.values()],
    burnt,
    firstFire,
    kindOf,
  });
}

/** What was seen of each Combatant, from which the course of either kind of fight is summed up. */
interface Seen {
  readonly rounds: number;
  /** The side of each Combatant. */
  readonly sides: readonly Side[];
  readonly ends: readonly RoundEnd[];
  /** What each Combatant did in each Combat round, and by which Shot types over all of them. */
  readonly did: readonly (readonly Counts<Deed>[])[];
  readonly shotTypes: readonly Readonly<Record<string, number>>[];
  /** At how many a side shot in a Combat round. */
  readonly targets: (round: number, side: Side) => number;
  readonly taken: readonly number[];
  /** How each Combatant is as the fight ends. */
  readonly left: readonly {
    readonly condition: string;
    readonly unconscious: boolean;
    readonly exhaustionHundredths: number;
  }[];
  readonly explosives: readonly ({ side: Side; explosive: string } & Counts<ExplosiveCount>)[];
  readonly burnt: Readonly<Record<Side, number>>;
  readonly firstFire: Readonly<Record<Side, number | null>>;
  readonly kindOf: (side: Side, place: number) => string;
}

function summedUp({
  rounds,
  sides,
  ends,
  did,
  shotTypes,
  targets,
  taken,
  left,
  explosives,
  burnt,
  firstFire,
  kindOf,
}: Seen): FightCourse {
  const sum = (all: readonly Counts<Deed>[]): Counts<Deed> => {
    const total = noDeeds();
    for (const each of all) {
      for (const deed of DEEDS) {
        total[deed] += each[deed];
      }
    }
    return total;
  };
  const ableAt = (combatant: number, round: number): boolean =>
    round === 0 || ends[round - 1]?.able[combatant] === true;
  const countIf = (all: readonly number[], holds: (combatant: number) => boolean): number =>
    all.filter(holds).length;
  const ofSide = (side: Side): number[] => sides.flatMap((each, index) => (each === side ? [index] : []));
  const shotIn = (combatant: number, round: number): boolean => (did[combatant]?.[round]?.fires ?? 0) > 0;
  const roundsOf = (side: Side): RoundCourse[] => {
    const all = ofSide(side);
    return Array.from({ length: rounds }, (_, round) =>
      rounded({
        able: countIf(all, (each) => ableAt(each, round)),
        shooters: countIf(all, (each) => shotIn(each, round)),
        targets: targets(round, side),
        ducking: countIf(
          all,
          (each) => ends[round]?.able[each] === true && ends[round]?.ducking[each] === true,
        ),
        unnerved: countIf(
          all,
          (each) => ends[round]?.able[each] === true && ends[round]?.unnerved[each] === true,
        ),
        fell: countIf(all, (each) => ableAt(each, round) && ends[round]?.able[each] !== true),
        ...sum(all.map((each) => did[each]?.[round] as Counts<Deed>)),
      }),
    );
  };

  const kinds = new Map<string, { side: Side; kind: string; members: number[] }>();
  for (const side of ['agents', 'enemies'] as const) {
    ofSide(side).forEach((combatant, inSide) => {
      const kind = kindOf(side, inSide);
      const key = `${side}:${kind}`;
      const held = kinds.get(key) ?? { side, kind, members: [] };
      held.members.push(combatant);
      kinds.set(key, held);
    });
  }
  const everyRound = Array.from({ length: rounds }, (_, round) => round);
  const over = (members: readonly number[], of: (combatant: number) => number): number =>
    members.reduce((total, member) => total + of(member), 0);
  return {
    agents: roundsOf('agents'),
    enemies: roundsOf('enemies'),
    kinds: [...kinds.values()].map(({ side, kind, members }) => {
      const types: Record<string, number> = {};
      for (const member of members) {
        for (const [type, fires] of Object.entries(shotTypes[member] as Record<string, number>)) {
          types[type] = (types[type] ?? 0) + fires;
        }
      }
      const conditionIs = (condition: string) =>
        countIf(members, (each) => left[each]?.condition === condition);
      return rounded({
        side,
        kind,
        count: members.length,
        able: over(members, (each) => countIf(everyRound, (round) => ableAt(each, round))),
        shot: over(members, (each) => countIf(everyRound, (round) => shotIn(each, round))),
        ducked: over(members, (each) =>
          countIf(
            everyRound,
            (round) => ends[round]?.able[each] === true && ends[round]?.ducking[each] === true,
          ),
        ),
        shotTypes: types,
        ...sum(members.map((each) => sum(did[each] as Counts<Deed>[]))),
        taken: over(members, (each) => taken[each] as number),
        // What they brought along is taken off by whoever knows it; see `sample-fights.ts`.
        exhaustion: over(members, (each) => (left[each]?.exhaustionHundredths ?? 0) / 100),
        dead: conditionIs('dead'),
        incapacitated: conditionIs('incapacitated'),
        unconscious: countIf(
          members,
          (each) => left[each]?.condition === 'incapacitated' && left[each]?.unconscious,
        ),
      });
    }),
    explosives: explosives.map(rounded),
    burnt: rounded(burnt),
    firstFire,
  };
}
