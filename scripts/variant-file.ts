/**
 * VARIANT: a Variant in a file, for a command that plays the game with other values than its own. It is YAML that anybody
 * can write by hand, and the game does not read it:
 *
 *     variant: bolder-teams
 *     why: Whether a lower Combat margin wins more Campaigns
 *     values:
 *       basic_autopilot_ai:
 *         combat_margin: 110
 *
 * A value has the name that the specification gives it, in lowercase letters with "_" in place of the spaces. Whatever is
 * left out is as in the game, and a name or a value that the game does not have is an error.
 */
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { variantIn, type Variant } from '../src/simulators/variants/variant.ts';

/** The Variant that a file holds; it fails with what is wrong with it. */
export function variantInFile(path: string): Variant {
  try {
    const held: unknown = parse(readFileSync(path, 'utf8'));
    const { variant, ...rest } = (held ?? {}) as Readonly<Record<string, unknown>>;
    return variantIn({ ...rest, name: variant });
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}
