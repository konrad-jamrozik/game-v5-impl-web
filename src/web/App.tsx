import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { opensQuickCombats, simulatorAt, type Simulator } from '../simulators/addresses.ts';
import { duelsByAddress } from '../simulators/rating-duels/rating-pairs.ts';
import { namedByAddress } from '../simulators/runs/addresses.ts';
import { suiteAskedBy } from '../simulators/tactics/test-address.ts';
import { musicControlShownAt, musicPlaysAt } from './combat-simulator.ts';
import { useConfirmation } from './confirm.ts';
import { ConfirmHost } from './confirm-dialog.tsx';
import { AutopilotSimulator } from './screens/AutopilotSimulator.tsx';
import { Campaign } from './screens/Campaign.tsx';
import { CombatRatingViewer } from './screens/CombatRatingViewer.tsx';
import { CombatSimulator } from './screens/CombatSimulator.tsx';
import { DemolitionSimulator } from './screens/DemolitionSimulator.tsx';
import { MainMenu } from './screens/MainMenu.tsx';
import { OneOnOneSimulator } from './screens/OneOnOneSimulator.tsx';
import { ShootingSimulator } from './screens/ShootingSimulator.tsx';
import { TacticsSimulator } from './screens/TacticsSimulator.tsx';
import { TestSuiteScreen } from './screens/TestSuiteScreen.tsx';
import { ValuesScreen } from './screens/ValuesScreen.tsx';
import { musicSettings } from './screens/MusicControl.tsx';
import { useBlockedKeys, useWindowCheck, WindowCheckDialog } from './screens/WindowCheck.tsx';
import { music } from './music-player.ts';
import { openedOfAddress, type OpenedRecording } from './recordings/opening.ts';
import { applyScreenLimit, screenLimitOn } from './screen-limit.ts';
import { configureSounds, installButtonSounds } from './sound-player.ts';
import { soundSettings } from './sounds.ts';
import { installTableContextMenu } from './table-context-menu.ts';
import { installScreenLimitKey } from './screen-limit-key.ts';
import { dismissNotice, notify, type Notice, useNotices, useSnapshot } from './store.ts';

/** ASIM, CRVIEW, and VALUES: the screens that are made for a wide window, so that no limit makes them smaller. */
const WIDE_SIMULATORS: ReadonlySet<Simulator | null> = new Set<Simulator>([
  'autopilotSimulator',
  'combatRatingViewer',
  'valuesScreen',
]);

export function App() {
  const snapshot = useSnapshot();
  // MENU, Simulators: the screen of the Simulators dialog shown in place of the Main menu, or none. The game opens at
  // the one that the address names, so that a test reaches each with none of the settings its button waits for.
  const [simulator, setSimulator] = useState<Simulator | null>(() => simulatorAt(window.location.search));
  // QSIM, Opening the Quick combat simulator: whether the address asks for Quick combats.
  const [opensQuick, setOpensQuick] = useState(() => opensQuickCombats(window.location.search));
  // TSUITE, Opening the Test suite screen: the fight or the Test run that the address names, which the Test suite
  // screen opens with.
  const [suiteAsked, setSuiteAsked] = useState(() => suiteAskedBy(window.location.search));
  // TREC: what of a Tactical recording a simulator shows, from the list, from a link, or from another simulator. Each such
  // opening has a number, by which the screen is made anew for it.
  const [opened, setOpened] = useState<{ readonly number: number; readonly what: OpenedRecording | null }>(
    () => {
      const named = openedOfAddress(window.location.hash);
      return { number: 0, what: typeof named === 'string' ? null : named };
    },
  );
  const openRecording = (what: OpenedRecording) => {
    setOpened(({ number }) => ({ number: number + 1, what }));
    setSimulator(what.kind === 'drill' ? 'tacticsSimulator' : 'combatSimulator');
  };
  // ASIM, Names and addresses: the run or the What-if that the address names, which the Autopilot simulator shows.
  const [openingRun, setOpeningRun] = useState(() => namedByAddress(window.location.hash));
  // CRVIEW, Opening the Combat rating viewer: the Rating duel run or the Rating pair that the address names.
  const [openingDuels, setOpeningDuels] = useState(() => duelsByAddress(window.location.hash));
  // VALUES, Whether the formula is right: the Combat rating viewer that is opened there leads back to the Values screen.
  const [leadsToValues, setLeadsToValues] = useState(false);
  const openLink = useRef(openRecording);
  openLink.current = openRecording;
  useEffect(() => {
    const read = (opens: boolean) => {
      const named = openedOfAddress(window.location.hash);
      if (typeof named === 'string') {
        notify('error', named);
      } else if (named !== null && opens) {
        openLink.current(named);
      }
      const run = namedByAddress(window.location.hash);
      if (run !== null && opens) {
        setOpeningRun(run);
        setSimulator('autopilotSimulator');
      }
      const duels = duelsByAddress(window.location.hash);
      if (duels !== null && opens) {
        setOpeningDuels(duels);
        setSimulator('combatRatingViewer');
      }
    };
    read(false);
    // TREC, Coming back to a fight: another link in the same tab changes only what follows the "#", and the page stays.
    const onLink = () => {
      read(true);
    };
    window.addEventListener('hashchange', onLink);
    return () => {
      window.removeEventListener('hashchange', onLink);
    };
  }, []);
  // MENU, Simulators: the Simulators dialog stays open behind a screen that its list opened.
  const [simulatorsOpen, setSimulatorsOpen] = useState(false);
  const closeSimulator = () => {
    setSimulator(leadsToValues && simulator === 'combatRatingViewer' ? 'valuesScreen' : null);
    setLeadsToValues(false);
    setOpensQuick(false);
    setSuiteAsked(null);
    setOpeningRun(null);
    setOpeningDuels(null);
    setOpened(({ number }) => ({ number, what: null }));
  };

  // MUSIC, Playback: one player for the whole page, so changing screen never restarts the Current Track; Start: the
  // first Track starts when the GUI opens, or at the first click or key press where the browser blocks sound until then.
  // Silent address: the address the page was opened at decides for the whole Session, also after the screen closes.
  const { on: musicOn, volume: musicVolume } = musicSettings(snapshot);
  const musicPlays = musicPlaysAt(window.location.search, musicOn);
  useEffect(() => {
    music.configure(musicPlays, musicVolume);
  }, [musicPlays, musicVolume]);

  // SOUNDS, Sound settings and When Sounds play: one listener answers every button of every screen.
  const { on: soundsOn, volume: soundsVolume } = soundSettings(snapshot.configuration.settings);
  useEffect(() => {
    configureSounds(soundsOn, soundsVolume);
  }, [soundsOn, soundsVolume]);
  useEffect(() => installButtonSounds(document), []);
  // VIS, Tables: a right-click on a table never opens the browser's menu.
  useEffect(() => installTableContextMenu(document), []);
  // VIS, Screen limit: Ctrl+X turns it on and off on every screen.
  useEffect(() => installScreenLimitKey(document), []);

  // VIS, Screen limit: one area for every screen, set before the screen is painted.
  const limited = screenLimitOn(snapshot.configuration.settings);
  const limits = limited && !WIDE_SIMULATORS.has(simulator);
  useLayoutEffect(() => {
    applyScreenLimit(limits);
  }, [limits]);

  // VIS, Window check: while its dialog stands, every button, input, and keyboard shortcut beneath it is disabled.
  const windowCheck = useWindowCheck();
  const blocked = windowCheck.state !== 'ok';
  useBlockedKeys(blocked);
  // VIS, Dialogs: while a confirmation is open, nothing beneath it takes focus or a click.
  const confirming = useConfirmation() !== null;

  return (
    <>
      <fieldset
        className="window-check-gate"
        disabled={blocked}
        inert={blocked || confirming}
        data-testid="window-check-gate"
      >
        {snapshot.status.hasCurrentCampaign && snapshot.state !== null ? (
          <Campaign snapshot={snapshot} state={snapshot.state} />
        ) : simulator === 'autopilotSimulator' ? (
          <AutopilotSimulator opening={openingRun} onClose={closeSimulator} />
        ) : simulator === 'combatRatingViewer' ? (
          <CombatRatingViewer opening={openingDuels} onClose={closeSimulator} />
        ) : simulator === 'combatSimulator' ? (
          <CombatSimulator
            key={opened.number}
            opensQuick={opensQuick}
            musicShown={musicControlShownAt(window.location.search)}
            onClose={closeSimulator}
            opened={opened.what}
            onOpen={openRecording}
          />
        ) : simulator === 'demolitionSimulator' ? (
          <DemolitionSimulator
            musicShown={musicControlShownAt(window.location.search)}
            onClose={closeSimulator}
          />
        ) : simulator === 'tacticsSimulator' ? (
          <TacticsSimulator
            key={opened.number}
            musicShown={musicControlShownAt(window.location.search)}
            onClose={closeSimulator}
            opened={opened.what}
            onOpen={openRecording}
          />
        ) : simulator === 'testSuite' ? (
          <TestSuiteScreen
            musicShown={musicControlShownAt(window.location.search)}
            onClose={closeSimulator}
            opening={suiteAsked}
          />
        ) : simulator === 'shootingSimulator' ? (
          <ShootingSimulator onClose={closeSimulator} />
        ) : simulator === 'oneOnOneSimulator' ? (
          <OneOnOneSimulator onClose={closeSimulator} />
        ) : simulator === 'valuesScreen' ? (
          <ValuesScreen
            onRatingViewer={() => {
              setLeadsToValues(true);
              setSimulator('combatRatingViewer');
            }}
            onClose={closeSimulator}
          />
        ) : (
          <MainMenu
            snapshot={snapshot}
            onOpenSimulator={(next) => {
              setSimulatorsOpen(false);
              setSimulator(next);
            }}
            simulatorsOpen={simulatorsOpen}
            onSimulatorsOpen={setSimulatorsOpen}
            onOpenRecording={openRecording}
          />
        )}
      </fieldset>
      <ConfirmHost />
      <Notices />
      {windowCheck.state === 'ok' ? null : (
        <WindowCheckDialog
          state={windowCheck.state}
          measure={windowCheck.measure}
          onContinue={windowCheck.dismiss}
        />
      )}
    </>
  );
}

/** How long a notice stays; its fade-out in `.notice` of styles.css takes the last 300 ms of it. */
const NOTICE_MS = 3000;

/**
 * One notice, of any kind: it fades out and is dismissed NOTICE_MS after it appears, each on its own timer, so a
 * newer notice never keeps an older one on the screen. Its close control dismisses it at once.
 */
/** The notices, which render alone, so that showing or dismissing one renders nothing else. */
function Notices() {
  const notices = useNotices();
  return (
    <div className="notices" aria-live="polite">
      {notices.map((notice) => (
        <NoticeToast key={notice.id} notice={notice} />
      ))}
    </div>
  );
}

function NoticeToast({ notice }: { notice: Notice }) {
  useEffect(() => {
    if (notice.dismissed) {
      return undefined;
    }
    const timer = setTimeout(() => {
      dismissNotice(notice.id);
    }, NOTICE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [notice.id, notice.dismissed]);

  // A dismissed notice keeps its place and its height, unseen, so that the notices below it stay where they are.
  return notice.dismissed ? (
    <div className={`notice notice-${notice.kind} notice-gone`} aria-hidden="true">
      <span>{notice.text}</span>
      <span className="notice-close">×</span>
    </div>
  ) : (
    <div className={`notice notice-${notice.kind}`} data-testid={`notice-${notice.kind}`}>
      <span>{notice.text}</span>
      <button
        type="button"
        className="notice-close"
        aria-label="Dismiss"
        data-sound="back"
        onClick={() => {
          dismissNotice(notice.id);
        }}
      >
        ×
      </button>
    </div>
  );
}
