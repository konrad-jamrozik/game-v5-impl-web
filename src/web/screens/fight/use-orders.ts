/**
 * CSIM, Orders by pointer, and MSCR: who is selected in the Tactical combat that a screen shows, what is marked for the
 * pointer, and the Tactical inputs that are made: `session.combatSimulator` turns each into the next state, or refuses it
 * with a message.
 */
import { useEffect, useState } from 'react';
import type {
  Engine,
  ShotType,
  Stance,
  StepType,
  TacticalCombatState,
  TacticalInput,
  TilePosition,
} from '../../../engine/index.ts';
import {
  NO_SELECTION,
  OPENING_SHOT_TYPE,
  OPENING_STEP_TYPE,
  dropsWaitingUseExplosive,
  facingToThe,
  selectionOf,
  shiftSelected,
  waitingUseExplosiveNow,
  type RotateSide,
  type Selection,
  type WaitingUseExplosive,
} from '../../tactical-combat/combat-model.ts';
import type { Fight } from './fight.ts';

/** CSIM, Fight, Selected Combatant: nothing is marked for the pointer. */
const NO_POINTER_MARK = { explosive: null, stance: null };

export function useOrders(on: {
  readonly tools: Engine['session']['combatSimulator'];
  /** The Tactical combat that the screen holds, and the same at once, before the screen is drawn again. */
  readonly fight: Fight | null;
  readonly fightNow: { readonly current: Fight | null };
  readonly showFight: (fight: Fight) => void;
  readonly isOver: (combat: TacticalCombatState) => boolean;
  readonly setRun: (on: boolean) => void;
  /** MSCR: whether a Tactical input is taken: the Player leads nobody but the Agents' side. */
  readonly isTaken: (input: TacticalInput) => boolean;
}) {
  const { tools, fightNow, showFight, isOver, setRun, isTaken } = on;
  const tactical = on.fight?.combat ?? null;
  /** CSIM, Orders by pointer: the Selection, of which one Combatant is the selected Combatant. */
  const [selection, setSelection] = useState<Selection>(NO_SELECTION);
  const selected = selection.selected;
  /** The Tile under the pointer, while the pointer is read on the floor. */
  const [hover, setHover] = useState<TilePosition | null>(null);
  /** CSIM, Placement, Drag: the Combatant being dragged. */
  const [dragged, setDragged] = useState<string | null>(null);
  /**
   * CSIM, Orders by pointer: the message of the rejection of a Tactical input, which stands until the next Tactical
   * input or another selection.
   */
  const [rejection, setRejection] = useState<string | null>(null);
  /**
   * CSIM, Fight, Selected Combatant: the Step type that a Go to by pointer names: the Standard step when the screen
   * opens. It is no View option, so the screen does not keep it.
   */
  const [stepType, setStepType] = useState<StepType>(OPENING_STEP_TYPE);
  /**
   * CSIM, Fight, Selected Combatant: the Shot type whose button was marked last, which a Shoot by pointer names
   * where the Weapon handling of the selected Combatant offers it: the Snap shot when the screen opens. It is no View
   * option either.
   */
  const [shotType, setShotType] = useState<ShotType>(OPENING_SHOT_TYPE);
  /**
   * CSIM, Fight, Selected Combatant: whether Strike is marked in place of a Shot type. It is no View option either.
   */
  const [strikeMarked, setStrikeMarked] = useState(false);
  /**
   * CSIM, Fight, Selected Combatant: what the button pressed last marks for the pointer: an Explosive for a Use
   * explosive while the selected Combatant carries it, see `explosiveMarked`, or a Stance, see `stanceMarked`.
   */
  const [pointerMark, setPointerMark] = useState<{
    readonly explosive: string | null;
    readonly stance: Stance | null;
  }>(NO_POINTER_MARK);
  /**
   * CSIM, Orders by pointer, Set: the Use explosive that a set by pointer waits to give, in the Tactical combat with that
   * number.
   */
  const [waitingUseExplosive, setWaitingUseExplosive] = useState<{
    number: number;
    useExplosive: WaitingUseExplosive;
  } | null>(null);

  /**
   * Makes another Selection; the message of a rejection goes with another selected Combatant, and so does what is
   * marked for the pointer.
   */
  const choose = (next: Selection) => {
    if (next.selected !== selected) {
      setRejection(null);
      setPointerMark(NO_POINTER_MARK);
    }
    setSelection(next);
  };
  /** TSIM, Tactician: pressing a Fire team selects its Combatants. */
  const selectTeam = (ids: readonly string[]) => {
    const first = ids[0];
    if (first !== undefined) {
      choose({ selected: first, combatants: ids });
    }
  };
  /** Makes the Selection one Combatant alone, or empties it. */
  const select = (id: string | null) => {
    if (id !== selected || selection.combatants.length > 1) {
      choose(selectionOf(id));
    }
  };
  /**
   * Orders by pointer, Select: a click with the Shift key held on the figure or the row of a Combatant adds it to the
   * Selection or takes it out, in the fight; elsewhere it selects as a click does.
   */
  const selectWith = (id: string, shift: boolean) => {
    const now = fightNow.current?.combat ?? null;
    if (shift && now !== null && now.stage === 'fight') {
      choose(shiftSelected(now, selection, id));
    } else {
      select(id);
    }
  };
  /**
   * Makes a Tactical input; one the rules do not allow changes nothing. With `telling`, the message of the rejection
   * then stands among the readouts.
   */
  const act = (input: TacticalInput, telling = false): boolean => {
    const now = fightNow.current;
    if (now === null || isOver(now.combat) || now.replay !== null || !isTaken(input)) {
      return false;
    }
    setRejection(null);
    const result = tools.applyTacticalInput(now.combat, input);
    if (result.ok) {
      dropWaitingUseExplosive([input]);
      showFight({ ...now, combat: result.value });
      runToShow([input], result.value);
    } else if (telling) {
      setRejection(result.error.message);
    }
    return result.ok;
  };
  /**
   * Orders by pointer: makes Tactical inputs one after the other, each on the state the one before left. One the
   * rules reject changes nothing for its Combatant, and its message stands among the readouts.
   */
  const actAll = (given: readonly TacticalInput[]): boolean => {
    const inputs = given.filter(isTaken);
    const now = fightNow.current;
    if (now === null || isOver(now.combat) || now.replay !== null || inputs.length === 0) {
      return false;
    }
    let combat = now.combat;
    let message: string | null = null;
    let made = false;
    for (const input of inputs) {
      const result = tools.applyTacticalInput(combat, input);
      if (result.ok) {
        combat = result.value;
        made = true;
      } else {
        message = result.error.message;
      }
    }
    setRejection(message);
    if (made) {
      dropWaitingUseExplosive(inputs);
      showFight({ ...now, combat });
      runToShow(inputs, combat);
    }
    return made;
  };
  /**
   * CSIM, Orders by pointer: in a Turn-based Tactical combat the rules carry a Tactical order out at once, so a paused
   * one runs on to show it; the Phase then waits for the next.
   */
  const runToShow = (inputs: readonly TacticalInput[], { turn, stage }: TacticalCombatState) => {
    if (
      turn !== null &&
      stage === 'fight' &&
      inputs.some((input) => input.kind === 'endPhase' || (input.kind === 'order' && input.order !== null))
    ) {
      setRun(true);
    }
  };
  /** Orders by pointer, Set: another Order input for the Combatant drops the Use explosive it waits to give. */
  const dropWaitingUseExplosive = (inputs: readonly TacticalInput[]) => {
    setWaitingUseExplosive((was) =>
      was !== null && inputs.some((input) => dropsWaitingUseExplosive(was.useExplosive, input)) ? null : was,
    );
  };
  // Orders by pointer, Set: the screen makes the Order input of the waiting Use explosive once the Combatant stands on its
  // Tile, in whichever state of the fight shows that first, also one the Web Worker worked out; it is then a
  // Tactical input of the Tactical log as any other.
  useEffect(() => {
    if (waitingUseExplosive === null || tactical === null) {
      return;
    }
    if (fightNow.current?.number !== waitingUseExplosive.number) {
      setWaitingUseExplosive(null);
      return;
    }
    const next = waitingUseExplosiveNow(tactical, waitingUseExplosive.useExplosive);
    if (next.input !== null) {
      act(next.input, true);
    } else if (next.waiting === null) {
      setWaitingUseExplosive(null);
    }
  }, [tactical, waitingUseExplosive]);
  /** Placement, Rotate left and Rotate right: the Place input where the Combatant stands, with the Facing to that side. */
  const rotate = (side: RotateSide) => {
    const who = tactical?.combatants.find((item) => item.id === selected);
    if (tactical?.stage === 'placement' && who !== undefined) {
      act({ kind: 'place', combatant: who.id, tile: who.tile, facing: facingToThe(side, who.facing) });
    }
  };
  /** Forgets where the pointer is, what is marked for it, and the message of a rejection: another course begins. */
  const letGo = () => {
    setHover(null);
    setRejection(null);
    setPointerMark(NO_POINTER_MARK);
  };
  /** The same with nobody selected: another Tactical combat shows, or none. */
  const clear = () => {
    letGo();
    setSelection(NO_SELECTION);
    setDragged(null);
  };

  return {
    selection,
    selected,
    choose,
    select,
    selectWith,
    selectTeam,
    hover,
    setHover,
    dragged,
    setDragged,
    rejection,
    setRejection,
    stepType,
    setStepType,
    shotType,
    strikeMarked,
    /** Marks a Shot type for the pointer, which takes the mark of Strike away. */
    markShot: (next: ShotType) => {
      setShotType(next);
      setStrikeMarked(false);
    },
    markStrike: () => {
      setStrikeMarked(true);
    },
    pointerMark,
    /** Marks an Explosive or a Stance for the pointer in place of what was marked; pressed again, it takes the mark away. */
    markExplosive: (explosive: string, isMarked: boolean) => {
      setPointerMark(isMarked ? NO_POINTER_MARK : { explosive, stance: null });
    },
    markStance: (stance: Stance, isMarked: boolean) => {
      setPointerMark(isMarked ? NO_POINTER_MARK : { explosive: null, stance });
    },
    unmark: () => {
      setPointerMark(NO_POINTER_MARK);
    },
    /** The Use explosive that a set by pointer waits to give in the Tactical combat that shows; null for none. */
    waiting:
      waitingUseExplosive !== null && waitingUseExplosive.number === on.fight?.number
        ? waitingUseExplosive.useExplosive
        : null,
    waitToUse: (useExplosive: WaitingUseExplosive) => {
      const number = fightNow.current?.number ?? null;
      if (number !== null) {
        setWaitingUseExplosive({ number, useExplosive });
      }
    },
    act,
    actAll,
    rotate,
    letGo,
    clear,
  };
}
