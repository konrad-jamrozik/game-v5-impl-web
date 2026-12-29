/**
 * CSIM and MSCR: the keys of a screen on which a Tactical combat shows: those of the camera and of the Map view, and,
 * while the fight or its replay shows, those of the Run controls and of what the Combat panel holds.
 *
 * Camera, Turn: the Q key and the E key turn the camera. Layout: the W key presses Walls, and the P key presses Panel.
 * Run controls: the keys 1 to 8 select the Speeds, the Space key presses Play, the Backquote key pauses, the Period key
 * presses "+1 TU", and the Left arrow key and the Right arrow key move the slider by 1 Time Unit, so that holding one
 * down never lets the fight itself go on. During Placement, the two press Rotate left and Rotate right. The Escape key
 * deselects, and never closes the screen, since the Player may press it once too often. A field or a select has its keys
 * to itself, but for the slider, whose keys are those of the replay.
 */
import { useCallback, useLayoutEffect, useRef } from 'react';
import {
  CROWNS_KEY,
  LEGEND_KEY,
  LOOK_KEY,
  ROOFS_KEY,
  WALLS_KEY,
  nextLook,
  roofsDisabledReason,
} from '../../combat-simulator.ts';
import { keyTurnDirection, type TurnKeys } from '../../tactical-combat/camera.ts';
import {
  AIM_LINES_KEY,
  BACK_PHASE_KEY,
  END_PHASE_KEY,
  EXPOSURE_SYMBOLS_KEY,
  FINISH_ACTION_KEY,
  FINISH_PHASE_KEY,
  FIRE_TEAMS_KEY,
  GO_TO_MARKS_KEY,
  HEALTH_BARS_KEY,
  JOBS_KEY,
  LINE_OF_SIGHT_KEY,
  NAMES_KEY,
  OUTLINES_KEY,
  PANEL_KEY,
  PAUSE_KEY_CODE,
  PLAY_KEY,
  POV_KEY,
  SIGHT_LINES_KEY,
  SPREAD_CONE_KEY,
  STEP_KEY,
  TACTICIAN_MARKS_KEY,
  TASK_SYMBOLS_KEY,
  endPhaseDisabledReason,
  nextPanelChoice,
  nextSightChoice,
  sightChoicesOf,
  speedOfKey,
} from '../../tactical-combat/combat-model.ts';
import { STRAIN_BARS_KEY } from '../../tactical-combat/held-back.ts';
import { CONTACTS_KEY, KNOWLEDGE_KEY, nextKnowledgeChoice } from '../../tactical-combat/known-view.ts';
import type { MapSceneHandle } from '../../tactical-combat/map-scene.ts';
import type { ViewOptions } from '../../tactical-combat/view-options.ts';
import { FLAG_KEY } from '../../recordings/recording-lines.ts';
import { playSound } from '../../sound-player.ts';
import { SOUND } from '../../sounds.ts';
import { typingIn } from '../../ui.tsx';
import type { FightView } from './use-fight-view.ts';
import type { FightOnScreen } from './use-fight.ts';

/** The keys that a screen has besides, e.g. those of the Map editor. Each answers whether it has taken the key. */
export interface OwnKeys {
  /** Whatever is pressed, before anything else is asked of it. */
  readonly first?: (event: KeyboardEvent) => boolean;
  /** Pressed with the Ctrl key or the Meta key, and pressed with neither, with the key in capitals. */
  readonly withCtrl?: (event: KeyboardEvent, key: string) => void;
  readonly plain?: (event: KeyboardEvent, key: string) => boolean;
}

export function useFightKeys(on: {
  readonly held: FightOnScreen;
  readonly view: FightView;
  readonly options: ViewOptions;
  readonly setOptions: (change: Partial<ViewOptions>) => void;
  readonly scene: { readonly current: MapSceneHandle | null };
  /** CSIM, Combat panel: whether the screen shows it. */
  readonly isOpen: boolean;
  /** TREC: whether Flags are set. */
  readonly records: boolean;
  readonly own?: OwnKeys;
}): void {
  const { options, setOptions, scene, isOpen, records, own } = on;
  const { tactical, running, unwatchable, recorded } = on.held;
  const { setRun, togglePlay, takeStep, finish, backPhase, endPhase } = on.held;
  const { selected, dragged, select, setDragged, rotate, unmark } = on.held.orders;
  const { acting, fighting, actor, actorId, agentsOnly, knowledge, explosiveWith, stanceWith } = on.view;
  const showing = on.view.shown !== null;
  const reading = on.view.read !== null;
  const { legendExpanded, cutWalls, look, roofsShown, crownsShown, speed } = options;
  const { sightOf, sightLinesOn, aimLinesOn, spreadConeOn, povOn, contactsOn } = options;
  const { taskSymbolsOn, exposureSymbolsOn, healthBarsOn, strainBarsOn, namesOn } = options;
  const { goToMarksOn, outlinesOn, jobsOn, fireTeamsOn, tacticianMarksOn } = options;
  const turnKeys = useRef<TurnKeys>({ left: false, right: false });
  const holdTurnKey = useCallback((side: keyof TurnKeys, held: boolean) => {
    turnKeys.current = { ...turnKeys.current, [side]: held };
    scene.current?.setKeyTurn(keyTurnDirection(turnKeys.current));
  }, []);
  /** Whether the Space key that is down pressed Play, so that it presses no button that has the focus as it comes up. */
  const playKeyDown = useRef(false);
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keys.current = (event) => {
    if (own?.first?.(event) === true) {
      return;
    }
    // TREC, Flags: the F9 key sets a Flag, also while a note is typed.
    if (event.key === FLAG_KEY && records) {
      event.preventDefault();
      if (!event.repeat && reading && unwatchable === null) {
        playSound(SOUND.select);
        recorded.flag();
      }
      return;
    }
    const onSlider = event.target instanceof HTMLInputElement && event.target.type === 'range';
    if ((typingIn(event.target) && !onSlider) || event.altKey) {
      return;
    }
    const key = event.key.toUpperCase();
    if (event.ctrlKey || event.metaKey) {
      own?.withCtrl?.(event, key);
      return;
    }
    if (own?.plain?.(event, key) === true) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      // Fight, Selected Combatant: the Escape key takes the mark of an Explosive or of a Stance away before it deselects
      // anything.
      if (explosiveWith !== null || stanceWith !== null) {
        unmark();
        return;
      }
      // CSIM, Opening the Combat simulator: the Escape key never closes the screen, since the Player may press it
      // once too often.
      if (showing && (selected !== null || dragged !== null)) {
        select(null);
        setDragged(null);
      }
    } else if (key === 'Q' || key === 'E') {
      // Camera, Turn: the camera turns while the key is held; the key repeating adds nothing.
      event.preventDefault();
      holdTurnKey(key === 'Q' ? 'left' : 'right', true);
    } else if (key === LEGEND_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ legendExpanded: !legendExpanded });
    } else if (key === WALLS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ cutWalls: !cutWalls });
    } else if (key === LOOK_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ look: nextLook(look) });
    } else if (key === ROOFS_KEY) {
      event.preventDefault();
      // Layout, Roofs: its button is disabled in the looks of flat and of mono colours and while walls are cut down.
      if (roofsDisabledReason(look, cutWalls) === null) {
        playSound(SOUND.select);
        setOptions({ roofsShown: !roofsShown });
      }
    } else if (key === CROWNS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ crownsShown: !crownsShown });
    } else if (isOpen && key === PANEL_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ panel: nextPanelChoice(options.panel) });
    } else if (reading && event.code === PAUSE_KEY_CODE) {
      // Layout, Run controls: the Backquote key pauses.
      event.preventDefault();
      if (running) {
        playSound(SOUND.main);
        setRun(false);
      }
    } else if (
      reading &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      speedOfKey(event.key) !== null
    ) {
      // Layout, Run controls: the keys 1 to 8 select the Speeds, and let a paused Tactical combat or replay run.
      event.preventDefault();
      if (!event.repeat) {
        playSound(SOUND.select);
        setOptions({ speed: speedOfKey(event.key) ?? speed });
        if (!running) {
          togglePlay();
        }
      }
    } else if (acting && !fighting && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      if (actor !== null) {
        playSound(SOUND.select);
        rotate(event.key === 'ArrowLeft' ? 'left' : 'right');
      }
    } else if (reading && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      if (takeStep({ by: event.key === 'ArrowLeft' ? -1 : 1, unit: 'timeUnit' }, true)) {
        playSound(SOUND.select);
      }
    } else if (reading && event.key === PLAY_KEY) {
      event.preventDefault();
      if (!event.repeat) {
        playKeyDown.current = true;
        playSound(SOUND.main);
        togglePlay();
      }
    } else if (reading && event.key === END_PHASE_KEY) {
      event.preventDefault();
      if (!event.repeat && fighting !== null && endPhaseDisabledReason(fighting) === null) {
        playSound(SOUND.main);
        endPhase();
      }
    } else if (reading && event.key === STEP_KEY) {
      event.preventDefault();
      if (takeStep({ by: 1, unit: 'timeUnit' })) {
        playSound(SOUND.select);
      }
    } else if (
      reading &&
      tactical?.turn != null &&
      (event.key === BACK_PHASE_KEY || event.key === FINISH_PHASE_KEY || event.key === FINISH_ACTION_KEY)
    ) {
      event.preventDefault();
      const does =
        event.key === BACK_PHASE_KEY
          ? backPhase()
          : event.key === FINISH_PHASE_KEY
            ? finish({ kind: 'phase' })
            : actorId !== null && finish({ kind: 'action', combatant: actorId });
      if (does) {
        playSound(SOUND.select);
      }
    } else if (reading && key === LINE_OF_SIGHT_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ sightOf: nextSightChoice(sightOf, sightChoicesOf(agentsOnly ? 'agents' : null)) });
    } else if (reading && key === SIGHT_LINES_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ sightLinesOn: !sightLinesOn });
    } else if (reading && key === AIM_LINES_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ aimLinesOn: !aimLinesOn });
    } else if (reading && key === SPREAD_CONE_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ spreadConeOn: !spreadConeOn });
    } else if (reading && key === POV_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ povOn: !povOn });
    } else if (reading && key === KNOWLEDGE_KEY && !agentsOnly) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ knowledge: nextKnowledgeChoice(knowledge) });
    } else if (reading && key === CONTACTS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ contactsOn: !contactsOn });
    } else if (reading && key === STRAIN_BARS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ strainBarsOn: !strainBarsOn });
    } else if (reading && key === TASK_SYMBOLS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ taskSymbolsOn: !taskSymbolsOn });
    } else if (reading && key === EXPOSURE_SYMBOLS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ exposureSymbolsOn: !exposureSymbolsOn });
    } else if (reading && key === HEALTH_BARS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ healthBarsOn: !healthBarsOn });
    } else if (reading && key === NAMES_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ namesOn: !namesOn });
    } else if (reading && key === JOBS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ jobsOn: !jobsOn });
    } else if (reading && key === FIRE_TEAMS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ fireTeamsOn: !fireTeamsOn });
    } else if (reading && key === TACTICIAN_MARKS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ tacticianMarksOn: !tacticianMarksOn });
    } else if (reading && key === GO_TO_MARKS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ goToMarksOn: !goToMarksOn });
    } else if (reading && key === OUTLINES_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ outlinesOn: !outlinesOn });
    }
  };
  // Before the first paint, so that no key pressed on what the screen shows is lost.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      keys.current(event);
    };
    // Camera, Turn: the turn stops when the key is released, wherever the keys go then, and when the window loses them.
    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toUpperCase();
      if (key === 'Q' || key === 'E') {
        holdTurnKey(key === 'Q' ? 'left' : 'right', false);
      } else if (event.key === PLAY_KEY && playKeyDown.current) {
        playKeyDown.current = false;
        event.preventDefault();
      }
    };
    const onBlur = () => {
      holdTurnKey('left', false);
      holdTurnKey('right', false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      onBlur();
    };
  }, [holdTurnKey]);
}
