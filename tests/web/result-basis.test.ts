/** Tests of RBASIS, What every result says: which five answers Autopilot runs give, by how they were played. */
import { describe, expect, it } from 'vite-plus/test';
import { basisOfRuns, basisTable } from '../../src/simulators/result-basis.ts';
import type { PlayedWith } from '../../src/simulators/runs/run.ts';
import type { Changes, Variant } from '../../src/simulators/variants/variant.ts';

const tried = (changes: Partial<Changes>): Variant => ({ name: 'tried', why: '', values: {}, ...changes });
const answersOf = (played: Partial<PlayedWith>): readonly string[] =>
  basisTable([
    basisOfRuns({
      id: 'k3f9-1',
      played: { combats: 'settled', ai: 'basic', ...played },
      gameBuild: 'v1',
      leastOddsPct: 90,
    }),
  ])[1]?.slice(1) ?? [];

describe('RBASIS: the Result basis of Autopilot runs', () => {
  it.each<[string, Partial<PlayedWith>, combatMode: string, rating: string, values: string]>([
    ['Modeled odds', {}, 'Modeled odds', 'Baseline', 'Baseline, v1'],
    ['Tactical combats', { combats: 'tactical' }, 'Tactical – Simultaneous', 'Baseline', 'Baseline, v1'],
    [
      'Assumed odds, whatever the run would have had without them',
      { combats: 'tactical', variant: tried({ cheats: { missions_by_dice: { won: 70 } } }) },
      'Assumed odds, 70%, No aftermath',
      'Baseline',
      'Variant, tried, v1',
    ],
    [
      'a Variant of the values that the Combat rating is made of',
      { variant: tried({ values: { 'weapons.rifle': { combat_rating: 90 } } }) },
      'Modeled odds',
      'Variant',
      'Variant, tried, v1',
    ],
  ])('tells of %s', (_, played, combatMode, rating, values) => {
    expect(answersOf(played)).toEqual(['Autopilot run', 'Basic, by odds of 90%', combatMode, rating, values]);
  });
});
