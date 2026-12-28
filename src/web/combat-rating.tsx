/** MVIEW, Combat ratings: how the Missions View and the Deploy table show a Combat rating. */
import type { ReactNode } from 'react';
import { combatShare } from './combat-share.ts';
import { groupDigits } from './format.ts';

/**
 * MVIEW, Combat ratings: the one style the Combat ratings share, so that each stands out from the figures around it:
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

/** The Combat rating of a team, followed by the share it is of the Enemies' one. */
export function TeamCombatRating(props: {
  value: number;
  enemies: number;
  testId: string;
  shareTestId?: string;
  children?: ReactNode;
}) {
  const share = combatShare(props.value, props.enemies);
  return (
    <span className="deploy-combat-rating">
      <CombatRating value={props.value} testId={props.testId} />
      {share === null ? null : (
        <span className={`figure combat-share ${share.tone}`} data-testid={props.shareTestId}>
          · {groupDigits(share.percent)}%
        </span>
      )}
      {props.children === undefined ? null : <span className="bubble-room" aria-hidden="true" />}
      {props.children}
    </span>
  );
}
