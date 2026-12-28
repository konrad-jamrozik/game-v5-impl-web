/** GUI, Attributes: a level as a number in its colour, and all twelve levels of a person in one line. */
import { ATTRIBUTES, ATTRIBUTE_ABBREVIATIONS, ATTRIBUTE_NAMES, type Attributes } from '../engine/index.ts';
import { ATTRIBUTE_NOTES, levelText, levelTone, standsOut } from './attributes.ts';

/**
 * GUI, Attributes: a level with one decimal place in the colour of its range; bold where it stands out from the Average
 * level of its person, which is left out where the level is that Average level itself.
 */
export function LevelFigure(props: { level: number; averageLevel?: number }) {
  const { level, averageLevel } = props;
  const out = averageLevel !== undefined && standsOut(level, averageLevel);
  return (
    <span className={`figure ${levelTone(level)}${out ? ' level-standout' : ''}`}>{levelText(level)}</span>
  );
}

/** GUI, Attributes: the twelve levels of a person one after another, each after the abbreviation of its Attribute. */
export function LevelLine(props: {
  person: { readonly attributes: Attributes; readonly averageLevel: number };
}) {
  const { attributes, averageLevel } = props.person;
  return (
    <span className="level-line">
      {ATTRIBUTES.map((attribute) => (
        <span key={attribute} title={`${ATTRIBUTE_NAMES[attribute]}: ${ATTRIBUTE_NOTES[attribute]}`}>
          <span className="level-line-name">{ATTRIBUTE_ABBREVIATIONS[attribute]}</span>
          <LevelFigure level={attributes[attribute]} averageLevel={averageLevel} />
        </span>
      ))}
    </span>
  );
}
