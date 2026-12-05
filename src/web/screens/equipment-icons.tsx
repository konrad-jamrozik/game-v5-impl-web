/**
 * VIS, Icons: the Damage icon, a sword, the Armor icon, a shield, and the Health icon, a heart, as outlines in the colour
 * of the text they mark; the Out of Ammo icon; and the Ammo short warning. With a `title`, the pointer resting on an
 * icon shows its name.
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

/** VIS, Icons: the Health icon, a heart. */
export function HealthIcon(props: { title?: string }) {
  return (
    <svg
      className="eq-icon"
      width="13"
      height="13"
      viewBox="0 0 16 16"
      role="img"
      aria-label={props.title ?? 'health'}
    >
      <Title title={props.title} />
      <path
        d="M8 13.6 2.9 8.7C1.4 7.2 1.5 4.8 3.1 3.6 4.6 2.5 6.7 2.8 8 4.3c1.3-1.5 3.4-1.8 4.9-.7 1.6 1.2 1.7 3.6.2 5.1z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * VIS, Icons: the Out of Ammo icon, an empty cartridge struck through, in Warning, with the Fallback Weapon and the
 * AmmoType that ran out in its tooltip.
 */
export function OutOfAmmoIcon(props: { title: string; testId?: string }) {
  return (
    <svg
      className="eq-icon eq-warn"
      width="13"
      height="13"
      viewBox="0 0 16 16"
      role="img"
      aria-label={props.title}
      data-testid={props.testId}
    >
      <title>{props.title}</title>
      <path
        d="M6 6.2C6 4.2 7 2.6 8 1.8c1 .8 2 2.4 2 4.4V14H6z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M6 7h4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2.5 13.5 13.5 2.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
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
