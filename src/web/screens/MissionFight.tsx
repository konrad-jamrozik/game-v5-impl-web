/**
 * MSCR: the Tactical combat of a Mission on the Mission screen, which the Player plays or watches. It is made of the parts
 * in `fight/`, as the simulators are, and arranges them itself, so that it can become simpler than they are.
 */
import { useEffect, useRef } from 'react';
import { isInputOfSide } from '../../engine/index.ts';
import { musicControlShownAt } from '../combat-simulator.ts';
import { askToConfirm } from '../confirm.ts';
import { missionSiteTitleText } from '../mission-gains.ts';
import { missionHelpParts, missionSwitchHelp } from '../missions/mission-help.ts';
import { closeTitleOf, type MissionOnScreen } from '../missions/mission-on-screen.ts';
import { setUpAgain } from '../recordings/fight-again.ts';
import { notify, useSnapshot } from '../store.ts';
import { MISSION_REPLAY_STEPS } from '../tactical-combat/combat-model.ts';
import type { MapSceneHandle } from '../tactical-combat/map-scene.ts';
import {
  MISSION_VIEW_OPTIONS_SETTING,
  OPENING_MISSION_VIEW_OPTIONS,
} from '../tactical-combat/view-options.ts';
import { CloseControl } from '../ui.tsx';
import {
  GridCheckbox,
  LookButton,
  PanelButton,
  PlayControls,
  ResetViewButton,
  RunTime,
  StepControls,
} from './fight/FightControls.tsx';
import { FightHelp, useFightHelp } from './fight/FightHelp.tsx';
import { FightMapView } from './fight/FightMapView.tsx';
import { FightMenu, SidesLine } from './fight/FightOnMap.tsx';
import { FightPanel } from './fight/FightPanel.tsx';
import { useFightContent } from './fight/use-fight-content.ts';
import { useFightKeys } from './fight/use-fight-keys.ts';
import { useFightPointer } from './fight/use-fight-pointer.ts';
import { useFightView } from './fight/use-fight-view.ts';
import { useFight } from './fight/use-fight.ts';
import { useViewOptions } from './fight/use-view-options.ts';
import { ViewSwitches } from './ViewSwitches.tsx';

export function MissionFight({ mission, onClose }: { mission: MissionOnScreen; onClose: () => void }) {
  const plays = mission.does === 'play' ? mission : null;
  const snapshot = useSnapshot();
  /** Whether the Player sees only what the Agents' side knows until the Tactical combat has ended. */
  const hidesEnemies = plays !== null && !snapshot.revealed;
  /** TREC, What is recorded: Flags are for the Game designer. */
  const records = snapshot.status.devMode;
  const content = useFightContent();
  const { tools } = content;
  const { options, setOptions } = useViewOptions(MISSION_VIEW_OPTIONS_SETTING, OPENING_MISSION_VIEW_OPTIONS);
  const viewOptions = { options, setOptions };
  const scene = useRef<MapSceneHandle | null>(null);
  const held = useFight({
    content,
    speed: options.speed,
    scene,
    recording: {
      content: null,
      screen: 'combatSimulator',
      onMission: true,
      records,
      opened: mission.does === 'watch' ? mission.opened : null,
    },
    // The Player leads nobody but the Agents' side.
    isTaken: (input) => plays === null || isInputOfSide(input, 'agents'),
  });
  const { tactical } = held;
  const view = useFightView({ content, held, options, isOpen: true, hidesEnemies });
  const pointer = useFightPointer({ tools, held, view, ordersByPointerOn: options.ordersByPointerOn });
  useFightKeys({ held, view, options, setOptions, scene, isOpen: true, records });
  const help = useFightHelp(held.setRun);

  // It opens with the Tactical combat that the Player plays, in its Placement.
  const opensWith = useRef({ plays, place: held.place, onClose });
  useEffect(() => {
    const { plays: played, place, onClose: close } = opensWith.current;
    if (played === null) {
      return;
    }
    const made = setUpAgain(tools, played.setupSeed);
    if (made.ok) {
      place(made.value.placed);
    } else {
      notify('error', `This Tactical combat cannot be fought: ${made.error.message}`);
      close();
    }
  }, [tools]);

  /**
   * Leaving it: a Tactical combat that has ended counts for the Mission. One that has not is lost, so the Player is
   * asked first once it has begun. One that is watched closes at once.
   */
  const leave = () => {
    const now = held.fightNow.current?.combat ?? null;
    if (plays === null || now === null || now.stage === 'placement') {
      onClose();
      return;
    }
    held.setRun(false);
    if (now.stage === 'ended') {
      plays.onFought(now);
      onClose();
      return;
    }
    void askToConfirm({
      title: 'Leave the Tactical combat?',
      body: plays.leaveNote,
      confirm: 'Leave',
      irreversible: true,
    }).then((confirmed) => {
      if (confirmed) {
        onClose();
      }
    });
  };

  const map = tactical?.map ?? null;
  return (
    <main className="simulator tactical-screen" data-testid="mission-fight">
      {/* Its controls fit two lines in the Reference window. */}
      <div className="sim2-bar sim2-bar-mission">
        <h1 className="sim2-mission-title" title={missionSiteTitleText(mission.title)}>
          {mission.title.name}
          {mission.does === 'play' || mission.shortName === undefined ? null : (
            <span className="watched-name">{mission.shortName}</span>
          )}
        </h1>
        <div className="sim2-line">
          {view.read === null ? null : <PlayControls {...viewOptions} held={held} records={records} />}
          <div className="sim2-line sim2-line-end">
            <LookButton of="walls" {...viewOptions} />
            <LookButton of="look" {...viewOptions} />
            <LookButton of="roofs" {...viewOptions} />
            <LookButton of="crowns" {...viewOptions} />
            <ResetViewButton scene={scene} />
            <GridCheckbox {...viewOptions} />
            <FightHelp
              help={help}
              held={held}
              tools={tools}
              parts={missionHelpParts(records)}
              sectionsOf={missionSwitchHelp}
            />
            <CloseControl
              testId="combat-simulator-close"
              title={mission.does === 'play' ? 'Leave the Tactical combat' : closeTitleOf(mission)}
              escape={false}
              onClose={leave}
            />
          </div>
        </div>
        <div>
          <RunTime held={held} view={view} />
        </div>
        <div className="sim2-line" data-testid="sim2-run" data-stage={tactical?.stage}>
          <StepControls held={held} view={view} steps={MISSION_REPLAY_STEPS} />
          <div className="sim2-line sim2-line-end">
            {view.read === null ? null : (
              <ViewSwitches options={options} onPress={setOptions} onHelp={help.show} />
            )}
            <PanelButton {...viewOptions} />
          </div>
        </div>
      </div>
      <div className="tactical-screen-body">
        <div className="map-column">
          <SidesLine held={held} view={view} steered />
          <FightMapView
            {...viewOptions}
            held={held}
            view={view}
            pointer={pointer}
            scene={scene}
            map={map}
            ground={view.ground}
            startingAreas={hidesEnemies ? 'agents' : true}
            musicShown={musicControlShownAt(window.location.search)}
          >
            <p className="map-view-message muted">The Tactical combat is being set up.</p>
          </FightMapView>
          {held.recorded.timeline}
        </div>
        {options.panel === 'hidden' || map === null ? null : (
          <FightPanel
            {...viewOptions}
            content={content}
            held={held}
            view={view}
            pointer={pointer}
            mission={
              plays === null || tactical === null
                ? undefined
                : {
                    knows: view.agentsOnly ? 'agents' : null,
                    opponents: tactical.combatants.filter(({ side }) => side === 'enemies').length,
                    onLeave: leave,
                  }
            }
          />
        )}
      </div>
      <FightMenu {...viewOptions} content={content} held={held} view={view} pointer={pointer} />
    </main>
  );
}
