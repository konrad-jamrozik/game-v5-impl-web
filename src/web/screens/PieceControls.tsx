/**
 * MAPED, Brushes: the controls that say which of several is put of a kind of Piece, the Variant select and the Quarter
 * turn button, and the small picture of a kind. The Map editor and the Piece catalogue share them (PCAT, Panel).
 */
import { useEffect, useRef, useState } from 'react';
import type { PieceCatalog, PieceKind } from '../../engine/index.ts';
import { QUARTER_TURN_KEY } from '../combat-simulator-v2.ts';
import { PICTURE_HEIGHT, PICTURE_WIDTH, piecePicture } from '../combat-v2/piece-picture.ts';
import { Button } from '../ui.tsx';

/** MAPED, Brushes, Variant: the first option of the select, the kind without a variant. */
export const STANDARD_VARIANT = 'Standard';

/**
 * MAPED, Brushes, Variant: a select of the variants of a kind, by their `name`, after "Standard", the kind without a
 * variant. It is not shown for a kind that has no variant.
 */
export function VariantSelect(props: {
  kind: PieceKind | null;
  variant: string | null;
  testId: string;
  onVariant: (variant: string | null) => void;
}) {
  const { kind } = props;
  if (kind === null || kind.variants.length === 0) {
    return null;
  }
  const held = kind.variants.some((variant) => variant.id === props.variant) ? (props.variant ?? '') : '';
  return (
    <label className="field">
      <span>Variant</span>
      <select
        data-testid={props.testId}
        value={held}
        onChange={(event) => {
          props.onVariant(event.target.value === '' ? null : event.target.value);
          event.currentTarget.blur();
        }}
      >
        <option value="">{STANDARD_VARIANT}</option>
        {kind.variants.map((variant) => (
          <option key={variant.id} value={variant.id}>
            {variant.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * MAPED, Brushes, Quarter turn: a neutral button that turns what is put by a quarter turn clockwise, and that the Z
 * key presses. It holds an arrow and nothing else, which points north while the kind is unturned.
 */
export function QuarterTurnButton(props: { turns: number; testId: string; onTurn: () => void }) {
  return (
    <Button
      testId={props.testId}
      sound="select"
      keyHint={QUARTER_TURN_KEY}
      tooltip="Quarter turn"
      className="quarter-turn"
      onClick={props.onTurn}
    >
      <span className="quarter-turn-arrow" data-turns={props.turns} aria-label="Quarter turn">
        ↑
      </span>
    </Button>
  );
}

/**
 * MAPED, Brushes: the small picture of a kind of Piece in a variant, drawn from its Voxels. It is drawn once it first
 * comes into view, since a list holds every kind of the Game build and shows few of them at a time.
 */
export function PiecePicture(props: { pieces: PieceCatalog; kind: string; variant: string | null }) {
  const place = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = place.current;
    if (seen || element === null) {
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [seen]);
  const picture = seen ? piecePicture(props.pieces, props.kind, props.variant) : null;
  return picture === null ? (
    <span ref={place} className="piece-picture" />
  ) : (
    <img
      className="piece-picture"
      src={picture}
      width={PICTURE_WIDTH / 2}
      height={PICTURE_HEIGHT / 2}
      alt=""
    />
  );
}
