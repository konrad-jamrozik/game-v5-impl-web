/**
 * ODDS, How the Odds model learns: finds the numbers of the Odds model with which it would most likely have come to what
 * became of some Tactical combats, by logistic regression. What it reads of an Agent it reads by the function by which the
 * game does.
 *
 * Every number is held near what one would guess of it before any fight, the less so the more the fights tell. So a number
 * of which only a few fights tell stays careful, e.g. that of a Weapon that hardly any team had.
 */
import { must } from '../src/kernel/index.ts';
import type { GdrCatalog, OddsNumbers } from '../src/gdr/index.ts';
import { oddsPartsOf, type OddsBase } from '../src/engine/mechanics/missions/mission-odds.ts';
import { errorsOf, solved } from './equations.ts';
import type { OddsFight } from './odds-fights.ts';

/** COMBAT, Glossary, Standard Agent: whom an Agent is measured against, and the Weapon of the Standard Agent. */
const BASE: OddsBase = { baseLevel: 5, baseHealth: 50, exhaustionFreePoints: 30 };
const MEASURE = 'rifle';
/** The number of Enemies at which the slope of a Mission site is that of all of them. */
const USUAL_ENEMIES = 20;

/** Something that the fit looks for, as a natural logarithm where it is a factor. */
interface Unknown {
  readonly name: string;
  /** What one would guess, and how far off that may well be: one standard deviation. */
  readonly guess: number;
  readonly spread: number;
  /** The number may not lie on the other side of 0: more of something good never makes an Agent weaker. */
  readonly sign?: 1 | -1;
}

const partUnknowns = ({ weapons, explosives }: GdrCatalog): readonly Unknown[] => [
  { name: 'level', guess: 0.3, spread: 0.3, sign: 1 },
  { name: 'health', guess: 0.5, spread: 0.35, sign: 1 },
  { name: 'exhaustion', guess: -0.05, spread: 0.1, sign: -1 },
  ...[...weapons.values()]
    .filter(({ id }) => id !== MEASURE)
    .map(({ id }): Unknown => ({ name: `weapons.${id}`, guess: 0, spread: 0.7 })),
  ...explosives.flatMap(({ id }): readonly Unknown[] => [
    { name: `explosives.${id}.first`, guess: 0.2, spread: 0.3, sign: 1 },
    { name: `explosives.${id}.further`, guess: 0.1, spread: 0.2, sign: 1 },
  ]),
];

/** A fight as the fit reads it. */
interface Row {
  readonly site: number;
  readonly won: number;
  /** The Agents who are alike: how many, as a logarithm, and what is read of each of them, by the place of its number. */
  readonly team: readonly {
    readonly count: number;
    readonly parts: readonly (readonly [place: number, times: number])[];
  }[];
}

/** All that the fit looks for: what a team needs at each Mission site, the slope, and what counts of an Agent. */
interface Form {
  readonly unknowns: readonly Unknown[];
  /** By the place of a Mission site: how many Enemies it has, as a logarithm beside the usual number. */
  readonly sizes: readonly number[];
  readonly gdrs: GdrCatalog;
}

function formOf(gdrs: GdrCatalog): Form {
  const sites = gdrs.missionSiteArchetypes.map(({ id, enemies }) => ({
    id,
    enemies: enemies.reduce((sum, [, count]) => sum + count, 0),
  }));
  return {
    gdrs,
    sizes: sites.map(({ enemies }) => Math.log(enemies / USUAL_ENEMIES)),
    unknowns: [
      ...sites.map(({ id, enemies }): Unknown => ({ name: id, guess: Math.log(enemies), spread: 1.5 })),
      { name: 'slope', guess: 4, spread: 2 },
      { name: 'slope by size', guess: 0, spread: 2 },
      ...partUnknowns(gdrs),
    ],
  };
}

function rowsOf(fights: readonly OddsFight[], { unknowns }: Form): readonly Row[] {
  const placeOf = new Map(unknowns.map(({ name }, place) => [name, place]));
  return fights.map(({ of, won, team }) => ({
    site: must(placeOf.get(of.site), of.site),
    won: Number(won),
    team: team.map(({ count, person }) => ({
      count: Math.log(count),
      parts: oddsPartsOf(person, BASE)
        .filter(([name, times]) => times !== 0 && name !== `weapons.${MEASURE}`)
        .map(([name, times]) => [must(placeOf.get(name), name), times] as const),
    })),
  }));
}

/** The odds of a team as their logit, and how much each unknown moves it, where `moves` is given. */
function logitOf({ site, team }: Row, at: readonly number[], { sizes }: Form, moves?: Float64Array): number {
  const slopeAt = sizes.length;
  const size = sizes[site]!;
  const slope = at[slopeAt]! + at[slopeAt + 1]! * size;
  const powers = team.map(({ count, parts }) =>
    parts.reduce((sum, [place, times]) => sum + times * at[place]!, count),
  );
  const top = Math.max(...powers);
  const shares = powers.map((power) => Math.exp(power - top));
  const all = shares.reduce((sum, share) => sum + share, 0);
  const above = top + Math.log(all) - at[site]!;
  if (moves !== undefined) {
    moves.fill(0);
    moves[site] = -slope;
    moves[slopeAt] = above;
    moves[slopeAt + 1] = above * size;
    team.forEach(({ parts }, index) => {
      const part = (slope * shares[index]!) / all;
      for (const [place, times] of parts) {
        moves[place]! += part * times;
      }
    });
  }
  return slope * above;
}

/** The natural logarithm of how likely what became of a fight was. */
const logOf = (logit: number, won: number): number =>
  -won * Math.log1p(Math.exp(-logit)) - (1 - won) * Math.log1p(Math.exp(logit));

interface Found {
  readonly at: readonly number[];
  /** How the likelihood bends there, from which the errors follow. */
  readonly bend: readonly (readonly number[])[];
}
const STEPS_MOST = 60;
/** As good as fixed. */
const HELD = 1e-6;

/** The numbers that make what became of the fights most likely, by Newton's method. */
function found(rows: readonly Row[], form: Form, held: ReadonlySet<number> = new Set()): Found {
  const unknowns = form.unknowns.map((unknown, place) =>
    held.has(place) ? { ...unknown, guess: 0, spread: HELD } : unknown,
  );
  const worthOf = (at: readonly number[]): number =>
    unknowns.reduce(
      (sum, { guess, spread }, place) => sum - 0.5 * ((at[place]! - guess) / spread) ** 2,
      rows.reduce((sum, row) => sum + logOf(logitOf(row, at, form), row.won), 0),
    );
  let at: readonly number[] = unknowns.map(({ guess }) => guess);
  let worth = worthOf(at);
  let bend: number[][] = [];
  const moves = new Float64Array(unknowns.length);
  for (let step = 0; step < STEPS_MOST; step += 1) {
    const slopes = unknowns.map(({ guess, spread }, place) => (guess - at[place]!) / spread ** 2);
    bend = unknowns.map(({ spread }, place) =>
      unknowns.map((_, other) => (place === other ? 1 / spread ** 2 : 0)),
    );
    for (const row of rows) {
      const chance = 1 / (1 + Math.exp(-logitOf(row, at, form, moves)));
      const weight = Math.max(1e-6, chance * (1 - chance));
      const moved = [...moves].flatMap((move, place) => (move === 0 ? [] : [[place, move] as const]));
      for (const [place, move] of moved) {
        slopes[place]! += (row.won - chance) * move;
        for (const [other, by] of moved) {
          bend[place]![other]! += weight * move * by;
        }
      }
    }
    const direction = solved(bend, slopes);
    let length = 1;
    let next = at;
    let better = -Infinity;
    while (length > 1e-5 && !(better > worth)) {
      next = at.map((value, place) => value + length * direction[place]!);
      better = worthOf(next);
      length /= 2;
    }
    if (!(better > worth + 1e-7)) {
      break;
    }
    at = next;
    worth = better;
  }
  // Whatever would make more of something good a loss is no more than luck: it counts for nothing then.
  const wrong = unknowns.flatMap(({ sign }, place) =>
    sign !== undefined && !held.has(place) && sign * at[place]! < 0 ? [place] : [],
  );
  return wrong.length === 0 ? { at, bend } : found(rows, form, new Set([...held, ...wrong]));
}

/** So many digits of a number, e.g. 1.23. */
const DIGITS = 3;
const rounded = (value: number): number => Number(value.toPrecision(DIGITS));

function modelOf({ at }: Found, { unknowns, sizes, gdrs }: Form): OddsNumbers {
  const valueOf = new Map(unknowns.map(({ name }, place) => [name, at[place]!]));
  const factorOf = (name: string): number => rounded(Math.exp(must(valueOf.get(name), name)));
  const slope = must(valueOf.get('slope'), 'slope');
  const bySize = must(valueOf.get('slope by size'), 'slope by size');
  return {
    ...BASE,
    level: factorOf('level'),
    health: factorOf('health'),
    exhaustion: factorOf('exhaustion'),
    weapons: Object.fromEntries(
      [...gdrs.weapons.keys()].map((id) => [id, id === MEASURE ? 1 : factorOf(`weapons.${id}`)]),
    ),
    explosives: Object.fromEntries(
      gdrs.explosives.map(({ id }) => [
        id,
        { first: factorOf(`explosives.${id}.first`), further: factorOf(`explosives.${id}.further`) },
      ]),
    ),
    missionSites: Object.fromEntries(
      gdrs.missionSiteArchetypes.map(({ id }, place) => [
        id,
        { even: factorOf(id), slope: rounded(slope + bySize * sizes[place]!) },
      ]),
    ),
  };
}

/** A number of the Odds model with the bounds of one standard error. */
export interface OddsNumber {
  readonly name: string;
  readonly value: number;
  readonly from: number;
  readonly to: number;
}

/** The Odds model that some Tactical combats tell, and how sure each of its numbers is. */
export function oddsModelFrom(
  fights: readonly OddsFight[],
  gdrs: GdrCatalog,
): { readonly model: OddsNumbers; readonly numbers: readonly OddsNumber[] } {
  const form = formOf(gdrs);
  const best = found(rowsOf(fights, form), form);
  const errors = errorsOf(best.bend);
  const isSlope = (name: string): boolean => name.startsWith('slope');
  return {
    model: modelOf(best, form),
    numbers: form.unknowns.map(({ name }, place) => {
      const value = best.at[place]!;
      const [low, middle, high] = [value - errors[place]!, value, value + errors[place]!].map((each) =>
        isSlope(name) ? each : Math.exp(each),
      ) as [number, number, number];
      return { name, value: middle, from: low, to: high };
    }),
  };
}

/**
 * The odds of the teams of some fights, each by numbers that were found without a fifth of the fights to which it belongs,
 * so that no fight foretells itself. Teams of one draw differ in their Weapon only, so they are left out together.
 */
export function oddsLeftOut(fights: readonly OddsFight[], gdrs: GdrCatalog, parts = 5): readonly number[] {
  const form = formOf(gdrs);
  const rows = rowsOf(fights, form);
  const draws = [...new Set(fights.map(({ of }) => of.draw))];
  const partOf = new Map(draws.map((draw, index) => [draw, index % parts]));
  const inPart = fights.map(({ of }) => partOf.get(of.draw));
  const byPart = Array.from({ length: parts }, (_, part) =>
    found(
      rows.filter((__, index) => inPart[index] !== part),
      form,
    ),
  );
  return rows.map((row, index) => 1 / (1 + Math.exp(-logitOf(row, byPart[inPart[index]!]!.at, form))));
}
