/**
 * MVIEW, Deployment: the share that the checked Agents' Combat rating is of the Enemies' one, as a whole percentage
 * rounded down, coloured by how the team measures up.
 */

/** The colour class of each band, under VIS, Colours. */
export type ShareTone = 'tone-bad' | 'tone-accent' | 'tone-warning' | 'tone-good' | 'tone-good-bright';

export interface CombatShare {
  readonly percent: number;
  readonly tone: ShareTone;
}

/**
 * MVIEW, Deployment: Danger below 150%, Accent text below 200%, Warning below 250%, Positive below 300%, and Positive
 * bright from 300%; null while the Enemies' Combat rating is 0, when the share is left out. The Combat rating does not
 * count the ground a side defends nor its Explosives yet, so that a Tactical combat at 200% is about even, and at 300%
 * most are Won.
 */
export function combatShare(team: number, enemies: number): CombatShare | null {
  if (enemies <= 0) {
    return null;
  }
  // Both are whole numbers, so the whole percentage rounded down is exact in integer arithmetic.
  const percent = Math.floor((team * 100) / enemies);
  const tone: ShareTone =
    percent < 150
      ? 'tone-bad'
      : percent < 200
        ? 'tone-accent'
        : percent < 250
          ? 'tone-warning'
          : percent < 300
            ? 'tone-good'
            : 'tone-good-bright';
  return { percent, tone };
}
