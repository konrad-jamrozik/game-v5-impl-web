/**
 * CSIM and MSCR: the Tactical combat that a screen holds, for every screen on which one shows: the states it has come to
 * and the one that shows, how its time passes and is taken back, what is told to its Combatants, and its Tactical
 * recording. The Ticks are worked out in a Worker; see `tactical-combat/tactical-runner.ts`. What the Map view and the
 * Combat panel tell of it is worked out in `use-fight-view.ts`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ADVANCE_MAX_TICKS,
  TICK,
  TIME_UNIT,
  isWaiting,
  type Result,
  type RulesVariant,
  type TacticalCombatState,
  type TacticalInput,
} from '../../../engine/index.ts';
import type { BlastEffect, ScorchedTile } from '../../tactical-combat/blast-effects.ts';
import { playBlastSounds } from '../../tactical-combat/blast-sounds.ts';
import { playBlowSounds } from '../../tactical-combat/blow-sounds.ts';
import {
  PLAY_ON_TIME,
  blastsRead,
  finishActionDisabledReason,
  finishDisabledReason,
  heardShotsFrom,
  replayStart,
  replayedState,
  scorchedTiles,
  stepOffer,
  ticksOver,
  withKeyframe,
  type BlastsRead,
  type ReplayStep,
} from '../../tactical-combat/combat-model.ts';
import { fightContentOf } from '../../tactical-combat/fight-content.ts';
import {
  endFrame,
  inWorker,
  profiles,
  restartFrame,
  startFrameProfile,
} from '../../tactical-combat/frame-profile.ts';
import { glassBoxes } from '../../tactical-combat/map-look.ts';
import { mapShown } from '../../tactical-combat/map-model.ts';
import type { MapSceneHandle } from '../../tactical-combat/map-scene.ts';
import { playShotSounds } from '../../tactical-combat/shot-sounds.ts';
import { TacticalRunner, type Worked } from '../../tactical-combat/tactical-runner.ts';
import { phaseBack, phaseOn, type FinishWhat } from '../../tactical-combat/turn-based/phase-steps.ts';
import type { FoughtAgain } from '../../recordings/fight-again.ts';
import { keepSoundOutputOpen, loadSoundsAhead } from '../../sound-player.ts';
import { TACTICAL_SOUNDS } from '../../sounds.ts';
import type { FightEvent } from '../../tactics/suite-lines.ts';
import { useRecordedFight, type FightScreen } from '../use-recorded-fight.tsx';
import { shownOf, type Fight } from './fight.ts';
import { useOrders } from './use-orders.ts';

/** CSIM, Fight: a frame that comes late, e.g. after the window was hidden, lets no more time pass than this. */
const LONGEST_FRAME_MILLISECONDS = 100;

/**
 * CSIM, Fight: one thing the Worker is asked: to run the Tactical combat on, to let a step of it pass, to play the
 * replay on, or to take the replay to where the slider was moved; with the Tactical combat it is about by its number,
 * the state it starts from, and, for running and playing, what of the frame is left over and the time shown before.
 */
interface Ask {
  readonly kind: 'run' | 'step' | 'replay' | 'seek';
  readonly fight: number;
  readonly from: TacticalCombatState;
  readonly leftover: number;
  readonly before: number;
  /** The time the replay is taken to. */
  readonly time: number;
}

/**
 * TSUITE, The fight that is watched, and TREC: how long before something happened its replay starts when it is asked
 * for, in Ticks.
 */
const BEFORE_EVENT = 2 * TIME_UNIT;

/** Runs `work` once the browser has nothing else to do, or soon where it cannot tell; what it returns cancels it. */
function whenIdle(work: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(work);
    return () => {
      cancelIdleCallback(handle);
    };
  }
  const handle = setTimeout(work, 200);
  return () => {
    clearTimeout(handle);
  };
}

const OPENS_NOTHING = (): void => undefined;

/** What a screen says of the Tactical combats that it holds. Its functions are called only once it is drawn. */
interface FightOn {
  /** MENU: the Variant that is tried, by which the screen shows what it holds no Tactical combat of; null for none. */
  readonly variant: RulesVariant | null;
  readonly speed: number;
  readonly scene: { readonly current: MapSceneHandle | null };
  /** TREC: how they are recorded. */
  readonly recording: Pick<FightScreen, 'content' | 'screen' | 'onMission' | 'records'> & {
    /** What of a Tactical recording it opens with; and what opens a screen with something else of one. */
    readonly opened?: FightScreen['opened'];
    readonly onOpen?: FightScreen['onOpen'];
    /** What is fought on; the name of the Combat map where it is left out. */
    readonly ground?: () => string;
    /** The setup is to show the Tactical combat of a Tactical recording that is fought again. */
    readonly onFightAgain?: (by: FoughtAgain) => void;
    readonly placeCutOut?: FightScreen['placeCutOut'];
  };
  /** MSCR: whether a Tactical input is taken; every one is where it is left out. */
  readonly isTaken?: (input: TacticalInput) => boolean;
  /** The Tactical inputs that are made right after Begin, e.g. those of a Drill. */
  readonly atBegin?: (begun: TacticalCombatState) => readonly TacticalInput[];
  /**
   * CSIM, Demolition simulator: what else happens to the Tactical combat as it goes on, e.g. a shot of a rail weapon: given
   * the state to which its Ticks led, it answers the one that shows. Nothing else happens where it is left out.
   */
  readonly onTicks?: (state: TacticalCombatState) => TacticalCombatState;
  /** TSUITE: whether each is over where it was stopped, also when it has not ended. */
  readonly stopped?: boolean;
  /** TSUITE: why nothing of the one with this number can be watched yet, or at all; null where it can. */
  readonly heldUp?: (number: number | null) => string | null;
  /** Hears that the one that showed is dropped, and that one has been played to its end or to its latest moment. */
  readonly onDropped?: () => void;
  readonly onPlayed?: () => void;
}

export type FightOnScreen = ReturnType<typeof useFight>;

export function useFight(on: FightOn) {
  // Whichever Variant a state is fought with, it is asked for by the same operations.
  const { tools } = fightContentOf(null);
  const { speed, scene, recording } = on;
  /** CSIM, Fight: the Web Worker in which the Ticks of a running Tactical combat are worked out. */
  const runner = useRef<TacticalRunner | null>(null);
  const openRunner = useCallback(() => {
    runner.current?.close();
    const made = new TacticalRunner(tools);
    runner.current = made;
    // PERF, Profiling a Tactical combat, In the browser: the parameter `profile` of the address turns it on, in the
    // Worker as well.
    if (profiles(window.location.search)) {
      made.profile(true);
    }
  }, [tools]);
  useEffect(() => {
    openRunner();
    const stopProfile = profiles(window.location.search) ? startFrameProfile() : undefined;
    return () => {
      stopProfile?.();
      runner.current?.close();
      runner.current = null;
    };
  }, [openRunner]);

  const [fight, setFight] = useState<Fight | null>(null);
  /** The Tactical combat as it stands now, which a frame reads before the screen has drawn the one before. */
  const fightNow = useRef<Fight | null>(null);
  // MENU, A fight keeps its own: whatever is tried meanwhile, a Tactical combat shows by the values that it is fought with.
  const content = fightContentOf(fight === null ? on.variant : (fight.combat.variant ?? null));
  const { pieces, shotOf } = content;
  /**
   * CSIM, Blasts on the Map view: the Explosives of the Tactical log of one Tactical combat as the Map view draws
   * them: those of the state shown last, by the length of its Tactical log, and those of the longest Tactical log
   * shown, from which a Blast is taken again, so that its chunks are cut once however the slider of the replay moves.
   * The Tactical log of a later state is read on from where that of the state shown last was read to, so that a frame
   * of a fight that goes on reads only the entries new to it.
   */
  const blastsKept = useRef<{
    readonly number: number;
    readonly read: BlastsRead;
    readonly most: {
      readonly entries: number;
      readonly effects: readonly BlastEffect[];
    };
  } | null>(null);
  const blastsOf = (number: number, state: TacticalCombatState): readonly BlastEffect[] => {
    const kept = blastsKept.current?.number === number ? blastsKept.current : null;
    if (kept !== null && kept.read.entries === state.log.length) {
      return kept.read.effects;
    }
    const read = blastsRead(state, pieces, kept?.most.effects ?? null, kept?.read ?? null);
    const { entries, effects } = read;
    blastsKept.current = {
      number,
      read,
      most: kept !== null && kept.most.entries >= entries ? kept.most : { entries, effects },
    };
    return effects;
  };
  /**
   * CSIM, Blasts on the Map view, Flames: the Tiles of one Tactical combat that burn or have burned, whose floor
   * stays scorched until the Tactical combat is dropped. A state holds only the Tiles that burn at its time, so they
   * are kept from each state shown to the next.
   */
  const scorchedKept = useRef<{
    readonly number: number;
    readonly tiles: readonly ScorchedTile[];
  } | null>(null);
  /** Forgets what is kept of the Blasts: another course of the Tactical combat begins. */
  const forgetBlasts = () => {
    blastsKept.current = null;
    scorchedKept.current = null;
  };
  // CSIM, Blasts on the Map view, Glass: the glass of the Combat map of the Tactical combat shown is cut into boxes
  // while the browser has nothing else to do, so that the frame of its first Blast does not wait for it. SOUNDS,
  // Tactical combat Sounds: the files of the Sounds of the Explosives are fetched then too, so that the Sounds of the
  // first Blast start as it bursts.
  const fightMap = fight?.combat.map ?? null;
  useEffect(() => {
    if (fightMap === null) {
      return undefined;
    }
    return whenIdle(() => {
      glassBoxes(mapShown(fightMap, pieces));
      loadSoundsAhead(TACTICAL_SOUNDS);
    });
  }, [fightMap, pieces]);
  const showFight = (next: Fight | null) => {
    fightNow.current = next;
    if (next === null) {
      forgetBlasts();
    } else {
      const kept = scorchedKept.current?.number === next.number ? scorchedKept.current.tiles : null;
      const tiles = scorchedTiles(kept, next.combat);
      scorchedKept.current = {
        number: next.number,
        tiles: next.replay === null ? tiles : scorchedTiles(tiles, next.replay),
      };
    }
    setFight(next);
  };
  /** CSIM, End and replay: states the Tactical combat went through, from which the replay shows any of its times. */
  const keyframes = useRef<readonly TacticalCombatState[]>([]);
  /**
   * CSIM, End and replay: the number of the course of the Tactical combat whose states `keyframes` and the Worker
   * keep. Another begins whenever `keyframes` starts anew: at Begin, at Restart combat, and when the Tactical combat is
   * dropped.
   */
  const course = useRef(0);
  const newCourse = (first: readonly TacticalCombatState[]) => {
    keyframes.current = first;
    course.current += 1;
    sought.current = null;
  };
  const fights = useRef(0);
  /** CSIM, Fight, Run controls: whether the Tactical combat runs, or its replay plays, and at which Speed. */
  const [running, setRunning] = useState(false);
  /** The same at once: a frame may come between a pause and the render that stops the frames, and passes no time. */
  const runs = useRef(false);
  /**
   * CSIM, Fight: what the Worker was asked and has not answered yet, with the Tactical combat and the state it was
   * asked about; null when nothing is awaited. One thing is asked at a time. An answer is shown only where nothing
   * changed the Tactical combat meanwhile, e.g. a Tactical input, a pause, or Restart combat, and is dropped otherwise.
   */
  const asked = useRef<Ask | null>(null);
  /** CSIM, Fight: the time that passed while the Worker was awaited, in milliseconds, made up once it answers. */
  const waited = useRef(0);
  /** CSIM, End and replay: the time the slider was moved to last, while the replay is taken there. */
  const sought = useRef<number | null>(null);
  /**
   * Runs or pauses the Tactical combat, or its replay. A pause drops the answer awaited from the Worker for running
   * or playing on, so that the Tactical combat stays as it was shown when it was paused.
   */
  const setRun = (on: boolean) => {
    if (!on) {
      if (asked.current?.kind === 'run' || asked.current?.kind === 'replay') {
        asked.current = null;
      }
      waited.current = 0;
    }
    runs.current = on;
    setRunning(on);
  };

  const orders = useOrders({
    tools,
    fight,
    fightNow,
    showFight,
    isOver: (combat) => isOver(combat),
    setRun,
    isTaken: on.isTaken ?? (() => true),
  });

  // TREC: the Tactical combat that shows is recorded, and a Tactical recording may show in place of one set up here.
  const recorded = useRecordedFight({
    pieces,
    content: recording.content,
    screen: recording.screen,
    onMission: recording.onMission,
    records: recording.records,
    opened: recording.opened ?? null,
    onOpen: recording.onOpen ?? OPENS_NOTHING,
    fight,
    fightNow,
    course,
    running,
    selection: orders.selection,
    scene,
    ground: () => recording.ground?.() ?? fightNow.current?.combat.map.name ?? '',
    isOver: (combat) => isOver(combat),
    unwatchable: () => unwatchable,
    makeRoom: () => {
      drop();
      fights.current += 1;
      return fights.current;
    },
    show: (number, { runner: by, begun, end, shown, whole }) => {
      const wanted = sought.current;
      if (runner.current !== by) {
        runner.current?.close();
        runner.current = by;
      }
      // Nothing that the Worker before was asked is answered any more.
      asked.current = null;
      sought.current = null;
      keyframes.current = [begun];
      showFight({ number, combat: end, replay: whole && shown.time >= end.time ? null : shown, extra: 0 });
      if (wanted !== null) {
        seek(wanted);
      }
    },
    grow: (end, whole) => {
      const now = fightNow.current;
      if (now === null) {
        return;
      }
      let wanted =
        ahead.current !== null && (whole !== null || ahead.current <= end.time) ? ahead.current : null;
      if (whole !== null) {
        runner.current?.close();
        runner.current = whole;
        // The Worker before answers nothing any more.
        asked.current = null;
        wanted ??= sought.current;
        sought.current = null;
      }
      keyframes.current = withKeyframe(keyframes.current, end);
      const shown = shownOf(now);
      const replay = replayIn(end, shown);
      showFight({ ...now, combat: end, replay, extra: replay === null ? 0 : now.extra });
      if (wanted !== null) {
        seek(wanted);
      }
    },
    fightAgain: (number, by) => {
      recording.onFightAgain?.(by);
      showFight({ number, combat: by.placed, replay: null, extra: 0 });
    },
    placeCutOut: (mode) => {
      recording.placeCutOut?.(mode);
    },
    seek: (time) => {
      seekByHand(time);
    },
    run: (goes) => {
      setRun(goes);
    },
    select: orders.choose,
    onEvent: (event) => {
      showEvent(event);
    },
  });

  const tactical = fight?.combat ?? null;
  /** Whether nothing more is done in it: it has ended, or it is only watched. */
  const isOver = (combat: TacticalCombatState): boolean =>
    on.stopped === true || combat.stage === 'ended' || recorded.isWatched();
  /** Why nothing of it can be watched, e.g. since it is still played out; null otherwise. */
  const unwatchable = on.heldUp?.(fight?.number ?? null) ?? recorded.unwatchable;
  /** The state shown: the Tactical combat as it stands, or as it stood at the time of the slider. */
  const shownState = fight === null ? null : shownOf(fight);
  const ended = tactical !== null && isOver(tactical);
  /** CSIM, End and replay: whether an earlier moment shows of a Tactical combat that has not ended. */
  const rewound = fight !== null && fight.replay !== null && !ended;

  const drop = () => {
    if (fightNow.current !== null) {
      on.onDropped?.();
    }
    showFight(null);
    newCourse([]);
    setRun(false);
    orders.clear();
  };
  /** Shows another Tactical combat, in its Placement, in place of the one that showed, and gives its number. */
  const place = (combat: TacticalCombatState): number => {
    drop();
    fights.current += 1;
    showFight({ number: fights.current, combat, replay: null, extra: 0 });
    return fights.current;
  };
  /** Placement, Begin: makes the Begin input and shows the fight, which opens paused at the time 0. */
  const begin = () => {
    if (orders.act({ kind: 'begin' }) && fightNow.current !== null) {
      // TREC, Coming back to a fight: the Tactical inputs that were made right after Begin are made again.
      const { combat } = fightNow.current;
      orders.actAll(recorded.again()?.atBegin ?? on.atBegin?.(combat) ?? []);
      newCourse([fightNow.current.combat]);
    }
  };
  /** The Tactical combat that shows as it stood right after Begin; null before Begin. */
  const begun = (): TacticalCombatState | null => keyframes.current[0] ?? null;
  /**
   * CSIM, Layout, Run controls, Restart combat and Restart with new seed: shows it again from `first` on, which stands
   * right after Begin, paused at the time 0. Every Tactical input made since Begin is lost.
   */
  const restart = (first: TacticalCombatState) => {
    const now = fightNow.current;
    if (now === null) {
      return;
    }
    setRun(false);
    orders.letGo();
    newCourse([first]);
    // Blasts on the Map view: the rubble, the scorch, and the Blasts of the course that is lost go with it.
    forgetBlasts();
    showFight({ number: now.number, combat: first, replay: null, extra: 0 });
  };
  /** TSUITE: shows a Tactical combat that stands right after Begin and is to be played out, and gives its number. */
  const openBegun = (first: TacticalCombatState, keepsSelection: boolean): number => {
    if (keepsSelection) {
      orders.letGo();
    } else {
      orders.clear();
    }
    newCourse([first]);
    forgetBlasts();
    fights.current += 1;
    showFight({ number: fights.current, combat: first, replay: null, extra: 0 });
    return fights.current;
  };
  /**
   * TREC, Coming back to a fight: the time asked for of a Tactical recording that is not played out that far yet, which
   * shows once it is; null else.
   */
  const ahead = useRef<number | null>(null);
  /**
   * What a Tactical combat that has come to `combat` holds as its replay where `shown` shows: none at its latest moment.
   * TREC, Coming back to a fight: while it is still played out, that is not its end, so there the replay waits for more.
   */
  const replayIn = (combat: TacticalCombatState, shown: TacticalCombatState): TacticalCombatState | null =>
    shown.time >= combat.time && !recorded.isPlayedOn() ? null : shown;
  /** CSIM, End and replay, Replay: shows the Tactical combat as it stood at a time, in hundredths of a Time Unit. */
  const seek = (time: number) => {
    const now = fightNow.current;
    if (now === null || now.combat.stage === 'placement') {
      return;
    }
    ahead.current = time > now.combat.time && recorded.isPlayedOn() ? time : null;
    const shown = (replay: TacticalCombatState) => {
      showFight({
        ...now,
        replay: replayIn(now.combat, replay),
        extra: 0,
      });
    };
    const { target, state } = replayStart(now.combat, [...keyframes.current, now.replay], time);
    if (state === null || state.time === target || runner.current === null) {
      const replay = replayedState(tools, now.combat, [...keyframes.current, now.replay], time);
      if (replay !== null) {
        shown(replay);
      }
      return;
    }
    // The Worker takes the replay there; while it does, the slider may move on, and the place it is at last wins.
    sought.current = time;
    if (asked.current !== null) {
      return;
    }
    const ask: Ask = {
      kind: 'seek',
      fight: now.number,
      from: now.combat,
      leftover: 0,
      before: 0,
      time: target,
    };
    asked.current = ask;
    void runner.current.playOn(state, now.combat.inputs, target, course.current).then((result) => {
      if (asked.current !== ask) {
        return;
      }
      asked.current = null;
      const wanted = sought.current;
      sought.current = null;
      const later = fightNow.current;
      // A Tactical recording that is played out further meanwhile is still the same Tactical combat.
      if (
        later === null ||
        later.number !== ask.fight ||
        (later.combat !== ask.from && !recorded.isWatched())
      ) {
        return;
      }
      if (result.ok) {
        inWorker(result.value.milliseconds, result.value.probes);
        showFight({
          ...later,
          replay: replayIn(later.combat, result.value.state),
          extra: 0,
        });
      }
      // The same time asked for again leads further once a Tactical recording is played out further.
      if (wanted !== null && replayStart(later.combat, [], wanted).target !== ask.time) {
        seek(wanted);
      }
    });
  };
  /** The slider is moved by hand, which stops the replay where it is put. */
  const seekByHand = (time: number) => {
    setRun(false);
    seek(time);
  };
  /**
   * CSIM, Fight, Run controls, Play: runs the Tactical combat or pauses it; at the end, and while an earlier moment
   * shows, plays the replay.
   */
  const togglePlay = () => {
    const now = fightNow.current;
    if (now === null || now.combat.stage === 'placement' || unwatchable !== null) {
      return;
    }
    if (running) {
      setRun(false);
      return;
    }
    // Whoever presses Play watches on from here.
    ahead.current = null;
    // End and replay: the replay opens at the end, from where Play starts it over.
    if (isOver(now.combat) && now.replay === null) {
      seek(0);
    }
    setRun(true);
  };
  /** CSIM, Fight, Run controls: lets some Ticks pass in a paused Tactical combat whose latest moment shows. */
  const goOnBy = (ticks: number) => {
    const now = fightNow.current;
    if (now === null || now.combat.stage !== 'fight' || now.replay !== null) {
      return;
    }
    if (runner.current === null || asked.current !== null) {
      return;
    }
    const ask: Ask = { kind: 'step', fight: now.number, from: now.combat, leftover: 0, before: 0, time: 0 };
    asked.current = ask;
    void runner.current.advance(now.combat, ticks, course.current).then((result) => {
      const later = accepted(ask, result);
      if (later !== null && result.ok) {
        keyframes.current = withKeyframe(keyframes.current, result.value.state);
        showFight({ ...later, combat: result.value.state, replay: null, extra: 0 });
      }
      // End and replay: the slider was moved while the Worker was awaited.
      const wanted = sought.current;
      sought.current = null;
      if (wanted !== null) {
        seek(wanted);
      }
    });
  };
  /** Whether the Worker finishes something at once, which it may take a moment for in a great fight. */
  const [finishing, setFinishing] = useState(false);
  /**
   * CSIM, End and replay: finishes at once the Phase under way, or what a Combatant does next, and pauses there: from
   * the latest moment of the fight by letting it go on, and in a replay up to that moment.
   */
  const finish = (what: FinishWhat): boolean => {
    const now = fightNow.current;
    if (now === null || shownOf(now).turn === null) {
      return false;
    }
    const from = shownOf(now);
    const reason =
      what.kind === 'phase'
        ? finishDisabledReason(now.combat, from, isOver(now.combat))
        : finishActionDisabledReason(
            now.combat,
            from,
            from.combatants.find(({ id }) => id === what.combatant) ?? null,
            isOver(now.combat),
          );
    if (reason !== null) {
      return false;
    }
    if (what.kind === 'phase' && now.replay !== null) {
      seekByHand(phaseOn(now.combat, from.time));
      return true;
    }
    setRun(false);
    if (runner.current === null || asked.current !== null) {
      return false;
    }
    const ask: Ask = { kind: 'step', fight: now.number, from, leftover: 0, before: 0, time: 0 };
    asked.current = ask;
    setFinishing(true);
    const latest = now.replay === null ? null : now.combat.time;
    void runner.current.finish(from, now.combat.inputs, latest, what, course.current).then((result) => {
      setFinishing(false);
      const later = accepted(ask, result);
      if (later !== null && result.ok) {
        const { state } = result.value;
        if (later.replay === null) {
          keyframes.current = withKeyframe(keyframes.current, state);
          showFight({ ...later, combat: state, extra: 0 });
        } else {
          showFight({ ...later, replay: replayIn(later.combat, state), extra: 0 });
        }
      }
      // End and replay: the slider was moved while the Worker was awaited.
      const wanted = sought.current;
      sought.current = null;
      if (wanted !== null) {
        seek(wanted);
      }
    });
    return true;
  };
  /** CSIM, End and replay: goes back to the start of the Phase that shows, or, there, to that of the one before it. */
  const backPhase = (): boolean => {
    const now = fightNow.current;
    if (now === null) {
      return false;
    }
    const start = phaseBack(now.combat, sought.current ?? shownOf(now).time);
    if (start === null) {
      return false;
    }
    seekByHand(start);
    return true;
  };
  /**
   * CSIM, Run controls: takes a step, which first pauses what runs. The answer is whether the step does anything where
   * the replay stands; with `replayOnly`, one that would let the fight itself go on does nothing.
   */
  const takeStep = (step: ReplayStep, replayOnly = false): boolean => {
    const now = fightNow.current;
    if (now === null || now.combat.stage === 'placement') {
      return false;
    }
    const at = sought.current ?? shownOf(now).time;
    const offer = stepOffer(step, at, now.combat.time, isOver(now.combat), isWaiting(now.combat));
    if (offer.kind === 'none' || (offer.kind === 'goOn' && replayOnly)) {
      return false;
    }
    if (offer.kind === 'move') {
      seekByHand(offer.time);
    } else {
      setRun(false);
      goOnBy(offer.ticks);
    }
    return true;
  };
  /**
   * CSIM, Fight: the Tactical combat as it stands when the Worker answers `ask`, where nothing changed it meanwhile and
   * the answer is to be shown; else null. The answer is no longer awaited either way.
   */
  const accepted = (ask: Ask, result: Result<Worked>): Fight | null => {
    if (asked.current !== ask) {
      return null;
    }
    asked.current = null;
    const now = fightNow.current;
    if (now === null || now.number !== ask.fight || shownOf(now) !== ask.from) {
      return null;
    }
    if (!result.ok) {
      setRun(false);
      return null;
    }
    inWorker(result.value.milliseconds, result.value.probes);
    return now;
  };
  /**
   * The Map view moves on to `next` from the time `before`: SOUNDS, Tactical combat Sounds: the shots, the Blows, and
   * the Explosives in between are heard, and at the end the Map view stops once it has played on.
   */
  const moveOn = (next: Fight, before: number) => {
    const shown = shownOf(next);
    const heardFrom = before / TIME_UNIT;
    const heardTo = (shown.time + next.extra) / TIME_UNIT;
    playShotSounds(heardShotsFrom(shown, before, shotOf), heardFrom, heardTo);
    playBlowSounds(shown, heardFrom, heardTo);
    // SOUNDS, Tactical combat Sounds: an Explosive is heard as it is seen, by what the Map view draws of it.
    playBlastSounds(blastsOf(next.number, shown), heardFrom, heardTo);
    showFight(next);
    if (shown.stage === 'ended' && next.extra >= PLAY_ON_TIME) {
      setRun(false);
      on.onPlayed?.();
    }
  };
  /**
   * CSIM, Fight: lets the time of a frame pass: in the fight the Tactical combat goes on by the Ticks that fit in it,
   * and at the end, and while an earlier moment shows, the slider of the replay does. SOUNDS, Tactical combat Sounds: the shots, the Blows, and the
   * Explosives are heard as the time moves on, which it does only here, so that none is while it is paused or the
   * slider is moved by hand.
   */
  const pass = useRef<(milliseconds: number) => void>(() => undefined);
  pass.current = (milliseconds) => {
    if (!runs.current) {
      return;
    }
    const now = fightNow.current;
    if (now === null || now.combat.stage === 'placement') {
      setRun(false);
      return;
    }
    if (asked.current !== null) {
      // CSIM, Fight: the Worker has not answered yet, so the Tactical combat waits for it; where the Worker cannot
      // keep pace with the Speed, the fight runs slower. At most a frame of the longest is made up once it answers.
      waited.current = Math.min(LONGEST_FRAME_MILLISECONDS, waited.current + milliseconds);
      return;
    }
    const passed = Math.min(LONGEST_FRAME_MILLISECONDS, milliseconds + waited.current);
    waited.current = 0;
    if (now.replay === null && isWaiting(now.combat)) {
      // CSIM, Run controls, End Phase: a Phase that no Tactical AI plays waits for Tactical orders.
      return;
    }
    const from = shownOf(now);
    if (from.time >= now.combat.time && recorded.isPlayedOn()) {
      // TREC, Coming back to a fight: the replay has come as far as the fight is played out, and waits for more of it.
      return;
    }
    const before = from.time + now.extra;
    const over = ticksOver(now.extra, passed, speed);
    const worker = runner.current;
    if (!isOver(now.combat) && now.replay === null) {
      if (over.ticks === 0 || worker === null) {
        moveOn({ ...now, extra: over.ticks === 0 ? over.leftover : now.extra }, before);
        return;
      }
      const ask: Ask = { kind: 'run', fight: now.number, from, leftover: over.leftover, before, time: 0 };
      asked.current = ask;
      void worker
        .advance(now.combat, Math.min(over.ticks, ADVANCE_MAX_TICKS), course.current)
        .then((result) => {
          const later = accepted(ask, result);
          if (later === null || !result.ok) {
            return;
          }
          const combat = on.onTicks?.(result.value.state) ?? result.value.state;
          keyframes.current = withKeyframe(keyframes.current, combat);
          // End and replay: the end does not cut the fight off; the Map view plays on from it.
          moveOn(
            { ...later, combat, replay: null, extra: combat.stage === 'ended' ? 0 : ask.leftover },
            ask.before,
          );
        });
      return;
    }
    if (now.replay === null) {
      // End and replay: at the end, the Map view plays on for 10 Time Units, and then stops.
      moveOn({ ...now, extra: Math.min(PLAY_ON_TIME, over.ticks * TICK + over.leftover) }, before);
      return;
    }
    const target = Math.min(now.combat.time, from.time + over.ticks * TICK);
    // What of the frame is left once the end is reached counts toward the time the Map view plays on.
    const past = Math.max(0, from.time + over.ticks * TICK + over.leftover - now.combat.time);
    const replayed = (replay: TacticalCombatState, at: Fight) => {
      const atEnd = replayIn(at.combat, replay) === null;
      // End and replay: the replay of a fight that has not ended stops at its latest moment, where it can be steered
      // again, and only Play or a step lets it go on from there.
      const toSteer = atEnd && at.combat.stage === 'fight';
      moveOn(
        {
          ...at,
          replay: atEnd ? null : replay,
          extra: toSteer ? 0 : atEnd ? Math.min(PLAY_ON_TIME, past) : over.leftover,
        },
        before,
      );
      if (toSteer) {
        setRun(false);
        on.onPlayed?.();
      }
    };
    const start = replayStart(now.combat, [...keyframes.current, from], target);
    if (over.ticks === 0 || start.state === null || worker === null) {
      const replay =
        over.ticks === 0 ? from : replayedState(tools, now.combat, [...keyframes.current, from], target);
      if (replay === null) {
        setRun(false);
        return;
      }
      replayed(replay, now);
      return;
    }
    const ask: Ask = {
      kind: 'replay',
      fight: now.number,
      from,
      leftover: over.leftover,
      before,
      time: target,
    };
    asked.current = ask;
    void worker.playOn(start.state, now.combat.inputs, target, course.current).then((result) => {
      const later = accepted(ask, result);
      if (later !== null && result.ok) {
        replayed(result.value.state, later);
      }
    });
  };
  useEffect(() => {
    if (!running) {
      return undefined;
    }
    let last = performance.now();
    restartFrame();
    let frame = requestAnimationFrame(function onFrame(now) {
      // PERF, Profiling a Tactical combat, In the browser: the frame that ends here is the one since the last step.
      endFrame();
      pass.current(Math.min(LONGEST_FRAME_MILLISECONDS, Math.max(0, now - last)));
      last = now;
      frame = requestAnimationFrame(onFrame);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [running]);
  // SOUNDS, Tactical combat Sounds: the first Fire after a silence is heard at the Fire.
  useEffect(() => {
    if (!running) {
      return undefined;
    }
    keepSoundOutputOpen(true);
    return () => {
      keepSoundOutputOpen(false);
    };
  }, [running]);

  /** CSIM, Run controls, End Phase: ends the Phase of a side that no Tactical AI plays. */
  const endPhase = () => {
    orders.act({ kind: 'endPhase' }, true);
  };
  /**
   * TSUITE, The fight that is watched: takes the replay to shortly before something happened, playing or paused as it
   * was, and selects who did it.
   */
  const showEvent = (event: FightEvent) => {
    const wasRunning = running;
    seekByHand(Math.max(0, event.time - BEFORE_EVENT));
    if (event.combatant !== null) {
      orders.select(event.combatant);
    }
    if (wasRunning) {
      setRun(true);
    }
  };
  return {
    runner,
    openRunner: () => {
      openRunner();
      // The Worker before answers nothing any more.
      asked.current = null;
    },
    /** The number of the course that shows, by which the Worker keeps its states. */
    course,
    /** What the Tactical combat that shows is shown with, or the next one while none does. */
    content,
    fight,
    tactical,
    shownState,
    ended,
    rewound,
    running,
    unwatchable,
    finishing,
    orders,
    recorded,
    fightNow,
    showFight,
    blastsOf,
    scorched:
      fight !== null && scorchedKept.current?.number === fight.number ? scorchedKept.current.tiles : [],
    drop,
    place,
    begin,
    begun,
    restart,
    openBegun,
    setRun,
    togglePlay,
    seek,
    seekByHand,
    takeStep,
    finish,
    backPhase,
    endPhase,
    showEvent,
  };
}
