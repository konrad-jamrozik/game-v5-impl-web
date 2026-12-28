/**
 * TRVIEW, Watching the Tactical combat of a Mission: the control that opens it in a tab of its own, where it is watched as
 * a Tactical recording is, while the Campaign stays as it is.
 */
import { useMemo } from 'react';
import type { TacticalCombatReport } from '../../engine/index.ts';
import { combatMapCalled } from '../combat-maps.ts';
import { recordingOfMission } from '../missions/watched-fight.ts';
import { recordingAddress } from '../recordings/recording.ts';

export function WatchFight(props: {
  report: TacticalCombatReport;
  testId: string;
  className?: string;
  /** What it reads, "Watch" where nothing else is given. */
  text?: string;
}) {
  const { report } = props;
  const address = useMemo(() => {
    const recording = recordingOfMission(report, (map) => combatMapCalled(map)?.map.name ?? map, new Date());
    return recording === null ? null : recordingAddress(recording, 0);
  }, [report]);
  if (address === null) {
    return null;
  }
  return (
    <a
      className={`btn watch-fight ${props.className ?? 'btn-plain'}`}
      href={address}
      target="_blank"
      rel="noopener"
      data-testid={props.testId}
      title="Fights this Tactical combat again as it was, in another tab"
    >
      <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M4 2.5v11l9.5-5.5z" fill="currentColor" />
      </svg>
      {props.text ?? 'Watch'}
    </a>
  );
}
