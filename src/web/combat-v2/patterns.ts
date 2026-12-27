/**
 * CSIM2, Drawing of the Pieces: what the `pattern` of a PieceMaterial shows. Each pattern is drawn by code, into a
 * square of texels that repeats, and no picture file holds any. A drawing says of each texel how much of it takes the
 * `color` of the PieceMaterial and how bright that is, which colour of its own the rest has, e.g. the mortar between
 * bricks or the frame of a window, and how much of what lies behind it is seen through it. `materialTexels` then
 * gives the texels of one PieceMaterial: its pattern in its `color`.
 *
 * A new value of `pattern` needs its drawing in `PATTERNS` and nothing else: the Pieces, the ground, the roofs, and the
 * rubble of the Map view read every pattern from here. Nothing here reads a browser.
 */
import type { PieceMaterial, PiecePattern } from '../../engine/index.ts';

/** How many texels a pattern has along each side. */
export const PATTERN_SIZE = 128;

/**
 * One texel as a drawing leaves it: `tone` is how bright the `color` of the PieceMaterial shows, where 1 is the
 * `color` itself, and `tint` how much of the texel that is, from 0 to 1. The rest of it has the colour `r`, `g`, `b`,
 * each from 0 to 255. `seen` is how much of the texel is seen, from 0 for a hole to 1.
 */
export interface Texel {
  tone: number;
  tint: number;
  r: number;
  g: number;
  b: number;
  seen: number;
}

/** Draws one texel of a pattern, at `x` and `y` from 0 to `PATTERN_SIZE` − 1, `y` downward. */
type Draw = (x: number, y: number, texel: Texel) => void;

/** How the ground of a Tile with a pattern meets the ground beside it. */
export interface GroundEdge {
  /** How far it grows over the ground beside it at most, in Tiles: the ground that grows further lies on top. */
  readonly grows: number;
  /** How many patches of it lie over each Edge at which it grows. */
  readonly patches: number;
  /** Whether a kerb lies along it on the ground beside it, as beside a road. */
  readonly kerb?: boolean;
}

/** The drawing of one pattern. */
export interface PatternDrawing {
  /** How many metres of a face that stands show the pattern once: along the face, and up. */
  readonly repeat: readonly [number, number];
  /**
   * Whether the pattern is one picture that is stretched over each face of a part, e.g. a door or a window, in place
   * of one that repeats by the metre.
   */
  readonly fitted?: boolean;
  readonly draw: Draw;
  /** What a face that lies flat shows, where that is not what a face that stands shows, e.g. the lid of a crate. */
  readonly top?: Draw;
  /** How ground of the pattern meets other ground; without it, it grows a little, as paving does. */
  readonly ground?: GroundEdge;
}

const S = PATTERN_SIZE;

const clamp = (value: number, least: number, most: number): number =>
  value < least ? least : value > most ? most : value;

/** A number from 0 to 1 that two whole numbers and a seed give, always the same. */
export function patternHash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const hash = patternHash;

/** Smooth noise from 0 to 1 that repeats after `px` and `py` steps. */
function noise(x: number, y: number, px: number, py: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const xa = ((x0 % px) + px) % px;
  const xb = (xa + 1) % px;
  const ya = ((y0 % py) + py) % py;
  const yb = (ya + 1) % py;
  const a = hash(xa, ya, seed);
  const b = hash(xb, ya, seed);
  const c = hash(xa, yb, seed);
  const d = hash(xb, yb, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Noise of several sizes laid over one another, from 0 to 1, that repeats over the square of a pattern. */
function clouds(x: number, y: number, seed: number, layers: number, base: number): number {
  let sum = 0;
  let weight = 0;
  let amplitude = 0.5;
  let period = base;
  for (let layer = 0; layer < layers; layer += 1) {
    sum += amplitude * noise((x / S) * period, (y / S) * period, period, period, seed + layer * 13);
    weight += amplitude;
    amplitude *= 0.5;
    period *= 2;
  }
  return sum / weight;
}

/** A texel wholly of the `color` of the PieceMaterial, so bright. */
const toned = (texel: Texel, tone: number): void => {
  texel.tone = tone;
  texel.tint = 1;
};

/** A texel of a colour of its own, which the `color` of the PieceMaterial does not change. */
const own = (texel: Texel, r: number, g: number, b: number): void => {
  texel.tint = 0;
  texel.r = r;
  texel.g = g;
  texel.b = b;
};

/** A grey of its own. */
const grey = (texel: Texel, value: number): void => own(texel, value, value, value);

/** The grain every pattern has, so that no face is one flat colour: a little noise around 1. */
const grain = (x: number, y: number, seed: number, much: number): number =>
  1 + (hash(x, y, seed) - 0.5) * much;

/** Bricks 3 Voxels long and 1 Voxel high, each course half a brick along from the one under it, in light mortar. */
const brick: Draw = (x, y, texel) => {
  const row = y >> 3;
  const along = (x + (row & 1) * 8) & (S - 1);
  const column = along >> 4;
  const lx = along & 15;
  const ly = y & 7;
  if (lx === 0 || ly === 0) {
    const mortar = 186 + (hash(x, y, 10) - 0.5) * 22;
    own(texel, mortar, mortar - 6, mortar - 18);
    return;
  }
  const one = hash(column, row, 11);
  const other = hash(column, row, 12);
  let tone = 0.86 + one * 0.3;
  if (other < 0.1) {
    tone *= 0.72;
  } else if (other > 0.93) {
    tone *= 1.14;
  }
  if (lx === 15 || ly === 7) {
    tone *= 0.88;
  } else if (lx === 1 || ly === 1) {
    tone *= 1.06;
  }
  toned(texel, tone * grain(x, y, 13, 0.1) + (clouds(x, y, 14, 3, 8) - 0.5) * 0.12);
};

const plaster: Draw = (x, y, texel) =>
  toned(texel, 0.97 + (clouds(x, y, 30, 4, 4) - 0.5) * 0.16 + (hash(x, y, 31) - 0.5) * 0.04);

const concrete: Draw = (x, y, texel) => {
  let tone = 0.98 + (clouds(x, y, 40, 4, 4) - 0.5) * 0.26 + (hash(x, y, 41) - 0.5) * 0.08;
  if (hash(x, y, 42) < 0.012) {
    tone -= 0.25;
  }
  toned(texel, tone);
};

/** Corrugated sheets: ribs 1 Voxel wide that run up, with a seam between sheets. */
const corrugated: Draw = (x, y, texel) => {
  let tone = 0.98 + 0.2 * Math.sin(((x & 7) / 8) * Math.PI * 2) - clouds(x * 4, y, 50, 3, 4) * 0.1;
  if ((y & 63) < 1) {
    tone -= 0.16;
  }
  toned(texel, tone * grain(x, y, 51, 0.04));
};

const metal: Draw = (x, y, texel) =>
  toned(texel, 0.99 + (noise(x / 32, y, 4, S, 160) - 0.5) * 0.08 + (hash(x, y, 161) - 0.5) * 0.03);

/** Wood with its grain along the face. */
const wood: Draw = (x, y, texel) =>
  toned(texel, 1 + (noise(x / 16, y, 8, S, 70) - 0.5) * 0.26 + (hash(x, y, 71) - 0.5) * 0.05);

/** Boards 2 Voxels wide that run up, each of its own tone, with a joint here and there. */
const planks: Draw = (x, y, texel) => {
  const board = x >> 4;
  const lx = x & 15;
  let tone = 0.86 + hash(board, 0, 60) * 0.28 + (noise(x, y / 16, S, 8, 61) - 0.5) * 0.16;
  if (lx === 0 || ((y + ((hash(board, 1, 62) * S) | 0)) & 63) === 0) {
    tone *= 0.55;
  } else if (lx === 15) {
    tone *= 0.86;
  }
  toned(texel, tone);
};

/** A crate: boards across, a frame around them, and a brace from corner to corner. */
const crateFace =
  (lid: boolean): Draw =>
  (x, y, texel) => {
    const frame = 14;
    const board = Math.floor((y * 6) / S);
    let tone = 0.9 + hash(board, lid ? 1 : 0, 75) * 0.2;
    if ((y * 6) % S < 6) {
      tone *= 0.6;
    }
    const inFrame = x < frame || x >= S - frame || y < frame || y >= S - frame;
    const onBrace = !lid && Math.abs(x + y - S) < 9;
    if (inFrame || onBrace) {
      tone = inFrame ? 0.82 : 0.76;
      if (x === frame - 1 || x === S - frame || y === frame - 1 || y === S - frame) {
        tone = 0.5;
      }
    }
    toned(texel, tone * grain(x, y, 76, 0.1));
  };

/** Sandbags laid in courses, each bag darker toward its seam. */
const bags =
  (wide: number, high: number): Draw =>
  (x, y, texel) => {
    const row = Math.floor(y / high);
    const along = (x + ((row & 1) * wide) / 2) % S;
    const lx = ((along % wide) / wide) * 2 - 1;
    const ly = ((y % high) / high) * 2 - 1;
    const rim = Math.max(Math.abs(lx) ** 6, Math.abs(ly) ** 3);
    const weave = ((x >> 1) + (y >> 1)) & 1 ? 0.03 : -0.03;
    toned(
      texel,
      1.1 -
        0.5 * rim -
        0.1 * ly +
        hash(Math.floor(along / wide), row, 81) * 0.14 -
        0.07 +
        weave +
        (hash(x, y, 80) - 0.5) * 0.08,
    );
  };

const fabric: Draw = (x, y, texel) =>
  toned(texel, 0.98 + (((x >> 1) + (y >> 1)) & 1 ? 0.04 : -0.04) + (hash(x, y, 170) - 0.5) * 0.05);

/** Leaves: light and dark blots of the `color`. */
const foliage =
  (seed: number, much: number): Draw =>
  (x, y, texel) => {
    const light = clamp(
      clouds(x, y, seed, 3, 8) * 1.5 - 0.3 + (hash(x >> 1, y >> 1, seed + 1) - 0.5) * 0.7,
      0,
      1,
    );
    toned(texel, 1 - much / 2 + light * much);
  };

/** Leaves as green of their own, with blossoms of the `color` among them. */
const flowers: Draw = (x, y, texel) => {
  const light = clamp(clouds(x, y, 100, 3, 8) * 1.5 - 0.3 + (hash(x >> 1, y >> 1, 105) - 0.5) * 0.7, 0, 1);
  own(texel, 38 + light * 84, 76 + light * 82, 34 + light * 32);
  const cx = x >> 3;
  const cy = y >> 3;
  if (hash(cx, cy, 101) < 0.5) {
    const d = Math.hypot(
      x - ((cx << 3) + 2 + hash(cx, cy, 102) * 4),
      y - ((cy << 3) + 2 + hash(cx, cy, 103) * 4),
    );
    if (d < 0.9) {
      own(texel, 240, 200, 60);
    } else if (d < 2.4) {
      toned(texel, 0.9 + hash(cx, cy, 104) * 0.3);
    }
  }
};

const bark: Draw = (x, y, texel) => {
  const ridge = noise(x / 4, y / 32, 32, 4, 110);
  toned(texel, (ridge < 0.28 ? 0.62 : 0.86 + ridge * 0.4) + (hash(x, y, 111) - 0.5) * 0.08);
};

const soil: Draw = (x, y, texel) =>
  toned(texel, 0.72 + clamp(clouds(x, y, 175, 4, 4) + (hash(x, y, 176) - 0.5) * 0.4, 0, 1) * 0.6);

/** Glass: clear, with two streaks of light across it. */
const glass: Draw = (x, y, texel) => {
  const across = ((x + y) & (S - 1)) / S;
  const streak = (across > 0.2 && across < 0.32) || (across > 0.4 && across < 0.44);
  toned(texel, streak ? 1.25 : 1);
  texel.seen = streak ? 0.55 : 0.32;
};

/** A window: panes of glass in a light frame with a bar across and a bar up, so that the frame is finer than a Voxel. */
const windowPane: Draw = (x, y, texel) => {
  const frame = 9;
  const inFrame = x < frame || x >= S - frame || y < 6 || y >= S - 6;
  const onBar = Math.abs(x - S / 2) < 2.5 || (y >= 42 && y < 46);
  if (inFrame || onBar) {
    grey(texel, 232 + (hash(x, y, 140) - 0.5) * 8);
    return;
  }
  const across = ((x + y * 0.35) % S) / S;
  const streak = (across > 0.3 && across < 0.42) || (across > 0.5 && across < 0.54);
  toned(texel, streak ? 1.22 : 1);
  texel.seen = streak ? 0.55 : 0.36;
  if (x === frame || y === 6 || x === S / 2 + 3 || y === 46) {
    toned(texel, 0.55);
    texel.seen = 0.6;
  }
};

/** Wire mesh: thin wires that cross, with nothing between them. */
const wireMesh: Draw = (x, y, texel) => {
  const one = (x + y) & 15;
  const other = (x - y) & 15;
  if (one < 2 || other < 2) {
    toned(texel, 1);
  } else {
    texel.seen = 0.04;
    toned(texel, 1);
  }
};

/** A door: its leaf in the `color`, with two panels, a handle, and a light frame around it. */
const door: Draw = (x, y, texel) => {
  const frame = 5;
  if (x < frame || x >= S - frame || y < 4) {
    grey(texel, 222 + (hash(x, y, 145) - 0.5) * 8);
    return;
  }
  let tone = 1;
  const inPanel = x >= frame + 14 && x < S - frame - 14 && ((y >= 16 && y < 56) || (y >= 66 && y < 114));
  if (inPanel) {
    tone = 0.86;
    if (y === 16 || y === 66) {
      tone = 0.66;
    } else if (y === 17 || y === 67) {
      tone = 1.1;
    }
    if (x === frame + 14 || x === S - frame - 15) {
      tone = 0.7;
    }
  }
  if (x === frame || x === S - frame - 1 || y === 4) {
    tone = 0.55;
  }
  if (y >= 120) {
    tone *= 0.8;
  }
  toned(texel, tone * grain(x, y, 146, 0.05));
  if (x >= S - frame - 20 && x < S - frame - 9 && y >= 59 && y < 63) {
    own(texel, 221, 214, 194);
  }
};

/** A roller door: slats across, each with a shadow under it. */
const rollerDoor: Draw = (x, y, texel) => {
  const ly = y & 15;
  toned(
    texel,
    1.04 - ly * 0.012 + (ly === 15 ? -0.34 : 0) + (ly === 0 ? 0.1 : 0) + (hash(x, y, 150) - 0.5) * 0.03,
  );
};

/** Shelving: dark shelves between posts, each holding boxes of colours of their own. */
const shelving: Draw = (x, y, texel) => {
  const colours: readonly (readonly [number, number, number])[] = [
    [180, 138, 86],
    [62, 109, 156],
    [168, 72, 58],
    [77, 122, 82],
    [217, 214, 204],
    [209, 164, 55],
  ];
  if (x < 6 || x >= S - 6) {
    toned(texel, 1);
    return;
  }
  if (y >= 114) {
    toned(texel, y < 117 ? 1.25 : 1.05);
    return;
  }
  const slot = (x - 6) >> 4;
  const high = 40 + hash(slot, 0, 77) * 62;
  const lx = (x - 6) & 15;
  if (114 - y < high && lx > 0 && lx < 14 + hash(slot, 1, 77) * 2) {
    const colour = colours[Math.floor(hash(slot, 2, 77) * colours.length)] ?? [180, 138, 86];
    const shade = lx > 12 ? 0.75 : 114 - y > high - 3 ? 1.15 : 1;
    own(texel, colour[0] * shade, colour[1] * shade, colour[2] * shade);
  } else {
    own(texel, 37, 40, 44);
  }
};

/** A screen: dark, with lines of text that glow in the `color`. */
const screen: Draw = (x, y, texel) => {
  const row = y >> 3;
  const ly = y & 7;
  own(texel, 22, 32, 46);
  if (x < 4 || x >= S - 4 || y < 4 || y >= S - 4) {
    own(texel, 52, 56, 62);
  } else if (ly > 2 && ly < 5 && x > 10 && x < 20 + hash(row, 0, 180) * 90) {
    toned(texel, hash(row, 1, 181) < 0.3 ? 0.7 : 1.2);
  }
};

/** Stripes of the `color` and of black that run at a slant. */
const hazardStripes: Draw = (x, y, texel) => {
  if (((x + y) >> 4) & 1) {
    toned(texel, grain(x, y, 178, 0.06));
  } else {
    grey(texel, 34 + (hash(x, y, 178) - 0.5) * 10);
  }
};

const grass: Draw = (x, y, texel) => {
  const light = clamp(
    clouds(x, y, 11, 4, 5) * 1.5 - 0.25 + (clouds(x, y, 23, 2, 40) - 0.5) * 0.5 + (hash(x, y, 5) - 0.5) * 0.3,
    0,
    1,
  );
  toned(texel, 0.74 + light * 0.56);
  // A warmer tone here and there.
  const warm = clouds(x, y, 31, 2, 3) - 0.5;
  if (warm > 0.08) {
    texel.tint = 0.86;
    texel.r = 150;
    texel.g = 150;
    texel.b = 60;
  }
};

const asphalt: Draw = (x, y, texel) => {
  let tone = 1 + (clouds(x, y, 41, 3, 8) - 0.5) * 0.28 + (hash(x, y, 42) - 0.5) * 0.28;
  if (hash(x, y, 43) < 0.03) {
    tone += 0.45;
  }
  toned(texel, tone);
};

/** The paint of a line on a road, worn here and there, so that the asphalt under it shows. */
const roadPaint = (x: number, y: number, texel: Texel): void => {
  if (clouds(x, y, 44, 3, 16) + (hash(x, y, 45) - 0.5) * 0.3 > 0.78) {
    asphalt(x, y, texel);
  } else {
    grey(texel, 212 + (hash(x, y, 46) - 0.5) * 24);
  }
};

/** Asphalt with a line 12 centimetres wide along the middle of each metre, which runs across the pattern or up it. */
const roadLine =
  (isUpright: boolean): Draw =>
  (x, y, texel) => {
    const across = (isUpright ? x : y) % (S / 2);
    if (Math.abs(across - S / 4 + 0.5) < 4) {
      roadPaint(x, y, texel);
    } else {
      asphalt(x, y, texel);
    }
  };

/** Asphalt with a bar half a metre wide to each metre, as at a crossing, which runs across the pattern or up it. */
const roadBars =
  (isUpright: boolean): Draw =>
  (x, y, texel) => {
    const across = (isUpright ? x : y) % (S / 2);
    if (across >= S / 8 && across < (S * 3) / 8) {
      roadPaint(x, y, texel);
    } else {
      asphalt(x, y, texel);
    }
  };

/** A railway track that runs across the pattern, 3 metres wide: two rails on 5 sleepers to a repeat, in gravel. */
const rails: Draw = (x, y, texel) => {
  const metre = S / 3;
  const rail = Math.min(Math.abs(y + 0.5 - 0.78 * metre), Math.abs(y + 0.5 - 2.22 * metre));
  const sleeper = Math.abs(((x + 0.5) % (S / 5)) - S / 10);
  if (rail < 1.6) {
    grey(texel, 176 + (hash(x, y, 47) - 0.5) * 20);
  } else if (rail < 3) {
    own(texel, 74, 56, 44);
  } else if (sleeper < 5.2 && y > 0.22 * metre && y < 2.78 * metre) {
    const shade = 0.85 + 0.3 * noise(x / 4, y / 16, S / 4, S / 16, 48);
    own(texel, 92 * shade, 78 * shade, 64 * shade);
  } else {
    gravel(x, y, texel);
  }
};

/** The track of a tram that runs across the pattern, 3 metres wide: two rails with their grooves, in slabs. */
const tramRails: Draw = (x, y, texel) => {
  const metre = S / 3;
  const near = y + 0.5 < S / 2 ? 0.78 * metre : 2.22 * metre;
  const off = (y + 0.5 - near) * (near < S / 2 ? 1 : -1);
  const joint = (x + 0.5) % (S / 4);
  if (Math.abs(off) < 1.7) {
    grey(texel, 184 + (hash(x, y, 49) - 0.5) * 20);
  } else if (off >= 1.7 && off < 3.4) {
    grey(texel, 30);
  } else if (joint < 1 || Math.abs(off) > 0.62 * metre) {
    toned(texel, 0.72);
  } else {
    toned(texel, 1 + (clouds(x, y, 50, 3, 8) - 0.5) * 0.3 + (hash(x, y, 58) - 0.5) * 0.14);
  }
};

/** Paving: slabs half a metre on a side, each row half a slab along from the last, with dark joints. */
const paving: Draw = (x, y, texel) => {
  const half = S / 2;
  const row = Math.floor(y / half);
  const along = (x + (row & 1) * (half / 2)) % S;
  const column = Math.floor(along / half);
  const lx = along % half;
  const ly = y % half;
  const rim = Math.min(lx, half - 1 - lx, ly, half - 1 - ly);
  let tone =
    1 +
    (hash(column, row, 52) - 0.5) * 0.14 +
    (clouds(x, y, 51, 3, 10) - 0.5) * 0.1 +
    (hash(x, y, 53) - 0.5) * 0.07;
  if (rim < 1) {
    tone -= 0.28;
  } else if (rim < 2) {
    tone -= 0.06;
  }
  toned(texel, tone);
};

const dirt: Draw = (x, y, texel) => {
  let tone = 0.78 + clamp(clouds(x, y, 71, 4, 7) * 1.4 - 0.2 + (hash(x, y, 72) - 0.5) * 0.3, 0, 1) * 0.44;
  if (hash(x, y, 73) < 0.012) {
    tone += 0.3;
  }
  toned(texel, tone);
};

const gravel: Draw = (x, y, texel) =>
  toned(
    texel,
    1 +
      (hash(x >> 1, y >> 1, 75) - 0.5) * 0.45 +
      (clouds(x, y, 76, 3, 8) - 0.5) * 0.16 +
      (hash(x, y, 77) - 0.5) * 0.1,
  );

/** Floorboards: boards 2 Voxels wide that run across, each of its own tone, with ends here and there. */
const floorboards: Draw = (x, y, texel) => {
  const row = y >> 4;
  const along = (x + ((hash(row, 0, 81) * S) | 0)) & (S - 1);
  const piece = along >> 6;
  let tone = 0.84 + 0.34 * hash(piece, row, 82) + (noise(x / 8, y, 16, S, 83) - 0.5) * 0.12;
  if ((y & 15) === 0 || (along & 63) === 0) {
    tone *= 0.6;
  }
  toned(texel, tone);
};

/** Floor tiles: light and dark tiles half a metre on a side, in turn, with dark joints. */
const floorTiles: Draw = (x, y, texel) => {
  const half = S / 2;
  const lx = x % half;
  const ly = y % half;
  const fine = (clouds(x, y, 85, 3, 10) - 0.5) * 0.06 + (hash(x, y, 86) - 0.5) * 0.03;
  if (Math.min(lx, half - 1 - lx, ly, half - 1 - ly) < 1) {
    grey(texel, 78);
  } else if ((Math.floor(x / half) + Math.floor(y / half)) & 1) {
    own(texel, 96 + fine * 200, 108 + fine * 200, 116 + fine * 200);
  } else {
    toned(texel, 1 + fine);
  }
};

/** Roof tiles: rows of rounded tiles, each row half a tile along from the last and darker at its lower end. */
const roofTiles: Draw = (x, y, texel) => {
  const row = y >> 5;
  const along = (x + (row & 1) * 8) & (S - 1);
  const column = along >> 4;
  const lx = along & 15;
  const ly = y & 31;
  let tone = (0.84 + hash(column, row, 120) * 0.3) * (0.88 + 0.2 * Math.sin((lx / 16) * Math.PI));
  if (ly > 28) {
    tone *= 0.55;
  } else if (ly < 3) {
    tone *= 1.1;
  }
  if (lx === 0) {
    tone *= 0.7;
  }
  toned(texel, tone * grain(x, y, 121, 0.07));
};

const plain: Draw = (x, y, texel) =>
  toned(texel, 1 + (clouds(x, y, 1, 3, 4) - 0.5) * 0.06 + (hash(x, y, 2) - 0.5) * 0.03);

/** The nearest point, and how far the next nearest is, of points scattered one to each square of a repeating grid. */
interface Cells {
  near: number;
  next: number;
  cell: number;
}

const cellsOut: Cells = { near: 0, next: 0, cell: 0 };

/** Points scattered one to each square of a grid of `count` squares to a side, which repeats over the pattern. */
function cellsAt(x: number, y: number, count: number, seed: number, jitter: number, squash = 1): Cells {
  const size = S / count;
  const gx = Math.floor(x / size);
  const gy = Math.floor(y / size);
  let near = Number.POSITIVE_INFINITY;
  let next = Number.POSITIVE_INFINITY;
  let cell = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const cx = gx + dx;
      const cy = gy + dy;
      const wx = ((cx % count) + count) % count;
      const wy = ((cy % count) + count) % count;
      const px = (cx + 0.5 + (hash(wx, wy, seed) - 0.5) * jitter) * size;
      const py = (cy + 0.5 + (hash(wx, wy, seed + 1) - 0.5) * jitter) * size;
      const d = Math.hypot(x - px, (y - py) * squash);
      if (d < near) {
        next = near;
        near = d;
        cell = wy * count + wx;
      } else if (d < next) {
        next = d;
      }
    }
  }
  cellsOut.near = near;
  cellsOut.next = next;
  cellsOut.cell = cell;
  return cellsOut;
}

/** Sand: a fine grain, soft drifts of light and shade, and low ripples that the wind leaves across it. */
const sand: Draw = (x, y, texel) => {
  const bend = noise(x / 16, y / 16, 8, 8, 201) * 10;
  const ripple = Math.sin(((y + bend) / 9) * Math.PI * 2) * 0.045;
  toned(texel, 0.93 + (clouds(x, y, 202, 4, 3) - 0.5) * 0.22 + ripple + (hash(x, y, 203) - 0.5) * 0.12);
  if (hash(x, y, 204) < 0.006) {
    texel.tone *= 0.72;
  }
};

/** Cobbles: rows of rounded stones, each row half a stone along from the last, with dark joints of earth. */
const cobbles: Draw = (x, y, texel) => {
  const high = 16;
  const row = Math.floor(y / high);
  const across = 6;
  const along = (x + (row & 1) * (S / across / 2)) % S;
  const place = (along * across) / S;
  const stone = Math.floor(place);
  const lx = (place - stone) * 2 - 1;
  const ly = ((y % high) / high) * 2 - 1;
  const rim = lx ** 4 + ly ** 4;
  if (rim > 0.78) {
    own(texel, 74 + hash(x, y, 211) * 16, 68 + hash(x, y, 212) * 14, 58);
    return;
  }
  toned(
    texel,
    (0.86 + hash(stone, row, 213) * 0.26) * (1.06 - rim * 0.32) - ly * 0.05 + (hash(x, y, 214) - 0.5) * 0.07,
  );
};

/** Carpet: a fine pile with a faint lattice woven into it. */
const carpet: Draw = (x, y, texel) => {
  let tone = 1 + (hash(x, y, 221) - 0.5) * 0.14 + (clouds(x, y, 222, 3, 6) - 0.5) * 0.08;
  if (((x + y) & 31) < 2 || ((x - y) & 31) < 2) {
    tone *= 0.9;
  }
  toned(texel, tone);
};

/** Adobe: a smooth render of mud, with soft blotches, flecks of straw, and a fine crack here and there. */
const adobe: Draw = (x, y, texel) => {
  let tone = 0.97 + (clouds(x, y, 231, 4, 3) - 0.5) * 0.24 + (hash(x, y, 232) - 0.5) * 0.05;
  if (Math.abs(noise(x / 12, y / 12, S / 12, S / 12, 233) - 0.5) < 0.012) {
    tone *= 0.8;
  }
  toned(texel, tone);
  if (hash(x >> 1, y, 234) < 0.006) {
    own(texel, 214, 190, 128);
  }
};

/** Stone: rubble masonry of rounded stones of many tones, set in light mortar. */
const stone: Draw = (x, y, texel) => {
  const { near, next, cell } = cellsAt(x, y, 6, 241, 0.85, 1.35);
  const gap = next - near;
  if (gap < 2.4) {
    const mortar = 178 + (hash(x, y, 242) - 0.5) * 18;
    own(texel, mortar, mortar - 5, mortar - 16);
    return;
  }
  const round = clamp(gap / 10, 0, 1);
  toned(
    texel,
    (0.78 + hash(cell, 0, 243) * 0.38) * (0.8 + 0.2 * round) + (clouds(x, y, 244, 3, 8) - 0.5) * 0.12,
  );
};

/** Ashlar: dressed blocks of stone half a metre long and a quarter high, each course half a block along. */
const ashlar: Draw = (x, y, texel) => {
  const high = 32;
  const long = 64;
  const row = Math.floor(y / high);
  const along = (x + (row & 1) * (long / 2)) % S;
  const block = Math.floor(along / long);
  const lx = along % long;
  const ly = y % high;
  if (lx < 1 || ly < 1) {
    own(texel, 214, 204, 182);
    return;
  }
  let tone = 0.88 + hash(block, row, 251) * 0.22 + (clouds(x, y, 252, 4, 6) - 0.5) * 0.12;
  if (lx > long - 3 || ly > high - 3) {
    tone *= 0.88;
  }
  toned(texel, tone * grain(x, y, 253, 0.06));
};

/** Rock: layers that run across it, bent and broken, with dark cracks. */
const rock: Draw = (x, y, texel) => {
  const bend = noise(x / 16, y / 16, 8, 8, 261) * 7;
  let tone =
    0.9 +
    Math.sin(((y + bend) / 14) * Math.PI * 2) * 0.08 +
    (clouds(x, y, 262, 4, 4) - 0.5) * 0.3 +
    (hash(x, y, 263) - 0.5) * 0.08;
  if (Math.abs(noise(x / 10, y / 14, S / 10, S / 14, 264) - 0.5) < 0.014) {
    tone *= 0.62;
  }
  toned(texel, tone);
};

/** Straw: fine stalks that run up, each of its own tone. */
const straw: Draw = (x, y, texel) => {
  const stalk = hash(x >> 1, 0, 271);
  const along = noise(x, y / 24, S, S / 24, 272);
  let tone = 0.78 + stalk * 0.3 + (along - 0.5) * 0.24;
  if ((x & 1) === 0 && hash(x, y >> 3, 273) < 0.2) {
    tone *= 0.8;
  }
  toned(texel, tone);
};

/** An awning: broad stripes of the `color` and of cream in turn, woven. */
const awning: Draw = (x, y, texel) => {
  const weave = ((x >> 1) + (y >> 1)) & 1 ? 0.03 : -0.03;
  if ((x >> 4) & 1) {
    own(texel, 236 + weave * 100, 228 + weave * 100, 206 + weave * 100);
  } else {
    toned(texel, 1 + weave + (hash(x, y, 281) - 0.5) * 0.05);
  }
};

/** Rust: steel of the `color` eaten by patches of rust that run down it. */
const rust: Draw = (x, y, texel) => {
  const patch = clouds(x, y * 0.7, 291, 4, 5) + (noise(x / 3, y / 24, S / 3, S / 24, 292) - 0.5) * 0.2;
  if (patch > 0.56) {
    const deep = clamp((patch - 0.56) * 4, 0, 1);
    own(
      texel,
      146 - deep * 50 + (hash(x, y, 293) - 0.5) * 20,
      74 - deep * 26 + (hash(x, y, 294) - 0.5) * 12,
      36 - deep * 10,
    );
    return;
  }
  toned(texel, 0.94 + (clouds(x, y, 295, 3, 8) - 0.5) * 0.12 + (hash(x, y, 296) - 0.5) * 0.05);
};

/** Camouflage: blots of a dark green and of brown over the `color`. */
const camouflage: Draw = (x, y, texel) => {
  if (clouds(x, y, 301, 3, 5) > 0.57) {
    own(texel, 50 + hash(x, y, 302) * 8, 58, 40);
  } else if (clouds(x, y, 303, 3, 5) > 0.6) {
    own(texel, 112 + hash(x, y, 304) * 8, 94, 62);
  } else {
    toned(texel, 1 + (hash(x, y, 305) - 0.5) * 0.08);
  }
};

/** Palm fronds: long leaflets that slant from a light rib down the middle, with dark gaps between them. */
const fronds: Draw = (x, y, texel) => {
  const u = Math.abs(((x + 32) % 64) - 32);
  if (u < 2) {
    toned(texel, 1.22);
    return;
  }
  const place = (y + u * 0.75 + hash(x >> 6, 0, 311) * 64) / 9;
  const leaflet = place - Math.floor(place);
  toned(texel, leaflet < 0.62 ? 0.88 + hash(Math.floor(place), x >> 6, 312) * 0.3 : 0.55);
};

/** A cactus: ribs that run up, with a row of light spines along each. */
const cactus: Draw = (x, y, texel) => {
  const rib = Math.cos(((x % 16) / 16) * Math.PI * 2);
  toned(texel, 0.78 + rib * 0.2 + (hash(x, y, 321) - 0.5) * 0.06);
  if (rib > 0.92 && y % 12 < 2) {
    own(texel, 232, 226, 192);
  }
};

/** Water: dark and light ripples, with a glint of the sky here and there. */
const water: Draw = (x, y, texel) => {
  const bend = noise(x / 16, y / 16, 8, 8, 331) * 9;
  const ripple = Math.sin(((y + bend) / 11) * Math.PI * 2) * Math.cos(((x - bend) / 23) * Math.PI * 2);
  toned(texel, 0.94 + ripple * 0.1 + (clouds(x, y, 332, 3, 4) - 0.5) * 0.14);
  if (ripple > 0.82 && hash(x, y, 333) < 0.35) {
    own(texel, 214, 230, 238);
  }
};

/** Books: shelves of the `color`, each holding books of colours of their own, of many heights and widths. */
const books: Draw = (x, y, texel) => {
  const colours: readonly (readonly [number, number, number])[] = [
    [128, 38, 34],
    [34, 66, 112],
    [44, 92, 58],
    [176, 140, 64],
    [96, 62, 42],
    [210, 202, 184],
    [62, 48, 78],
  ];
  const shelf = y >> 5;
  const ly = y & 31;
  if (ly >= 28) {
    toned(texel, ly === 28 ? 1.2 : 1);
    return;
  }
  // Books stand from the shelf up, in widths of 3 to 6 texels.
  let start = 0;
  let book = 0;
  let width = 4;
  while (start + width <= x) {
    start += width;
    book += 1;
    width = 3 + Math.floor(hash(book, shelf, 341) * 4);
  }
  const high = 18 + hash(book, shelf, 342) * 9;
  if (28 - ly > high || x - start === width - 1) {
    own(texel, 38, 30, 24);
    return;
  }
  const colour = colours[Math.floor(hash(book, shelf, 343) * colours.length)] ?? [128, 38, 34];
  const shade = x - start === 0 ? 1.15 : 1;
  const band = 28 - ly > high - 3 || (ly > 8 && ly < 11) ? 0.7 : 1;
  own(texel, colour[0] * shade * band, colour[1] * shade * band, colour[2] * shade * band);
};

/** Ground that lies where it is, e.g. paving: it meets other ground in a line with a few specks over it. */
const HARD: GroundEdge = { grows: 0.03, patches: 5 };

/** CSIM2, Drawing of the Pieces: the drawing of every value of `pattern` of TCOMBAT, PieceMaterial. */
export const PATTERNS: Readonly<Record<PiecePattern, PatternDrawing>> = {
  plain: { repeat: [1, 1], draw: plain },
  // 8 bricks along and 16 courses up.
  brick: { repeat: [1.6, 16 / 15], draw: brick },
  plaster: { repeat: [2, 2], draw: plaster },
  concrete: { repeat: [2, 2], draw: concrete },
  corrugated: { repeat: [16 / 15, 2], draw: corrugated },
  metal: { repeat: [1, 1], draw: metal },
  wood: { repeat: [1, 1], draw: wood },
  planks: { repeat: [16 / 15, 2], draw: planks },
  crate: { repeat: [1, 1], fitted: true, draw: crateFace(false), top: crateFace(true) },
  sandbag: { repeat: [1, 8 / 15], draw: bags(64, 64), top: bags(64, 32) },
  fabric: { repeat: [0.5, 0.5], draw: fabric },
  leaves: { repeat: [1, 1], draw: foliage(90, 0.62) },
  needles: { repeat: [1, 1], draw: foliage(95, 0.7) },
  flowers: { repeat: [1, 1], draw: flowers },
  bark: { repeat: [1, 1], draw: bark },
  soil: { repeat: [2, 2], draw: soil, ground: { grows: 0.08, patches: 8 } },
  glass: { repeat: [2, 2], draw: glass },
  window: { repeat: [1, 1], fitted: true, draw: windowPane },
  wire_mesh: { repeat: [0.5, 0.5], draw: wireMesh },
  door: { repeat: [1, 2], fitted: true, draw: door },
  roller_door: { repeat: [1, 8 / 15], draw: rollerDoor },
  shelving: { repeat: [1, 0.4], draw: shelving },
  screen: { repeat: [0.5, 0.5], fitted: true, draw: screen },
  hazard_stripes: { repeat: [0.5, 0.5], draw: hazardStripes },
  grass: { repeat: [4, 4], draw: grass, ground: { grows: 0.2, patches: 16 } },
  asphalt: { repeat: [2, 2], draw: asphalt, ground: { grows: 0, patches: 0, kerb: true } },
  // Lines and bars that run from west to east, and from north to south.
  road_line_we: { repeat: [2, 2], draw: roadLine(false), ground: { grows: 0, patches: 0, kerb: true } },
  road_line_ns: { repeat: [2, 2], draw: roadLine(true), ground: { grows: 0, patches: 0, kerb: true } },
  road_bars_we: { repeat: [2, 2], draw: roadBars(false), ground: { grows: 0, patches: 0, kerb: true } },
  road_bars_ns: { repeat: [2, 2], draw: roadBars(true), ground: { grows: 0, patches: 0, kerb: true } },
  rails: { repeat: [3, 3], draw: rails, ground: { grows: 0, patches: 0 } },
  tram_rails: { repeat: [3, 3], draw: tramRails, ground: { grows: 0, patches: 0, kerb: true } },
  paving: { repeat: [1, 1], draw: paving },
  dirt: { repeat: [3, 3], draw: dirt, ground: { grows: 0.12, patches: 8 } },
  gravel: { repeat: [2, 2], draw: gravel, ground: { grows: 0.14, patches: 10 } },
  // 8 boards to a repeat, each 2 Voxels wide.
  floorboards: { repeat: [16 / 15, 16 / 15], draw: floorboards, ground: { grows: 0, patches: 0 } },
  floor_tiles: { repeat: [1, 1], draw: floorTiles, ground: { grows: 0, patches: 0 } },
  roof_tiles: { repeat: [1, 1], draw: roofTiles },
  sand: { repeat: [3, 3], draw: sand, ground: { grows: 0.22, patches: 16 } },
  // 8 rows of 6 cobbles to a metre.
  cobbles: { repeat: [1, 1], draw: cobbles },
  carpet: { repeat: [1, 1], draw: carpet, ground: { grows: 0, patches: 0 } },
  adobe: { repeat: [2, 2], draw: adobe },
  stone: { repeat: [1.6, 1.6], draw: stone },
  // Blocks half a metre long and a quarter high.
  ashlar: { repeat: [1, 1], draw: ashlar },
  rock: { repeat: [2, 2], draw: rock },
  straw: { repeat: [0.5, 0.5], draw: straw, ground: { grows: 0.15, patches: 10 } },
  awning: { repeat: [1, 1], draw: awning },
  rust: { repeat: [1, 1], draw: rust },
  camouflage: { repeat: [2, 2], draw: camouflage },
  fronds: { repeat: [1, 1], draw: fronds },
  cactus: { repeat: [0.5, 0.5], draw: cactus },
  water: { repeat: [2, 2], draw: water, ground: { grows: 0, patches: 0 } },
  // 4 shelves to a metre.
  books: { repeat: [1, 1], draw: books },
};

/** How ground of a pattern meets other ground. */
export const groundEdgeOf = (pattern: PiecePattern): GroundEdge => PATTERNS[pattern].ground ?? HARD;

/** CSIM2, Drawing of the Pieces: a PieceMaterial with one of these patterns is seen through. */
export const SEEN_THROUGH: ReadonlySet<PiecePattern> = new Set(['glass', 'window', 'wire_mesh']);

const drawn = new Map<Draw, Float32Array>();

/** The texels of a drawing, drawn once: for each, its `tone` × `tint`, the share of its own colour, and `seen`. */
function texelsOf(draw: Draw): Float32Array {
  let texels = drawn.get(draw);
  if (texels === undefined) {
    texels = new Float32Array(S * S * 5);
    const texel: Texel = { tone: 1, tint: 1, r: 0, g: 0, b: 0, seen: 1 };
    let at = 0;
    for (let y = 0; y < S; y += 1) {
      for (let x = 0; x < S; x += 1) {
        texel.tone = 1;
        texel.tint = 1;
        texel.r = 0;
        texel.g = 0;
        texel.b = 0;
        texel.seen = 1;
        draw(x, y, texel);
        const rest = 1 - texel.tint;
        texels[at] = texel.tone * texel.tint;
        texels[at + 1] = texel.r * rest;
        texels[at + 2] = texel.g * rest;
        texels[at + 3] = texel.b * rest;
        texels[at + 4] = texel.seen;
        at += 5;
      }
    }
    drawn.set(draw, texels);
  }
  return texels;
}

/** The `color` of a PieceMaterial, as `#` and six hexadecimal digits, as its red, green, and blue from 0 to 255. */
export function colourBytes(colour: string): readonly [number, number, number] {
  const value = Number.parseInt(colour.slice(1), 16);
  return Number.isNaN(value) ? [255, 0, 255] : [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/**
 * CSIM2, Drawing of the Pieces: the texels of a PieceMaterial, i.e. its `pattern` in its `color`: `PATTERN_SIZE` rows
 * of as many texels, each its red, green, and blue and how much of it is seen, from 0 to 255. `flat` asks for what a
 * face that lies flat shows.
 */
export function materialTexels(
  material: Pick<PieceMaterial, 'color' | 'pattern'>,
  flat = false,
): Uint8ClampedArray {
  const drawing = PATTERNS[material.pattern];
  const texels = texelsOf(flat && drawing.top !== undefined ? drawing.top : drawing.draw);
  const [red, green, blue] = colourBytes(material.color);
  const out = new Uint8ClampedArray(S * S * 4);
  for (let from = 0, to = 0; to < out.length; from += 5, to += 4) {
    const tone = texels[from] as number;
    out[to] = red * tone + (texels[from + 1] as number);
    out[to + 1] = green * tone + (texels[from + 2] as number);
    out[to + 2] = blue * tone + (texels[from + 3] as number);
    out[to + 3] = (texels[from + 4] as number) * 255;
  }
  return out;
}

/** Whether a face of a PieceMaterial that lies flat shows something else than one that stands. */
export const hasFlatTexels = (material: Pick<PieceMaterial, 'pattern'>): boolean =>
  PATTERNS[material.pattern].top !== undefined;
