/**
 * CSIM2, Symbols and Fight: what the strain of a fight shows of a Combatant at a glance: the symbol and the tag of what
 * holds it back, and its Strain bars. How it is strained comes from the state and from `getTacticalStrain`.
 */
import {
  UNNERVED_NAMES,
  isDucking,
  type TacticalCombatant,
  type TacticalStrain,
} from '../../engine/index.ts';
import type { FigureStrip, HeldBack, SymbolColour } from './symbols.ts';

/** CSIM2, Symbols: the D key presses the Strain bars checkbox. */
export const STRAIN_BARS_KEY = 'D';

/** What holds a Combatant back, as the Glossaries name it. */
export const HELD_BACK_NAMES: Readonly<Record<HeldBack, string>> = {
  ducking: 'Ducking',
  reloading: 'Reloading',
  ...UNNERVED_NAMES,
  unconscious: 'Unconscious',
};

/** CSIM2, Symbols: the colour of the symbol of each, and of its tag. */
export const HELD_BACK_COLOURS: Readonly<Record<HeldBack, SymbolColour>> = {
  ducking: 'warning',
  reloading: 'warning',
  freezing: 'danger',
  fleeing: 'danger',
  firingWildly: 'danger',
  unconscious: 'text',
};

/**
 * CSIM2, Symbols: what holds a Combatant back, which stands in place of its Task: it is Unconscious, it is Unnerved, by
 * what it then does, it makes a Refill, or it is Ducking. Null for one that none of them holds back.
 */
export function heldBackOf(
  combatant: Pick<TacticalCombatant, 'condition' | 'unconscious' | 'unnerved' | 'ducking' | 'action'>,
): HeldBack | null {
  if (combatant.condition !== 'ableToFight') {
    return combatant.condition === 'incapacitated' && combatant.unconscious ? 'unconscious' : null;
  }
  if (combatant.unnerved !== null) {
    return combatant.unnerved.kind;
  }
  return combatant.action?.kind === 'refill' ? 'reloading' : isDucking(combatant) ? 'ducking' : null;
}

/**
 * CSIM2, Fight, Combatants: what the row of a Combatant Able to fight reads in place of its Task while it is held back:
 * "Ducking" or "Reloading" in Warning, or what it does while it is Unnerved, e.g. "Fleeing", in Danger. Null while it is
 * not.
 */
export function heldBackTag(
  combatant: TacticalCombatant,
): { readonly text: string; readonly tone: 'warning' | 'bad' } | null {
  const held = combatant.condition === 'ableToFight' ? heldBackOf(combatant) : null;
  return held === null
    ? null
    : { text: HELD_BACK_NAMES[held], tone: HELD_BACK_COLOURS[held] === 'warning' ? 'warning' : 'bad' };
}

/** CSIM2, Symbols, Strain bars: the Energy of a Combatant has a bar while it is below this share of its capacity. */
export const ENERGY_SHOWN_BELOW = 0.9;

/** The share that a Stun is of the current Health of a Combatant, at which they fall Unconscious. */
export const stunShare = (
  combatant: Pick<TacticalCombatant, 'stunHundredths' | 'healthHundredths'>,
): number =>
  combatant.healthHundredths <= 0 ? 0 : Math.min(1, combatant.stunHundredths / combatant.healthHundredths);

/**
 * CSIM2, Symbols, Strain bars: the bars of a Combatant from the top down, each only while it tells something: their
 * Energy while that is below 90% of their Energy capacity, in Beam, and in Danger while they are Winded; their Morale
 * damage beside their Nerve threshold, in Text; their Composure damage beside their Ducking threshold, in Warning; and
 * their Stun, beside their current Health, in Accent. One who is Unconscious has the bar of their Stun alone, and one
 * otherwise not Able to fight has none.
 */
export function strainStrips(
  combatant: TacticalCombatant,
  strain: TacticalStrain | undefined,
): FigureStrip[] {
  const stunned: FigureStrip[] =
    combatant.stunHundredths > 0 ? [{ share: stunShare(combatant), colour: 'accent' }] : [];
  if (combatant.condition !== 'ableToFight') {
    return heldBackOf(combatant) === 'unconscious' ? stunned : [];
  }
  const strips: FigureStrip[] = [];
  if (strain !== undefined) {
    const energy =
      strain.energyCapacityHundredths <= 0 ? 1 : combatant.energyHundredths / strain.energyCapacityHundredths;
    if (energy < ENERGY_SHOWN_BELOW || combatant.winded) {
      strips.push({ share: Math.min(1, energy), colour: combatant.winded ? 'danger' : 'beam' });
    }
    const morale = strain.moraleDamageHundredths / strain.nerveThresholdHundredths;
    if (morale > 0) {
      strips.push({ share: Math.min(1, morale), colour: 'text' });
    }
    const composure = combatant.composureDamageHundredths / strain.duckingThresholdHundredths;
    if (composure > 0) {
      strips.push({ share: Math.min(1, composure), colour: 'warning' });
    }
  }
  return [...strips, ...stunned];
}
