/**
 * AVIEW, Agent details, Stats, and COMPV, Articles about an Attribute: what an Attribute comes to in numbers, in words
 * that need no table of units. Where a Stat sets two people against each other, the other one has the level that the
 * engine works it out against, which is the level of an Average professional.
 */
import type { Attribute, AttributeStats } from '../engine/index.ts';
import { groupDigits } from './format.ts';

export interface StatLine {
  /** The canonical name of the Stat. */
  readonly name: string;
  /** What it comes to, with a percent sign where it is a share. */
  readonly value: string;
  /** What the value counts, or what it is a share of, e.g. "Tiles per Time Unit". */
  readonly unit: string;
}

/** A number rounded down to as many decimal places as given, without zeros at its end. */
const downTo = (value: number, places: number): string => {
  const factor = 10 ** places;
  return groupDigits(Math.floor(value * factor + 1e-6) / factor);
};

/** A number held in hundredths, with up to one decimal place, or as many as given. */
const ofHundredths = (hundredths: number, places = 1): string => downTo(hundredths / 100, places);

/** The Stats that an Attribute gives, out of all those of a person. */
export function statLines(attribute: Attribute, stats: AttributeStats): readonly StatLine[] {
  switch (attribute) {
    case 'toughness':
      return [{ name: 'Health', value: ofHundredths(stats.health), unit: 'points' }];
    case 'strength':
      return [
        { name: 'Carrying capacity', value: ofHundredths(stats.carryingCapacity), unit: 'kg' },
        { name: 'Throw range', value: ofHundredths(stats.throwRange), unit: 'Tiles' },
      ];
    case 'speed':
      return [
        { name: 'Standard pace', value: ofHundredths(stats.standardPace, 3), unit: 'Tiles per Time Unit' },
        { name: 'Sprint pace', value: ofHundredths(stats.sprintPace, 3), unit: 'Tiles per Time Unit' },
      ];
    case 'endurance':
      return [
        { name: 'Energy capacity', value: ofHundredths(stats.energyCapacity), unit: 'points' },
        {
          name: 'Energy recovery',
          value: ofHundredths(stats.energyRecovery, 2),
          unit: 'points per Time Unit, but none in Sprint steps',
        },
      ];
    case 'shootingAccuracy':
      return [
        {
          name: 'Firing cone',
          value: `${downTo(stats.firingCone * 100, 1)}%`,
          unit: "of the Weapon's Spread",
        },
      ];
    case 'throwingAccuracy':
      return [
        {
          name: 'Throw scatter',
          value: `${ofHundredths(stats.throwScatter * 100)}%`,
          unit: 'of the distance',
        },
      ];
    case 'meleeSkill':
      return [
        {
          name: 'Strike chance',
          value: `${downTo(stats.strikeChance / 10, 1)}%`,
          unit: 'against somebody of level 5',
        },
      ];
    case 'stealth':
      return [
        {
          name: 'Noticing distance',
          value: ofHundredths(stats.noticedFrom),
          unit: 'Tiles for an observer of level 5',
        },
        { name: 'Noise', value: ofHundredths(stats.heardFrom), unit: 'Tiles for a listener of level 5' },
      ];
    case 'perception':
      return [
        {
          name: 'Noticing distance',
          value: ofHundredths(stats.noticesFrom),
          unit: 'Tiles for somebody of level 5',
        },
        { name: 'Sight range', value: groupDigits(stats.sightRange), unit: 'Tiles' },
        { name: 'Hiding distance', value: ofHundredths(stats.hidingDistance), unit: 'Tiles' },
      ];
    case 'composure':
      return [
        {
          name: 'Ducking threshold',
          value: ofHundredths(stats.duckingThreshold),
          unit: 'points of Composure damage',
        },
      ];
    case 'willpower':
      return [
        {
          name: 'Nerve threshold',
          value: ofHundredths(stats.nerveThreshold),
          unit: 'points of Morale damage',
        },
      ];
    case 'reflexes':
      return [
        { name: 'Reaction time', value: groupDigits(stats.reactionTime), unit: 'Ticks' },
        {
          name: 'Handling time',
          value: `${downTo(stats.handlingTime * 100, 1)}%`,
          unit: "of the Weapon's times",
        },
      ];
  }
}
