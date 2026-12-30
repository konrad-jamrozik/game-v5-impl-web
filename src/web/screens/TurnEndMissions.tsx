/**
 * MISSION, Mission resolution: what stands between the Advance turn button and the new Turn while Missions are Deployed: the
 * Missions dialog. This component keeps what the Player decides in it, what they have played also over a reload of the page,
 * and hands the Missions that are not auto-resolved to the Advance turn.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CurrentLiveWorldStateView, DecidedMission, MissionCombat } from '../../engine/index.ts';
import { enemyLook } from '../enemy-look.ts';
import { keepFought, useMissionFights } from '../missions/mission-fights.ts';
import { watchedMission, type MissionOnScreen } from '../missions/mission-on-screen.ts';
import { missionsAhead, titleOfMission, type MissionAhead } from '../missions/missions-ahead.ts';
import { isPlayed, keepPlayedFights, playedFights, type DecidedFight } from '../missions/played-missions.ts';
import { kindOfName } from '../../simulators/recordings/recording.ts';
import { notify, theEngine, type Snapshot } from '../store.ts';
import { MissionsDialog } from './MissionsDialog.tsx';

function oddsOf(setupSeed: string): number | null {
  const odds = theEngine().session.combatSimulator.getOdds(setupSeed);
  return odds.ok ? odds.value : null;
}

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
  onContinue: (decided: readonly DecidedMission[]) => void;
}) {
  const { snapshot, state, combats, onShow } = props;
  const { fights } = useMissionFights();
  const missions = useMemo(
    () => missionsAhead(combats, (mission) => titleOfMission(state, mission), oddsOf),
    [combats, state],
  );
  const [decided, setDecided] = useState<ReadonlyMap<string, DecidedFight>>(() => {
    const kept = playedFights();
    return new Map(
      combats.flatMap(({ setupSeed }): [string, DecidedFight][] => {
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

  const settle = (those: readonly MissionAhead[]) => {
    const all = new Map(decided);
    for (const { setupSeed } of those) {
      const settled = theEngine().session.combatSimulator.settleQuickly(setupSeed);
      if (!settled.ok) {
        notify('error', settled.error.message);
        return;
      }
      all.set(setupSeed, { setupSeed, redoable: true, settled: settled.value });
    }
    setDecided(all);
  };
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
          // MISSION, Redoing a Mission: one that the Player plays from the start stands.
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
      onSettle={settle}
      enemyLook={lookOfEnemy}
      armorScale={armorScale}
      covered={props.covered}
      ending={props.ending}
      onPlay={play}
      onWatch={watch}
      onNotYet={props.onNotYet}
      onContinue={() => {
        props.onContinue(
          missions.flatMap(({ mission, setupSeed }): DecidedMission[] => {
            const how = played.get(setupSeed);
            return decided.get(setupSeed)?.settled !== undefined
              ? [{ mission, settled: true }]
              : how === undefined
                ? []
                : [{ mission, ...how }];
          }),
        );
      }}
    />
  );
}
