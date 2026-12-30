/**
 * TRVIEW, Watching the Tactical combat of a Mission, and MISSION, Redoing a Mission: the buttons that the Turn report and
 * the Turn summary offer for a resolved Mission. The Campaign screen does what they ask for, because the Mission screen
 * covers all of it.
 */
import { createContext, useContext } from 'react';
import type { TacticalCombatReport } from '../../engine/index.ts';
import type { MissionSiteTitle } from '../mission-gains.ts';
import { Button } from '../ui.tsx';

export interface FoughtMissions {
  readonly watch: (report: TacticalCombatReport, title: MissionSiteTitle) => void;
  readonly canRedo: (report: TacticalCombatReport) => boolean;
  readonly redo: (report: TacticalCombatReport, title: MissionSiteTitle) => void;
}

export const FoughtMissionsContext = createContext<FoughtMissions | null>(null);

export function FoughtMissionButtons(props: {
  report: TacticalCombatReport;
  title: MissionSiteTitle;
  /** The test ids of the buttons end with it. */
  testId: string;
}) {
  const { report, title, testId } = props;
  const campaign = useContext(FoughtMissionsContext);
  // A Tactical combat that the Prologue arranged was never fought.
  if (campaign === null || report.setupSeed === null) {
    return null;
  }
  return (
    <>
      {report.settled === true ? null : (
        <Button
          className="watch-fight"
          testId={`watch-${testId}`}
          tooltip="Shows the Tactical combat of this Mission as it was fought"
          onClick={() => {
            campaign.watch(report, title);
          }}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 2.5v11l9.5-5.5z" fill="currentColor" />
          </svg>
          Watch
        </Button>
      )}
      {campaign.canRedo(report) ? (
        <Button
          testId={`redo-${testId}`}
          tooltip="Fights the Tactical combat of this Mission from its start, and you lead your Agents"
          onClick={() => {
            campaign.redo(report, title);
          }}
        >
          Redo
        </Button>
      ) : null}
    </>
  );
}
