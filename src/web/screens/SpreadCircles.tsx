/**
 * SSIM, Spread and Hit chance, Sights view, and CSIM2, PoV view: what stands over a view seen through the sights of a
 * shooter: a circle of the Spread, a dashed circle of half of it, within which half the shots fall, and a cross at the
 * Aim point. It is drawn in the SVG that its caller lays over the view, in the pixels of it.
 */

/** The half-length of each arm of the cross at the Aim point, in pixels. */
const CROSS = 7;

export function SpreadCircles(props: {
  /** Where the Aim point is seen, from the left and from the top edge of the view. */
  x: number;
  y: number;
  /** How far from the Aim point a shot of the whole Spread and one of half of it are seen. */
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
