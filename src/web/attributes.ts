/**
 * GUI, Attributes: how the twelve Attributes read on every screen: what each tells of a person, a level as its word, its
 * number, and its colour, and the Attribute in which somebody stands out. Pure presentation; no gameplay rule.
 */
import { ATTRIBUTES, levelWord, type Attribute, type Attributes } from '../engine/index.ts';

/** What each Attribute tells of a person, as every tooltip of it says. */
export const ATTRIBUTE_NOTES: Readonly<Record<Attribute, string>> = {
  toughness: 'How much Health they have.',
  strength: 'How much they carry before it slows them down, and how far they throw.',
  speed: 'How fast they go.',
  endurance: 'How long they can sprint, and how soon they have their breath back.',
  shootingAccuracy: 'How near to where they aim their shots go.',
  throwingAccuracy: 'How near to where they throw something that comes down.',
  meleeSkill: 'How well they strike hand to hand, and how well they ward off such a strike.',
  stealth: 'How near they come before they are noticed, and how little is heard of them.',
  perception: 'From how far they notice and hear an opponent, and how far they see.',
  composure: 'How much fire may come close to them before it has them Ducking.',
  willpower: 'How much loss and fear they bear before they may lose their nerve.',
  reflexes: 'How soon they react, and how fast they turn, raise their weapon, and aim.',
};

/** GUI, Attributes: what the tooltip of a column headed Level says. */
export const AVERAGE_LEVEL_NOTE = 'Average level of the twelve Attributes';

/** ATTR, Attribute levels: a level with one decimal place, rounded down, e.g. "5.2" for 527 hundredths. */
export const levelText = (level: number): string => (Math.floor(level / 10) / 10).toFixed(1);

/** ATTR, Attribute levels: the word for a level of an Attribute, and the level, e.g. "Average 5.2". */
export const levelLine = (attribute: Attribute, level: number): string =>
  `${levelWord(attribute, level)} ${levelText(level)}`;

/** VIS, Colours: the class that gives a level its colour, the same one for every level of its range. */
export type LevelTone = 'level-untrained' | 'level-trained' | 'level-elite' | 'level-legend';

/** VIS, Colours: the levels, in hundredths, from which each colour holds, the highest first. */
const LEVEL_TONES: readonly (readonly [from: number, tone: LevelTone])[] = [
  [1000, 'level-legend'],
  [800, 'level-elite'],
  [400, 'level-trained'],
];

export const levelTone = (level: number): LevelTone =>
  LEVEL_TONES.find(([from]) => level >= from)?.[1] ?? 'level-untrained';

/** GUI, Attributes, Standout Attribute: how far above the Average level of somebody it lies at least, in hundredths. */
const STANDS_OUT = 100;

/** GUI, Attributes: whether a level of somebody stands out from their Average level. */
export const standsOut = (level: number, averageLevel: number): boolean => level - averageLevel >= STANDS_OUT;

/**
 * GUI, Attributes, Standout Attribute: the Attribute of somebody with their highest level, the first of them where
 * several have it, or null while it lies less than a whole level above their Average level.
 */
export function standoutAttribute(person: {
  readonly attributes: Attributes;
  readonly averageLevel: number;
}): Attribute | null {
  let best: Attribute = ATTRIBUTES[0];
  for (const attribute of ATTRIBUTES) {
    if (person.attributes[attribute] > person.attributes[best]) {
      best = attribute;
    }
  }
  return standsOut(person.attributes[best], person.averageLevel) ? best : null;
}
