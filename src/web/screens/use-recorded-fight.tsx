/**
 * TREC: what the Tactical recordings add to a screen that shows a Tactical combat, i.e. to the Combat simulator, the
 * Tactics simulator, the Test suite screen, and the Mission screen: the Tactical combat that shows is recorded, its Flags
 * are set and shown, and a Tactical recording is watched, or its Tactical combat fought again, in place of one that was
 * set up there. `fight/use-fight.ts` holds the Tactical combat that shows; this only tells it which.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TICK, type PieceCatalog, type TacticalCombatState } from '../../engine/index.ts';
import type { CameraState } from '../tactical-combat/camera.ts';
import { selectionOf, type Selection } from '../tactical-combat/combat-model.ts';
import type { MapSceneHandle } from '../tactical-combat/map-scene.ts';
import type { SetupContent } from '../tactical-combat/team-rows.ts';
import { setUpAgain, type FoughtAgain } from '../recordings/fight-again.ts';
import { FightRecorder, flagged, type FlagSaw } from '../recordings/fight-recorder.ts';
import { BEFORE_FLAG, type OpenedRecording } from '../recordings/opening.ts';
import { eventsFound, momentText } from '../recordings/recording-lines.ts';
import {
  cameraOf,
  inOrder,
  recordingAddress,
  type Flag,
  type RecordedOn,
  type TacticalRecording,
} from '../../simulators/recordings/recording.ts';
import {
  keepRecording,
  openRecordings,
  recordingWith,
  restWhileFighting,
  useRecordings,
} from '../recordings/recordings.ts';
import { seenAsOf } from '../../simulators/recordings/seen.ts';
import {
  NOT_WATCHED_YET,
  watchRecording,
  type WatchedBy,
  type Watching,
  type WatchingScreen,
} from '../recordings/watching.ts';
import { notify } from '../store.ts';
import { cutOutOf, lookedAt } from '../tactics/cut-out.ts';
import { courseOf, type FightEvent } from '../tactics/suite-lines.ts';
import type { TacticsParts } from './CombatPanel.tsx';
import type { ShotMark } from './FightTimeline.tsx';
import { PanelTabs } from './PanelTabs.tsx';
import { FlagsPart, RecordedOutcome, RecordedTimeline } from './RecordingParts.tsx';
import { TacticianTab } from './TacticsPanel.tsx';

/** The Tactical combat that a screen holds: the state it has come to, and the earlier one that shows, if one does. */
interface ShownFight {
  readonly number: number;
  readonly combat: TacticalCombatState;
  readonly replay: TacticalCombatState | null;
}

/** What the screen is, and what it does when it is told to. Its functions are called only once it is drawn. */
export interface FightScreen {
  /** The Pieces that the Tactical combat it holds is fought among. */
  readonly pieces: PieceCatalog;
  /** What a Tactical combat that is set up next is filled from. */
  readonly content: SetupContent | null;
  readonly screen: RecordedOn;
  /** MSCR: whether it shows the Tactical combat of a Mission, which is not fought again from there. */
  readonly onMission: boolean;
  /**
   * TREC, What is recorded: whether it records the Tactical combats that it shows, and offers Flags and links. The Mission
   * screen does so only while Dev mode is on.
   */
  readonly records: boolean;
  /** What it opens with of a Tactical recording, if anything, and what opens a screen anew with something else of one. */
  readonly opened: OpenedRecording | null;
  readonly onOpen: (opened: OpenedRecording) => void;
  /** The Tactical combat it holds, and the same at once, before the screen is drawn again; and the number of its course. */
  readonly fight: ShownFight | null;
  readonly fightNow: { readonly current: ShownFight | null };
  readonly course: { readonly current: number };
  readonly running: boolean;
  readonly selection: Selection;
  readonly scene: { readonly current: MapSceneHandle | null };
  /** What is fought on; see `TacticalRecording`. */
  readonly ground: () => string;
  readonly isOver: (combat: TacticalCombatState) => boolean;
  /** Why nothing of the Tactical combat can be watched yet; null where it can. */
  readonly unwatchable: () => string | null;
  /** Drops the Tactical combat it holds for another, and gives the number of that one. */
  readonly makeRoom: () => number;
  readonly show: (number: number, by: WatchedBy) => void;
  /** The Tactical combat it holds is played out further; see `WatchingScreen`. */
  readonly grow: WatchingScreen['grow'];
  readonly fightAgain: (number: number, by: FoughtAgain) => void;
  /** Places the Combatants of the Cut-out that it opened with. */
  readonly placeCutOut: (mode: TacticalCombatState['mode']) => void;
  readonly seek: (time: number) => void;
  readonly run: (on: boolean) => void;
  readonly select: (selection: Selection) => void;
  readonly onEvent: (event: FightEvent) => void;
}

/** What the Tactical recordings give the screen. */
interface RecordedFight {
  /** Whether the Tactical combat that shows is one that is only watched, at once as `fightNow` holds it. */
  readonly isWatched: () => boolean;
  /** The same for the Tactical combat that is drawn, and why nothing of it can be watched yet. */
  readonly watched: boolean;
  readonly unwatchable: string | null;
  /** The time up to which the Tactical recording goes, also while the screen holds only a part of it; null else. */
  readonly goesTo: number | null;
  /** Whether the Tactical combat that shows is still played out, so that its latest moment is not its end. */
  readonly isPlayedOn: () => boolean;
  readonly playedOn: boolean;
  /** Whether it shows as it was seen, which does not tell what each Combatant made in the last Phase of their side. */
  readonly asSeen: boolean;
  /** The Tactical combat that is fought again, where that is the one that shows; and says that another now is. */
  readonly again: () => FoughtAgain | null;
  readonly keepAgain: (by: FoughtAgain | null, number: number) => void;
  /** Whether the Tactical combat that shows is of a Tactical recording, so that it brings its own Combat map. */
  readonly ownMap: boolean;
  readonly camera: CameraState | null;
  /** Sets a Flag at the moment that shows; and that moment for a while after, by which its button says so. */
  readonly flag: () => void;
  readonly flagSet: string | null;
  readonly flags: readonly Flag[];
  readonly showFlag: (flag: Flag) => void;
  /** The address at which the game shows this Tactical combat at this moment, which holds all that it is fought from. */
  readonly link: () => string;
  /** What the Combat panel holds of the Tactical recording, and what stands under the Map view while one is watched. */
  readonly panel: { readonly flags: ReactNode; readonly tactics?: TacticsParts };
  readonly timeline: ReactNode;
}

/** TREC, Flags: how long the button says that a Flag was set, in milliseconds. */
const SAYS_SET_FOR = 1500;

const NO_FLAGS: readonly Flag[] = [];
const NO_SHOTS: readonly ShotMark[] = [];
const NO_EVENTS: readonly FightEvent[] = [];
/** TREC, Coming back to a fight: what is said while nothing of a Tactical recording shows yet. */
const PLAYED_OUT = 'The fight is being played out';

const WATCHED_TABS = [
  { tab: 'fight', label: 'Fight' },
  { tab: 'tactician', label: 'Tactician' },
] as const;

/** The Selection of those of `ids` who are in a state, the first as the selected Combatant. */
const selectionIn = ({ combatants }: TacticalCombatState, ids: readonly string[]): Selection => {
  const there = ids.filter((id) => combatants.some((combatant) => combatant.id === id));
  return there[0] === undefined ? selectionOf(null) : { selected: there[0], combatants: there };
};

/** Every shot of a Tactical combat, by its Tactical log. */
function shotsOf({ log, combatants }: TacticalCombatState): readonly ShotMark[] {
  const sideOf = new Map(combatants.map(({ id, side }) => [id, side]));
  return log.flatMap((entry) => {
    const side = entry.kind === 'fire' ? sideOf.get(entry.shooter) : undefined;
    return side === undefined ? [] : [{ time: entry.time, side }];
  });
}

export function useRecordedFight(on: FightScreen): RecordedFight {
  const { list } = useRecordings();
  const now = useRef(on);
  now.current = on;
  const { fight, screen, onMission, records } = on;
  const [recorder] = useState(
    () => new FightRecorder(() => ({ screen: now.current.screen, ground: now.current.ground() })),
  );

  /** The Tactical recording that is watched, as it was opened, by the number of the Tactical combat that shows it. */
  const watched = useRef<{ readonly number: number; readonly recording: TacticalRecording } | null>(null);
  const [watching, setWatching] = useState<Watching>(NOT_WATCHED_YET);
  /** The same at once, before the screen is drawn again. */
  const watchingNow = useRef<Watching>(NOT_WATCHED_YET);
  const toldOf = (next: Watching) => {
    watchingNow.current = next;
    setWatching(next);
  };
  const again = useRef<{ readonly number: number; readonly by: FoughtAgain } | null>(null);
  const [camera, setCamera] = useState<CameraState | null>(null);
  const [tab, setTab] = useState<(typeof WATCHED_TABS)[number]['tab']>('fight');
  const [flagSet, setFlagSet] = useState<{ readonly moment: string } | null>(null);
  useEffect(() => {
    if (flagSet === null) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setFlagSet(null);
    }, SAYS_SET_FOR);
    return () => {
      clearTimeout(timer);
    };
  }, [flagSet]);
  /** Whether the screen has closed. */
  const closed = useRef(false);

  const isWatched = (): boolean =>
    watched.current !== null && watched.current.number === now.current.fightNow.current?.number;
  const againNow = (): FoughtAgain | null =>
    again.current !== null && again.current.number === now.current.fightNow.current?.number
      ? again.current.by
      : null;

  /**
   * TREC, Coming back to a fight: the Tactical recording to show in place of one that was opened: the one that the
   * browser keeps, or the one opened where that was fought further, with the Flags of both.
   */
  const kept = (given: TacticalRecording): TacticalRecording => {
    const own = recordingWith(given.id);
    const flags = own?.flags ?? [];
    const more = given.flags.filter(({ set }) => flags.every((flag) => flag.set !== set));
    const isFurther = own === null || given.time > own.time;
    if (isFurther || more.length > 0) {
      keepRecording({ ...(isFurther ? given : own), flags: inOrder([...flags, ...more]) }, false);
    }
    return recordingWith(given.id) ?? given;
  };

  /** TREC, Coming back to a fight: shows a Tactical recording from a time on. */
  const watch = async (opened: Extract<OpenedRecording, { readonly kind: 'watch' }>): Promise<void> => {
    if (now.current.records) {
      await openRecordings();
    }
    if (closed.current) {
      return;
    }
    const recording = now.current.records ? kept(opened.recording) : opened.recording;
    const { course, makeRoom } = now.current;
    const number = makeRoom();
    const own = course.current;
    watched.current = { number, recording };
    toldOf(NOT_WATCHED_YET);
    let isSelected = false;
    let isShown = false;
    await watchRecording(recording, {
      course: own,
      timeShown: () => {
        const shows = now.current.fightNow.current;
        return isShown && shows !== null ? (shows.replay ?? shows.combat).time : opened.time;
      },
      isLeft: () => closed.current || course.current !== own,
      show: (by) => {
        now.current.show(number, by);
        if (!isSelected) {
          isSelected = true;
          now.current.select(selectionIn(by.begun, opened.selected));
          // Only now, together with the Combat map of the fight: another Combat map is shown in the opening view.
          setCamera(opened.camera);
        }
        if (by.watchable && !isShown) {
          isShown = true;
          now.current.run(opened.plays);
        }
      },
      grow: (end, whole) => {
        if (isWatched()) {
          now.current.grow(end, whole);
        }
      },
      tell: (next) => {
        if (watched.current?.number !== number) {
          return;
        }
        toldOf(next);
        if (next.refused !== null && now.current.fightNow.current === null) {
          notify('error', `This fight cannot be shown: ${next.refused}`);
        }
      },
    });
  };
  const watchNow = useRef(watch);
  watchNow.current = watch;

  useEffect(() => {
    closed.current = false;
    const { opened } = now.current;
    if (opened?.kind === 'watch') {
      void watchNow.current(opened);
    } else if (opened?.kind === 'again') {
      const made = setUpAgain(opened.recording.setup);
      if (made.ok) {
        const number = now.current.makeRoom();
        again.current = { number, by: made.value };
        now.current.fightAgain(number, made.value);
      } else {
        notify('error', `This fight cannot be fought again: ${made.error.message}`);
      }
    } else if (opened?.kind === 'drill') {
      now.current.placeCutOut(opened.mode);
    }
    return () => {
      closed.current = true;
      recorder.end();
      restWhileFighting(false);
    };
  }, [recorder]);

  const isShown = fight !== null && watched.current?.number === fight.number;
  const combat = fight?.combat ?? null;
  const goesOn = on.running && fight !== null && fight.replay === null && !isShown;
  // TREC, What is recorded: the Tactical combat is followed from Begin on, and while it goes on nothing else is worked
  // out.
  useEffect(() => {
    const { course, isOver, unwatchable, screen: own } = now.current;
    const isFollowed =
      records && combat !== null && combat.stage !== 'placement' && !isShown && unwatchable() === null;
    const over = combat !== null && isOver(combat);
    restWhileFighting(goesOn && !over);
    recorder.follow(
      isFollowed ? { course: course.current, combat, over, byItself: own !== 'testSuite' } : null,
    );
  }, [recorder, combat, isShown, goesOn, records]);

  const id = isShown ? (watched.current?.recording.id ?? null) : recorder.id;
  const recording =
    list.find((each) => each.id === id) ?? (isShown ? (watched.current?.recording ?? null) : null);
  const unwatchable = isShown && watching.shows === 'nothing' ? (watching.refused ?? PLAYED_OUT) : null;
  const goesTo =
    isShown && (unwatchable === null || watching.refused === null) ? (recording?.time ?? null) : null;
  const shown = fight === null ? null : (fight.replay ?? fight.combat);
  const isPlaced = shown !== null && shown.stage !== 'placement';
  const asSeen = isShown && watching.shows === 'seen';

  /** What a Flag keeps of what the Game designer sees now. */
  const saw = (): FlagSaw => {
    const { selection, scene } = now.current;
    const { selected, combatants } = selection;
    return {
      selected: selected === null ? [] : [selected, ...combatants.filter((each) => each !== selected)],
      camera: cameraOf(scene.current?.camera()),
    };
  };
  const flag = () => {
    const shows = now.current.fightNow.current;
    if (shows === null || shows.combat.stage === 'placement' || now.current.unwatchable() !== null) {
      return;
    }
    const state = shows.replay ?? shows.combat;
    let { time } = state;
    if (!isWatched()) {
      recorder.flag(state, saw());
    } else if (recording !== null) {
      // As it was seen, everybody stands where they did at the last moment kept, so the Flag marks that moment.
      time = asSeen ? seenAsOf(time, recording.time) : time;
      flagged(recording, { ...state, time }, saw());
    }
    setFlagSet({ moment: momentText(time) });
  };
  /** TREC, Flags: goes to the moment of a Flag, or, while the fight runs, to shortly before it, and selects as it does. */
  const showFlag = ({ time, selected, camera: from }: Flag) => {
    const { running } = on;
    on.seek(Math.max(0, running ? time - BEFORE_FLAG : time));
    if (shown !== null) {
      on.select(selectionIn(shown, selected));
    }
    // Another value puts the camera there again, also where that is where it was put last.
    setCamera(from === null ? null : { ...from });
    on.run(running);
  };
  const link = (): string => {
    const of = isShown ? recording : recorder.upToDate();
    return of === null || shown === null
      ? window.location.href
      : `${window.location.origin}${window.location.pathname}${recordingAddress(of, shown.time)}`;
  };

  const end = isShown ? combat : null;
  const course = useMemo(() => (end === null ? null : courseOf(end)), [end]);
  const shots = useMemo(() => (end === null ? NO_SHOTS : shotsOf(end)), [end]);
  const findings = recording?.findings ?? null;
  const events = useMemo(() => (findings === null ? NO_EVENTS : eventsFound(findings)), [findings]);

  const openDrill = () => {
    if (shown === null || on.content === null) {
      return;
    }
    const { selected, camera: from } = saw();
    const about = { combatants: selected, near: lookedAt(from) };
    const made = cutOutOf(shown, about, { content: on.content, pieces: on.pieces });
    if (made.ok) {
      on.onOpen({ kind: 'drill', cutOut: made.value, mode: shown.mode });
    } else {
      notify('error', made.error.message);
    }
  };

  const tactics: TacticsParts | null =
    !isShown || recording === null || combat === null || shown === null
      ? null
      : {
          // What the Tactical AI had each side do is for the Game designer.
          tabs: records ? (
            <PanelTabs testId="recorded" tabs={WATCHED_TABS} current={tab} onTab={setTab} />
          ) : null,
          tab:
            records && tab === 'tactician' ? (
              <TacticianTab
                state={shown}
                onSelectTeam={(ids) => {
                  on.select(selectionIn(shown, ids));
                }}
              />
            ) : null,
          watched: (
            <RecordedOutcome
              recording={recording}
              unwatchable={unwatchable}
              playedOn={watching.playedTo !== null}
              end={combat}
              events={events}
              onEvent={on.onEvent}
            />
          ),
        };

  return {
    isWatched,
    watched: isShown,
    unwatchable,
    goesTo,
    isPlayedOn: () => isWatched() && watchingNow.current.playedTo !== null,
    playedOn: isShown && watching.playedTo !== null,
    asSeen,
    again: againNow,
    keepAgain: (by, number) => {
      again.current = by === null ? null : { number, by };
    },
    ownMap: isShown || (fight !== null && again.current?.number === fight.number),
    camera,
    flag,
    flagSet: flagSet?.moment ?? null,
    flags: recording?.flags ?? NO_FLAGS,
    showFlag,
    link,
    panel: {
      flags:
        !isPlaced || !records ? null : (
          <FlagsPart
            recording={recording}
            onShow={showFlag}
            link={isShown || screen === 'testSuite' ? null : link}
          />
        ),
      ...(tactics === null ? {} : { tactics }),
    },
    timeline:
      !isShown || recording === null || combat === null || shown === null || course === null ? null : (
        <RecordedTimeline
          recording={recording}
          watching={watching}
          unwatchable={unwatchable}
          course={course}
          shots={shots}
          events={events}
          time={shown.time}
          end={Math.max(goesTo ?? combat.time, TICK)}
          onSeek={on.seek}
          onEvent={on.onEvent}
          onFlag={showFlag}
          link={records ? link : null}
          onFightAgain={
            onMission
              ? null
              : () => {
                  on.onOpen({ kind: 'again', recording });
                }
          }
          onDrill={onMission ? null : openDrill}
          dated={!onMission}
        />
      ),
  };
}
