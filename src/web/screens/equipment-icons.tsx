/**
 * VIS, Icons: the Damage icon, a sword, and the Armor icon, a shield, as outlines in the colour of the text they mark;
 * and the Ammo short warning. With a `title`, the pointer resting on an icon shows its name.
 */

function Title(props: { title: string | undefined }) {
  return props.title === undefined ? null : <title>{props.title}</title>;
}

export function SwordIcon(props: { title?: string }) {
  return (
    <svg
      className="eq-icon"
      width="13"
      height="13"
      viewBox="0 0 16 16"
      role="img"
      aria-label={props.title ?? 'damage'}
    >
      <Title title={props.title} />
      <path
        d="M13.5 2.5 6 10M13.5 2.5H10.5M13.5 2.5V5.5M3.8 8.8l3.4 3.4M5.5 10.5l-3 3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ArmorIcon(props: { title?: string }) {
  return (
    <svg
      className="eq-icon"
      width="13"
      height="13"
      viewBox="0 0 16 16"
      role="img"
      aria-label={props.title ?? 'armor'}
    >
      <Title title={props.title} />
      <path
        d="M8 1.8 13 3.6v4.1c0 3.1-2.1 5.4-5 6.5-2.9-1.1-5-3.4-5-6.5V3.6z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** EQUIP, Ammo short: the warning icon in Warning, with the numbers in its tooltip. */
export function AmmoWarning(props: { title: string }) {
  return (
    <svg
      className="eq-icon eq-warn"
      width="13"
      height="13"
      viewBox="0 0 16 16"
      role="img"
      aria-label={props.title}
    >
      <title>{props.title}</title>
      <path d="M8 2 15 14H1z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M8 6.5v3.2M8 11.8v.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
