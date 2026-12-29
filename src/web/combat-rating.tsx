/** MVIEW, Odds and Combat ratings: how the Missions View and the Deploy table show a Combat rating. */
import { groupDigits } from './format.ts';

/**
 * MVIEW, Odds and Combat ratings: the one style of a Combat rating that stands by itself, apart from the figures around it:
 * the Label "Combat rating" followed by the value in the Figure style and Accent text; a Concluded Mission site's at
 * Combat start and at Combat end, e.g. "240 → 0". `title` is its tooltip.
 */
export function CombatRating(props: { value: number | string; testId: string; title?: string | undefined }) {
  return (
    <span className="combat-rating" data-testid={props.testId} title={props.title}>
      <span className="label">Combat rating</span>
      <span className="figure tone-accent">
        {typeof props.value === 'number' ? groupDigits(props.value) : props.value}
      </span>
    </span>
  );
}

/** The Combat rating of a team where its odds stand out: short and plain, with that of the Enemies in its tooltip. */
export function TeamCombatRating(props: { value: number; enemies: number; testId: string }) {
  return (
    <span
      className="secondary"
      title={`The team's Combat rating. The Enemies have ${groupDigits(props.enemies)}`}
      data-testid={props.testId}
    >
      CR <span className="figure">{groupDigits(props.value)}</span>
    </span>
  );
}
