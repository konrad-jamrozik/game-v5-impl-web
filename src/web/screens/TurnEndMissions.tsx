/**
 * MISSION, Mission resolution: what stands between the Advance turn button and the new Turn while Missions are Deployed: the
 * Missions dialog. This component keeps what the Player decides in it, also over a reload of the page, and hands the
 * Missions that they have played to the Advance turn.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CurrentLiveWorldStateView, MissionCombat, PlayedMission } from '../../engine/index.ts';
import { enemyLook } from '../enemy-look.ts';
import { keepFought, useMissionFights } from '../missions/mission-fights.ts';
import { watchedMission, type MissionOnScreen } from '../missions/mission-on-screen.ts';
import { missionsAhead, titleOfMission, type MissionAhead } from '../missions/missions-ahead.ts';
import { isPlayed, keepPlayedFights, playedFights, type PlayedFight } from '../missions/played-missions.ts';
import { kindOfName } from '../../simulators/recordings/recording.ts';
import { notify, type Snapshot } from '../store.ts';
import { MissionsDialog } from './MissionsDialog.tsx';

export function TurnEndMissions(props: {
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  /** The Tactical combats of the Deployed Missions, in the order in which the Turn resolves them. */
  combats: readonly MissionCombat[];
  /** Whether the Mission screen covers the dialog. */
  covered: boolean;
  /** Whether the Turn goes on now. */
  ending: boolean;
  /** Opens the Mission screen. */
  onShow: (mission: MissionOnScreen) => void;
  onNotYet: () => void;
  onContinue: (played: readonly PlayedMission[]) => void;
}) {
  const { snapshot, state, combats, onShow } = props;
  const { fights } = useMissionFights();
  const missions = useMemo(
    () => missionsAhead(combats, (mission) => titleOfMission(state, mission)),
    [combats, state],
  );
  const [decided, setDecided] = useState<ReadonlyMap<string, PlayedFight>>(() => {
    const kept = playedFights();
    return new Map(
      combats.flatMap(({ setupSeed }): [string, PlayedFight][] => {
        const played = kept.get(setupSeed);
        return played === undefined ? [] : [[setupSeed, played]];
      }),
    );
  });
  const played = useMemo(() => new Map([...decided].filter(([own, how]) => isPlayed(own, how))), [decided]);
  useEffect(() => {
    keepPlayedFights(played);
  }, [played]);

  const enemyArchetypes = snapshot.gameData?.enemyArchetypes;
  const lookOfEnemy = useCallback(
    (name: string) =>
      enemyLook((enemyArchetypes ?? []).findIndex((archetype) => archetype.name === kindOfName(name))),
    [enemyArchetypes],
  );
  const armorScale = Math.max(1, ...(snapshot.gameData?.armors ?? []).map(({ armor }) => armor));

  const play = ({ title, setupSeed }: MissionAhead) => {
    const earlier = decided.get(setupSeed);
    onShow({
      does: 'play',
      title,
      setupSeed,
      leaveNote:
        earlier === undefined
          ? 'Nothing of it is kept, and you decide again how the Mission is fought.'
          : 'Nothing of it is kept, and the earlier Result stays.',
      onFought: (fought) => {
        const kept = keepFought(setupSeed, fought);
        if (kept.ok) {
          // MISSION, Redoing a Mission: only one that was auto-resolved first can be redone.
          setDecided(
            new Map([
              ...decided,
              [setupSeed, { setupSeed: kept.value, redoable: earlier?.redoable ?? false }],
            ]),
          );
        } else {
          notify('error', kept.error.message);
        }
      },
    });
  };
  const watch = (mission: MissionAhead) => {
    const setupSeed = decided.get(mission.setupSeed)?.setupSeed;
    const result = setupSeed === undefined ? null : (fights.get(setupSeed)?.result ?? null);
    const watched =
      setupSeed === undefined || result === null
        ? null
        : watchedMission({ setupSeed, time: result.time, outcome: result.outcome }, mission.title);
    if (watched !== null) {
      onShow(watched);
    }
  };

  return (
    <MissionsDialog
      missions={missions}
      decided={decided}
      onDecide={setDecided}
      enemyLook={lookOfEnemy}
      armorScale={armorScale}
      covered={props.covered}
      ending={props.ending}
      onPlay={play}
      onWatch={watch}
      onNotYet={props.onNotYet}
      onContinue={() => {
        props.onContinue(
          missions.flatMap(({ mission, setupSeed }) => {
            const how = played.get(setupSeed);
            return how === undefined ? [] : [{ mission, ...how }];
          }),
        );
      }}
    />
  );
}
