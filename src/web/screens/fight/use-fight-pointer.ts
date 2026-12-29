/**
 * CSIM, Orders by pointer, Placement, and Combatant menu, and MSCR: what the pointer does on the Map view while it shows
 * a Tactical combat: it selects, places the Combatants, gives Tactical orders, and opens the menu of a Combatant.
 */
import { useRef, useState } from 'react';
import type { TacticalCombatState } from '../../../engine/index.ts';
import {
  boxSelected,
  combatantOn,
  explosiveClick,
  gatherInputs,
  menuCombatant,
  pointedTile,
  primaryClick,
  sameTile,
  secondaryClick,
  secondaryClicks,
  selectionCombatants,
  shotTypeInForce,
  stanceInput,
  tileUnder,
} from '../../tactical-combat/combat-model.ts';
import { stateShown } from '../../tactical-combat/known-view.ts';
import type { MapPointerEvent } from '../../tactical-combat/map-scene.ts';
import { playSound } from '../../sound-player.ts';
import { SOUND } from '../../sounds.ts';
import type { FightContent } from './use-fight-content.ts';
import type { FightView } from './use-fight-view.ts';
import type { FightOnScreen } from './use-fight.ts';

export type FightPointer = ReturnType<typeof useFightPointer>;

export function useFightPointer(on: {
  readonly tools: FightContent['tools'];
  readonly held: FightOnScreen;
  readonly view: FightView;
  readonly ordersByPointerOn: boolean;
  /** What the pointer does while no Tactical combat shows, e.g. in the Map editor. */
  readonly elsewhere?: (event: MapPointerEvent) => boolean;
}) {
  const { tools, view, ordersByPointerOn } = on;
  const { fight, shownState } = on.held;
  const { agentsOnly, acting, knowledge, explosiveWith, stanceWith } = view;
  const { selection, selected, dragged, stepType, shotType, strikeMarked } = on.held.orders;
  const { choose, select, selectWith, act, actAll, setDragged, setHover, unmark, waitToUse } = on.held.orders;
  /** Placement, Drag: where on the floor the pointer was pressed, from the middle of the Tile of the dragged one. */
  const grab = useRef({ x: 0, z: 0 });
  /** CSIM, Combatant menu: whose menu is open, of which Tactical combat, and where the pointer opened it. */
  const [menu, setMenu] = useState<{
    readonly number: number;
    readonly combatant: string;
    readonly at: { readonly x: number; readonly y: number };
  } | null>(null);
  /** CSIM, Combatant menu: opens the menu of a Combatant where the pointer is. */
  const openMenu = (combatant: string, at: { readonly x: number; readonly y: number }) => {
    // MSCR: of an Enemy the Player learns no more than the Combat panel tells.
    const isTold =
      !agentsOnly || shownState?.combatants.find((item) => item.id === combatant)?.side === 'agents';
    if (fight !== null && isTold) {
      playSound(SOUND.select);
      setMenu({ number: fight.number, combatant, at });
    }
  };
  /** CSIM, Combatant menu: the Combatant whose menu is open, while the fight or its end shows; null for none. */
  const menuOf =
    menu === null || menu.number !== fight?.number
      ? null
      : (view.read?.combatants.find((item) => item.id === menu.combatant) ?? null);

  /**
   * CSIM, Combatants on the Map view: a click on the Map view acts, and a drag moves the camera. The answer is whether
   * a press is taken, which only the press that drags a Combatant during Placement is.
   */
  const onCombatPointer = (state: TacticalCombatState, event: MapPointerEvent): boolean => {
    // What each side knows: the pointer finds each Combatant where the Map view shows it.
    const found = stateShown(state, knowledge);
    if (event.kind === 'cancel') {
      setDragged(null);
      setHover(null);
      return false;
    }
    // Combatants on the Map view: the pointer over the figure of a Combatant is on the Tile of that Combatant.
    // A dragged Combatant keeps under the pointer the part of its figure it was pressed at.
    const tile =
      dragged !== null && event.point !== null
        ? tileUnder(state.map, {
            x: event.point.x - grab.current.x,
            z: event.point.z - grab.current.z,
          })
        : pointedTile(found, event.point, event.lean);
    setHover((was) => (was !== null && tile !== null && sameTile(was, tile) ? was : tile));
    if (event.kind === 'box') {
      // Orders by pointer, Selection box: the Selection becomes the Combatants whose figures stand in the box.
      if (state.stage === 'fight' && event.inBox !== null) {
        const next = boxSelected(found, selection, event.inBox, event.point, event.shift);
        if (next !== selection) {
          playSound(SOUND.select);
          choose(next);
        }
      }
      return false;
    }
    if (event.kind === 'press') {
      // Placement, Drag: pressing the primary mouse button on a Combatant selects it and starts dragging it. A drag
      // that starts anywhere else pans the camera.
      const on = state.stage === 'placement' ? combatantOn(state, tile) : null;
      if (on === null) {
        return false;
      }
      playSound(SOUND.select);
      select(on.id);
      setDragged(on.id);
      grab.current =
        event.point === null || tile === null
          ? { x: 0, z: 0 }
          : {
              x: event.point.x - (tile.x + 0.5),
              z: event.point.z - (tile.y + 0.5),
            };
      return true;
    }
    if (event.kind === 'release' && dragged !== null) {
      // Released on a free Tile of the Starting area of its side, it is placed there; anywhere else, it stays.
      const who = state.combatants.find((item) => item.id === dragged);
      if (who !== undefined && tile !== null && !sameTile(who.tile, tile)) {
        act({ kind: 'place', combatant: who.id, tile, facing: who.facing });
      }
      setDragged(null);
    } else if (event.kind === 'click' && event.button === 'primary') {
      if (!acting) {
        // End and replay: a click still selects the Combatant whose figure it is on, and gives no Tactical order.
        const on = combatantOn(found, tile);
        if (on !== null) {
          playSound(SOUND.select);
          select(on.id);
        }
        return false;
      }
      // Orders by pointer, Use explosive: while an Explosive is marked, a click on any Tile makes the Order input that gives
      // the selected Combatant the Use explosive with it at that Tile, and takes the mark away, whether or not the Orders by
      // pointer checkbox is on. Such a click neither selects nor gives a Go to.
      // Set: an Explosive that is set is set on the Tile the Combatant stands on, so a click on another Tile gives the
      // Go to that Tile, and the Use explosive waits until the Combatant stands there.
      const sender = state.combatants.find((item) => item.id === selected) ?? null;
      if (explosiveWith !== null && sender !== null) {
        if (tile !== null) {
          const click = explosiveClick(state, sender, explosiveWith, tile, stepType);
          if (act(click.input, true)) {
            playSound(SOUND.main);
            if (click.waiting !== null) {
              waitToUse(click.waiting);
            }
          }
          unmark();
        }
        return false;
      }
      // Fight, Selected Combatant: while a Stance is marked, a click on any Tile gives the Selection that Stance with
      // that Tile, and takes the mark away, whether or not the Orders by pointer checkbox is on.
      if (stanceWith !== null) {
        const input =
          tile === null ? null : stanceInput(selectionCombatants(state, selection), stanceWith, { tile });
        if (input !== null) {
          if (act(input, true)) {
            playSound(SOUND.main);
          }
          unmark();
        }
        return false;
      }
      // Orders by pointer, Select and Go to.
      const click = primaryClick(found, selected, tile, stepType);
      if (click?.kind === 'select') {
        playSound(SOUND.select);
        selectWith(click.combatant, event.shift);
      } else if (click?.kind === 'input' && state.stage === 'placement') {
        // Placement, Click: the checkbox "Orders by pointer" is of the fight alone.
        if (act(click.input, true)) {
          playSound(SOUND.select);
        }
      } else if (click?.kind === 'input' && ordersByPointerOn && tile !== null) {
        // Go to: the Selection is sent to the Tile, so that it gathers around it.
        const inputs = gatherInputs(
          found,
          selectionCombatants(state, selection),
          tile,
          stepType,
          (id, to) => {
            const found = tools.getTacticalPath(state, id, to, stepType);
            return found.ok && found.value !== null;
          },
        );
        if (actAll(inputs)) {
          playSound(SOUND.main);
        }
      }
    } else if (event.kind === 'click' && event.button === 'secondary') {
      // Combatant menu: a click on a Combatant opens its menu, unless the click is a Tactical order.
      const on = menuCombatant(found, selection, tile, ordersByPointerOn);
      if (on !== null && event.inWindow !== null) {
        openMenu(on.id, event.inWindow);
        return false;
      }
      // Placement, Turn, and Orders by pointer, Shoot or Strike, and Face: a Tactical input the rules reject shows its
      // message.
      const who = state.combatants.find((item) => item.id === selected) ?? null;
      if (state.stage === 'placement') {
        const input = secondaryClick(state, who, tile, shotTypeInForce(who, shotType));
        if (input !== null && act(input, true)) {
          playSound(SOUND.select);
        }
      } else if (
        // Orders by pointer: while the checkbox is off, a click in the fight gives no Tactical order. Each Combatant of
        // the Selection is given the Shoot, the Strike, or the Face.
        state.stage === 'fight' &&
        ordersByPointerOn &&
        actAll(
          secondaryClicks(
            found,
            selectionCombatants(state, selection),
            tile,
            strikeMarked ? 'strike' : shotType,
          ),
        )
      ) {
        playSound(SOUND.main);
      }
    }
    return false;
  };
  /** What the Map view calls, which always is what the newest render makes of the pointer. */
  const onPointer = useRef<(event: MapPointerEvent) => boolean>(() => false);
  onPointer.current = (event) =>
    view.shown === null ? (on.elsewhere?.(event) ?? false) : onCombatPointer(view.inView(view.shown), event);
  return {
    onPointer,
    openMenu,
    closeMenu: () => {
      setMenu(null);
    },
    menu: menu === null || menuOf === null ? null : { at: menu.at, of: menuOf },
  };
}
