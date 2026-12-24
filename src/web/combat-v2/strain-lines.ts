/**
 * CSIM2, Fight, Strain and Attributes: what that part of the Combat panel reads of the selected Combatant: the bars of
 * what the fight has done to it, what follows from its load and its exhaustion, its twelve Attributes, and what the
 * other side knows of it. The values come from the state and from `getTacticalStrain`, and nothing here decides them.
 */
import {
  ATTRIBUTES,
  ATTRIBUTE_NAMES,
  SIDE_NAMES,
  otherSide,
  rulesTimeOf,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalStrain,
} from '../../engine/index.ts';
import { ATTRIBUTE_NOTES } from './archetypes.ts';
import { ableToFight, hundredthsText, tileName, wholeTimeUnits } from './combat-model.ts';
import { stunShare } from './held-back.ts';

/** One value of the part: its name, how it reads, and, as the tooltip of both, what it is. */
export interface StrainValue {
  readonly key: string;
  readonly name: string;
  readonly value: string;
  readonly explain: string;
}

/** One bar of the part: a value with how much of its bar is filled, in percent, and in which colour. */
export interface StrainBar extends StrainValue {
  readonly width: number;
  readonly colour: string;
}

/** A value in hundredths with one decimal place, rounded down, e.g. 6158 as "61.5". */
const tenthsText = (hundredths: number): string => (Math.floor(hundredths / 10) / 10).toFixed(1);

/** What there is of an amount beside the most of it, e.g. "61.5 / 100". */
const besideMost = (hundredths: number, most: number): string =>
  `${tenthsText(hundredths)} / ${most % 100 === 0 ? most / 100 : tenthsText(most)}`;

const factorText = (factor: number): string => `×${factor.toFixed(2)}`;

const percentOf = (part: number, whole: number): number =>
  whole <= 0 ? 0 : Math.max(0, Math.min(100, (100 * part) / whole));

/**
 * CSIM2, Fight, Strain and Attributes, Bars: the Energy beside its Energy capacity, in Beam, and in Danger while the
 * Combatant is Winded; its Morale beside its Maximum Morale, in Text; its Suppression, in Warning; and its Stun beside
 * its current health, in Accent.
 */
export function strainBars(combatant: TacticalCombatant, strain: TacticalStrain): StrainBar[] {
  // Only in a Turn-based Tactical combat has a Combatant a Time left.
  const turnBased = combatant.timeLeft !== undefined;
  return [
    {
      key: 'energy',
      name: 'Energy',
      value: besideMost(combatant.energyHundredths, strain.energyCapacityHundredths),
      explain: `Energy: what it has left for hard exertion right now, beside its Energy capacity. Steps, throws, and Blows take it, and it regains ${hundredthsText(strain.energyRecoveryHundredths)} ${turnBased ? 'for each Time Unit of a Phase once that has ended' : 'in each Time Unit'}.${combatant.winded ? ' It is Winded, so it makes no Sprint step.' : ''}`,
      width: percentOf(combatant.energyHundredths, strain.energyCapacityHundredths),
      colour: combatant.winded ? 'var(--danger)' : 'var(--beam)',
    },
    {
      key: 'morale',
      name: 'Morale',
      value: besideMost(combatant.moraleHundredths, strain.maximumMoraleHundredths),
      explain:
        'Morale: how willing it is to fight on, beside its Maximum Morale. Its wounds, the fall of others of its side, and the first sight of a terrible opponent take it. Once a loss leaves it low, each further loss may have it lose its nerve.',
      width: percentOf(combatant.moraleHundredths, 10_000),
      colour: 'var(--text)',
    },
    {
      key: 'suppression',
      name: 'Suppression',
      value: tenthsText(combatant.suppressionHundredths),
      explain: turnBased
        ? 'Suppression: how much the fire of its opponents has pressed on it since the last Phase of its side started, from 0 to 100. Much of it has it Ducking at once: it loses its Time left, makes no Reaction shot, and has less time in the next Phase of its side. It is gone once that starts.'
        : 'Suppression: how much the fire of its opponents presses on it at the moment, from 0 to 100. It spoils its shots and slows its steps, at its worst has it Ducking, and fades once no fire comes near.',
      width: percentOf(combatant.suppressionHundredths, 10_000),
      colour: 'var(--warning)',
    },
    {
      key: 'stun',
      name: 'Stun',
      value: besideMost(combatant.stunHundredths, combatant.healthHundredths),
      explain:
        'Stun: the harm that dazes and does not wound, beside its current health. It falls Unconscious once its Stun is as much as its current health.',
      width: 100 * stunShare(combatant),
      colour: 'var(--accent)',
    },
  ];
}

/**
 * CSIM2, Fight, Strain and Attributes, Values: what it carries and what that costs, its exhaustion, how its Suppression
 * changes its shots and its steps, and the `terror` of one that has any.
 */
export function strainValues(combatant: TacticalCombatant, strain: TacticalStrain): StrainValue[] {
  return [
    {
      key: 'relative-load',
      name: 'Relative Load',
      value: hundredthsText(strain.relativeLoadHundredths),
      explain: `Relative Load: how much of what it can carry with ease it carries, which makes every exertion take more Energy. It carries ${tenthsText(strain.weightHundredths)} kg: its Weapon, its armor, and its Explosives.`,
    },
    {
      key: 'exhaustion',
      name: 'Exhaustion',
      value: tenthsText(combatant.exhaustionHundredths),
      explain:
        'Exhaustion: what the whole fight has taken out of it, which no rest in the fight brings back. Above what costs it nothing, it lowers its Energy recovery and its Maximum Morale.',
    },
    {
      key: 'spread-factor',
      name: 'Spread factor',
      value: factorText(strain.spreadFactor),
      explain: 'Spread factor: what its Suppression multiplies the Spread of its shots by.',
    },
    {
      key: 'step-factor',
      name: 'Step factor',
      value: factorText(strain.stepFactor),
      explain: 'Step factor: what its Suppression multiplies the time of its Steps by.',
    },
    ...(combatant.terror === 0
      ? []
      : [
          {
            key: 'terror',
            name: 'Terror',
            value: String(combatant.terror),
            explain: 'Terror: the Morale that its first sight takes from each opponent.',
          },
        ]),
  ];
}

/**
 * CSIM2, Fight, Strain and Attributes, Attributes: the twelve Attributes in the order of their table: the physical
 * ones, those of what a Combatant has learned for a fight, and those of its mind and its senses, four of each.
 */
export const attributeValues = (combatant: TacticalCombatant): StrainValue[] =>
  ATTRIBUTES.map((attribute) => ({
    key: attribute,
    name: ATTRIBUTE_NAMES[attribute],
    value: String(combatant.attributes[attribute]),
    explain: ATTRIBUTE_NOTES[attribute],
  }));

/**
 * CSIM2, Fight, Strain and Attributes, Known: what the other side knows of a Combatant, e.g. "Spotted by the Enemies'
 * side", "Contact of the Enemies' side: seen at (12, 7), 14 TU ago", or "The Enemies' side has no Contact of it". Null
 * for one that is not Able to fight and of which the other side has no Contact.
 */
export function knownLine(state: TacticalCombatState, combatant: TacticalCombatant): string | null {
  const other = SIDE_NAMES[otherSide(combatant.side)];
  const { contact } = combatant;
  if (contact !== null) {
    const ago = wholeTimeUnits(Math.max(0, rulesTimeOf(state) - contact.at));
    return `Contact of the ${other}: ${contact.by === 'saw' ? 'seen' : 'heard'} at ${tileName(contact.tile)}, ${ago} TU ago`;
  }
  if (!ableToFight(combatant)) {
    return null;
  }
  return combatant.spotted
    ? state.plainView
      ? `Spotted by the ${other}, in Plain view`
      : `Spotted by the ${other}`
    : `The ${other} has no Contact of it`;
}
