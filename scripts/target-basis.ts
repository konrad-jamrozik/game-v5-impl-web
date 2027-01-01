/**
 * RBASIS, What every result says: on what each Balance target rests that was measured or estimated, for the tables of the
 * commands and for the report of a Balance pass.
 */
import { deepEqual } from '../src/engine/index.ts';
import { basisTable, decidedAnswer, ratingAnswer, type ResultBasis } from '../src/simulators/result-basis.ts';
import type { Variant } from '../src/simulators/variants/variant.ts';
import { CAMPAIGNS, type Size } from './target-lines.ts';
import { TIERS, targetOf, type TargetId } from './targets.ts';
import { columns } from './text-columns.ts';

/** With which values it was played, and how large the sample was. */
interface PlayedWith {
  /** Undefined for the game as it is. */
  readonly variant?: Variant | undefined;
  readonly size?: Size;
}

/** What was measured of a Balance target: by what, and which Game build played that, where it is known. */
interface MeasuredBy {
  readonly id: TargetId;
  readonly by?: string;
  readonly gameBuild?: string;
}

/** What a result of a tier is about, where the tier has results that rest on different things. */
const PARTS: Readonly<Partial<Record<TargetId, string>>> = {
  'weapons-win-less': 'wins less',
  'armors-win-less': 'wins less',
  'explosives-win-less': 'wins less',
  'weapons-rated-lower': 'its Combat rating',
  'armors-rated-lower': 'its Combat rating',
  'explosives-rated-lower': 'its Combat rating',
  'weapons-rated-wrong': 'wins more',
  'armors-rated-wrong': 'wins more',
  'explosives-rated-wrong': 'wins more',
  'combatants-rated-wrong': 'wins more',
  'odds-off': 'Odds of a Mission',
};

export function basisOfTarget(
  { id, by, gameBuild }: MeasuredBy,
  { variant, size = 'full' }: PlayedWith,
): ResultBasis {
  const { tier } = targetOf(id);
  const own = PARTS[id];
  const beside = by === undefined ? [] : [by];
  const build = gameBuild === undefined ? [] : [gameBuild];
  const basis = {
    part: own === undefined ? TIERS[tier] : `${TIERS[tier]}: ${own}`,
    values:
      variant === undefined
        ? (['Baseline', ...build] as const)
        : (['Variant', variant.name, ...build] as const),
  };
  const rating = ratingAnswer(variant);
  switch (tier) {
    case 'limits':
      return {
        ...basis,
        campaignMode: ['Autopilot run', ...beside],
        ai: ['Basic'],
        combatMode: ['Assumed odds', 'Modeled aftermath'],
        rating,
        values: ['Variant', ...(variant === undefined ? [] : [variant.name]), 'with this Cheat', ...build],
      };
    case '1':
      return id.endsWith('-rated-lower')
        ? { ...basis, rating }
        : {
            ...basis,
            combatMode: [
              'Tactical – Simultaneous',
              'half of them Turn-based',
              'Fixed behaviours on both sides',
              ...beside,
            ],
            rating,
          };
    case '2':
      return {
        ...basis,
        combatMode: ['Tactical – Simultaneous', ...beside],
      };
    case '3':
    case '4':
      return {
        ...basis,
        campaignMode: ['Autopilot run', ...beside],
        ai: ['Basic'],
        combatMode: decidedAnswer(CAMPAIGNS[size][tier].combats, {}),
        rating,
      };
  }
}

/** An estimate: no Combat and no Campaign, but what follows from the values. */
export const basisOfEstimate = (part: string, variant: Variant | undefined): ResultBasis => ({
  part,
  campaignMode: ['Campaign estimator'],
  combatMode: ['Averages'],
  rating: ratingAnswer(variant),
  values: variant === undefined ? ['Baseline'] : ['Variant', variant.name],
});

/** Those of what was measured, each once. */
export const basesOfTargets = (measured: readonly MeasuredBy[], played: PlayedWith): readonly ResultBasis[] =>
  measured
    .filter(({ by = '' }) => by !== '')
    .map((each) => basisOfTarget(each, played))
    .filter((basis, at, all) => all.findIndex((other) => deepEqual(basis, other)) === at);

/** As lines whose columns stand below each other. */
export const basisLines = (bases: readonly ResultBasis[]): readonly string[] =>
  bases.length === 0 ? [] : columns(basisTable(bases));
