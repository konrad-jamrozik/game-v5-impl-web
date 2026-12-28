/**
 * CSIM2, Fight, Strain and Attributes: what that part of the Combat panel reads of the selected Combatant: the bars of
 * what the fight has done to them, what follows from their load and their exhaustion, their twelve Attributes, and what
 * the other side knows of them. The values come from the state and from `getTacticalStrain`, and nothing here decides
 * them.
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
import { ATTRIBUTE_NOTES, levelLine } from '../attributes.ts';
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
 * CSIM2, Fight, Strain and Attributes, Bars: the Energy beside their Energy capacity, in Beam, and in Danger while the
 * Combatant is Winded; their Morale damage beside their Nerve threshold, in Text; their Composure damage beside their
 * Ducking threshold, in Warning; and their Stun beside their current Health, in Accent. The bar of a damage is full at
 * its threshold.
 */
export function strainBars(combatant: TacticalCombatant, strain: TacticalStrain): StrainBar[] {
  // Only in a Turn-based Tactical combat has a Combatant a Time left.
  const turnBased = combatant.timeLeft !== undefined;
  return [
    {
      key: 'energy',
      name: 'Energy',
      value: besideMost(combatant.energyHundredths, strain.energyCapacityHundredths),
      explain: `Energy: what they have left for hard exertion right now, beside their Energy capacity. Sprint steps, throws, and Blows take it, and they regain ${hundredthsText(strain.energyRecoveryHundredths)} ${turnBased ? 'for each Time Unit of a Phase without a Sprint step once that has ended' : 'in each Time Unit without a Sprint step'}.${combatant.winded ? ' They are Winded, so they make no Sprint step.' : ''}`,
      width: percentOf(combatant.energyHundredths, strain.energyCapacityHundredths),
      colour: combatant.winded ? 'var(--danger)' : 'var(--beam)',
    },
    {
      key: 'morale',
      name: 'Morale damage',
      value: besideMost(strain.moraleDamageHundredths, strain.nerveThresholdHundredths),
      explain:
        'Morale damage: what they have seen and suffered, beside their Nerve threshold. Their wounds, the fall of others of their side, the first sight of a terrible opponent, and exhaustion do it. Above their Nerve threshold each further Morale damage may have them lose their nerve.',
      width: percentOf(strain.moraleDamageHundredths, strain.nerveThresholdHundredths),
      colour: 'var(--text)',
    },
    {
      key: 'composure',
      name: 'Composure damage',
      value: besideMost(combatant.composureDamageHundredths, strain.duckingThresholdHundredths),
      explain: turnBased
        ? 'Composure damage: how much fire has come close to them since the last Phase of their side started, beside their Ducking threshold. At that they are Ducking at once: they lose their Time left, make no Reaction shot, and have less time in the next Phase of their side. It is gone once that starts.'
        : 'Composure damage: how much fire comes close to them at the moment, beside their Ducking threshold. It widens their Firing cone and slows their steps, has them Ducking at their Ducking threshold, and fades once no fire comes near.',
      width: percentOf(combatant.composureDamageHundredths, strain.duckingThresholdHundredths),
      colour: 'var(--warning)',
    },
    {
      key: 'stun',
      name: 'Stun',
      value: besideMost(combatant.stunHundredths, combatant.healthHundredths),
      explain:
        'Stun: the harm that dazes and does not wound, beside their current Health. They fall Unconscious once their Stun is as much as their current Health.',
      width: 100 * stunShare(combatant),
      colour: 'var(--accent)',
    },
  ];
}

/**
 * CSIM2, Fight, Strain and Attributes, Values: what they carry and what that costs, their exhaustion, how their
 * Composure damage changes their shots and their steps, and the `terror` of one who has any.
 */
export function strainValues(combatant: TacticalCombatant, strain: TacticalStrain): StrainValue[] {
  return [
    {
      key: 'load',
      name: 'Load',
      value: `${besideMost(strain.weightHundredths, strain.carryingCapacityHundredths)} kg`,
      explain: `Load: what their Weapon, their armor, and their Explosives weigh, beside their Carrying capacity. ${strain.paceLeft < 1 ? `It is too much, so they go at ${Math.round(100 * strain.paceLeft)}% of their pace.` : 'Only what is more than that slows them down.'}`,
    },
    {
      key: 'exhaustion',
      name: 'Exhaustion',
      value: tenthsText(combatant.exhaustionHundredths),
      explain:
        'Exhaustion: what the whole fight has taken out of them, which no rest in the fight brings back. Above what costs them nothing, it lowers their Energy recovery and does Morale damage.',
    },
    {
      key: 'spread-factor',
      name: 'Spread factor',
      value: factorText(strain.spreadFactor),
      explain: 'Spread factor: what their Composure damage multiplies their Firing cone by.',
    },
    {
      key: 'step-factor',
      name: 'Step factor',
      value: factorText(strain.stepFactor),
      explain: 'Step factor: what their Composure damage multiplies the time of their Steps by.',
    },
    ...(combatant.terror === 0
      ? []
      : [
          {
            key: 'terror',
            name: 'Terror',
            value: String(combatant.terror),
            explain: 'Terror: the Morale damage that the first sight of them does to each opponent.',
          },
        ]),
  ];
}

/**
 * CSIM2, Fight, Strain and Attributes, Attributes: the twelve Attributes in the order of their table: the physical
 * ones, the Combat skills, and those of the mind and the senses, four of each, e.g. "Average 5.2".
 */
export const attributeValues = (combatant: TacticalCombatant): StrainValue[] =>
  ATTRIBUTES.map((attribute) => ({
    key: attribute,
    name: ATTRIBUTE_NAMES[attribute],
    value: levelLine(attribute, combatant.attributes[attribute]),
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
    : `The ${other} has no Contact of them`;
}
