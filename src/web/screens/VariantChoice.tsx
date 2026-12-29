/**
 * MENU, The Variant that is tried: the choice that every simulator shows in its row of controls: the game as it is, or one
 * of the Variants, and the button that opens what is otherwise in it. It holds for every simulator.
 */
import { useEffect, useState } from 'react';
import type { RulesVariant } from '../../engine/index.ts';
import { isPlayedAlike, variantLines, type Variant } from '../../simulators/variants/variant.ts';
import { notify } from '../store.ts';
import { Button, letGo } from '../ui.tsx';
import { openKeptVariants, useKeptVariants } from '../variants/kept-variants.ts';
import { tryVariant, useTried } from '../variants/tried.ts';
import { VariantDialog } from './VariantDialog.tsx';

/** The game as it is, among the choices of the list; no Variant has such a name. */
const THE_GAME = '';

const optionOf = (variant: Variant, isKept: boolean) => (
  <option key={variant.name} value={variant.name} title={variantLines(variant).join('\n')}>
    {isKept ? variant.name : `${variant.name} (not kept)`}
  </option>
);

export function VariantChoice({
  fight,
}: {
  /**
   * What the rules read of the Variant with which the fight that shows is fought, or null for the game as it is; left out
   * where no fight shows.
   */
  fight?: RulesVariant | null | undefined;
}) {
  const { chosen, unkept, rules, refused } = useTried();
  const { variants, unread } = useKeptVariants();
  const [open, setOpen] = useState(false);
  // Whoever writes one into the folder meanwhile finds it in the list once the page is looked at again.
  useEffect(() => {
    const read = () => {
      void openKeptVariants();
    };
    read();
    window.addEventListener('focus', read);
    return () => {
      window.removeEventListener('focus', read);
    };
  }, []);
  const choose = (name: string) => {
    const refusal = tryVariant([...unkept, ...variants].find((variant) => variant.name === name) ?? null);
    if (refusal !== null) {
      notify('error', refusal);
    }
  };
  return (
    <div className="variant-choice" data-testid="variant-choice" data-variant={chosen?.name ?? ''}>
      <select
        aria-label="Variant"
        className={chosen === null ? undefined : 'variant-tried'}
        title={
          chosen === null
            ? 'Everything that begins from now on is played as the game is. A Variant plays it with other values, or with a Cheat, on every simulator'
            : variantLines(chosen).join('\n')
        }
        data-testid="variant-select"
        value={chosen?.name ?? THE_GAME}
        onChange={(event) => {
          choose(event.target.value);
          letGo(event);
        }}
      >
        <option value={THE_GAME}>The game as it is</option>
        {unkept.map((variant) => optionOf(variant, false))}
        {variants.map((variant) => optionOf(variant, true))}
        {unread.map(({ name, why }) => (
          <option key={`${name}.yaml`} value={`${name}.yaml`} title={why} disabled>
            {name} (cannot be read)
          </option>
        ))}
      </select>
      <div className="variant-choice-line">
        <Button
          testId="variant-open"
          tooltip="Other values and Cheats for every simulator, and keeping them as a Variant"
          onClick={() => {
            setOpen(true);
          }}
        >
          Variant
        </Button>
        {refused === null ? null : (
          <span className="tone-bad" title={refused} data-testid="variant-refused">
            {refused}
          </span>
        )}
        {fight === undefined || isPlayedAlike(fight, rules) ? null : (
          <span
            className="tone-warning"
            title="The fight that shows goes on with that with which it began. The next one is fought with what is chosen here"
            data-testid="variant-of-fight"
          >
            This fight: {fight?.name ?? 'the game as it is'}
          </span>
        )}
      </div>
      {open ? (
        <VariantDialog
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
