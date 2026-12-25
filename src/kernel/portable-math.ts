/**
 * DETERM, Scope of the guarantee: the functions of `Math` whose last digit each machine may round in its own way, e.g.
 * `Math.sin`, written out by additions, multiplications, divisions, and square roots alone, which every machine rounds
 * alike. So a Tactical combat is the same fight in Node and in every browser: a last digit that differs turns a miss into
 * a hit sooner or later, and from there on the fight is another one. The engine uses these and never those of `Math`.
 *
 * Each gives its result to about the last digit, over the range that the engine asks for. The formulas and their numbers
 * are those of fdlibm:
 *
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 * Developed at SunPro, a Sun Microsystems, Inc. business. Permission to use, copy, modify, and distribute this software
 * is freely granted, provided that this notice is preserved.
 */

/** A quarter of a whole turn in radians, as a part of 33 bits, of which small multiples are exact, and what it lacks. */
const QUARTER_HIGH = 1.57079632673412561417;
const QUARTER_LOW = 6.07710050650619224932e-11;
const QUARTERS_PER_RADIAN = 6.36619772367581382433e-1;

/** The sine of `near + tail`, for an angle of up to an eighth of a turn; `tail` is what `near` lacks. */
function sineOf(near: number, tail: number): number {
  const z = near * near;
  const cube = z * near;
  const r =
    8.33333333332248946124e-3 +
    z *
      (-1.98412698298579493134e-4 +
        z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10)));
  return near - (z * (0.5 * tail - cube * r) - tail - cube * -1.66666666666666324348e-1);
}

/** The cosine of the same. */
function cosineOf(near: number, tail: number): number {
  const z = near * near;
  const r =
    z *
    (4.16666666666666019037e-2 +
      z *
        (-1.38888888888741095749e-3 +
          z *
            (2.48015872894767294178e-5 +
              z *
                (-2.75573143513906633035e-7 +
                  z * (2.0875723212981748279e-9 + z * -1.13596475577881948265e-11)))));
  const half = 0.5 * z;
  const rough = 1 - half;
  return rough + (1 - rough - half + (z * r - near * tail));
}

/** The sine of an angle in radians that so many more quarters of a turn are added to. */
function sineAfter(angle: number, quarters: number): number {
  const turned = Math.round(angle * QUARTERS_PER_RADIAN);
  const rough = angle - turned * QUARTER_HIGH;
  const lacks = turned * QUARTER_LOW;
  const near = rough - lacks;
  const tail = rough - near - lacks;
  switch ((turned + quarters) & 3) {
    case 0:
      return sineOf(near, tail);
    case 1:
      return cosineOf(near, tail);
    case 2:
      return -sineOf(near, tail);
    default:
      return -cosineOf(near, tail);
  }
}

/** The sine of an angle in radians. */
export const sin = (angle: number): number => sineAfter(angle, 0);

/** The cosine of an angle in radians. */
export const cos = (angle: number): number => sineAfter(angle, 1);

/** The tangent of an angle in radians. */
export function tan(angle: number): number {
  const turned = Math.round(angle * QUARTERS_PER_RADIAN);
  const rough = angle - turned * QUARTER_HIGH;
  const lacks = turned * QUARTER_LOW;
  const near = rough - lacks;
  const tail = rough - near - lacks;
  const sine = sineOf(near, tail);
  const cosine = cosineOf(near, tail);
  return (turned & 1) === 0 ? sine / cosine : -cosine / sine;
}

/** What the arc tangent of a number starts from, by how large the number is: ½, 1, 1½, or anything larger. */
const ARC_HIGH = [
  4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.570796326794896558,
] as const;
const ARC_LOW = [
  2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17,
  6.12323399573676603587e-17,
] as const;

/** The angle, in radians, whose tangent is a number. */
export function atan(tangent: number): number {
  const size = Math.abs(tangent);
  let from = -1;
  let t = size;
  if (size >= 2.4375) {
    from = 3;
    t = -1 / size;
  } else if (size >= 1.1875) {
    from = 2;
    t = (size - 1.5) / (1 + 1.5 * size);
  } else if (size >= 0.6875) {
    from = 1;
    t = (size - 1) / (size + 1);
  } else if (size >= 0.4375) {
    from = 0;
    t = (2 * size - 1) / (2 + size);
  }
  const z = t * t;
  const w = z * z;
  const odd =
    z *
    (3.33333333333329318027e-1 +
      w *
        (1.42857142725034663711e-1 +
          w *
            (9.09088713343650656196e-2 +
              w *
                (6.66107313738753120669e-2 +
                  w * (4.97687799461593236017e-2 + w * 1.62858201153657823623e-2)))));
  const even =
    w *
    (-1.99999999998764832476e-1 +
      w *
        (-1.1111110405462355788e-1 +
          w *
            (-7.69187620504482999495e-2 + w * (-5.83357013379057348645e-2 + w * -3.6531572744216915527e-2))));
  const angle =
    from < 0
      ? t - t * (odd + even)
      : (ARC_HIGH[from] as number) - (t * (odd + even) - (ARC_LOW[from] as number) - t);
  return tangent < 0 ? -angle : angle;
}

/** The angle, in radians from −π to π, of the direction that goes `x` along and `y` across; 0 for no direction. */
export function atan2(y: number, x: number): number {
  if (x > 0) {
    return atan(y / x);
  }
  if (x === 0) {
    return y === 0 ? 0 : y > 0 ? Math.PI / 2 : -Math.PI / 2;
  }
  const angle = Math.PI - (atan(Math.abs(y / x)) - 1.2246467991473532e-16);
  return y < 0 ? -angle : angle;
}

/** The angle, in radians from −π/2 to π/2, whose sine is a number from −1 to 1. */
export const asin = (sine: number): number => atan2(sine, Math.sqrt((1 - sine) * (1 + sine)));

const LEAST_POWER = -1074;
const GREATEST_POWER = 1023;
/** Two to the power of each whole number from `LEAST_POWER` to `GREATEST_POWER`. */
const POWERS = new Float64Array(GREATEST_POWER - LEAST_POWER + 1);
POWERS[-LEAST_POWER] = 1;
for (let power = 1; power <= GREATEST_POWER; power += 1) {
  POWERS[power - LEAST_POWER] = 2 * (POWERS[power - 1 - LEAST_POWER] as number);
}
for (let power = -1; power >= LEAST_POWER; power -= 1) {
  POWERS[power - LEAST_POWER] = (POWERS[power + 1 - LEAST_POWER] as number) / 2;
}

/** e^(high − low) × 2^power, for an exponent of up to about 0.35; past what a number holds, 0 or Infinity. */
function scaledExp(high: number, low: number, power: number): number {
  if (power < LEAST_POWER) {
    return 0;
  }
  if (power > GREATEST_POWER) {
    return Infinity;
  }
  const r = high - low;
  const z = r * r;
  const c =
    r -
    z *
      (1.66666666666666019037e-1 +
        z *
          (-2.77777777770155933842e-3 +
            z *
              (6.61375632143793436117e-5 + z * (-1.6533902205465251539e-6 + z * 4.13813679705723846039e-8))));
  return (1 - (low - (r * c) / (2 - c) - high)) * (POWERS[power - LEAST_POWER] as number);
}

/** e to the power of a number. */
export function exp(exponent: number): number {
  const power = Math.round(exponent * 1.442695040888963387);
  return scaledExp(exponent - power * 6.9314718036912381649e-1, power * 1.90821492927058770002e-10, power);
}

/** Two to the power of a number, which is exact where that is whole. */
export function exp2(exponent: number): number {
  const power = Math.round(exponent);
  return scaledExp((exponent - power) * Math.LN2, 0, power);
}

/** The bits of a number, by which its power of two is taken off it. */
const bits = new DataView(new ArrayBuffer(8));

/** The power to which two is raised to give a number, which is exact where that is whole. */
export function log2(value: number): number {
  if (!(value > 0) || value === Infinity) {
    return value === 0 ? -Infinity : value > 0 ? Infinity : Number.NaN;
  }
  // The least numbers have fewer digits than the others until they are scaled up.
  const isLeast = value < 2.2250738585072014e-308;
  bits.setFloat64(0, isLeast ? value * 18014398509481984 : value);
  const high = bits.getInt32(0);
  let power = (high >>> 20) - (isLeast ? 1077 : 1023);
  bits.setInt32(0, (high & 0xfffff) | 0x3ff00000);
  let part = bits.getFloat64(0);
  if (part > Math.SQRT2) {
    part /= 2;
    power += 1;
  }
  const f = part - 1;
  const s = f / (2 + f);
  const z = s * s;
  const r =
    z *
    (6.66666666666673513e-1 +
      z *
        (3.999999999940941908e-1 +
          z *
            (2.857142874366239149e-1 +
              z *
                (2.222219843214978396e-1 +
                  z *
                    (1.818357216161805012e-1 +
                      z * (1.531383769920937332e-1 + z * 1.479819860511658591e-1))))));
  const half = 0.5 * f * f;
  return power + (f - (half - s * (half + r))) * Math.LOG2E;
}

/** A number that is at least 0 to the power of another. */
export function pow(base: number, exponent: number): number {
  if (exponent === 0 || base === 1) {
    return 1;
  }
  return base === 0 ? (exponent > 0 ? 0 : Infinity) : exp2(exponent * log2(base));
}

/** The length of the line that goes so far in each of two or three directions square to one another. */
export const hypot = (x: number, y: number, z = 0): number => Math.sqrt(x * x + y * y + z * z);
