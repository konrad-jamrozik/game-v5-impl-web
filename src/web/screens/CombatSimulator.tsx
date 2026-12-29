/**
 * CSIM: the Combat simulator, on which two teams are tried in a Tactical combat or, as `QuickCombatSimulator.tsx` shows, in
 * Quick combats. It has no Campaign. For Tactical combats there is one row of controls over the Map view, which draws the
 * Combat map selected. One is set up, placed, run, steered, and watched again here. What shows of it, and what the pointer
 * and the keys do to it, are the parts in `fight/`, of which every screen is made on which one shows; the setup is in
 * `CombatSetup.tsx`.
 *
 * MAPED and PCAT: the Map editor, in `use-map-editor.tsx`, and the Piece catalogue, in `PieceCatalogue.tsx`, are two more
 * ways of using this screen. The panel of the one that is open stands in the place of the Combat panel.
 */
import { useMemo, useRef, useState } from 'react';
import type { Explosive, TacticalCombatState } from '../../engine/index.ts';
import type { CombatKind } from '../../simulators/runs/run.ts';
import { keptTeams, openingTeams, rowsOfTeam, tacticalSetupOf } from '../../simulators/team-rows.ts';
import { isPlayedAlike } from '../../simulators/variants/variant.ts';
import {
  CATALOGUE_KEY,
  EDIT_MAP_KEY,
  QUARTER_TURN_KEY,
  catalogueButtonLabel,
  editMapButtonLabel,
} from '../combat-simulator.ts';
import { mapGroupsOf, missionNamesOn } from '../map-selection.ts';
import { teamsOfSetup } from '../recordings/fight-again.ts';
import type { OpenedRecording } from '../recordings/opening.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { HELP_PARTS, INVALID_MAP, newSeed, seedAfter } from '../tactical-combat/combat-model.ts';
import { fightContentOf } from '../tactical-combat/fight-content.ts';
import { mapChecks } from '../tactical-combat/map-editor.ts';
import { mapShown } from '../tactical-combat/map-model.ts';
import type { MapSceneHandle } from '../tactical-combat/map-scene.ts';
import { VIEW_OPTIONS_SETTING, type ViewOptions } from '../tactical-combat/view-options.ts';
import { Button } from '../ui.tsx';
import { useTried } from '../variants/tried.ts';
import { CombatKindSwitch } from './CombatKindSwitch.tsx';
import { CombatMapSelection } from './CombatMapSelection.tsx';
import { CombatSetup, OPENING_SETUP_TAB, type CombatSetupTab } from './CombatSetup.tsx';
import { begunAgain } from './fight/fight.ts';
import { FightMapView } from './fight/FightMapView.tsx';
import { FightMenu, SidesLine } from './fight/FightOnMap.tsx';
import { FightPanel } from './fight/FightPanel.tsx';
import { useFightKeys } from './fight/use-fight-keys.ts';
import { useFightPointer } from './fight/use-fight-pointer.ts';
import { useFightView } from './fight/use-fight-view.ts';
import { useFight } from './fight/use-fight.ts';
import { useViewOptions } from './fight/use-view-options.ts';
import { usePieceCatalogue } from './PieceCatalogue.tsx';
import { QuickCombatSimulator } from './QuickCombatSimulator.tsx';
import { SidesCompared } from './SidesCompared.tsx';
import { RestartButtons, SimulatorBar, endCombat } from './SimulatorBar.tsx';
import { EDITOR_HELP_PARTS, useCustomMaps, useMapEditor } from './use-map-editor.tsx';
import { useBuiltInMaps, useSetupContent } from './use-setup-content.ts';

/**
 * CSIM, Both kinds of Combat: the screen shows the kind that it was left with. `opensQuick` opens it with Quick combats, and
 * `opened`, TREC, with what of a Tactical recording it is to show; `onOpen` opens a screen with another such thing.
 * `musicShown`: whether the Music control on the Map view is shown.
 */
export function CombatSimulator({
  opensQuick,
  musicShown,
  onClose,
  opened,
  onOpen,
}: {
  opensQuick: boolean;
  musicShown: boolean;
  onClose: () => void;
  opened: OpenedRecording | null;
  onOpen: (opened: OpenedRecording) => void;
}) {
  const { options, setOptions } = useViewOptions(VIEW_OPTIONS_SETTING);
  /** The kind that the screen was opened with, whichever it was left with; null once the Game designer has switched. */
  const [asked, setAsked] = useState<CombatKind | null>(
    opened !== null ? 'tactical' : opensQuick ? 'quick' : null,
  );
  /** Switches to a kind, with what the other shows of that which both share. */
  const switchTo = (combatKind: CombatKind) => (shared: Partial<ViewOptions>) => {
    setAsked(null);
    setOptions({ ...shared, combatKind });
  };
  return (asked ?? options.combatKind) === 'quick' ? (
    <QuickCombatSimulator onTactical={switchTo('tactical')} onClose={onClose} />
  ) : (
    <TacticalCombats
      musicShown={musicShown}
      onClose={onClose}
      opened={asked === null ? null : opened}
      onOpen={onOpen}
      onQuick={switchTo('quick')}
    />
  );
}

/** `onQuick` switches to Quick combats of what is set up here. */
function TacticalCombats({
  musicShown,
  onClose,
  opened,
  onOpen,
  onQuick,
}: {
  musicShown: boolean;
  onClose: () => void;
  opened: OpenedRecording | null;
  onOpen: (opened: OpenedRecording) => void;
  onQuick: (shared: Partial<ViewOptions>) => void;
}) {
  const { rules } = useTried();
  /** What the next Tactical combat is set up and fought with. One under way has its own; see `held.content`. */
  const content = fightContentOf(rules);
  const { tools } = content;
  const builtIn = useBuiltInMaps(tools);
  const customs = useCustomMaps();
  const setupContent = useSetupContent(content);
  /** The Explosives of the Game build, which the Break select of the Piece catalogue lists. */
  const explosives = useMemo<readonly Explosive[]>(() => {
    const result = tools.getExplosives();
    return result.ok ? result.value : [];
  }, [tools]);
  const { options, setOptions, optionsNow } = useViewOptions(VIEW_OPTIONS_SETTING);
  const scene = useRef<MapSceneHandle | null>(null);
  /** Opening the Piece catalogue, and Map selection: whether each is open. */
  const [isCatalogueOpen, setCatalogueOpen] = useState(false);
  const [isSelectingMap, setSelectingMap] = useState(false);
  /** Setup: the tab shown, which is no View option, so the screen opens at the first. */
  const [setupTab, setSetupTab] = useState<CombatSetupTab>(OPENING_SETUP_TAB);
  const [setupMessage, setSetupMessage] = useState<string | null>(null);
  /** Changes what the setup holds, which takes the message of the rejection of the setup before away. */
  const setUp = (change: Partial<ViewOptions>) => {
    setOptions(change);
    setSetupMessage(null);
  };

  const held = useFight({
    variant: rules,
    speed: options.speed,
    scene,
    recording: {
      content: setupContent,
      screen: 'combatSimulator',
      onMission: false,
      records: true,
      opened,
      onOpen,
      onFightAgain: ({ setup, placed }) => {
        const rows =
          setupContent === null || shownTeams === null ? null : teamsOfSetup(setupContent, setup, shownTeams);
        const isListed = [...builtIn, ...customs].some((item) => item.id === placed.map.id);
        setOptions({
          combatMode: placed.mode,
          seed: placed.seed,
          plainViewOn: placed.plainView,
          ...(isListed ? { mapId: placed.map.id } : {}),
          ...(rows === null ? {} : { teams: rows }),
        });
      },
    },
    // Setup: when a Tactical combat is dropped, a Seed field that holds a whole number holds the next one.
    onDropped: () => {
      setOptions({ seed: seedAfter(optionsNow.current.seed) });
    },
  });
  const { tactical, recorded } = held;
  const { pieces } = held.content;

  // Layout, Combat map: the screen opens with the Combat map it showed last, which the view options hold.
  const mapListed =
    [...builtIn, ...customs].find((item) => item.id === options.mapId) ?? builtIn[0] ?? customs[0];
  const map = (recorded.ownMap ? tactical?.map : mapListed) ?? null;
  // CSIM, Setup: a Tactical combat is fought only on a valid Combat map, which the checks of a Combat map tell.
  const mapValid = useMemo(
    () => map !== null && mapChecks(map, pieces).every((check) => check.holds),
    [map, pieces],
  );
  /** What the Map view shows of the Combat map selected while no Tactical combat is shown on it. */
  const mapPlain = useMemo(() => (map === null ? null : mapShown(map, pieces)), [map, pieces]);
  /** Setup: the two teams, which fit the Combat map shown until a row is changed. */
  const teams = useMemo(
    () => (setupContent === null ? null : keptTeams(setupContent, options.teams)),
    [setupContent, options.teams],
  );
  const shownTeams = useMemo(
    () => teams ?? (setupContent === null ? null : openingTeams(setupContent, mapPlain?.layout ?? null)),
    [teams, setupContent, mapPlain],
  );

  /**
   * Setup, Place, and Placement, Randomize: starts a Tactical combat of the rows on the Combat map shown, and shows its
   * Placement.
   */
  const place = () => {
    if (map === null || setupContent === null || shownTeams === null) {
      return;
    }
    // A Tactical combat under way is dropped for this one, so this one has the seed that the Seed field then holds.
    const seed = held.fightNow.current === null ? options.seed : seedAfter(options.seed);
    // TREC, Coming back to a fight: Randomize places the Combatants of the Tactical recording anew.
    const again = recorded.again();
    const { plainViewOn, combatMode } = optionsNow.current;
    const started = tools.startTacticalCombat(
      again === null
        ? tacticalSetupOf(setupContent, map, shownTeams, { seed, plainView: plainViewOn, mode: combatMode })
        : { ...again.setup, seed },
    );
    setSetupMessage(started.ok ? null : started.error.message);
    if (started.ok) {
      recorded.keepAgain(again, held.place(started.value));
    }
  };
  /**
   * The Tactical combat of `first`, which stands right after Begin, begun again with a seed and with the Variant that is
   * tried; null where it is refused.
   */
  const reseeded = (first: TacticalCombatState, seed: string): TacticalCombatState | null => {
    if (setupContent === null || shownTeams === null) {
      return null;
    }
    const again = recorded.again();
    const { plainView, mode } = first;
    const started = begunAgain(
      tools,
      again === null
        ? tacticalSetupOf(setupContent, first.map, shownTeams, { seed, plainView, mode })
        : { ...again.setup, seed },
      first,
      () => again?.atBegin ?? [],
    );
    if (!started.ok) {
      held.orders.setRejection(started.error.message);
      return null;
    }
    return started.value;
  };
  /** Run controls, Restart combat, and Restart with new seed, whose seed the Seed field then holds. */
  const restart = (withNewSeed: boolean) => {
    const first = held.begun();
    if (recorded.isWatched()) {
      held.seek(0);
      held.setRun(true);
    } else if (first !== null && withNewSeed) {
      const seed = newSeed(Math.random(), first.seed);
      const again = reseeded(first, seed);
      if (again !== null) {
        setOptions({ seed });
        held.restart(again);
      }
    } else if (first !== null) {
      // MENU, Changing a value: what is tried meanwhile holds for the Tactical combat that begins again.
      const isAsBegun = recorded.again() !== null || isPlayedAlike(first.variant ?? null, rules);
      held.restart(isAsBegun ? first : (reseeded(first, first.seed) ?? first));
    }
  };

  const editor = useMapEditor({
    content,
    builtIn,
    customs,
    map,
    isValid: mapValid,
    onMap: (id) => {
      setOptions({ mapId: id });
    },
    scene,
    isCovered: isSelectingMap,
    onTryIt: place,
  });
  /** What the Map view shows in place of the Combat map, what a click on it breaks, and the panel. */
  const catalogue = usePieceCatalogue({
    open: isCatalogueOpen && tactical === null,
    tools,
    pieces: content.pieces,
    explosives,
    combatMap: map,
    options,
    setOptions,
  });
  /** Opening the Map editor closes the Piece catalogue, and opening that closes the Map editor. */
  const toggleEditor = () => {
    setCatalogueOpen(false);
    editor.toggle();
  };
  const toggleCatalogue = () => {
    editor.close();
    held.orders.setHover(null);
    setCatalogueOpen((on) => !on);
  };

  /** The Combat panel shows whenever the Map editor and the Piece catalogue are closed. */
  const isOpen = !editor.isOpen && !isCatalogueOpen;
  const view = useFightView({ held, options, isOpen, hidesEnemies: false });
  const pointer = useFightPointer({
    held,
    view,
    ordersByPointerOn: options.ordersByPointerOn,
    // Breaking a Piece: while the Piece catalogue is open, a click of the primary mouse button breaks.
    elsewhere: (event) => (catalogue === null ? editor.onPointer(event) : catalogue.onPointer(event)),
  });
  useFightKeys({
    held,
    view,
    options,
    setOptions,
    scene,
    isOpen,
    records: true,
    own: {
      ...editor.keys,
      plain: (event, key) => {
        if (editor.keys.plain?.(event, key) === true) {
          return true;
        }
        if (key === QUARTER_TURN_KEY && catalogue !== null && catalogue.turn !== null) {
          // PCAT, Panel, Quarter turn: the Z key presses the button, which is shown for a Tile object in "One kind".
          playSound(SOUND.select);
          catalogue.turn();
        } else if (key === EDIT_MAP_KEY || key === CATALOGUE_KEY) {
          // Both buttons are disabled from Place until the Tactical combat is dropped.
          if (tactical === null) {
            playSound(SOUND.select);
            (key === EDIT_MAP_KEY ? toggleEditor : toggleCatalogue)();
          }
        } else {
          return false;
        }
        event.preventDefault();
        return true;
      },
    },
  });

  /** Map selection: every Combat map in its group, once the screen on which one is selected is open. */
  const mapGroups = useMemo(
    () => (isSelectingMap ? mapGroupsOf(content.content, builtIn, customs) : []),
    [isSelectingMap, content.content, builtIn, customs],
  );
  /** Layout, Combat map: what the button names under the Combat map: the Mission that is fought on it. */
  const mapMission =
    (map === null ? '' : missionNamesOn(content.content, map.id)) ||
    (editor.isCustom ? 'Custom' : 'No Mission');
  const underWay = tactical === null ? null : 'A Tactical combat is under way';
  return (
    <main className="simulator tactical-screen" data-testid="combat-simulator">
      <SimulatorBar
        title="Combat simulator"
        under={
          <CombatKindSwitch
            shown="tactical"
            onOther={() => {
              onQuick({
                ...(map === null ? {} : { mapId: map.id }),
                ...(shownTeams === null ? {} : { teams: shownTeams }),
              });
            }}
          />
        }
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
        ground={
          <>
            {/* Layout, Combat map: its name over that of its Mission, as high as the two lines of the row. It opens Map
                selection. While a Tactical combat is under way it is disabled, and narrow, since the Run controls take
                its room. */}
            <button
              type="button"
              className={`btn btn-plain sim2-map${tactical === null ? '' : ' sim2-map-narrow'}`}
              data-testid="sim2-map"
              data-map={map?.id}
              data-sound="select"
              disabled={tactical !== null}
              title={
                tactical === null
                  ? `${map?.name ?? ''} · ${mapMission}. Select another Combat map`
                  : `${map?.name ?? ''} · ${mapMission}. A Tactical combat is under way on this Combat map`
              }
              onClick={(event) => {
                event.currentTarget.blur();
                setSelectingMap(true);
              }}
            >
              <span className="sim2-map-name" data-testid="sim2-map-name">
                {map?.name ?? 'No Combat map'}
              </span>
              <span className="sim2-map-mission" data-testid="sim2-map-mission">
                {map === null ? '' : mapMission}
              </span>
            </button>
            <div className="sim2-stack">
              <Button
                testId="sim2-edit-map"
                sound="select"
                shortcut={EDIT_MAP_KEY}
                disabledReason={underWay}
                onClick={toggleEditor}
              >
                {editMapButtonLabel(editor.isOpen)}
              </Button>
              <Button
                testId="sim2-catalogue"
                sound="select"
                shortcut={CATALOGUE_KEY}
                disabledReason={underWay}
                onClick={toggleCatalogue}
              >
                {catalogueButtonLabel(isCatalogueOpen)}
              </Button>
            </div>
          </>
        }
        helpParts={editor.isOpen ? EDITOR_HELP_PARTS : HELP_PARTS}
        isCatalogueOpen={isCatalogueOpen}
        panelDisabled={
          isOpen ? null : isCatalogueOpen ? 'The Piece catalogue is open' : 'The Map editor is open'
        }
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
            edited={editor.onMap}
            instead={catalogue}
            musicShown={musicShown}
          >
            <p className="map-view-message warning-text">The Game build has no CombatMap.</p>
          </FightMapView>
          {recorded.timeline}
        </div>
        {editor.panel}
        {catalogue?.panel ?? null}
        {isOpen && options.panel !== 'hidden' && map !== null ? (
          <FightPanel
            held={held}
            view={view}
            pointer={pointer}
            options={options}
            setOptions={setOptions}
            wide={tactical === null}
            setup={
              tactical !== null || setupContent === null || shownTeams === null ? null : (
                <CombatSetup
                  content={setupContent}
                  tab={setupTab}
                  onTab={setSetupTab}
                  teams={shownTeams}
                  onTeams={(next) => {
                    setUp({ teams: next });
                  }}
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
                  mapValid={mapValid}
                  message={setupMessage}
                  compared={
                    <SidesCompared
                      tools={tools}
                      rules={rules}
                      content={setupContent}
                      teams={shownTeams}
                      map={map}
                      isBuiltIn={builtIn.includes(map)}
                      mode={options.combatMode}
                      plainView={options.plainViewOn}
                      refused={mapValid ? null : INVALID_MAP}
                      onSeed={(seed) => {
                        setUp({ seed });
                      }}
                    />
                  }
                  onPlace={place}
                />
              )
            }
            trial={{
              onRandomize: place,
              onDrop: held.drop,
              onEnd: () => {
                endCombat(held);
              },
            }}
          />
        ) : null}
      </div>
      <FightMenu held={held} view={view} pointer={pointer} options={options} setOptions={setOptions} />
      {isSelectingMap ? (
        <CombatMapSelection
          groups={mapGroups}
          pieces={pieces}
          shown={map?.id ?? null}
          onUse={({ map: used, mission }, withEnemies) => {
            editor.show(used.id);
            if (withEnemies && mission !== null && setupContent !== null && shownTeams !== null) {
              setUp({
                teams: {
                  ...shownTeams,
                  enemies: { team: mission.id, rows: rowsOfTeam(setupContent, mission.id) },
                },
              });
            }
            setSelectingMap(false);
          }}
          onClose={() => {
            setSelectingMap(false);
          }}
        />
      ) : null}
      {editor.dialogs}
    </main>
  );
}
