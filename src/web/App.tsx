import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { namedByAddress, opensAtAutopilotSimulator } from './autopilot-runs/addresses.ts';
import { musicControlShownAt, musicPlaysAt, opensAtCombatSimulatorV2 } from './combat-simulator-v2.ts';
import { useConfirmation } from './confirm.ts';
import { ConfirmHost } from './confirm-dialog.tsx';
import { AutopilotSimulator } from './screens/AutopilotSimulator.tsx';
import { Campaign } from './screens/Campaign.tsx';
import { CombatSimulatorV2 } from './screens/CombatSimulatorV2.tsx';
import { MainMenu } from './screens/MainMenu.tsx';
import { QuickCombatSimulator } from './screens/QuickCombatSimulator.tsx';
import { ShootingSimulator } from './screens/ShootingSimulator.tsx';
import { musicSettings } from './screens/MusicControl.tsx';
import { useBlockedKeys, useWindowCheck, WindowCheckDialog } from './screens/WindowCheck.tsx';
import { music } from './music-player.ts';
import { openedOfAddress, type OpenedRecording } from './recordings/opening.ts';
import { applyScreenLimit, screenLimitOn } from './screen-limit.ts';
import { configureSounds, installButtonSounds } from './sound-player.ts';
import { soundSettings } from './sounds.ts';
import { installTableContextMenu } from './table-context-menu.ts';
import { installScreenLimitKey } from './screen-limit-key.ts';
import {
  opensAtQuickCombatSimulator,
  opensAtShootingSimulator,
  opensAtTacticsSimulator,
  opensAtTestSuite,
  type Simulator,
} from './simulators.ts';
import { dismissNotice, notify, type Notice, useNotices, useSnapshot } from './store.ts';
import { testFightOfAddress } from './tactics/test-address.ts';

export function App() {
  const snapshot = useSnapshot();
  // MENU, Simulators: the screen of the Simulators dialog shown in place of the Main menu, or none.
  const [simulator, setSimulator] = useState<Simulator | null>(() =>
    openingSimulator(window.location.search),
  );
  // TSUITE, Opening: the fight that the address names, which the Test suite screen shows until it is closed.
  const [openingFight, setOpeningFight] = useState(() => testFightOfAddress(window.location.search));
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
    setSimulator(what.kind === 'drill' ? 'tacticsSimulator' : 'combatSimulatorV2');
  };
  // ASIM, Names and addresses: the run or the What-if that the address names, which the Autopilot simulator shows.
  const [openingRun, setOpeningRun] = useState(() => namedByAddress(window.location.hash));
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
    setSimulator(null);
    setOpeningFight(null);
    setOpeningRun(null);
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
  // ASIM, Layout: the Autopilot simulator is made for a wide screen, so that no limit makes it smaller.
  const limits = limited && simulator !== 'autopilotSimulator';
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
        ) : simulator === 'combatSimulatorV2' ? (
          <CombatSimulatorV2
            key={opened.number}
            musicShown={musicControlShownAt(window.location.search)}
            onClose={closeSimulator}
            opened={opened.what}
            onOpen={openRecording}
          />
        ) : simulator === 'tacticsSimulator' ? (
          <CombatSimulatorV2
            musicShown={musicControlShownAt(window.location.search)}
            onClose={closeSimulator}
            variant="tactics"
            key={opened.number}
            opened={opened.what}
            onOpen={openRecording}
          />
        ) : simulator === 'testSuite' ? (
          <CombatSimulatorV2
            musicShown={musicControlShownAt(window.location.search)}
            onClose={closeSimulator}
            variant="tests"
            opening={openingFight}
            onOpen={openRecording}
          />
        ) : simulator === 'shootingSimulator' ? (
          <ShootingSimulator onClose={closeSimulator} />
        ) : simulator === 'quickCombatSimulator' ? (
          <QuickCombatSimulator onClose={closeSimulator} />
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

/**
 * The screen of the Simulators dialog that the address `search` opens the game at, or none. A test reaches each with
 * none of the settings its button waits for. CSIM, Opening the Quick combat simulator: an address whose query holds
 * `quick-combat-simulator`; CSIM2, Opening the Combat simulator V2: one whose query holds `combat-simulator-v2`; SSIM,
 * Opening the Shooting simulator: one whose query holds `shooting-simulator`; TSIM, Opening the Tactics simulator: one
 * whose query holds `tactics-simulator`; TSUITE, Opening the Test suite screen: one whose query holds
 * `tactical-ai-tests`; ASIM, Opening the Autopilot simulator: one whose query holds `autopilot-simulator`.
 */
function openingSimulator(search: string): Simulator | null {
  if (opensAtAutopilotSimulator(search)) {
    return 'autopilotSimulator';
  }
  if (opensAtCombatSimulatorV2(search)) {
    return 'combatSimulatorV2';
  }
  if (opensAtShootingSimulator(search)) {
    return 'shootingSimulator';
  }
  if (opensAtTacticsSimulator(search)) {
    return 'tacticsSimulator';
  }
  if (opensAtTestSuite(search)) {
    return 'testSuite';
  }
  return opensAtQuickCombatSimulator(search) ? 'quickCombatSimulator' : null;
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
