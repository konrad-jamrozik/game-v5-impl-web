/**
 * VARIANT, Variant file: where the folder keeps the Variants, each in a file under its name. The local server and the game
 * both name the files by this. It loads nothing of the game, since `vite.config.ts` reads it.
 */

/** The folder of these files, within the one that holds whatever is played for the Game designer. */
export const VARIANTS_FOLDER = 'variants';

const ENDING = '.yaml';

export const variantFileName = (name: string): string => `${name}${ENDING}`;

/** Whether a file of the folder is one of these, by its name. */
export const isVariantFile = (file: string): boolean => /^[a-z0-9][a-z0-9.-]*\.yaml$/.test(file);

/** The name of the Variant that a file of the folder holds, by its own name. */
export const nameInFileName = (file: string): string => file.slice(0, -ENDING.length);
