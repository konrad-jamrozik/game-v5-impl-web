/**
 * SSIM, Firing cone and Hit chance, Sights view, and CSIM2, PoV view: what stands over a view seen through the sights of a
 * shooter: a circle of the Firing cone, a dashed circle of half of it, within which half the shots fall, and a cross at the
 * Aim point. It is drawn in the SVG that its caller lays over the view, in the pixels of it.
 */

/** The half-length of each arm of the cross at the Aim point, in pixels. */
const CROSS = 7;

export function SpreadCircles(props: {
  /** Where the Aim point is seen, from the left and from the top edge of the view. */
  x: number;
  y: number;
  /** How far from the Aim point a shot at the edge of the Firing cone and one at half of it are seen. */
  spread: number;
  half: number;
}) {
  const { x, y, spread, half } = props;
  return (
    <>
      <circle className="spread-circle" cx={x} cy={y} r={spread} />
      <circle className="spread-half" cx={x} cy={y} r={half} />
      <path
        className="aim-cross"
        d={`M ${x - CROSS} ${y} H ${x + CROSS} M ${x} ${y - CROSS} V ${y + CROSS}`}
      />
    </>
  );
}

/** How far a label of the Aim circles stands from its circle, and at least from the edges of the view, in pixels. */
const LABEL_GAP = 5;
const LABEL_EDGE = 12;
/** About how wide such a label is, in pixels, e.g. "Start 10.4°". */
const LABEL_WIDE = 66;

/**
 * CSIM2, PoV view, Aim circles: around the circle of the present Firing cone that of the one as the Aim started and that
 * of the one its first Fire will have, each labelled, and so is the present one. The labels stand over, beside, and
 * under their circles, so that they never lie over one another, and within the view where a circle reaches past it.
 */
export function AimCircles(props: {
  x: number;
  y: number;
  /** The size of the view, in pixels. */
  width: number;
  height: number;
  /** How far from the Aim point a shot of a Firing cone in degrees is seen. */
  radiusOf: (spread: number) => number;
  /** The Firing cones, in degrees; the first is null where the Tactical combat does not hold it. */
  start: number | null;
  now: number;
  fire: number;
}) {
  const { x, y, width, height, radiusOf, start, now, fire } = props;
  const text = (name: string, spread: number): string => `${name} ${spread.toFixed(1)}°`;
  return (
    <>
      {start === null ? null : (
        <>
          <circle className="spread-start" cx={x} cy={y} r={radiusOf(start)} />
          <text
            className="spread-label spread-label-start"
            textAnchor="middle"
            x={x}
            y={Math.max(LABEL_EDGE, y - radiusOf(start) - LABEL_GAP)}
          >
            {text('Start', start)}
          </text>
        </>
      )}
      <text
        className="spread-label"
        dominantBaseline="middle"
        x={Math.min(width - LABEL_WIDE, x + radiusOf(now) + LABEL_GAP)}
        y={y}
      >
        {text('Now', now)}
      </text>
      <circle className="spread-fire" cx={x} cy={y} r={radiusOf(fire)} />
      <text
        className="spread-label spread-label-fire"
        textAnchor="middle"
        x={x}
        y={Math.min(height - LABEL_GAP, y + radiusOf(now) + LABEL_EDGE + LABEL_GAP)}
      >
        {text('Fire', fire)}
      </text>
    </>
  );
}
