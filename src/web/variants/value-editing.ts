/**
 * MENU, The Variant that is tried, Changing a value: how the fields of a screen read and change the values of the game, each
 * by its place in the groups of a Variant. A value that the game can have becomes part of the Variant that is tried at once.
 * One that it cannot have changes nothing: its field keeps the text and tells why, and the text is tried again with each
 * value that is entered after it, since some values are only right together, e.g. `pellets` and `pellet_spread`.
 */
import { useState } from 'react';
import {
  changesIn,
  groupsInGame,
  valueAt,
  valueIn,
  valueOfText,
  valueText,
  withValue,
  withoutValue,
  type ValuePlace,
} from '../../simulators/variants/values.ts';
import type { Changes } from '../../simulators/variants/variant.ts';
import { notify } from '../store.ts';
import { tryChanges, triedNow, useTried } from './tried.ts';

/** What somebody enters for a value. */
interface Entered {
  readonly place: ValuePlace;
  readonly text: string;
}

/** A text that stands in a field although the game cannot have it, with why. */
interface Refused extends Entered {
  readonly why: string;
}

/** The texts that are not applied, by their places, beside the Variant that was tried as they were entered. */
interface Held {
  readonly beside: string | null;
  readonly refused: ReadonlyMap<string, Refused>;
}

const NOTHING_HELD: Held = { beside: null, refused: new Map() };

/** A place as one text, e.g. "weapon_handlings.rifle_handling.kick". */
export const placeText = ({ group, path }: ValuePlace): string => [group, ...path].join('.');

const isWithin = (place: string, outer: string): boolean => place === outer || place.startsWith(`${outer}.`);

export interface ValueEditing {
  /** The text that the field of a value shows; empty where there is none. */
  readonly textAt: (place: ValuePlace) => string;
  /** Why the text in the field of a value is not applied; null where it is. */
  readonly refusalAt: (place: ValuePlace) => string | null;
  /** Whether a value, or one of those that a place holds, is otherwise than in the game. */
  readonly isChanged: (place: ValuePlace) => boolean;
  /** How many values are otherwise than in the game, of all that some places hold. */
  readonly countOf: (places: readonly ValuePlace[]) => number;
  /** Where a value is otherwise than in the game, or a text stands that is not applied. */
  readonly changed: readonly ValuePlace[];
  /** The last text that was refused and still is not applied; null while there is none. */
  readonly refusal: string | null;
  /** Takes what was entered, for several values all at once. */
  readonly enter: (entered: readonly Entered[]) => void;
  /** Gives every value that some places hold the one that it has in the game. */
  readonly reset: (places: readonly ValuePlace[]) => void;
}

export function useValueEditing(): ValueEditing {
  const { chosen } = useTried();
  const [held, setHeld] = useState(NOTHING_HELD);
  // Once another Variant is chosen, nobody waits for what was entered beside the last one.
  const refused = held.beside === (chosen?.name ?? null) ? held.refused : NOTHING_HELD.refused;
  const values = chosen?.values ?? {};
  const changes = changesIn(values);
  const changed = changes.map(placeText);
  const hold = (next: ReadonlyMap<string, Refused>) => {
    setHeld({ beside: triedNow().chosen?.name ?? null, refused: next });
  };
  const changesTo = (next: Changes['values']): Changes => ({
    values: next,
    ...(chosen?.cheats === undefined ? {} : { cheats: chosen.cheats }),
  });
  /** Tries some texts together, and tells why the game cannot have them. */
  const tryTexts = (texts: readonly Entered[]): string | null =>
    tryChanges(
      changesTo(
        texts.reduce(
          (all, { place, text }) => withValue(all, place, valueOfText(text, valueAt(groupsInGame(), place))),
          values,
        ),
      ),
    );
  const changesWithin = (places: readonly ValuePlace[]): readonly string[] =>
    changed.filter((each) => places.some((place) => isWithin(each, placeText(place))));
  return {
    textAt: (place) => {
      const value = valueIn(values, place);
      return (
        refused.get(placeText(place))?.text ?? (value === undefined || value === null ? '' : valueText(value))
      );
    },
    refusalAt: (place) => refused.get(placeText(place))?.why ?? null,
    isChanged: (place) => changesWithin([place]).length > 0,
    countOf: (places) => changesWithin(places).length,
    changed: [
      ...changes.map(({ group, path }) => ({ group, path })),
      ...[...refused].flatMap(([place, held]) => (changed.includes(place) ? [] : [held.place])),
    ],
    refusal: [...refused.values()].at(-1)?.why ?? null,
    enter: (entered) => {
      const own = new Set(entered.map(({ place }) => placeText(place)));
      const others = new Map([...refused].filter(([each]) => !own.has(each)));
      if (others.size > 0 && tryTexts([...others.values(), ...entered]) === null) {
        hold(new Map());
        return;
      }
      const why = tryTexts(entered);
      hold(
        why === null
          ? others
          : new Map([
              ...others,
              ...entered.map((each) => [placeText(each.place), { ...each, why }] as const),
            ]),
      );
    },
    reset: (places) => {
      const outer = places.map(placeText);
      const others = new Map([...refused].filter(([each]) => !outer.some((place) => isWithin(each, place))));
      const why = tryChanges(changesTo(places.reduce(withoutValue, values)));
      if (why === null) {
        hold(others);
      } else {
        notify('error', why);
      }
    },
  };
}
