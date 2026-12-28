/**
 * VIS, Attribute icons: the icon of each Attribute. Beside a name it is a line drawing in the colour of the text; on a
 * badge, whose fill may have any colour, it is the symbol of a Standout Attribute in light ink with a dark outline.
 */
import { ATTRIBUTE_NAMES, type Attribute } from '../engine/index.ts';

/** The light ink and the dark outline of what a badge draws, so that it reads on every tint. */
export const INK = '#f4f1e8';
export const OUTLINE = '#0d0d0b';

/** The outline of an eye, which Stealth strikes through and to which Perception adds a pupil. */
const EYE = 'M2 12c3-4.5 6-6.5 10-6.5s7 2 10 6.5c-3 4.5-6 6.5-10 6.5S5 16.5 2 12';

/** Each icon as the path of its lines on a square of 24 units. */
const PATHS: Readonly<Record<Attribute, string>> = {
  // A heart.
  toughness: 'M12 20.5C5.5 15.5 3 12.5 3 9a4.5 4.5 0 0 1 9-1.2A4.5 4.5 0 0 1 21 9c0 3.5-2.5 6.5-9 11.5z',
  // A barbell.
  strength: 'M3 9v6M6 6.5v11M6 12h12M18 6.5v11M21 9v6',
  // An arrow head with lines behind it.
  speed: 'M3 7.5h7M2 12h9M3 16.5h7M14 6l6 6-6 6',
  // A pulse.
  endurance: 'M2 12.5h4.5L9 6l4 12 3-7.5 1.5 2H22',
  // A reticle.
  shootingAccuracy: 'M12 2v5M12 17v5M2 12h5M17 12h5M12 5.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 1 0 0-13',
  // A grenade.
  throwingAccuracy: 'M8 10.5h6l2.5 3v4L13.5 21h-5L6 17.5v-4zM9 10.5V7h4v3.5M13 7h3.5l2.5 4',
  // A knife.
  meleeSkill: 'M4 20l4-4M6 13.5l4.5 4.5M8.5 15L19.5 4c.8 4-1.5 8-7.5 13',
  stealth: `${EYE}M4 20L20 4`,
  perception: `${EYE}M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6`,
  // Two level lines that stand still.
  composure: 'M5 4h14M5 20h14M8 4.5v15M12 4.5v15M16 4.5v15',
  // A flame.
  willpower: 'M12 2.5c1 4 6 6 6 11.5a6 6 0 0 1-12 0c0-3 2-4 2-6.5 2 1 2.5 2 2.5 3.5 1.5-2 2-5 1.5-8.5z',
  // A bolt.
  reflexes: 'M13 2.5L5 14h6l-1 7.5L18.5 10h-6z',
};

/** VIS, Attribute icons: the icon of an Attribute beside a name, with the name of the Attribute as its tooltip. */
export function AttributeIcon(props: { attribute: Attribute }) {
  return (
    <svg
      className="attribute-icon"
      viewBox="0 0 24 24"
      role="img"
      aria-label={ATTRIBUTE_NAMES[props.attribute]}
    >
      <title>{ATTRIBUTE_NAMES[props.attribute]}</title>
      <path d={PATHS[props.attribute]} />
    </svg>
  );
}

/** COMPV, Articles about an Attribute: the icon of an Attribute as Article art, on a square of 100 units. */
export function AttributeArt(props: { attribute: Attribute }) {
  return <path transform="translate(2 2) scale(4)" strokeWidth={0.55} d={PATHS[props.attribute]} />;
}

/** VIS, Attribute icons: the symbol of a Standout Attribute within the drawing of a badge, placed by `transform`. */
export function AttributeSymbol(props: { attribute: Attribute; transform: string }) {
  const d = PATHS[props.attribute];
  return (
    <g transform={props.transform} fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={d} stroke={OUTLINE} strokeWidth={5} />
      <path d={d} stroke={INK} strokeWidth={2.3} />
    </g>
  );
}
