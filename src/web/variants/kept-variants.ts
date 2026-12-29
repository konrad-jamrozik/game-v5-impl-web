/**
 * VARIANT, The same Variant for everybody: the Variants that are kept, for the list that every simulator offers. They lie
 * in the folder, each in a file of its own, where whoever works for the Game designer reads them and writes others. What
 * the folder holds counts, so one that was changed or deleted there is so here as well. The browser keeps them too, for
 * as long as it lets the game write into no folder.
 */
import { useSyncExternalStore } from 'react';
import { deepEqual } from '../../engine/index.ts';
import {
  VARIANTS_FOLDER,
  isVariantFile,
  nameInFileName,
  variantFileName,
} from '../../simulators/variants/variant-files.ts';
import { variantIn, type Variant } from '../../simulators/variants/variant.ts';
import { BrowserDatabase } from '../browser-database.ts';
import { askToKeepStorage } from '../lasting-storage.ts';
import { oneByOne } from '../one-by-one.ts';
import type { Folder } from '../recordings/folder.ts';
import { askForFolder, folderToWrite } from '../recordings/recordings.ts';
import { freeName } from './tried-variant.ts';

/** What the browser keeps of a Variant. */
interface Kept {
  readonly variant: Variant;
  /** The name of the folder that had it when it was last read; null where none did yet. */
  readonly folder: string | null;
}

export interface KeptVariants {
  /** Whether the browser's storage has been read. */
  readonly read: boolean;
  /** By their names. */
  readonly variants: readonly Variant[];
  /** The files of the folder in which no Variant can be read, each with what is wrong with it. */
  readonly unread: readonly { readonly name: string; readonly why: string }[];
  /** What went wrong as one should have been kept; null where nothing did. */
  readonly failure: string | null;
}

const database = new BrowserDatabase(indexedDB, 'game-v5-variants', ['variants']);

let kept: ReadonlyMap<string, Kept> = new Map();
let shown: KeptVariants = { read: false, variants: [], unread: [], failure: null };
const listeners = new Set<() => void>();

function show(next: Partial<KeptVariants>): void {
  shown = { ...shown, ...next };
  for (const listener of listeners) {
    listener();
  }
}

const queued = oneByOne((failure) => {
  show({ failure });
});
const NOT_KEPT = 'The browser could not keep a Variant';
const NOT_WRITTEN = 'The folder could not be written into';

/** The folder of the Variants, and the name of the one in which it lies; null where the game may write into none now. */
async function ownFolder(): Promise<{ readonly name: string; readonly files: Folder } | null> {
  const folder = await folderToWrite();
  return folder === null ? null : { name: folder.name, files: await folder.within(VARIANTS_FOLDER) };
}

/** Keeps in the browser what `next` holds, in place of all that it kept, and shows it. */
async function keepAll(next: ReadonlyMap<string, Kept>, unread = shown.unread): Promise<void> {
  const changed = [...next].filter(([name, each]) => !deepEqual(kept.get(name), each));
  const gone = [...kept.keys()].filter((name) => !next.has(name));
  if (changed.length + gone.length > 0) {
    await database.write(['variants'], (of) => {
      for (const [name, each] of changed) {
        of('variants').put(each, name);
      }
      for (const name of gone) {
        of('variants').delete(name);
      }
    });
  }
  kept = next;
  const variants = [...next.values()].map(({ variant }) => variant);
  show({ read: true, unread, variants: variants.sort((a, b) => a.name.localeCompare(b.name)) });
}

/** Reads what the browser keeps; a Variant that this Game build cannot read any more is let go of. */
async function readBrowser(): Promise<void> {
  const held = (await database.all('variants')) as readonly Kept[];
  kept = new Map(held.map((each) => [each.variant.name, each]));
  await keepAll(
    new Map(
      held.flatMap(({ variant, folder }) => {
        try {
          return [[variant.name, { variant: variantIn(variant), folder }] as const];
        } catch {
          return [];
        }
      }),
    ),
  );
}

/** Takes what the folder holds, and gives it what was kept while the game could not write into it. */
async function meetFolder(): Promise<void> {
  const own = await ownFolder();
  if (own === null) {
    return;
  }
  const names = (await own.files.files()).filter(isVariantFile);
  const unwritten = [...kept.values()].filter(({ folder }) => folder !== own.name);
  const next = new Map<string, Kept>();
  const unread: { name: string; why: string }[] = [];
  if (names.length + unwritten.length > 0) {
    // The code that reads YAML is large, and most players never need it.
    const { textOfVariant, variantInText } = await import('../../simulators/variants/variant-text.ts');
    for (const file of names) {
      const name = nameInFileName(file);
      try {
        const variant = variantInText(new TextDecoder().decode((await own.files.read(file)) ?? undefined));
        if (variant.name !== name) {
          throw new Error(`It holds the Variant ${variant.name}, and its file has to have the same name.`);
        }
        next.set(name, { variant, folder: own.name });
      } catch (error) {
        unread.push({ name, why: error instanceof Error ? error.message : String(error) });
      }
    }
    for (const { variant } of unwritten) {
      // Another one of the same name may have been written there meanwhile: then both stay.
      const taken = [...next.keys(), ...unread.map(({ name }) => name)];
      if (!deepEqual(next.get(variant.name)?.variant, variant)) {
        const written = { ...variant, name: freeName(variant.name, taken) };
        await own.files.write(variantFileName(written.name), textOfVariant(written));
        next.set(written.name, { variant: written, folder: own.name });
      }
    }
  }
  await keepAll(next, unread);
  show({ failure: null });
}

/** Reads anew what is kept, in the browser and in the folder. */
export async function openKeptVariants(): Promise<void> {
  if (!shown.read) {
    await queued('The browser could not read the Variants', readBrowser);
  }
  await queued('The Variants in the folder could not be read', meetFolder);
}

/** Has the user choose the folder, or allow the game to write into it again; only a press may ask. */
export async function askForVariantsFolder(another: boolean): Promise<void> {
  try {
    await askForFolder(another);
  } catch (error) {
    // E.g. the press was too long ago. The browser keeps the Variants, and the button still asks.
    show({ failure: error instanceof Error ? error.message : String(error) });
    return;
  }
  await queued(NOT_WRITTEN, meetFolder);
}

/** Keeps a Variant in place of the one with its name, and tells whether it is kept. */
export async function keepVariant(variant: Variant): Promise<boolean> {
  askToKeepStorage();
  const done = await queued(NOT_KEPT, async () => {
    await keepAll(new Map([...kept, [variant.name, { variant, folder: null }]]));
    show({ failure: null });
    return true;
  });
  await queued(NOT_WRITTEN, async () => {
    const own = await ownFolder();
    if (own !== null) {
      const { textOfVariant } = await import('../../simulators/variants/variant-text.ts');
      await own.files.write(variantFileName(variant.name), textOfVariant(variant));
      await keepAll(new Map([...kept, [variant.name, { variant, folder: own.name }]]));
    }
  });
  return done === true;
}

/** Deletes a Variant here and in the folder, and tells whether it is gone; it stays where the folder cannot be reached. */
export async function deleteVariant(name: string): Promise<boolean> {
  const done = await queued(`The Variant ${name} could not be deleted`, async () => {
    const own = await ownFolder();
    if (own === null && (kept.get(name)?.folder ?? null) !== null) {
      throw new Error('It lies in the folder, into which the game may not write now.');
    }
    await own?.files.remove(variantFileName(name));
    await keepAll(new Map([...kept].filter(([each]) => each !== name)));
    return true;
  });
  return done === true;
}

const listeningTo = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** What is kept, for a screen that lists it. */
export const useKeptVariants = (): KeptVariants => useSyncExternalStore(listeningTo, () => shown);

/** The same for what is no screen. */
export const keptVariants = (): KeptVariants => shown;
