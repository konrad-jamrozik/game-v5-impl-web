/**
 * VALUES, All values: every number that a Variant can change, by what it is about: the kinds of things that the game has,
 * e.g. `weapons`, the things of each kind, and their numbers. Nothing here reads a browser.
 */
import { groupsInGame, nameOfPlace, numbersOf, type ValuePlace } from '../../simulators/variants/values.ts';
import { placeText } from '../variants/value-editing.ts';

/** One thing of a kind, e.g. a Weapon, or all parameters of something. */
interface ThingWithNumbers {
  readonly group: string;
  readonly name: string;
  readonly numbers: readonly ValuePlace[];
}

export interface KindOfValues {
  /** As the names of its groups begin in a Variant, e.g. `weapons`. */
  readonly kind: string;
  readonly things: readonly ThingWithNumbers[];
  /** The names under which its things have numbers, e.g. `base_weapon_damage` or `enemies.soldier`. */
  readonly names: readonly string[];
}

/** The kinds whose numbers are the shape of something that is drawn, which no table could show. */
const SHAPES: ReadonlySet<string> = new Set(['background_artworks', 'biomes', 'combat_maps', 'piece_kinds']);

/** The name of a number in its group, as one text. */
export const nameIn = ({ path }: ValuePlace): string => path.join('.');

let all: readonly KindOfValues[] | null = null;

/** Every kind that has numbers, by their names. */
export function kindsOfValues(): readonly KindOfValues[] {
  if (all === null) {
    const kinds = new Map<string, ThingWithNumbers[]>();
    for (const group of Object.keys(groupsInGame())) {
      const kind = group.split('.')[0] ?? group;
      const numbers = SHAPES.has(kind) ? [] : numbersOf(group);
      if (numbers.length > 0) {
        const thing = { group, name: nameOfPlace({ group, path: [] }), numbers };
        kinds.set(kind, [...(kinds.get(kind) ?? []), thing]);
      }
    }
    all = [...kinds]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([kind, things]) => {
        const names = [...new Set(things.flatMap(({ numbers }) => numbers.map(nameIn)))];
        // Those of one property stand beside each other, e.g. how many of each Enemy there are.
        const properties = [...new Set(names.map((name) => name.split('.')[0]))];
        return {
          kind,
          things,
          names: properties.flatMap((property) => names.filter((name) => name.split('.')[0] === property)),
        };
      });
  }
  return all;
}

/** The numbers of every kind whose place or name has all the words of a text. */
export function numbersNamed(text: string): readonly ValuePlace[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length === 0
    ? []
    : kindsOfValues()
        .flatMap(({ things }) => things.flatMap(({ numbers }) => numbers))
        .filter((place) => {
          const named = `${placeText(place)} ${nameOfPlace(place)}`.toLowerCase();
          return words.every((word) => named.includes(word));
        });
}
