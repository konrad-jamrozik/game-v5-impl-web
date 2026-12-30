/**
 * VARIANT, Variant file: how a command takes a Variant in place of the game, as `--variant <name or file>`:
 *
 * - by its name, e.g. `bolder-teams`, where the folder that holds whatever is played for the Game designer keeps it, as
 *   `variants/bolder-teams.yaml`. The Variants that the Game designer made in the game lie there, and so does each one that
 *   somebody else writes there, which the game then offers too.
 * - as any other file, by a path that ends with `.yaml`, e.g. `./bolder-teams.yaml`, for one that is only tried here.
 *
 * The README tells of all that such a file may hold. A name or a value that the game does not have is an error.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { RulesVariant } from '../src/engine/index.ts';
import { isRejection } from '../src/engine/result.ts';
import { catalogFor } from '../src/engine/variants.ts';
import {
  VARIANTS_FOLDER,
  isVariantFile,
  nameInFileName,
  variantFileName,
} from '../src/simulators/variants/variant-files.ts';
import { variantInText } from '../src/simulators/variants/variant-text.ts';
import { refusalOf, rulesVariantOf, type Variant } from '../src/simulators/variants/variant.ts';
import { bootstrapGdrCatalog, type GdrCatalog } from '../src/gdr/index.ts';
import { recordingsFolder } from './recordings-folder.ts';

function variantInFile(path: string): Variant {
  try {
    const variant = variantInText(readFileSync(path, 'utf8'));
    const problem = refusalOf(variant);
    if (problem !== null) {
      throw new Error(`The game cannot be played with it: ${problem}`);
    }
    return variant;
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/** The Variant that `--variant` names; it fails with what is wrong with it. */
export function variantNamed(named: string, folder?: string): Variant {
  if (named.endsWith('.yaml')) {
    return variantInFile(named);
  }
  const kept = join(recordingsFolder(folder), VARIANTS_FOLDER);
  const path = join(kept, variantFileName(named));
  if (!existsSync(path)) {
    const names = (existsSync(kept) ? readdirSync(kept) : []).filter(isVariantFile).map(nameInFileName);
    throw new Error(
      `${kept} has no Variant ${named}. ${names.length === 0 ? 'It holds none.' : `It has ${names.join(', ')}.`} ` +
        'Any other file is named by a path that ends with .yaml.',
    );
  }
  const variant = variantInFile(path);
  if (variant.name !== named) {
    throw new Error(`${path} holds the Variant ${variant.name}, and its file has to have the same name.`);
  }
  return variant;
}

/** The Variant that is named, for a command that measures the game by its Balance targets. */
export function variantWithoutCheat(named: string, folder?: string): Variant {
  const variant = variantNamed(named, folder);
  if (variant.cheats !== undefined) {
    throw new Error(
      `The Balance targets hold for the game without a Cheat, and the Variant ${variant.name} has one.`,
    );
  }
  return variant;
}

/** What Combats read of a Variant, for a command that plays nothing but Combats. */
export function fightRulesOf(variant: Variant): RulesVariant {
  const rules = rulesVariantOf(variant);
  if (rules === undefined) {
    throw new Error(`The Variant ${variant.name} changes nothing by which a Combat is fought.`);
  }
  return rules;
}

export const fightVariantNamed = (named: string, folder?: string): RulesVariant =>
  fightRulesOf(variantNamed(named, folder));

/** The GDRs of the game, or those that it has with a Variant. */
export function gdrsWith(variant: RulesVariant | undefined): GdrCatalog {
  const gdrs = catalogFor(bootstrapGdrCatalog(), variant);
  if (isRejection(gdrs)) {
    throw new Error(gdrs.message);
  }
  return gdrs;
}
