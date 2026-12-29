/**
 * MENU, The Variant that is tried: the one choice that holds for every simulator, which the Global configuration keeps, so
 * that it still holds after the page was loaded again. The game itself is never played with it.
 */
import { deepEqual, type RulesVariant } from '../../engine/index.ts';
import { refusalOf, rulesVariantOf, type Changes, type Variant } from '../../simulators/variants/variant.ts';
import { resetSetting, setSetting, settingValue, snapshot, useSnapshot } from '../store.ts';
import {
  deleteVariant,
  keepVariant,
  keptVariants,
  useKeptVariants,
  type KeptVariants,
} from './kept-variants.ts';
import {
  NOTHING_TRIED,
  changedTo,
  keptAs,
  settled,
  textOfTried,
  triedOf,
  trying,
  type Tried,
} from './tried-variant.ts';

const TRIED_SETTING = 'triedVariant';

interface TriedShown extends Tried {
  /** What the rules read of the Variant that is tried; null where they find nothing in it, or none is. */
  readonly rules: RulesVariant | null;
  /** Why the one that was chosen is not played, e.g. since its file was changed; null where it is. */
  readonly refused: string | null;
}

let last: { readonly text: unknown; readonly kept: readonly Variant[]; readonly shown: TriedShown } = {
  text: '',
  kept: [],
  shown: { ...NOTHING_TRIED, rules: null, refused: null },
};

/** What the text of the setting comes to beside what is kept. What did not change stays the very same object. */
function shownOf(text: unknown, { read, variants: kept }: KeptVariants): TriedShown {
  if (last.text !== text || last.kept !== kept) {
    const before = last.shown;
    // Until the list of those that are kept is read, nobody knows which of them are.
    const { chosen, unkept } = read ? settled(triedOf(text), kept) : triedOf(text);
    let shown: TriedShown;
    if (deepEqual(chosen, before.chosen)) {
      shown = { ...before, unkept, refused: null };
    } else {
      const refusal = chosen === null ? null : refusalOf(chosen);
      shown =
        chosen === null || refusal === null
          ? { chosen, unkept, rules: rulesVariantOf(chosen ?? undefined) ?? null, refused: null }
          : {
              chosen: null,
              unkept,
              rules: null,
              refused: `${chosen.name} is not tried any more: ${refusal}`,
            };
    }
    last = { text, kept, shown };
  }
  return last.shown;
}

/** The Variant that is tried, for a screen. */
export function useTried(): TriedShown {
  const { configuration } = useSnapshot();
  return shownOf(settingValue(configuration, TRIED_SETTING), useKeptVariants());
}

/** The same for what is no screen. */
export const triedNow = (): TriedShown =>
  shownOf(settingValue(snapshot().configuration, TRIED_SETTING), keptVariants());

/** Has everything that begins from now on be played as `next` says; or changes nothing, and tells what is wrong with it. */
function tryNow(next: Tried): string | null {
  const refusal = next.chosen === null ? null : refusalOf(next.chosen);
  if (refusal === null) {
    const text = textOfTried(next);
    void (text === '' ? resetSetting(TRIED_SETTING) : setSetting(TRIED_SETTING, text));
  }
  return refusal;
}

/** Tries a Variant, or, with null, the game as it is; or tells why the game cannot be played with it. */
export function tryVariant(variant: Variant | null): string | null {
  const problem = tryNow(trying(triedNow(), variant, keptVariants().variants));
  return problem === null
    ? null
    : `The game cannot be played with ${variant?.name ?? 'its own values'}: ${problem}`;
}

/** Tries other changes in place of those of the Variant that is tried; or tells what is wrong with them. */
export const tryChanges = (changes: Changes): string | null =>
  tryNow(changedTo(triedNow(), changes, keptVariants().variants));

/** Keeps the Variant that is tried under a name, with why it was made, and tells whether it is kept. */
export async function keepTried(name: string, why: string): Promise<boolean> {
  const { chosen } = triedNow();
  if (chosen === null) {
    return false;
  }
  const kept = { ...chosen, name, why };
  const done = await keepVariant(kept);
  if (done) {
    tryNow(keptAs(triedNow(), chosen, kept));
  }
  return done;
}

/** Deletes the Variant that is tried from those that are kept, and tries the game as it is. */
export async function deleteTried(): Promise<void> {
  const { chosen } = triedNow();
  if (chosen !== null) {
    tryVariant(null);
    if (!(await deleteVariant(chosen.name))) {
      tryVariant(chosen);
    }
  }
}
