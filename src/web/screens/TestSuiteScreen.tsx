/**
 * TSUITE: the Test suite screen, on which the fights of the Tactical AI test suite are watched, and which tells how each
 * test stands. A fight is played whole first, by the code of the Test run, and only its replay is watched. What shows of
 * it, and what the pointer and the keys do to it, are the parts in `fight/`, of which every screen is made on which a
 * Tactical combat shows. What else stands in its Combat panel is in `TestSuitePanel.tsx`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SIDES, type CombatMode, type FightRecord, type TacticalCombatState } from '../../engine/index.ts';
import { isKeptNamed } from '../../simulators/kept-files.ts';
import { TEST_SEEDS } from '../../simulators/tactics/tactical-ai-tests.ts';
import { testFightAddress, type SuiteAsked } from '../../simulators/tactics/test-address.ts';
import {
  begunFight,
  playOptionsOf,
  resultOf,
  suiteMapOf,
  suiteTestOf,
  type Arena,
  type TestFight,
  type TestResult,
} from '../../simulators/tactics/test-fights.ts';
import { TEST_RUNS } from '../../simulators/tactics/test-run-files.ts';
import { tellingFight } from '../../simulators/tactics/test-run.ts';
import { isPlayedAlike } from '../../simulators/variants/variant.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { newSeed, sideShotsLine } from '../tactical-combat/combat-model.ts';
import { fightContentOf, type FightContent } from '../tactical-combat/fight-content.ts';
import { inWorker } from '../tactical-combat/frame-profile.ts';
import { mapShown } from '../tactical-combat/map-model.ts';
import type { MapSceneHandle } from '../tactical-combat/map-scene.ts';
import { SUITE_HELP_PARTS } from '../tactics/help.ts';
import { testJudges, useTestRuns } from '../tactics/kept-test-runs.ts';
import { OPENING_TACTICS_OPTIONS, SUITE_TABS } from '../tactics/options.ts';
import { shownOfRun } from '../tactics/suite-known.ts';
import {
  aboutText,
  courseOf,
  eventsOf,
  fightAfter,
  fightName,
  otherwiseText,
  type FightEvent,
} from '../tactics/suite-lines.ts';
import { Button } from '../ui.tsx';
import { useTried } from '../variants/tried.ts';
import { FightMapView } from './fight/FightMapView.tsx';
import { FightMenu, SidesLine } from './fight/FightOnMap.tsx';
import { FightPanel } from './fight/FightPanel.tsx';
import { useFightKeys } from './fight/use-fight-keys.ts';
import { useFightPointer } from './fight/use-fight-pointer.ts';
import { useFightView } from './fight/use-fight-view.ts';
import { useFight } from './fight/use-fight.ts';
import { useTacticsOptions } from './fight/use-view-options.ts';
import { FightTimeline } from './FightTimeline.tsx';
import { PanelTabs } from './PanelTabs.tsx';
import { RestartButtons, SimulatorBar } from './SimulatorBar.tsx';
import { TacticianTab } from './TacticsPanel.tsx';
import { FightOutcome, TestsTab } from './TestSuitePanel.tsx';
import { useBuiltInMaps, useSetupContent } from './use-setup-content.ts';

/** TSUITE: the fight of the suite that is watched: which it is, by its number too, and what came of it once it is played out. */
interface Watched {
  readonly number: number;
  readonly fight: TestFight;
  /** What it was begun with, which may be another Variant than the one that is tried by now. */
  readonly arena: Arena;
  readonly record: FightRecord | null;
  readonly result: TestResult | null;
  /** Why the fight could not be played out, which leaves it without a result for good; null otherwise. */
  readonly failure: string | null;
}

/** TSUITE: why the run controls are disabled until the fight has been played out. */
const PLAYING_OUT = 'The fight is being played out';
/** TSUITE: the same, and what is said in place of a result, for a fight that could not be played out. */
const notPlayed = (failure: string): string => `The fight could not be played: ${failure}`;

/** What was asked for before anything was: the fight that was watched last, and that the screen judges by itself. */
const NOTHING_ASKED: SuiteAsked = { run: null, fight: null, time: null };

const NO_EVENTS: readonly FightEvent[] = [];
const NO_SHOTS: FightRecord['shots'] = [];

/** What the fights of the suite are begun with, as in a Test run of the game or of a Variant. */
function useArena(content: FightContent): Arena | null {
  const { tools, pieces } = content;
  const maps = useBuiltInMaps(tools);
  const setupContent = useSetupContent(content);
  return useMemo(
    () => (setupContent === null ? null : { tools, content: setupContent, pieces, maps, grounds: new Map() }),
    [tools, setupContent, pieces, maps],
  );
}

/** `musicShown`: whether the Music control on the Map view is shown. `opening`: what the address asks the screen to show. */
export function TestSuiteScreen({
  musicShown,
  onClose,
  opening,
}: {
  musicShown: boolean;
  onClose: () => void;
  opening: SuiteAsked | null;
}) {
  /** What was asked for last: by the address, or by choosing a kept Test run, or none, on the Tests tab. */
  const [asked, setAsked] = useState(opening ?? NOTHING_ASKED);
  const kept = useTestRuns();
  const asksForRun = asked.run !== null;
  const run = kept.runs.find(({ head }) => asksForRun && isKeptNamed(TEST_RUNS, head.id, asked.run)) ?? null;
  /** The kept Test run by which the screen tells how the tests stand; null where it judges them by itself. */
  const shown = useMemo(() => (run === null ? null : shownOfRun(run)), [run]);
  const tried = useTried();
  const rules = shown === null ? tried.rules : shown.known.variant;
  /** With what a fight is begun now, and with what one of the game as it is. */
  const arenaNow = useArena(fightContentOf(rules));
  const ofTheGame = useArena(fightContentOf(null));
  const { options, tactics, heldNow, setOptions, setSuite } = useTacticsOptions();
  const { suite } = tactics;
  const scene = useRef<MapSceneHandle | null>(null);
  /** The fight of the suite that is watched, and what came of it; null before the first. */
  const [watchedFight, setWatchedFight] = useState<Watched | null>(null);
  const suiteFight: TestFight = watchedFight?.fight ?? suite;
  const arena = watchedFight?.arena ?? arenaNow;
  const map = useMemo(
    () => (arena === null ? null : suiteMapOf(suiteTestOf(suiteFight.id), arena)),
    [arena, suiteFight.id],
  );
  const mapPlain = useMemo(
    () => (map === null || arena === null ? null : mapShown(map, arena.pieces)),
    [map, arena],
  );
  /** The fight that is watched where its Tactical combat has this number, i.e. where it is the one that shows. */
  const watchedAs = (number: number | null): Watched | null =>
    watchedFight !== null && watchedFight.number === number ? watchedFight : null;

  const held = useFight({
    variant: rules,
    speed: options.speed,
    scene,
    recording: {
      content: arena?.content ?? null,
      screen: 'testSuite',
      onMission: false,
      records: true,
      ground: () => fightName(suiteFight),
    },
    // A fight of the suite is over where the Test run stopped it, also when it has not ended.
    stopped: true,
    // Nothing of a fight can be watched while it is still played out, or where it could not be.
    heldUp: (number) => {
      const shows = watchedAs(number);
      return shows !== null && shows.result !== null ? null : (shows?.failure ?? PLAYING_OUT);
    },
    // When the replay has come to its end, the next fight of the suite is played where that is asked for.
    onPlayed: () => {
      const next = heldNow.current.tactics.suite.playsOn ? fightAfter(suiteFight, 1) : null;
      if (next !== null) {
        watchNow.current(next, null);
      }
    },
  });
  const { tactical, shownState, unwatchable, recorded } = held;
  const watched = watchedAs(held.fight?.number ?? null);

  /** The number of the fight that the Worker plays out; null while it plays none. */
  const playedOut = useRef<number | null>(null);
  /**
   * The same fight: begins a fight of the suite as the Test run does, has the Worker play it whole with the code of the
   * Test run, and only then shows its replay: standing at the time `at`, or, where that is null, from its start, played
   * at once. It is a fight of the kept Test run that shows, or of the Variant that is tried, unless `own` says otherwise.
   */
  const watchFight = (next: TestFight, at: number | null, own: Arena | null = arenaNow) => {
    if (own === null) {
      return;
    }
    const { id, mode, seed } = next;
    const isSameTest = watchedFight?.fight.id === id;
    setSuite({ id, mode, seed });
    held.setRun(false);
    if (playedOut.current !== null) {
      // Nobody waits for the fight that is still played out, so its Worker makes room for this one.
      held.openRunner();
    }
    let begun: TacticalCombatState;
    try {
      begun = begunFight(own, next);
    } catch (error) {
      testJudges.fail(error instanceof Error ? error.message : String(error));
      return;
    }
    const number = held.openBegun(begun, isSameTest);
    const shows = { number, fight: next, arena: own };
    setWatchedFight({ ...shows, record: null, result: null, failure: null });
    playedOut.current = number;
    const test = suiteTestOf(id);
    void held.runner.current?.record(begun, playOptionsOf(test), held.course.current).then((played) => {
      if (playedOut.current !== number) {
        return;
      }
      playedOut.current = null;
      if (!played.ok || played.value.record === null) {
        const message = played.ok ? 'The Worker gave no record of the fight.' : played.error.message;
        testJudges.fail(message);
        setWatchedFight({ ...shows, record: null, result: null, failure: notPlayed(message) });
        return;
      }
      inWorker(played.value.milliseconds, played.value.probes);
      const { state, record } = played.value;
      const result = resultOf(next, record);
      testJudges.add(result, begun.variant ?? null);
      setWatchedFight({ ...shows, record, result, failure: null });
      held.showFight({ number, combat: state, replay: begun, extra: 0 });
      if (at === null) {
        held.setRun(true);
      } else {
        held.seek(at);
      }
    });
  };
  const watchNow = useRef(watchFight);
  watchNow.current = watchFight;
  // Opening: the screen shows the fight that is asked for. Without a Test run that is one of the game as it is, whatever is
  // tried, so that everybody sees by an address what they were told of. Where none is asked for, it shows one by which the
  // Test run is best told, or else the one that was watched last, paused at its start.
  const showAsked = () => {
    const { id, mode, seed } = heldNow.current.tactics.suite;
    if (asked.fight !== null) {
      watchFight(asked.fight, asked.time, run === null ? ofTheGame : arenaNow);
    } else if (run === null) {
      watchFight({ id, mode, seed }, 0);
    } else {
      watchFight(tellingFight(run) ?? { id, mode: run.head.mode, seed }, 0);
    }
  };
  const showNow = useRef(showAsked);
  showNow.current = showAsked;
  /** Whether nobody knows yet if the folder holds the Test run that is asked for. */
  const isAwaited = asksForRun && !kept.read;
  const runId = run?.head.id ?? null;
  useEffect(() => {
    if (!isAwaited) {
      showNow.current();
    }
  }, [asked, isAwaited, runId]);
  // Tests: the fights of the chosen test are judged without being asked for, unless a kept Test run tells of them, and none
  // once the screen closes.
  const judgesItself = !isAwaited && runId === null;
  useEffect(() => {
    testJudges.judgeWith(tried.rules);
    if (judgesItself) {
      testJudges.judge(suiteTestOf(suiteFight.id), suiteFight.mode);
    }
  }, [tried.rules, judgesItself, suiteFight.id, suiteFight.mode]);
  useEffect(
    () => () => {
      playedOut.current = null;
      testJudges.close();
    },
    [],
  );
  /** Run controls, Restart combat, and Restart with new seed: it plays at once, since nobody has an order to give first. */
  const restart = (withNewSeed: boolean) => {
    if (withNewSeed) {
      watchFight({ ...suiteFight, seed: newSeed(Math.random(), suiteFight.seed) }, null);
    } else if (tactical !== null && !isPlayedAlike(tactical.variant ?? null, rules)) {
      // MENU, Changing a value: what is tried meanwhile holds for the fight that begins again.
      watchFight(suiteFight, null);
    } else {
      held.seek(0);
      held.setRun(true);
    }
  };

  // What the Tests tab and the timeline ask for stays one function each, so that a frame draws neither of them anew.
  const watchCell = useCallback((next: TestFight) => {
    watchNow.current(next, null);
  }, []);
  const chooseTest = useCallback(
    (id: string) => {
      const { mode, seed: last } = heldNow.current.tactics.suite;
      const seed = TEST_SEEDS.find((each) => each === last) ?? OPENING_TACTICS_OPTIONS.suite.seed;
      watchNow.current({ id, mode, seed }, 0);
    },
    [heldNow],
  );
  const chooseMode = useCallback(
    (mode: CombatMode) => {
      const { id, seed } = heldNow.current.tactics.suite;
      watchNow.current({ id, mode, seed }, 0);
    },
    [heldNow],
  );
  const chooseRun = useCallback((name: string | null) => {
    setAsked({ ...NOTHING_ASKED, run: name });
  }, []);
  /** Tests: makes a Test run here, with the Variant that is tried, in place of a kept one that shows. */
  const makeRun = () => {
    if (asksForRun) {
      chooseRun(null);
    }
    testJudges.makeRun(suiteFight.mode, tried.rules === null ? null : tried.chosen);
  };
  const makeRunNow = useRef(makeRun);
  makeRunNow.current = makeRun;
  const pressRun = useCallback(() => {
    makeRunNow.current();
  }, []);
  const showEventNow = useRef(held.showEvent);
  showEventNow.current = held.showEvent;
  const pressEvent = useCallback((event: FightEvent) => {
    showEventNow.current(event);
  }, []);
  const watchedRecord = watched?.record ?? null;
  const events = useMemo(
    () => (watchedRecord === null ? NO_EVENTS : eventsOf(suiteTestOf(suiteFight.id), watchedRecord)),
    [watchedRecord, suiteFight.id],
  );
  const watchedResult = watched?.result ?? null;
  const otherwise = useMemo(
    () => (shown === null || watchedResult === null ? null : otherwiseText(shown, watchedResult)),
    [shown, watchedResult],
  );
  const fightCourse = useMemo(() => (tactical === null ? null : courseOf(tactical)), [tactical]);
  const shots = useMemo(
    () => (tactical === null ? '' : SIDES.map((side) => sideShotsLine(tactical, side)).join(' · ')),
    [tactical],
  );

  const view = useFightView({ held, options, isOpen: true, hidesEnemies: false });
  const pointer = useFightPointer({ held, view, ordersByPointerOn: options.ordersByPointerOn });
  useFightKeys({
    held,
    view,
    options,
    setOptions,
    scene,
    isOpen: true,
    records: true,
    own: {
      plain: (event) => {
        if (event.key !== 'PageUp' && event.key !== 'PageDown') {
          return false;
        }
        event.preventDefault();
        const next = fightAfter(suiteFight, event.key === 'PageUp' ? -1 : 1);
        if (next !== null) {
          playSound(SOUND.select);
          watchFight(next, null);
        }
        return true;
      },
    },
  });

  const testsTab =
    arena === null ? null : (
      <TestsTab
        watched={suiteFight}
        about={aboutText(suiteTestOf(suiteFight.id), arena)}
        kept={kept}
        shown={shown}
        missing={isAwaited || run !== null ? null : asked.run}
        onRun={chooseRun}
        onMakeRun={pressRun}
        onMode={chooseMode}
        onChoose={chooseTest}
        onWatch={watchCell}
      />
    );
  return (
    <main className="simulator tactical-screen" data-testid="test-suite">
      <SimulatorBar
        title="Tactical AI test suite"
        held={held}
        view={view}
        options={options}
        setOptions={setOptions}
        scene={scene}
        play={
          <>
            {/* The fights of the suite one after another, also by themselves. */}
            {([-1, 1] as const).map((by) => {
              const next = fightAfter(suiteFight, by);
              return (
                <Button
                  key={by}
                  testId={by < 0 ? 'suite-previous' : 'suite-next'}
                  sound="select"
                  keyHint={by < 0 ? 'Page Up' : 'Page Down'}
                  tooltip={next === null ? undefined : fightName(next)}
                  disabledReason={next === null ? 'The suite has no fight there' : null}
                  onClick={() => {
                    if (next !== null) {
                      watchFight(next, null);
                    }
                  }}
                >
                  {by < 0 ? 'Previous fight' : 'Next fight'}
                </Button>
              );
            })}
            <label className="inline" title="When a fight is over, the next one is played">
              <input
                type="checkbox"
                data-testid="suite-plays-on"
                checked={suite.playsOn}
                onChange={(event) => {
                  setSuite({ playsOn: event.target.checked });
                  event.currentTarget.blur();
                }}
              />
              <span>Play on</span>
            </label>
            <RestartButtons
              held={held}
              newSeedTooltip={`The same test on a new random seed in place of ${tactical?.seed ?? ''}. Its fight counts for no test.`}
              onRestart={restart}
            />
          </>
        }
        helpParts={SUITE_HELP_PARTS}
        onClose={onClose}
      />
      <div className="tactical-screen-body">
        <div className="map-column">
          <SidesLine held={held} view={view} steered={false} />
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
          {/* Fight: the whole fight under the Map view, whatever the Combat panel shows. */}
          {watched === null || tactical === null || shownState === null || fightCourse === null ? null : (
            <FightTimeline
              fight={watched.fight}
              result={watched.result}
              unwatchable={unwatchable}
              shots={watched.record?.shots ?? NO_SHOTS}
              events={events}
              flags={recorded.flags}
              onFlag={recorded.showFlag}
              course={fightCourse}
              time={shownState.time}
              end={tactical.time}
              onSeek={held.seekByHand}
              onEvent={pressEvent}
              link={() =>
                // The address of a fight of the suite names no Variant, but that of a Tactical recording holds it.
                (tactical.variant ?? null) === null
                  ? `${window.location.origin}${window.location.pathname}${testFightAddress(watched.fight, shownState.time)}`
                  : recorded.link()
              }
            />
          )}
        </div>
        {options.panel === 'hidden' || map === null ? null : (
          <FightPanel
            held={held}
            view={view}
            pointer={pointer}
            options={options}
            setOptions={setOptions}
            // A fight shows at once, unless the Game build does not allow it, which the Tests tab then says.
            setup={tactical === null ? testsTab : null}
            tactics={{
              tabs: (
                <PanelTabs
                  testId="suite"
                  tabs={SUITE_TABS}
                  current={suite.tab}
                  onTab={(tab) => {
                    setSuite({ tab });
                  }}
                />
              ),
              tab:
                suite.tab === 'tests' ? (
                  testsTab
                ) : suite.tab === 'tactician' && shownState !== null ? (
                  <TacticianTab state={shownState} onSelectTeam={held.orders.selectTeam} />
                ) : null,
              watched: (
                <FightOutcome
                  result={watchedResult}
                  otherwise={otherwise}
                  variant={tactical?.variant?.name ?? null}
                  unwatchable={unwatchable}
                  shots={shots}
                  events={events}
                  onEvent={pressEvent}
                />
              ),
            }}
          />
        )}
      </div>
      <FightMenu held={held} view={view} pointer={pointer} options={options} setOptions={setOptions} />
    </main>
  );
}
