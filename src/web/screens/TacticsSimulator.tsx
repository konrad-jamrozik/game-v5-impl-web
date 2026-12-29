/**
 * TSIM: the Tactics simulator. A Drill, i.e. a small fight that brings its own Combat map, is placed, run, and steered
 * here, to see what the Tactical AI makes of it, also with other Tactics values. What shows of it, and what the pointer
 * and the keys do to it, are the parts in `fight/`, of which every screen is made on which a Tactical combat shows. What
 * else stands in its Combat panel is in `TacticsPanel.tsx`.
 */
import { useMemo, useRef, useState } from 'react';
import type { CombatMap, TacticalCombatSetup, TacticalCombatState } from '../../engine/index.ts';
import type { OpenedRecording } from '../recordings/opening.ts';
import { newSeed, seedAfter } from '../tactical-combat/combat-model.ts';
import { mapShown } from '../tactical-combat/map-model.ts';
import type { MapSceneHandle } from '../tactical-combat/map-scene.ts';
import type { ViewOptions } from '../tactical-combat/view-options.ts';
import { drillBeginInputs, drillMap, drillOf, drillPlaceInputs, drillSetup } from '../tactics/drills.ts';
import { TACTICS_HELP_PARTS } from '../tactics/help.ts';
import { SETUP_TABS, TACTICS_TABS } from '../tactics/options.ts';
import { NO_VALUE_EDITS, keptValueEdits, tacticsValuesOf } from '../tactics/values.ts';
import { ArchetypesTab } from './CombatSetup.tsx';
import { begunAgain } from './fight/fight.ts';
import { FightMapView } from './fight/FightMapView.tsx';
import { FightMenu, SidesLine } from './fight/FightOnMap.tsx';
import { FightPanel } from './fight/FightPanel.tsx';
import { useFightContent } from './fight/use-fight-content.ts';
import { useFightKeys } from './fight/use-fight-keys.ts';
import { useFightPointer } from './fight/use-fight-pointer.ts';
import { useFightView } from './fight/use-fight-view.ts';
import { useFight } from './fight/use-fight.ts';
import { useTacticsOptions } from './fight/use-view-options.ts';
import { PanelTabs } from './PanelTabs.tsx';
import { RestartButtons, SimulatorBar, endCombat } from './SimulatorBar.tsx';
import { DrillTab, TacticianTab, ValuesTab } from './TacticsPanel.tsx';
import {
  useArchetypeEdits,
  useBuiltInMaps,
  useSetupContent,
  useTacticsValues,
  withArchetypeEdits,
} from './use-setup-content.ts';

/**
 * `musicShown`: whether the Music control on the Map view is shown. `opened`: TREC, what of a Tactical recording the
 * screen opens with, i.e. a Cut-out; `onOpen` opens a screen with another such thing.
 */
export function TacticsSimulator({
  musicShown,
  onClose,
  opened = null,
  onOpen,
}: {
  musicShown: boolean;
  onClose: () => void;
  opened?: OpenedRecording | null;
  onOpen: (opened: OpenedRecording) => void;
}) {
  const content = useFightContent();
  const { tools, pieces } = content;
  const builtIn = useBuiltInMaps(tools);
  const setupContent = useSetupContent(content);
  const valuesBase = useTacticsValues(tools);
  const { options, tactics, heldNow, setBoth, setOptions, setTactics } = useTacticsOptions();
  const archetypeEdits = useArchetypeEdits(setupContent, options);
  const valueEdits = useMemo(
    () => (valuesBase === null ? NO_VALUE_EDITS : keptValueEdits(valuesBase, tactics.values)),
    [valuesBase, tactics.values],
  );
  const scene = useRef<MapSceneHandle | null>(null);
  const [setupMessage, setSetupMessage] = useState<string | null>(null);
  /** Changes what the setup holds, which takes the message of the rejection of the setup before away. */
  const setUp = (change: Partial<ViewOptions>) => {
    setOptions(change);
    setSetupMessage(null);
  };

  // Drills: the Drill selected, with the Combat map it builds or names. TREC, Cut-outs: the Cut-out that the screen was
  // opened with is one more of them.
  const cutOut = opened?.kind === 'drill' ? opened.cutOut.drill : null;
  const [isCutOutChosen, setCutOutChosen] = useState(cutOut !== null);
  const drill = cutOut !== null && isCutOutChosen ? cutOut : drillOf(tactics.drill);
  const map = useMemo(() => drillMap(drill, pieces, builtIn), [drill, pieces, builtIn]);
  const mapPlain = useMemo(() => (map === null ? null : mapShown(map, pieces)), [map, pieces]);

  const held = useFight({
    content,
    speed: options.speed,
    scene,
    recording: {
      content: setupContent,
      screen: 'tacticsSimulator',
      onMission: false,
      records: true,
      opened,
      onOpen,
      ground: () => drill.name,
      placeCutOut: (combatMode) => {
        setBoth({ combatMode, plainViewOn: drill.plainView === true }, { setupTab: 'drill', tab: 'fight' });
        place();
      },
    },
    // Placement: Begin also makes each Set Stance input of the Drill, and the Set Tactical AI input for a side that the
    // Tactical AI does not play.
    atBegin: (begun) => drillBeginInputs(drill, begun),
    // Setup: when a Tactical combat is dropped, a Seed field that holds a whole number holds the next one.
    onDropped: () => {
      setOptions({ seed: seedAfter(heldNow.current.view.seed) });
    },
  });
  const { tactical, shownState, recorded } = held;

  /** The Drill on a Combat map, with the Tactics values and the Combatant archetypes that are in force now. */
  const setupOn = (
    ground: CombatMap,
    how: Pick<TacticalCombatState, 'seed' | 'plainView' | 'mode'>,
  ): TacticalCombatSetup | null => {
    const filled = withArchetypeEdits(setupContent, heldNow.current.view);
    return filled === null || valuesBase === null
      ? null
      : drillSetup(filled, drill, ground, { ...how, values: tacticsValuesOf(valuesBase, valueEdits) });
  };
  /**
   * Setup, Place, and Placement, Randomize: starts the Tactical combat of the Drill with a Decision trace, places each
   * Combatant on their Tile with their Facing, and shows Placement.
   */
  const place = () => {
    // A Tactical combat under way is dropped for this one, so this one has the seed that the Seed field then holds.
    const seed = held.fightNow.current === null ? options.seed : seedAfter(options.seed);
    const { plainViewOn, combatMode } = heldNow.current.view;
    const setup = map === null ? null : setupOn(map, { seed, plainView: plainViewOn, mode: combatMode });
    if (setup === null) {
      return;
    }
    const started = tools.startTacticalCombat(setup);
    setSetupMessage(started.ok ? null : started.error.message);
    if (started.ok) {
      let state = started.value;
      for (const input of drillPlaceInputs(drill, state)) {
        const next = tools.applyTacticalInput(state, input);
        state = next.ok ? next.value : state;
      }
      held.place(state);
    }
  };
  /**
   * Run controls, Restart combat, and Restart with new seed, whose seed the Seed field then holds: both begin the Drill
   * again, so that it has the Tactics values in force. Where the rules refuse these, Restart combat goes back to Begin.
   */
  const restart = (withNewSeed: boolean) => {
    const first = held.begun();
    if (first === null) {
      return;
    }
    const seed = withNewSeed ? newSeed(Math.random(), first.seed) : first.seed;
    const setup = setupOn(first.map, { seed, plainView: first.plainView, mode: first.mode });
    const started =
      setup === null ? null : begunAgain(tools, setup, first, (begun) => drillBeginInputs(drill, begun));
    const again = started?.ok === true ? started.value : null;
    if (withNewSeed && again === null) {
      held.orders.setRejection(started?.ok === false ? started.error.message : null);
      return;
    }
    if (withNewSeed) {
      setOptions({ seed });
    }
    held.restart(again ?? first);
  };
  /** Setup: selects a Drill; the Plain view checkbox opens at what the Drill says. */
  const selectDrill = (id: string) => {
    const isCutOut = cutOut !== null && id === cutOut.id;
    setCutOutChosen(isCutOut);
    const next = isCutOut ? cutOut : drillOf(id);
    setBoth({ plainViewOn: next.plainView === true }, isCutOut ? {} : { drill: id });
    setSetupMessage(null);
  };

  const view = useFightView({ content, held, options, isOpen: true, hidesEnemies: false });
  const pointer = useFightPointer({ tools, held, view, ordersByPointerOn: options.ordersByPointerOn });
  useFightKeys({ held, view, options, setOptions, scene, isOpen: true, records: true });

  /** The two tabs that the setup, the fight, and the end all have. */
  const valuesTab =
    valuesBase === null ? null : (
      <ValuesTab
        base={valuesBase}
        edits={valueEdits}
        onEdits={(values) => {
          setTactics({ values });
        }}
        kind={tactics.valuesOf}
        onKind={(valuesOf) => {
          setTactics({ valuesOf });
        }}
      />
    );
  const archetypesTab =
    setupContent === null ? null : (
      <ArchetypesTab
        content={setupContent}
        edits={archetypeEdits}
        onEdits={(archetypes) => {
          setUp({ archetypes });
        }}
      />
    );
  const filled = withArchetypeEdits(setupContent, options);
  const setup =
    tactical !== null || filled === null ? null : (
      <>
        <PanelTabs
          testId="tsim"
          tabs={SETUP_TABS}
          current={tactics.setupTab}
          onTab={(tab) => {
            setTactics({ setupTab: tab });
          }}
        />
        {tactics.setupTab === 'values' ? (
          valuesTab
        ) : tactics.setupTab === 'archetypes' ? (
          archetypesTab
        ) : (
          <DrillTab
            content={filled}
            drill={drill}
            cutOut={cutOut}
            onDrill={selectDrill}
            mode={options.combatMode}
            onMode={(combatMode) => {
              setOptions({ combatMode });
            }}
            seed={options.seed}
            onSeed={(seed) => {
              setUp({ seed });
            }}
            plainViewOn={options.plainViewOn}
            onPlainView={(plainViewOn) => {
              setUp({ plainViewOn });
            }}
            message={setupMessage}
            mapMissing={map === null}
            onPlace={place}
          />
        )}
      </>
    );
  return (
    <main className="simulator tactical-screen" data-testid="tactics-simulator">
      {/* Layout: the Combat map, the Map editor, and the Piece catalogue are not offered, since a Drill brings its Combat
          map. */}
      <SimulatorBar
        title="Tactics simulator"
        content={content}
        held={held}
        view={view}
        options={options}
        setOptions={setOptions}
        scene={scene}
        play={
          <RestartButtons
            held={held}
            newSeedTooltip={`The same Combatants on the same Tiles, with a new random seed in place of ${tactical?.seed ?? ''}`}
            onRestart={restart}
          />
        }
        helpParts={TACTICS_HELP_PARTS}
        onClose={onClose}
      />
      <div className="tactical-screen-body">
        <div className="map-column">
          <SidesLine held={held} view={view} steered />
          <FightMapView
            held={held}
            view={view}
            pointer={pointer}
            options={options}
            setOptions={setOptions}
            scene={scene}
            map={map}
            ground={view.ground ?? mapPlain}
            musicShown={musicShown}
          >
            <p className="map-view-message warning-text">The Game build has no CombatMap.</p>
          </FightMapView>
          {recorded.timeline}
        </div>
        {options.panel === 'hidden' || map === null ? null : (
          <FightPanel
            content={content}
            held={held}
            view={view}
            pointer={pointer}
            options={options}
            setOptions={setOptions}
            setup={setup}
            wide={
              tactical === null
                ? tactics.setupTab === 'archetypes'
                : tactical.stage !== 'placement' && tactics.tab === 'archetypes'
            }
            tactics={{
              tabs: (
                <PanelTabs
                  testId="tsim"
                  tabs={TACTICS_TABS}
                  current={tactics.tab}
                  onTab={(tab) => {
                    setTactics({ tab });
                  }}
                />
              ),
              tab:
                tactics.tab === 'fight' || shownState === null ? null : tactics.tab === 'tactician' ? (
                  <TacticianTab state={shownState} onSelectTeam={held.orders.selectTeam} />
                ) : tactics.tab === 'values' ? (
                  valuesTab
                ) : (
                  archetypesTab
                ),
            }}
            trial={{
              onRandomize: place,
              onDrop: held.drop,
              onEnd: () => {
                endCombat(held);
              },
            }}
          />
        )}
      </div>
      <FightMenu
        content={content}
        held={held}
        view={view}
        pointer={pointer}
        options={options}
        setOptions={setOptions}
      />
    </main>
  );
}
