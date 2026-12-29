/**
 * VARIANT, Variant file: a Variant as YAML, which anybody can write by hand, and which the game writes just the same:
 *
 *     variant: bolder-teams
 *     why: Whether a lower Combat margin wins more Campaigns
 *     values:
 *       basic_autopilot_ai:
 *         combat_margin: 110
 *
 * The README tells of all that such a file may hold. The game reads it only where it needs one, since the code that reads
 * YAML is large; see `kept-variants.ts`.
 */
import { parse, stringify } from 'yaml';
import { variantIn, type Variant } from './variant.ts';

/** The Variant that the text of a file holds; it fails with what is wrong with it. */
export function variantInText(text: string): Variant {
  const held: unknown = parse(text);
  if (typeof held !== 'object' || held === null || !('variant' in held)) {
    throw new Error('A Variant file begins with variant, the name of the Variant.');
  }
  if ('name' in held) {
    throw new Error('A Variant file gives the name of the Variant as variant, and has no name.');
  }
  const { variant: name, ...rest } = held;
  return variantIn({ ...rest, name });
}

/** The same as the text of a file. */
export const textOfVariant = ({ name, why, values, cheats }: Variant): string =>
  stringify(
    {
      variant: name,
      ...(why === '' ? {} : { why }),
      ...(cheats !== undefined && Object.keys(values).length === 0 ? {} : { values }),
      ...(cheats === undefined ? {} : { cheats }),
    },
    { lineWidth: 0 },
  );
