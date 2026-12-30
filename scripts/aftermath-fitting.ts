/**
 * ODDS, How the Aftermath model learns: finds the numbers of the Aftermath model with which it would most likely have come to
 * what some Tactical combats left behind. What it reads of a fight it reads by the functions by which the game does.
 *
 * Every number is held near a guess, the less so the more the fights tell, as those of the Odds model are.
 */
import { log2, must } from '../src/kernel/index.ts';
import type { AftermathNumbers, FightEnd, GdrCatalog, OddsNumbers, SideFares } from '../src/gdr/index.ts';
import {
  END_OF,
  alonenessOf,
  farePartsOf,
  isBeaten,
  useOfExplosives,
  wipedOf,
  type FareParts,
} from '../src/engine/mechanics/missions/aftermath.ts';
import { oddsOfStrength, oddsRulesOf } from '../src/engine/mechanics/missions/mission-odds.ts';
import { strengthOfTeam } from '../src/engine/mechanics/missions/settling.ts';
import type { CombatantResult } from '../src/engine/mechanics/tactical-combat/combat-result.ts';
import {
  ratedOf,
  suppliedSidesOf,
  type SuppliedPerson,
  type SuppliedSides,
} from '../src/engine/mechanics/tactical-combat/supplied-sides.ts';
import { tacticalContentOf } from '../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import type { CombatOutcome, Side } from '../src/engine/index.ts';
import { isRejection } from '../src/engine/result.ts';
import type { OddsSample } from '../src/simulators/odds-sample/odds-sample.ts';
import { solved } from './equations.ts';
import { meetingOf } from './mission-fight-setup.ts';
import { missionFightOf, type OddsFight } from './odds-fights.ts';

const SIDES = ['agents', 'enemies'] as const;
const OUTCOMES = ['Won', 'Retreated', 'Wiped'] as const;

/** A fight with everybody of both sides before it and after it. */
export interface FightWithEnds {
  readonly site: string;
  readonly outcome: CombatOutcome;
  readonly seed: string;
  readonly sides: SuppliedSides;
  /** ODDS, Odds strength: that of the team beside the one that wins every second Mission there, as a power of two. */
  readonly above: number;
  /** ODDS, Odds of a Mission: those of the team, from 0 to 1. */
  readonly odds: number;
  readonly ends: Readonly<Record<Side, readonly CombatantResult[]>>;
}

/** Some fights of an Odds sample with everybody in them, as an Odds model sees their teams. */
export function fightsWithEnds(
  { head }: Pick<OddsSample, 'head'>,
  fights: readonly OddsFight[],
  model: OddsNumbers,
  own: GdrCatalog,
): readonly FightWithEnds[] {
  const gdrs = { ...own, oddsModel: { ...own.oddsModel, ...model } };
  const rules = oddsRulesOf(gdrs);
  const content = tacticalContentOf(own);
  return fights.map(({ of }) => {
    const { seed, agents, enemies } = meetingOf(missionFightOf(head, of), own);
    const sides = suppliedSidesOf(content, { agents, enemies });
    if (isRejection(sides)) {
      throw new Error(sides.message);
    }
    const strength = strengthOfTeam(sides.agents, gdrs);
    return {
      site: of.site,
      outcome: of.combat.outcome,
      seed,
      sides,
      above: log2(strength) - must(rules.ofSite.get(of.site), of.site).even,
      odds: oddsOfStrength(of.site, strength, rules),
      ends: of.combat.fates,
    };
  });
}

const sumOf = <T>(all: readonly T[], of: (each: T) => number): number =>
  all.reduce((sum, each) => sum + of(each), 0);
const meanOf = (all: readonly number[]): number => sumOf(all, (each) => each) / all.length;

/** How somebody has come out of a fight, from the best to the worst. */
const FATES = ['unhurt', 'hurt', 'out', 'dead'] as const;
export const fateOf = (person: SuppliedPerson, end: CombatantResult): number =>
  end.condition === 'dead'
    ? 3
    : end.condition === 'incapacitated'
      ? 2
      : Number(end.healthHundredths < person.healthHundredths);

/* How the sides fare: a cumulative logit with one draw for each fight */

/** Some people of a side for whom the same counts: how many came to each of the fates. */
interface Alike {
  readonly parts: FareParts;
  readonly counts: number[];
}

/** The draws by which a fight is harsh or mild, each as likely as the others, as natural logits. */
const DRAWS = 15;
const HARSH = Array.from({ length: DRAWS }, (_, at) => {
  const chance = (at + 0.5) / DRAWS;
  return Math.log(chance / (1 - chance));
});

const chanceOf = (logit: number): number => 1 / (1 + Math.exp(-logit));

/**
 * What the fit looks for, all as natural logarithms: first how likely somebody is dead, then by how much more likely it is
 * that they are out, and hurt; then what the strength, being alone, and the toughness do; how much the harshness counts; and
 * by how much more being alone does to being hurt.
 */
const GUESSES = [
  { guess: -1, spread: 3 },
  { guess: 0, spread: 1.5 },
  { guess: 0, spread: 1.5 },
  { guess: 0, spread: 1 },
  { guess: 0, spread: 3 },
  { guess: 0, spread: 1 },
  { guess: Math.log(0.4), spread: 1 },
  { guess: 0, spread: 3 },
] as const;
type Numbers = readonly [number, number, number, number, number, number, number, number];

/** How unlikely what came of some fights is by some numbers, and how much each number moves that. */
function unlikely(
  fights: readonly (readonly Alike[])[],
  at: readonly number[],
  beaten: boolean,
): { readonly loss: number; readonly slopes: number[] } {
  const [dead, outStep, hurtStep, strength, alone, toughness, harshness, aloneHurt] = at as Numbers;
  const [more, further] = [Math.exp(outStep), Math.exp(hurtStep)];
  const harsh = Math.exp(harshness);
  // Whoever is of a beaten side is out of the fight for certain.
  const cuts = beaten ? [Infinity, Infinity, dead] : [dead + more + further, dead + more, dead];
  const slopes = at.map((value, place) => (value - GUESSES[place]!.guess) / GUESSES[place]!.spread ** 2);
  let loss = at.reduce(
    (sum, value, place) => sum + 0.5 * ((value - GUESSES[place]!.guess) / GUESSES[place]!.spread) ** 2,
    0,
  );
  const logs = new Float64Array(DRAWS);
  // Of each draw: how the three limits, the push of each part, the harshness, and being alone move the logarithm.
  const moves = Array.from({ length: DRAWS }, () => new Float64Array(8));
  for (const people of fights) {
    logs.fill(0);
    moves.forEach((move) => move.fill(0));
    for (const { parts, counts } of people) {
      const push = strength * parts.strength + alone * parts.alone + toughness * parts.toughness;
      const ofHurt = aloneHurt * parts.alone;
      for (let draw = 0; draw < DRAWS; draw += 1) {
        const move = moves[draw]!;
        const pushed = push + harsh * HARSH[draw]!;
        let byPush = 0;
        let byHurt = 0;
        let above = 1;
        let steepAbove = 0;
        for (let fate = 0; fate < 4; fate += 1) {
          const next =
            fate === 3 ? 0 : Math.min(above, chanceOf(cuts[fate]! + pushed + (fate === 0 ? ofHurt : 0)));
          const steep = fate === 3 ? 0 : next * (1 - next);
          const count = counts[fate]!;
          if (count > 0) {
            const chance = Math.max(1e-12, above - next);
            logs[draw]! += count * Math.log(chance);
            byPush += (count * (steepAbove - steep)) / chance;
            if (fate > 0) {
              move[fate - 1]! += (count * steepAbove) / chance;
              byHurt += fate === 1 ? (count * steepAbove) / chance : 0;
            }
            if (fate < 3) {
              move[fate]! -= (count * steep) / chance;
              byHurt -= fate === 0 ? (count * steep) / chance : 0;
            }
          }
          above = next;
          steepAbove = steep;
        }
        move[3]! += byPush * parts.strength;
        move[4]! += byPush * parts.alone;
        move[5]! += byPush * parts.toughness;
        move[6]! += byPush * harsh * HARSH[draw]!;
        move[7]! += byHurt * parts.alone;
      }
    }
    const top = Math.max(...logs);
    const shares = [...logs].map((log) => Math.exp(log - top));
    const all = shares.reduce((sum, share) => sum + share, 0);
    loss -= top + Math.log(all / DRAWS);
    moves.forEach((move, draw) => {
      const share = shares[draw]! / all;
      const [hurt, out, deadToo] = move as unknown as [number, number, number];
      slopes[0]! -= share * (beaten ? deadToo : hurt + out + deadToo);
      slopes[1]! -= beaten ? 0 : share * (hurt + out) * more;
      slopes[2]! -= beaten ? 0 : share * hurt * further;
      for (let place = 3; place < 8; place += 1) {
        slopes[place]! -= beaten && place === 7 ? 0 : share * move[place]!;
      }
    });
  }
  return { loss, slopes };
}

const dot = (a: readonly number[], b: readonly number[]): number =>
  a.reduce((sum, each, place) => sum + each * b[place]!, 0);

/** The numbers with which something is the least, by the method of Broyden, Fletcher, Goldfarb, and Shanno. */
function least(
  of: (at: readonly number[]) => { readonly loss: number; readonly slopes: number[] },
  start: readonly number[],
  steps = 200,
): readonly number[] {
  let at = start;
  let { loss, slopes } = of(at);
  let bend: number[][] = at.map((_, row) => at.map((__, column) => (row === column ? 0.01 : 0)));
  for (let step = 0; step < steps; step += 1) {
    const direction = bend.map((row) => -dot(row, slopes));
    const from = at;
    const goBy = (length: number): readonly number[] =>
      from.map((value, place) => value + length * direction[place]!);
    let length = 1;
    let next = goBy(length);
    let there = of(next);
    while (length > 1e-9 && !(there.loss < loss)) {
      length /= 2;
      next = goBy(length);
      there = of(next);
    }
    if (!(there.loss < loss - 1e-7)) {
      break;
    }
    const moved = next.map((value, place) => value - at[place]!);
    const turned = there.slopes.map((value, place) => value - slopes[place]!);
    const along = dot(moved, turned);
    if (along > 1e-12) {
      const bent = bend.map((row) => dot(row, turned));
      const factor = (along + dot(turned, bent)) / along ** 2;
      bend = bend.map((row, i) =>
        row.map(
          (value, j) =>
            value + factor * moved[i]! * moved[j]! - (bent[i]! * moved[j]! + moved[i]! * bent[j]!) / along,
        ),
      );
    }
    at = next;
    ({ loss, slopes } = there);
  }
  return at;
}

/** So many digits of a number, e.g. 1.23. */
const rounded = (value: number): number => Number(value.toPrecision(3));

/** How one side fares in the fights that end in one way. */
function sideFaresOf(fights: readonly FightWithEnds[], side: Side, outcome: CombatOutcome): SideFares {
  const those = fights
    .filter((fight) => fight.outcome === outcome)
    .map(({ sides, ends, above }) => {
      const people = sides[side];
      const parts = farePartsOf(people.map(ratedOf), { agents: sides.agents.length, above });
      const alike = new Map<number, Alike>();
      people.forEach((person, place) => {
        const own = parts[place]!;
        const kind = alike.get(own.toughness) ?? { parts: own, counts: FATES.map(() => 0) };
        kind.counts[fateOf(person, ends[side][place]!)]! += 1;
        alike.set(own.toughness, kind);
      });
      return [...alike.values()];
    });
  const beaten = isBeaten(side, outcome);
  const [dead, outStep, hurtStep, strength, alone, toughness, harshness, aloneHurt] = least(
    (at) => unlikely(those, at, beaten),
    GUESSES.map(({ guess }) => guess),
  ) as Numbers;
  const out = dead + Math.exp(outStep);
  return {
    hurt: beaten ? 1 : rounded(chanceOf(out + Math.exp(hurtStep))),
    out: beaten ? 1 : rounded(chanceOf(out)),
    dead: rounded(chanceOf(dead)),
    strength: rounded(Math.exp(strength)),
    alone: rounded(Math.exp(alone)),
    aloneHurt: rounded(Math.exp(alone + aloneHurt)),
    toughness: rounded(Math.exp(toughness)),
    harshness: rounded(Math.exp(harshness)),
  };
}

const faresBySide = (fights: readonly FightWithEnds[], side: Side): Readonly<Record<FightEnd, SideFares>> =>
  Object.fromEntries(
    OUTCOMES.map((outcome) => [END_OF[outcome], sideFaresOf(fights, side, outcome)]),
  ) as Record<FightEnd, SideFares>;

/* What else a fight leaves behind */

/** The number between two others at which something that rises with it is 0. */
function zeroOf(rises: (at: number) => number, from: number, to: number): number {
  let [low, high] = [from, to];
  for (let step = 0; step < 60; step += 1) {
    const middle = (low + high) / 2;
    [low, high] = rises(middle) < 0 ? [middle, high] : [low, middle];
  }
  return (low + high) / 2;
}

/** Which part of the Lost fights ends Wiped where the team is large: with which part this many of all did. */
function wipedOfLargest(fights: readonly FightWithEnds[]): number {
  const lost = fights.filter(({ outcome }) => outcome !== 'Won');
  const wiped = lost.filter(({ outcome }) => outcome === 'Wiped').length;
  return zeroOf((part) => sumOf(lost, ({ sides }) => wipedOf(part, sides.agents.length)) - wiped, 0, 1);
}

/** The mean part of the Health above that of the Incapacitated which whoever is only hurt has left. */
function healthLeftOf(fights: readonly FightWithEnds[], outAt: (person: SuppliedPerson) => number): number {
  const left = fights.flatMap(({ sides, ends }) =>
    SIDES.flatMap((side) =>
      sides[side].flatMap((person, place) => {
        const end = ends[side][place]!;
        const floor = outAt(person);
        return fateOf(person, end) === 1
          ? [(end.healthHundredths - floor) / (person.healthHundredths - floor)]
          : [];
      }),
    ),
  );
  return meanOf(left);
}

/** How much exhaustion a fight brings: at each Mission site, to a stronger team, in a Lost one, and by the length of it. */
function exhaustionOf(fights: readonly FightWithEnds[], gdrs: GdrCatalog): AftermathNumbers['exhaustion'] {
  const gained = (fight: FightWithEnds, isAble: boolean): readonly number[] =>
    fight.sides.agents.flatMap((person, place) => {
      const end = fight.ends.agents[place]!;
      return end.condition === (isAble ? 'ableToFight' : 'incapacitated')
        ? [(end.exhaustionHundredths - person.exhaustionHundredths) / 100]
        : [];
    });
  const those = fights.flatMap((fight) => {
    const able = gained(fight, true);
    return able.length === 0 || meanOf(able) <= 0 ? [] : [{ fight, usual: meanOf(able), able: able.length }];
  });
  type Tired = (typeof those)[number];
  const won = those.filter(({ fight }) => fight.outcome === 'Won');
  // As logarithms: what each Mission site brings in a Won fight, near the mean of all of them, and what strength adds.
  const sites = gdrs.missionSiteArchetypes.map(({ id }) => id);
  const all = meanOf(won.map(({ usual }) => Math.log(usual)));
  const HELD = [...sites.map(() => 1 / 0.6 ** 2), 1];
  const spreadOfOne = 0.35 ** 2;
  const knownOf = ({ fight }: Tired) =>
    [
      [sites.indexOf(fight.site), 1],
      [sites.length, fight.above],
    ] as const;
  const rows = won.map((each) => ({ known: knownOf(each), value: Math.log(each.usual) - all }));
  const matrix = HELD.map((held, row) => HELD.map((_, column) => (row === column ? held * spreadOfOne : 0)));
  const right = HELD.map(() => 0);
  for (const { known, value } of rows) {
    for (const [row, times] of known) {
      right[row]! += times * value;
      for (const [column, by] of known) {
        matrix[row]![column]! += times * by;
      }
    }
  }
  const at = solved(matrix, right);
  const toldOf = (known: ReturnType<typeof knownOf>): number =>
    sumOf(known, ([place, times]) => times * at[place]!);
  const spread = Math.sqrt(meanOf(rows.map(({ known, value }) => (value - toldOf(known)) ** 2)));
  // The draw is a logistic one, whose standard deviation is π ÷ √3.
  const asDraw = (spread * Math.sqrt(3)) / Math.PI;
  // Fights that tire far less than usual pull a mean of logarithms down more than the mean, so the means are made to agree.
  const meanOfDraws = (Math.PI * asDraw) / Math.sin(Math.PI * asDraw);
  const timesOf = (some: readonly Tired[]): number =>
    sumOf(some, ({ usual, able }) => usual * able) /
    sumOf(some, (each) => Math.exp(all + toldOf(knownOf(each))) * meanOfDraws * each.able);
  const made = timesOf(won);
  const outs = those.flatMap(({ fight, usual }) =>
    gained(fight, false).map((each) => [each, usual] as const),
  );
  return {
    missionSites: Object.fromEntries(
      sites.map((id, place) => [id, rounded(made * Math.exp(all + at[place]!))]),
    ),
    strength: rounded(Math.exp(at[sites.length]!)),
    lost: rounded(timesOf(those.filter(({ fight }) => fight.outcome !== 'Won')) / made),
    out: rounded(sumOf(outs, ([each]) => each) / sumOf(outs, ([, usual]) => usual)),
    spread: rounded(asDraw),
  };
}

/** How many rounds are shot: by each Weapon in a Won fight, by a single Agent, and in a Lost fight. */
function roundsOf(fights: readonly FightWithEnds[], gdrs: GdrCatalog): AftermathNumbers['rounds'] {
  const shooters = fights.flatMap(({ outcome, sides, ends }) =>
    sides.agents.flatMap(({ weapon, rounds: had }, place) => {
      const left = ends.agents[place]!.rounds;
      return had === null || left === null
        ? []
        : [{ weapon, had, used: had - left, isWon: outcome === 'Won', size: sides.agents.length }];
    }),
  );
  type Shooter = (typeof shooters)[number];
  const won = shooters.filter(({ isWon }) => isWon);
  /** How many times as many as usual with which some shooters have shot as many as they did. */
  const timesOf = (those: readonly Shooter[], usualOf: (shooter: Shooter) => number): number =>
    zeroOf(
      (times) =>
        sumOf(those, (shooter) => {
          // The mean of as many as chance lets them shoot, where nobody shoots more than they have.
          const mean = times * usualOf(shooter);
          return mean * (1 - Math.exp(-shooter.had / mean)) - shooter.used;
        }),
      1e-4,
      1000,
    );
  const magazineOf = (id: string): number =>
    gdrs.weaponHandlings.find(({ weapon }) => weapon === id)?.magazine ?? 1;
  const shotWeapons = [...gdrs.weapons.values()].filter(({ ammoType }) => ammoType !== null);
  /** What each Weapon shoots in a very large team where a single Agent shoots `alone` times as many. */
  const weaponsWith = (alone: number): Readonly<Record<string, number>> => {
    const byTeam = ({ size }: Pick<Shooter, 'size'>): number => alone ** alonenessOf(size);
    const usual = timesOf(won, (shooter) => byTeam(shooter) * magazineOf(shooter.weapon));
    // A Weapon of which few fights tell shoots about as many of its Magazines as the others.
    const FEW = 10;
    return Object.fromEntries(
      shotWeapons.map(({ id }) => {
        const guess = usual * magazineOf(id);
        const guessed = { weapon: id, had: Infinity, used: guess, isWon: true, size: Infinity };
        const those = [...won.filter(({ weapon }) => weapon === id), ...Array<Shooter>(FEW).fill(guessed)];
        return [id, timesOf(those, byTeam)];
      }),
    );
  };
  // Small teams and large ones shoot as many as they did where a single Agent shoots so many times as many.
  const small = won.filter(({ size }) => size <= SMALL);
  const alone = zeroOf(
    (times) => {
      const weapons = weaponsWith(times);
      return 1 - timesOf(small, ({ weapon, size }) => weapons[weapon]! * times ** alonenessOf(size));
    },
    1,
    20,
  );
  const weapons = weaponsWith(alone);
  const lost = timesOf(
    shooters.filter(({ isWon }) => !isWon),
    ({ weapon, size }) => weapons[weapon]! * alone ** alonenessOf(size),
  );
  return {
    weapons: Object.fromEntries(Object.entries(weapons).map(([id, shot]) => [id, rounded(shot)])),
    alone: rounded(alone),
    lost: rounded(lost),
  };
}

/** A team of at most so many Agents is a small one. */
const SMALL = 8;

const countOf = (explosives: Readonly<Record<string, number>>): number =>
  sumOf(Object.values(explosives), (count) => count);

/** How many Explosives a side had, and how many of them it used. */
export const explosivesOf = ({ sides, ends }: FightWithEnds, side: Side) => {
  const had = sumOf(sides[side], ({ explosives }) => countOf(explosives));
  return { had, used: had - sumOf(ends[side], ({ explosives }) => countOf(explosives)) };
};

function explosivesUseOf(fights: readonly FightWithEnds[]): AftermathNumbers['explosives'] {
  const thrown = fights.map((fight) => ({
    ...explosivesOf(fight, 'agents'),
    agents: fight.sides.agents.length,
  }));
  // Only what the Enemies of a Won fight have left counts for anything: EQUIP, Spoils of war.
  const others = fights
    .filter(({ outcome }) => outcome === 'Won')
    .map((fight) => explosivesOf(fight, 'enemies'));
  return {
    agents: rounded(
      zeroOf(
        (forOne) =>
          sumOf(thrown, ({ had, used, agents }) => had * useOfExplosives(forOne, had, agents) - used),
        0,
        100,
      ),
    ),
    enemies: rounded(
      sumOf(others, ({ used }) => used) /
        Math.max(
          1,
          sumOf(others, ({ had }) => had),
        ),
    ),
  };
}

/** The Aftermath model that some Tactical combats tell. */
export function aftermathModelFrom(fights: readonly FightWithEnds[], gdrs: GdrCatalog): AftermathNumbers {
  const { rules } = tacticalContentOf(gdrs);
  return {
    wiped: rounded(wipedOfLargest(fights)),
    agents: faresBySide(fights, 'agents'),
    enemies: faresBySide(fights, 'enemies'),
    healthLeft: rounded(
      healthLeftOf(fights, ({ mostHealthHundredths }) =>
        Math.floor((rules.incapacitatedHealthShare * mostHealthHundredths) / 100),
      ),
    ),
    exhaustion: exhaustionOf(fights, gdrs),
    rounds: roundsOf(fights, gdrs),
    explosives: explosivesUseOf(fights),
  };
}
