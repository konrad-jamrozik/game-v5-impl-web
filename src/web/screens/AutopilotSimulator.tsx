/**
 * ASIM: the Autopilot simulator. Autopilot plays many Campaigns at once, each from its start to its Campaign ending. The
 * left column launches them and lists what is kept; beside it the runs of a launch stand under each other, and the one
 * that is selected shows in full. A Combat of a run takes their place while it is watched, or fought again as a What-if.
 *
 * It is a tool of the Game designer for a wide screen, so it is not laid out for the Reference window: in a smaller window
 * it scrolls.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AUTOPILOT_AIS } from '../../ai/index.ts';
import { isNamed, nameGiven, type Named } from '../../simulators/runs/addresses.ts';
import {
  CHOICES_SETTING,
  choicesOf,
  choicesOfPlayed,
  chosenToPlay,
  type Choices,
} from '../autopilot-runs/choices.ts';
import { CombatStopped } from '../autopilot-runs/combat-pool.ts';
import { closeKeptLaunch, openLaunch, useOpenedLaunch } from '../autopilot-runs/kept-launch.ts';
import {
  askForRunsFolder,
  dropRuns,
  dropWhatIf,
  keptFile,
  keptRun,
  keptWhatIf,
  openKept,
  useKept,
  type KeptLaunch,
} from '../autopilot-runs/kept-runs.ts';
import {
  closeLaunch,
  launchRuns,
  runsGoOn,
  stopLaunch,
  stopRun,
  useLaunch,
  type PlayedRun,
  type RunPlan,
} from '../autopilot-runs/launching.ts';
import { LOOKING_FOR_ALL } from '../autopilot-runs/recorded-runs.ts';
import { playedWithFacts, several } from '../autopilot-runs/run-lines.ts';
import { fileNameOf } from '../../simulators/runs/run-files.ts';
import {
  decidedBy,
  goesOnAfter,
  isFought,
  playedWith,
  resolvedToday,
  seedOfLaunch,
  seedOfRun,
  setupIn,
  setupOf,
  shortRunId,
  type PlayedWith,
  type Run,
  type RunCombat,
  type RunHead,
} from '../../simulators/runs/run.ts';
import { watchedCombat, type ToWatch } from '../autopilot-runs/watching.ts';
import type { MissionWatched } from '../missions/mission-on-screen.ts';
import {
  beginWhatIf,
  closeWhatIfs,
  forgetWhatIf,
  persistWhatIf,
  stopWhatIf,
  useWhatIfs,
  whatIfsUnkept,
  type ShownWhatIf,
} from '../autopilot-runs/what-ifs.ts';
import type { WhatIf } from '../../simulators/runs/what-if.ts';
import { GAME_BUILD } from '../../engine/index.ts';
import { askToConfirm } from '../confirm.ts';
import { groupDigits } from '../format.ts';
import { useRecordings } from '../recordings/recordings.ts';
import { notify, setSetting, settingValue, useSnapshot } from '../store.ts';
import { newSeed } from '../tactical-combat/combat-model.ts';
import { Button, CloseControl, typingIn } from '../ui.tsx';
import { tryVariant, useTried } from '../variants/tried.ts';
import { KeptList, LaunchForm, LaunchedBy, PassOf } from './AutopilotLaunches.tsx';
import { Recordings } from './AutopilotRecordings.tsx';
import { RunPane, type RunPart } from './AutopilotRun.tsx';
import { GainTiles, OutcomeKey, RunsTable } from './AutopilotRuns.tsx';
import { BesideChoice, LaunchSummary } from './AutopilotSummary.tsx';
import { CombatPane, type Asked } from './AutopilotWhatIf.tsx';
import { MissionScreen } from './MissionScreen.tsx';
import { VariantChoice } from './VariantChoice.tsx';

/** How long the runs that still go on have to be kept once the simulator closes, in milliseconds. */
const CLOSING = 4_000;

/** A What-if that was read from the disk, as those of this Session are shown. */
const shownOf = ({ head, body }: WhatIf): ShownWhatIf => ({
  head,
  body,
  goesOn: false,
  underWay: new Map(),
  failures: [],
  elapsed: null,
  kept: true,
});

/** Gives the browser a file to be kept where it keeps what it downloads. */
function download(file: Blob, name: string): void {
  const address = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  link.click();
  // Not at once, since a browser may read it only after the press is handled.
  window.setTimeout(() => {
    URL.revokeObjectURL(address);
  }, 60_000);
}

const failureText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** What takes the place of the runs: a Combat of one of them, with the What-if of it that shows. */
interface CombatShown {
  readonly asked: Asked;
  readonly whatIf: string | null;
  readonly chosen: string | null;
}

/**
 * By which run a Combat is named: a Replay that goes as its run does, and no further, is not kept, and its Combats are
 * those of the run.
 */
const keptAs = ({ id, body, replay }: PlayedRun): string =>
  replay !== null && replay.otherwise === null && !goesOnAfter(replay.of, body) ? replay.of.head.id : id;

export function AutopilotSimulator({ opening, onClose }: { opening: Named | null; onClose: () => void }) {
  const configuration = useSnapshot().configuration;
  const choices = choicesOf(settingValue(configuration, CHOICES_SETTING));
  const setChoices = (next: Choices) => {
    void setSetting(CHOICES_SETTING, JSON.stringify(next));
  };
  const { chosen: variant } = useTried();
  const kept = useKept();
  const now = useLaunch();
  const opened = useOpenedLaunch();
  const launch = opened ?? now;
  const whatIfs = useWhatIfs();
  const { folder } = useRecordings();
  const [seed, setSeed] = useState(() => newSeed(Math.random(), ''));
  // What the middle pane shows of a launch: its runs one by one, or all together, with another launch beside it or none.
  const [view, setView] = useState<'runs' | 'summary'>('runs');
  const [beside, setBeside] = useState<string | null>(null);
  // What is shown of the chosen run, which stays as it is while the user goes from run to run.
  const [part, setPart] = useState<RunPart>(
    opening?.kind === 'run' && opening.combat !== null ? 'combats' : 'turns',
  );

  // ASIM, Recordings: whether they show, and what the user looked for there, which is still there when they come back.
  const [showsRecordings, setShowsRecordings] = useState(false);
  const [looking, setLooking] = useState(LOOKING_FOR_ALL);
  const [recorded, setRecorded] = useState<string | null>(null);

  const [chosen, setChosen] = useState<{ readonly run: string; readonly combat: number | null } | null>(null);
  const [shown, setShown] = useState<CombatShown | null>(null);
  // A What-if that is no longer of this Session, read from the disk.
  const [read, setRead] = useState<ShownWhatIf | null>(null);
  const [watched, setWatched] = useState<MissionWatched | null>(null);
  const [watching, setWatching] = useState(false);

  // Whether the folder was read as well, which may hold runs that this browser does not know yet.
  const [allRead, setAllRead] = useState(false);
  useEffect(() => {
    void openKept().then(() => {
      setAllRead(true);
    });
    // What a command has played meanwhile is there as soon as the user comes back to the game.
    const onFocus = () => {
      void openKept();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
    };
  }, []);
  // A launch that a command still plays grows while it is open.
  useEffect(() => {
    const grown = kept.launches.find(({ id }) => id === opened?.head.id);
    const isMore =
      grown !== undefined &&
      opened !== null &&
      (grown.runs.length > opened.runs.length ||
        (opened.head.times === null && (grown.head?.times ?? null) !== null));
    if (isMore) {
      void openLaunch(grown);
    }
  }, [kept.launches, opened]);

  // What still goes on, and a What-if that is not on disk, are lost with the page, so the browser asks before it goes.
  useEffect(() => {
    const onLeave = (event: BeforeUnloadEvent) => {
      if (runsGoOn() || whatIfsUnkept() > 0) {
        event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('beforeunload', onLeave);
    };
  }, []);

  const run = launch?.runs.find(({ id }) => id === chosen?.run) ?? launch?.runs[0] ?? null;
  const select = useCallback((id: string, combat: number | null) => {
    setChosen({ run: id, combat });
  }, []);

  const openKeptLaunch = (which: KeptLaunch) => {
    setShown(null);
    setChosen(null);
    if (which.id === now?.head.id) {
      closeKeptLaunch();
    } else {
      void openLaunch(which);
    }
  };

  const openWhatIf = async (id: string, called: string | null) => {
    const own = whatIfs.find(({ head }) => head.id === id) ?? null;
    const held = own === null ? await keptWhatIf(id) : null;
    const found = held === null ? own : shownOf(held);
    if (found === null) {
      notify('error', `The What-if ${shortRunId(id)} cannot be read.`);
      return;
    }
    setRead(own === null ? found : null);
    const { asked: combat, setup } = found.head;
    const of = kept.launches.flatMap(({ runs }) => runs).find((each) => each.id === combat.run);
    const gameBuild = of?.gameBuild ?? setupOf(setup.setupSeed)?.gameBuild ?? '';
    setShown({
      asked: { combat, setupSeed: setup.setupSeed, gameBuild },
      whatIf: id,
      chosen: called,
    });
  };

  /** Opens what is named, and tells whether it is kept here. */
  const openNamed = (named: Named): boolean => {
    if (named.kind === 'whatIf') {
      const id = [...whatIfs, ...kept.whatIfs].find(({ head }) => isNamed(head.id, named))?.head.id;
      if (id !== undefined) {
        void openWhatIf(id, named.combat);
      }
      return id !== undefined;
    }
    const of = kept.launches.find(({ runs }) => runs.some(({ id }) => isNamed(id, named)));
    const id = of?.runs.find((each) => isNamed(each.id, named))?.id;
    if (of === undefined || id === undefined) {
      return false;
    }
    openKeptLaunch(of);
    setChosen({ run: id, combat: named.combat === null ? null : Number(named.combat) });
    return true;
  };
  // ASIM, Names and addresses: what the address names is opened once what is kept has been read, and without such an
  // address the newest launch.
  const openedBefore = useRef<Named | 'newest' | null>(null);
  /** From now on nothing opens by itself, however long the folder is still read: the user has chosen what shows. */
  const nothingOpensItself = () => {
    openedBefore.current = opening ?? 'newest';
  };
  const open = useRef<() => void>(() => undefined);
  open.current = () => {
    const [newest] = kept.launches;
    if (opening === null) {
      if (openedBefore.current === null && now === null && newest !== undefined) {
        openedBefore.current = 'newest';
        openKeptLaunch(newest);
      }
    } else if (openedBefore.current !== opening) {
      if (openNamed(opening)) {
        openedBefore.current = opening;
      } else if (allRead) {
        openedBefore.current = opening;
        notify(
          'error',
          `${opening.kind === 'run' ? 'No Autopilot run' : 'No What-if'} ${nameGiven(opening)} is kept here.`,
        );
      }
    }
  };
  useEffect(() => {
    if (kept.read) {
      open.current();
    }
  }, [kept.read, allRead, opening]);

  const begin = (plans: readonly RunPlan[], why?: string) => {
    nothingOpensItself();
    setShowsRecordings(false);
    closeKeptLaunch();
    setShown(null);
    setChosen(null);
    setView('runs');
    launchRuns(plans, why);
  };
  /** ASIM, Replay: plays one more run with all that another one was played with, on another seed. */
  const playOnAnotherSeed = (played: PlayedWith, id: string) => {
    void openFolder(false);
    const setup = { ...playedWith(played), combats: resolvedToday(played), seed: newSeed(Math.random(), '') };
    begin([{ setup, was: null }], `Another seed of ${shortRunId(id)}`);
  };
  /** ASIM, Recordings: shows a kept run as it was played. */
  const load = ({ id, launch: of }: RunHead, combat: number | null) => {
    const held = kept.launches.find((each) => each.id === of);
    if (held === undefined) {
      return;
    }
    nothingOpensItself();
    setShowsRecordings(false);
    setView('runs');
    setPart(combat === null ? 'turns' : 'combats');
    openKeptLaunch(held);
    setChosen({ run: id, combat });
  };
  /** Puts into the form all with which some runs were played, so that they are played again with whatever is changed there. */
  const copyToForm = (played: PlayedWith, from: string, runs: number) => {
    setSeed(from);
    setChoices(choicesOfPlayed(choices, played, runs));
    const refusal = tryVariant(played.variant ?? null);
    if (refusal !== null) {
      notify('error', refusal);
    }
  };
  /**
   * Has the browser allow the game to write into the folder again, which only a press may ask for, and with `choosing`
   * has the user choose one where none was chosen.
   */
  const openFolder = async (choosing: boolean) => {
    if (folder.state === 'notAllowed' || (choosing && folder.state === 'notChosen')) {
      await askForRunsFolder(folder.state === 'notChosen');
    }
  };
  /** Gives the file of something kept to a browser that writes into no folder; null in one that does. */
  const downloadOf = (kind: 'run' | 'whatIf', id: string): (() => void) | null =>
    folder.state !== 'notOffered'
      ? null
      : () => {
          void keptFile(kind, id).then((file) => {
            if (file !== null) {
              download(file, fileNameOf(kind, id));
            }
          });
        };
  const replay = async (which: readonly { readonly id: string }[]) => {
    void openFolder(false);
    const runs: Run[] = [];
    for (const { id } of which) {
      const held = await keptRun(id);
      if (held !== null) {
        runs.push(held);
      }
    }
    if (runs.length < which.length) {
      notify('error', `${several(which.length - runs.length, 'run')} could not be read.`);
    }
    if (runs.length > 0) {
      begin(runs.map((was) => ({ setup: { ...setupIn(was.head), combats: resolvedToday(was.head) }, was })));
    }
  };
  /** Deletes once the user has confirmed it, also from the folder, which the browser may have to be asked for first. */
  const confirmDeletion = async (title: string, body: string, drop: () => void) => {
    if (await askToConfirm({ title, body, confirm: 'Delete', irreversible: true })) {
      await openFolder(false);
      drop();
    }
  };

  const watch = async (what: ToWatch) => {
    setWatching(true);
    try {
      setWatched(await watchedCombat(what));
    } catch (error) {
      if (!(error instanceof CombatStopped)) {
        notify('error', `This Combat cannot be shown: ${failureText(error)}`);
      }
    } finally {
      setWatching(false);
    }
  };

  const isKept = (id: string): boolean =>
    kept.launches.some(({ runs }) => runs.some((each) => each.id === id));

  const leave = async () => {
    const goOn = now === null ? 0 : now.runs.filter(({ head }) => head === null).length;
    const lost = whatIfsUnkept();
    const sentences = [
      ...(goOn === 0
        ? []
        : [
            `${several(goOn, 'run')} still ${goOn === 1 ? 'goes' : 'go'} on. They are stopped, and what they have played so far is kept.`,
          ]),
      ...(lost === 0
        ? []
        : [
            `${several(lost, 'What-if')} ${lost === 1 ? 'is' : 'are'} not on disk, and ${lost === 1 ? 'is' : 'are'} lost.`,
          ]),
    ];
    if (
      sentences.length > 0 &&
      !(await askToConfirm({
        title: 'Close the Autopilot simulator?',
        body: sentences.join('\n'),
        confirm: 'Close',
        irreversible: lost > 0,
      }))
    ) {
      return;
    }
    if (runsGoOn()) {
      stopLaunch();
      const until = performance.now() + CLOSING;
      while (runsGoOn() && performance.now() < until) {
        await new Promise((resolve) => {
          setTimeout(resolve, 100);
        });
      }
    }
    closeWhatIfs();
    closeLaunch();
    closeKeptLaunch();
    onClose();
  };

  // Escape goes back from a Combat, or from the Recordings, to the runs. It never closes the simulator, whose runs may have
  // taken long.
  useEffect(() => {
    if ((shown === null && !showsRecordings) || watched !== null) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !typingIn(event.target)) {
        event.preventDefault();
        if (showsRecordings) {
          setShowsRecordings(false);
        } else {
          setShown(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [shown, showsRecordings, watched]);

  const watchCombat = useCallback((combat: RunCombat, of: PlayedRun) => {
    if (!isFought(decidedBy(of.setup))) {
      return;
    }
    void watchRef.current({
      setupSeed: combat.setupSeed,
      end: combat.end,
      title: { name: combat.name, details: `Turn ${groupDigits(combat.turn)}` },
      kept: { id: keptAs(of), combat: String(combat.n), gameBuild: of.head?.gameBuild ?? GAME_BUILD },
    });
  }, []);
  const watchRef = useRef(watch);
  watchRef.current = watch;

  const whatIfShown =
    shown === null || shown.whatIf === null
      ? null
      : (whatIfs.find(({ head }) => head.id === shown.whatIf) ??
        (read?.head.id === shown.whatIf ? read : null));

  const goesOn = now !== null && now.state !== 'over' ? now : null;
  const besideLaunch =
    kept.launches.find(({ id }) => id === beside && id !== (launch?.head.id ?? null)) ?? null;
  return (
    <main className="simulator auto-simulator" data-testid="autopilot-simulator">
      <CloseControl
        testId="auto-close"
        title="Back to the Main menu"
        escape={false}
        onClose={() => {
          void leave();
        }}
      />
      <header className="simulator-head">
        <h1>Autopilot simulator</h1>
        <VariantChoice />
        <Button
          testId="auto-open-recordings"
          tooltip="Every kept Autopilot run in one table, with what it was played for and what was noted of it"
          pressed={showsRecordings}
          onClick={() => {
            setShowsRecordings(!showsRecordings);
          }}
        >
          Recordings
        </Button>
      </header>
      {!showsRecordings ? null : (
        <Recordings
          launches={kept.launches}
          read={allRead}
          looking={looking}
          onLooking={setLooking}
          widths={choices.widths}
          onWidths={(widths) => {
            setChoices({ ...choices, widths });
          }}
          selected={recorded}
          onSelect={setRecorded}
          playRefused={goesOn === null ? null : 'The runs of the last launch still go on'}
          onLoad={load}
          onReplay={({ id }) => {
            void replay([{ id }]);
          }}
          onAnotherSeed={(head) => {
            playOnAnotherSeed(head, head.id);
          }}
          onBack={() => {
            setShowsRecordings(false);
          }}
        />
      )}
      <div
        hidden={showsRecordings}
        className={shown === null ? 'auto-columns' : 'auto-columns auto-columns-combat'}
      >
        <div className="auto-left">
          <LaunchForm
            choices={choices}
            onChoices={setChoices}
            seed={seed}
            onSeed={setSeed}
            onNewSeed={() => {
              setSeed((was) => newSeed(Math.random(), was));
            }}
            goesOn={goesOn}
            onStop={stopLaunch}
            onLaunch={(from) => {
              void openFolder(false);
              const played = chosenToPlay(choices, AUTOPILOT_AIS[0]?.id ?? '', variant);
              begin(
                Array.from({ length: choices.runs }, (_, place) => ({
                  setup: { seed: seedOfRun(from, place + 1, choices.runs), ...played },
                  was: null,
                })),
              );
              setSeed((was) => newSeed(Math.random(), was));
            }}
          />
          <KeptList
            now={now}
            shownLaunch={shown === null ? (launch?.head.id ?? null) : null}
            shownWhatIf={shown?.whatIf ?? null}
            whatIfs={whatIfs}
            onLaunch={(which) => {
              nothingOpensItself();
              openKeptLaunch(which);
            }}
            onNow={() => {
              nothingOpensItself();
              setShown(null);
              closeKeptLaunch();
            }}
            onWhatIf={(id) => {
              nothingOpensItself();
              void openWhatIf(id, null);
            }}
            onDeleteLaunch={(which) => {
              void confirmDeletion(
                // A title shows in capital letters, which a name such as "k3f9" is not typed with.
                `Delete ${which.runs.length === 1 ? 'the run' : `all ${groupDigits(which.runs.length)} runs`} of the launch?`,
                `The launch ${shortRunId(which.id)} is deleted from this browser and from the folder.`,
                () => {
                  dropRuns(
                    which.id,
                    which.runs.map(({ id }) => id),
                  );
                  if (opened?.head.id === which.id) {
                    closeKeptLaunch();
                  }
                },
              );
            }}
            onDeleteWhatIf={(id, onDisk) => {
              void confirmDeletion(
                'Delete the What-if?',
                `The What-if ${shortRunId(id)} ${onDisk ? 'is deleted from this browser and from the folder' : 'is not on disk, so nothing of it is left'}.`,
                () => {
                  forgetWhatIf(id);
                  if (onDisk) {
                    dropWhatIf(id);
                  }
                  if (shown?.whatIf === id) {
                    setShown(null);
                  }
                },
              );
            }}
          />
        </div>
        {shown !== null ? (
          <CombatPane
            key={`${shown.asked.combat.run}/${shown.asked.combat.n}`}
            asked={shown.asked}
            whatIf={whatIfShown}
            chosen={shown.chosen}
            count={choices.whatIf}
            onCount={(whatIf) => {
              setChoices({ ...choices, whatIf });
            }}
            watching={watching}
            folder={folder.state === 'open' ? folder.name : null}
            onDownload={shown.whatIf === null ? null : downloadOf('whatIf', shown.whatIf)}
            onBack={() => {
              setShown(null);
            }}
            onWatch={({ asItWent, ...what }, called) => {
              const { combat, gameBuild } = shown.asked;
              const named =
                called === null
                  ? { id: combat.run, combat: String(combat.n), gameBuild }
                  : {
                      id: shown.whatIf ?? '',
                      combat: called,
                      gameBuild: whatIfShown?.head.gameBuild ?? GAME_BUILD,
                    };
              void watch({
                ...what,
                title: { name: combat.name, details: `Turn ${groupDigits(combat.turn)}` },
                kept: asItWent ? named : null,
              });
            }}
            onBegin={(setup) => {
              setRead(null);
              setShown({ ...shown, whatIf: beginWhatIf(shown.asked.combat, setup), chosen: null });
            }}
            onStop={() => {
              if (shown.whatIf !== null) {
                stopWhatIf(shown.whatIf);
              }
            }}
            onPersist={() => {
              const id = shown.whatIf;
              if (id !== null) {
                // The browser asks for the folder first, since it does so only just after a press.
                void openFolder(true)
                  .then(() => persistWhatIf(id))
                  .then((isKept) => {
                    if (!isKept) {
                      notify('error', 'The What-if could not be kept.');
                    }
                  });
              }
            }}
          />
        ) : launch === null || run === null ? (
          <section className="pane auto-empty">
            <p className="muted">
              {!kept.read
                ? 'Reading the kept runs.'
                : kept.launches.length === 0
                  ? 'No Autopilot run yet.'
                  : 'No run is open.'}
            </p>
          </section>
        ) : (
          <>
            <section className="pane auto-middle" aria-label="Runs">
              <header className="auto-run-head">
                <h2>
                  {launch.replays ? 'Replay' : 'Launch'}{' '}
                  <span className="auto-id">{shortRunId(launch.head.id)}</span>
                </h2>
                <LaunchedBy head={launch.head} />
                <PassOf head={launch.head} />
                {launch.head.why === undefined ? null : (
                  <span className="auto-why" title={launch.head.why} data-testid="auto-launch-why">
                    {launch.head.why}
                  </span>
                )}
                {playedWithFacts(launch.head).map(({ text, help }) => (
                  <span key={text} className="secondary" title={help}>
                    {text}
                  </span>
                ))}
                <span className="auto-run-buttons">
                  <Button
                    testId="auto-copy-launch"
                    tooltip="Put its seed, the number of its runs, and all with which they were played into the Launch form, e.g. to play the same Campaigns with another value"
                    onClick={() => {
                      const [first] = launch.runs;
                      if (first !== undefined) {
                        const { runs } = launch.head;
                        const from = seedOfLaunch({ seed: first.setup.seed, place: first.place }, runs);
                        copyToForm(launch.head, from, runs);
                      }
                    }}
                  >
                    Copy to Launch
                  </Button>
                  {opened === null || launch.runs.length < 2 ? null : (
                    <Button
                      testId="auto-replay-all"
                      tooltip="Play all of the runs again from their seeds, and compare each Turn and each Combat with what they were"
                      disabledReason={goesOn === null ? null : 'The runs of the last launch still go on'}
                      onClick={() => {
                        void replay(launch.runs);
                      }}
                    >
                      Replay all
                    </Button>
                  )}
                </span>
              </header>
              <GainTiles launch={launch} />
              <div className="auto-views">
                <Button
                  testId="auto-view-runs"
                  sound="select"
                  tooltip="The runs one by one"
                  pressed={view === 'runs'}
                  onClick={() => {
                    setView('runs');
                  }}
                >
                  Runs
                </Button>
                <Button
                  testId="auto-view-summary"
                  sound="select"
                  tooltip="What the runs came to, all together"
                  pressed={view === 'summary'}
                  onClick={() => {
                    setView('summary');
                  }}
                >
                  Summary
                </Button>
                {view === 'runs' ? (
                  <OutcomeKey />
                ) : (
                  <BesideChoice
                    launches={kept.launches.filter(({ id }) => id !== launch.head.id)}
                    beside={besideLaunch?.id ?? null}
                    onBeside={setBeside}
                  />
                )}
              </div>
              {view === 'runs' ? (
                <RunsTable
                  launch={launch}
                  selected={run.id}
                  selectedCombat={chosen?.run === run.id ? chosen.combat : null}
                  onSelect={select}
                />
              ) : (
                <LaunchSummary
                  key={launch.head.id}
                  launch={launch}
                  beside={besideLaunch}
                  onNamed={(named) => {
                    if (launch.runs.some(({ id }) => id === named.id)) {
                      select(named.id, named.combat === null ? null : Number(named.combat));
                    } else {
                      setView('runs');
                      openNamed(named);
                    }
                  }}
                />
              )}
            </section>
            <RunPane
              key={run.id}
              run={run}
              notes={launch.head.notes?.filter(({ place }) => place === run.place) ?? []}
              part={part}
              onPart={setPart}
              kept={isKept(run.id)}
              selectedCombat={chosen?.run === run.id ? chosen.combat : null}
              replayRefused={
                goesOn !== null
                  ? 'The runs of the last launch still go on'
                  : isKept(keptAs(run))
                    ? null
                    : 'The run is not kept'
              }
              onCombat={(n) => {
                select(run.id, n);
              }}
              onWatch={(combat) => {
                watchCombat(combat, run);
              }}
              onWhatIf={(combat) => {
                setRead(null);
                setShown({
                  asked: {
                    combat: {
                      run: keptAs(run),
                      n: combat.n,
                      turn: combat.turn,
                      name: combat.name,
                      kind: decidedBy(run.setup),
                      ...(run.setup.variant === undefined ? {} : { variant: run.setup.variant }),
                      end: combat.end,
                    },
                    setupSeed: combat.setupSeed,
                    gameBuild: run.head?.gameBuild ?? GAME_BUILD,
                  },
                  whatIf:
                    whatIfs.find(({ head: { asked } }) => asked.run === keptAs(run) && asked.n === combat.n)
                      ?.head.id ?? null,
                  chosen: null,
                });
              }}
              onStop={() => {
                stopRun(run.id);
              }}
              onReplay={() => {
                void replay([{ id: keptAs(run) }]);
              }}
              onAnotherSeed={() => {
                playOnAnotherSeed(run.setup, keptAs(run));
              }}
              onCopy={() => {
                copyToForm(run.setup, run.setup.seed, 1);
              }}
              onDownload={downloadOf('run', run.id)}
              onDelete={() => {
                void confirmDeletion(
                  'Delete the run?',
                  `The run ${shortRunId(run.id)} is deleted from this browser and from the folder.`,
                  () => {
                    dropRuns(launch.head.id, [run.id]);
                    if (opened !== null) {
                      closeKeptLaunch();
                    }
                  },
                );
              }}
            />
          </>
        )}
      </div>
      {watched === null ? null : (
        <MissionScreen
          mission={watched}
          onClose={() => {
            setWatched(null);
          }}
        />
      )}
    </main>
  );
}
