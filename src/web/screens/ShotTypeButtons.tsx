/**
 * SSIM, Shooter and target, Shot type: one button for each Shot type, with an icon of it before its name, of which the
 * one selected is drawn pressed. A Shot type that the Weapon does not offer is disabled, so that each button keeps its
 * place whatever the Weapon.
 */
import type { ReactNode } from 'react';
import { SHOT_TYPES, SHOT_TYPE_NAMES, type ShotType } from '../../engine/index.ts';

/** A round of ammunition that stands upright, this far from the left and from the top, this wide and this high. */
const round = (x: number, y: number, wide: number, high: number): string =>
  `M${x} ${y + high}V${y + wide}Q${x} ${y} ${x + wide / 2} ${y}Q${x + wide} ${y} ${x + wide} ${y + wide}V${y + high}Z`;

const rounds = (places: readonly (readonly [number, number])[], wide: number, high: number): ReactNode => (
  <path d={places.map(([x, y]) => round(x, y, wide, high)).join('')} fill="currentColor" stroke="none" />
);

/** Each icon in a box of 24 by 24, drawn with lines 2 wide. */
const ICONS: Readonly<Record<ShotType, ReactNode>> = {
  // Not aimed: the shot goes anywhere in a wide cone.
  hipShot: (
    <>
      <path d="M21 4L7 12L21 20" />
      <circle cx="5" cy="12" r="2.6" fill="currentColor" stroke="none" />
    </>
  ),
  // Quick: a flash of lightning.
  snapShot: <path d="M14 2L5 13.5H11L9.5 22L19 10H12.8Z" fill="currentColor" stroke="none" />,
  // Aimed: the cross of a sight.
  aimedShot: (
    <>
      <circle cx="12" cy="12" r="6.5" />
      <path d="M12 2V8M12 16V22M2 12H8M16 12H22" />
    </>
  ),
  // Through a scope: a lens with the cross in it.
  scopedShot: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M15.6 15.6L22 22" strokeWidth="3.2" />
      <path d="M10 5.5V14.5M5.5 10H14.5" strokeWidth="1.5" />
    </>
  ),
  // Three rounds.
  burst: rounds(
    [
      [2.5, 5],
      [9.75, 5],
      [17, 5],
    ],
    4.5,
    14,
  ),
  // Many rounds.
  fullAuto: rounds(
    [
      [2, 2],
      [7.5, 2],
      [13, 2],
      [18.5, 2],
      [2, 13],
      [7.5, 13],
      [13, 13],
      [18.5, 13],
    ],
    3.5,
    9,
  ),
};

export function ShotTypeButtons(props: {
  /** The Shot types the Weapon offers. */
  offered: readonly ShotType[];
  selected: ShotType | null;
  weaponName: string;
  /** What a Shot type sets, as the tooltip of each button. */
  tooltip: string;
  onSelect: (shotType: ShotType) => void;
}) {
  return (
    <div className="ssim-shot-types" role="group" aria-label="Shot type">
      {SHOT_TYPES.map((shotType) => {
        const selected = props.selected === shotType;
        const offered = props.offered.includes(shotType);
        return (
          <button
            key={shotType}
            type="button"
            className={`btn btn-plain${selected ? ' ssim-pressed' : ''}`}
            aria-pressed={selected}
            disabled={!offered}
            title={offered ? props.tooltip : `The ${props.weaponName} does not offer it`}
            data-testid={`ssim-shot-type-${shotType}`}
            data-sound="select"
            onClick={(event) => {
              props.onSelect(shotType);
              event.currentTarget.blur();
            }}
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {ICONS[shotType]}
            </svg>
            {SHOT_TYPE_NAMES[shotType]}
          </button>
        );
      })}
    </div>
  );
}
