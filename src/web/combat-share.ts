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
 * MVIEW, Deployment: Danger below 80%, Accent text below 100%, Warning below 120%, Positive below 150%, and Positive
 * bright from 150%; null while the Enemies' Combat rating is 0, when the share is left out. A Tactical combat at 100% is
 * about even; as measured, about three of ten are Won at 80%, two of three at 120%, and five of six at 150%.
 */
export function combatShare(team: number, enemies: number): CombatShare | null {
  if (enemies <= 0) {
    return null;
  }
  // Both are whole numbers, so the whole percentage rounded down is exact in integer arithmetic.
  const percent = Math.floor((team * 100) / enemies);
  const tone: ShareTone =
    percent < 80
      ? 'tone-bad'
      : percent < 100
        ? 'tone-accent'
        : percent < 120
          ? 'tone-warning'
          : percent < 150
            ? 'tone-good'
            : 'tone-good-bright';
  return { percent, tone };
}
