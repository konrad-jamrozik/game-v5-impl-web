/**
 * CSIM, Map view: the three.js scene that draws a Combat map, as a plain module that React only mounts, as the globe
 * is. It loads three.js when it is first mounted, draws a frame only when something changed, and holds no rule: what
 * is drawn comes from `map-model.ts` and `map-look.ts`, and where the camera stands from `camera.ts`. The textured
 * look and the look of mono colours of the Pieces, the ground, the soot, and the chunks are drawn by `look-scene.ts`.
 */
import type * as Three from 'three';
import type { Layout, Side, TilePosition } from '../../engine/index.ts';
import {
  keyTurn,
  TURN_PER_PIXEL,
  cameraDragOf,
  cameraPosition,
  floorPointAt,
  lookingAt,
  mouseButtonOf,
  moved,
  openingView,
  staysClick,
  turned,
  viewDirection,
  zoomed,
  type CameraState,
  type MapSize,
  type MouseButton,
} from './camera.ts';
import { blastParts, harmFlash, puffsOf, sparksOf, type BlastShape } from './blast-effects.ts';
import {
  BLAST_RING_WIDTH,
  BREACH_RING_WIDTH,
  LINE_LOOKS,
  aimLine,
  destinationMark,
  figureShade,
  lineStretches,
  floorLineStretches,
  movedPose,
  ringStretches,
  spreadConeLines,
  standingPoint,
  tileOutline,
  tintTexels,
  shadeTexels,
  type ShadedTile,
  type CombatView,
  type FloorBar,
  type FloorPoint,
  type ScenePoint,
  type Segment,
  type ShotMark,
  type Solid,
  type TileTint,
  type TintColour,
} from './combat-view.ts';
import { FIGURE_MATERIALS, figureMesh, weaponMeshKey, type FigureMeshKey } from './figure-parts.ts';
import { SHOULDER_HEIGHT, figureParts, heldShapes, type PlacedPart } from './figure-rig.ts';
import { outwardNormals } from './figure-kit.ts';
import { mountLook } from './look-scene.ts';
import type { Cover } from './map-editor.ts';
import type { Region } from './map-regions.ts';
import { WHITE_LAYER } from './map-look.ts';
import {
  VOXEL,
  mapBoxes,
  mapSizeOf,
  startingAreaTints,
  viewQuarter,
  type Box,
  type Burst,
  type MapLook,
  type MapShown,
} from './map-model.ts';
import { inDrawing } from './frame-profile.ts';
import { rgbOf, type MapPalette } from './palette.ts';
import type { OutlineBox, VoxelBox } from './piece-catalogue.ts';
import { FIRE_VOXEL_KINDS, type FireVoxelBox, type FireVoxelKind } from './voxels-of-fire.ts';
import { railParts } from './rail-effects.ts';
import { hitFlash, hitShake, shotEffects, type EffectColour } from './shot-effects.ts';
import {
  AIM_FILL_OPACITY,
  AIM_SPREAD_WIDTH,
  AIM_WIDTH,
  CONE_WIDTH,
  CONTACT_HEIGHT,
  FAINTER_OPACITY,
  FAINT_OPACITY,
  NAME_SHARE,
  NAME_UNDER,
  NAME_UNDER_STRIPS,
  TEXT_LINE,
  GHOST_OPACITY,
  GO_TO_OUTLINE,
  GO_TO_PATH_WIDTH,
  FIGURE_OUTLINE_PIXELS,
  FIGURE_OUTLINE_RIM_PIXELS,
  SELECTED_RING,
  STRIP_RIM,
  STRIP_THICK,
  STRIP_THIN,
  STRIP_TOP,
  SYMBOLS,
  SYMBOL_BOX,
  SYMBOL_HEIGHT,
  SYMBOL_SIZE,
  SYMBOL_STROKE,
  THIN_RING,
  dangerScaleHex,
  exposureOpacity,
  healthBarHex,
  type FigureStrip,
  type FigureSymbols,
  type StripColour,
  type SymbolId,
} from './symbols.ts';

/** Demolition simulator, Roofs: no roof is open but where a Blast opened it. */
const NO_HOLES: readonly Burst[] = [];

/**
 * MAPED, Strokes, and CSIM, Combatants on the Map view: what the pointer does on the Map view while the Map editor is
 * open or a Tactical combat is acted on, with the point of the floor under it, in metres east and south of the
 * north-west corner of the Combat map.
 *
 * - `move`: the pointer moved, or rests after the camera did.
 * - `press`: the primary mouse button went down. The listener answers whether it takes the press, as a Stroke or the
 *   drag of a Combatant does; a press it leaves moves the camera or becomes a click.
 * - `release`, `cancel`: the end of a press that was taken; `cancel` when the browser took it away.
 * - `click`: the primary or the secondary mouse button was pressed and released as a click (CSIM, Camera), with the
 *   button.
 * - `leave`: the pointer left, or the camera started to move; it has no point.
 * - `box`: a drag of the primary mouse button that drew a Selection box was released (CSIM, Orders by pointer,
 *   Selection box), with the point of the floor where it was pressed, and `inBox`.
 *
 * Each tells which of the Shift, the Ctrl, and the Alt key were held, e.g. for MAPED, Regions, a press with the Shift
 * key held, which marks a Region.
 */
export interface MapPointerEvent {
  readonly kind: 'move' | 'press' | 'release' | 'cancel' | 'leave' | 'click' | 'box';
  readonly point: { readonly x: number; readonly z: number } | null;
  /** Where the pointer is in the window, in pixels from its left and its top edge; null where `point` is. */
  readonly inWindow: { readonly x: number; readonly y: number } | null;
  /** How far, on the floor, a point 1 metre over the floor is seen from where it stands, as the camera looks. */
  readonly lean: { readonly x: number; readonly z: number };
  /** Of a click: the mouse button. Null for every other kind. */
  readonly button: 'primary' | 'secondary' | null;
  /** Whether the Shift key was held; of a box, at its release. */
  readonly shift: boolean;
  /** Whether the Ctrl key, or the Command key that stands for it on a Mac, was held. */
  readonly ctrl: boolean;
  /** Whether the Alt key was held. */
  readonly alt: boolean;
  /**
   * Of a box: whether a point of the scene, in metres east, up, and south of the north-west corner of the floor, is
   * seen in the box. Null for every other kind.
   */
  readonly inBox: ((point: { readonly x: number; readonly y: number; readonly z: number }) => boolean) | null;
}

export interface MapSceneHandle {
  /**
   * Shows another Combat map, in the opening view. What is shown names the Open Doors and the broken Voxel columns of
   * its Pieces, of which each is drawn only where its Voxel columns stand (CSIM, Drawing of the Pieces).
   */
  setMap(shown: MapShown): void;
  /**
   * MAPED: shows the Combat map shown as a change left it, with the camera where it stands. CSIM: so it shows the
   * Combat map of a Tactical combat as it stands, once a Door opened or a Blast broke Voxel columns.
   */
  updateMap(shown: MapShown): void;
  /**
   * MAPED, Opening the Map editor: while on, the pointer events are reported and the cursor is that of drawing. The
   * listener takes a press of the primary mouse button as a Stroke, a Region, a Pick, or a Stamp put down, so that on
   * a Custom Combat map the middle one alone pans the camera.
   */
  setEditing(on: boolean): void;
  /**
   * CSIM, Combatants on the Map view: while on, the pointer events are reported, so that a click on the Map view
   * acts and a drag still moves the camera.
   */
  setActing(on: boolean): void;
  /**
   * CSIM, Orders by pointer, Selection box: while on, a drag with the primary mouse button that the listener does not
   * take draws a Selection box, in place of moving the camera, and its release is reported as a box.
   */
  setBoxing(on: boolean): void;
  /**
   * CSIM, Combatants on the Map view: draws a Tactical combat over the Combat map as it is at one moment, or none.
   * It is cheap enough to be told at every frame while a Tactical combat runs.
   */
  setCombatView(view: CombatView | null): void;
  /** MAPED, Strokes: highlights the Edges and Tiles a Stroke covers, or nothing for null. */
  setHighlight(cover: Cover | null): void;
  /** MAPED, Regions: outlines the Region marked in Accent, over everything, or nothing for null. */
  setRegion(region: Region | null): void;
  /** MAPED, Checks: marks Tiles with a cross. */
  setMarks(tiles: readonly TilePosition[]): void;
  /**
   * SSIM, Fire mode, Marks: marks the point where each shot ended with a dot of its colour, of one size on the screen
   * however far it is, and never hidden by what stands before it.
   */
  setShotMarks(marks: readonly ShotMark[]): void;
  /** CSIM, Walls cut down: turns cutting walls down on or off. */
  setCutWalls(on: boolean): void;
  /** CSIM, Drawing of the Pieces: shows the textured look, the look of flat colours, or that of mono colours. */
  setLook(look: MapLook): void;
  /** CSIM, Drawing of the Pieces, Roof: shows the roofs, or hides them. */
  setRoofs(on: boolean): void;
  /** CSIM, Drawing of the Pieces, Crown: shows the Crowns, or hides them. */
  setCrowns(on: boolean): void;
  /** CSIM, Layout, Grid: shows the lines of the grid of Tiles, or hides them. */
  setGrid(on: boolean): void;
  /** CSIM, Layout, Reset view: brings the camera back to the opening view. */
  resetView(): void;
  /** PCAT, Panel, Kinds: moves the camera so that it looks at a point of the floor, turned and zoomed as it is. */
  lookAt(x: number, z: number): void;
  /** TREC, Flags: where the camera stands, and puts it where it stood. */
  camera(): CameraState;
  setCamera(camera: CameraState): void;
  /**
   * PCAT, Panel, Voxel outlines: draws over the look of each Piece shown the outline of every Voxel of it, in one
   * colour where the Voxel stops a shot and in another where it does not, and the outlines of the boxes given as well,
   * e.g. those of the Voxels of the bodies of the figures; null draws none.
   */
  setVoxelOutlines(bodies: readonly OutlineBox[] | null): void;
  /**
   * CSIM, PoV view, Line of fire: draws Voxels of the bodies of the figures, filled in the colour of their kind and over
   * everything else, so that those behind cover show too; of two of them the nearer one hides the other. Null draws none.
   */
  setVoxelsOfFire(boxes: readonly FireVoxelBox[] | null): void;
  /** CSIM, Camera, Turn: the Q key turns it one step to the left, and the E key one step to the right. */
  /** CSIM, Camera, Turn: turns the camera steadily to the left (1) or to the right (-1) until told 0. */
  setKeyTurn(direction: -1 | 0 | 1): void;
  /**
   * SSIM, Firing cone and Hit chance, Sights view: shows the scene through the camera of the sights, in place of the camera
   * of the Map view, or through the camera of the Map view again for null.
   */
  setSights(sights: SightsCamera | null): void;
  dispose(): void;
}

/** CSIM, Map view: whether the browser offers WebGL 2, without which the Map view shows its message. */
export function webgl2Offered(): boolean {
  try {
    const context = document.createElement('canvas').getContext('webgl2');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return context !== null;
  } catch {
    return false;
  }
}

/** SSIM, Fire mode, Marks: each dot is this many pixels across, drawn from a round picture this many pixels a side. */
const SHOT_MARK_PIXELS = 7;
const SHOT_MARK_TEXTURE = 32;
/** How opaque the mark of a shot is that is drawn faint. */
const SHOT_MARK_FAINT = 0.35;

/** How high above the floor the tints and the grid lie, so that they do not flicker against it. */
const TINT_LIFT = 0.004;
const GRID_LIFT = 0.008;
/** CSIM, Drawing of the Pieces: over the patterns of the ground the thin lines of the grid are dark, and this opaque. */
const GRID_OVER_PATTERNS = { colour: '#0b0b0a', opacity: 0.3 } as const;

/**
 * CSIM, Drawing of the Pieces, Starting area: how much of the floor under them the stripes hide, over bare ground and
 * over ground that a PieceMaterial covers, on which they must stand out more to be read.
 */
const STRIPES_OPACITY = { plain: 0.55, covered: 0.9 } as const;

/** MAPED, Strokes: the highlight of an Edge is a strip along it, this wide and this high, in metres. */
const HIGHLIGHT_WIDTH = 0.26;
const HIGHLIGHT_HEIGHT = 0.08;

/**
 * CSIM, Combatants on the Map view: how high above the floor the tints of Tiles, the ring, the marks of Tiles, and
 * the line of the Path lie, in metres. The tints of Tiles lie over those of the Starting areas and under
 * the grid, so that the lines of the grid part one tinted Tile from the next.
 */
const TILE_TINT_LIFT = 0.006;
/**
 * CSIM, Orders by pointer, Blast: the tint of a Tile that the Blast of a Use explosive would set burning lies this high, over
 * the other tints, and is this opaque. Blasts on the Map view, Flames: the glow on the floor of a Burning Tile lies as
 * high.
 */
const BURNING_LIFT = 0.007;
const BURNING_OPACITY = 0.55;
/**
 * CSIM, Blasts on the Map view: the scorch lies this high over the floor, under every tint, and is this opaque in its
 * middle; the ring of a Blast runs out this high over the floor.
 */
const SCORCH_LIFT = 0.003;
const SCORCH_OPACITY = 0.8;
const BLAST_RING_LIFT = 0.02;
/** Blasts on the Map view: at most this many Blasts and groups of Burning Tiles light what is around them at once. */
const BLAST_LIGHTS = 3;
/** Blasts on the Map view, Size: the colour of the rings of a Blast on the floor, and of its bubble. */
const BLAST_RING_COLOUR = '#ffe6c0';
const BLAST_BUBBLE_COLOUR = '#ffd9a0';
/**
 * Blasts on the Map view: a puff of a Blast is a disc that faces the camera, as wide as its size in metres. It is
 * drawn nearer the camera than its middle by most of its size, so that the floor does not cut it in half.
 */
const PUFFS_VERTEX = `
attribute vec4 pcolor;
attribute float psize;
attribute vec4 pfx;
uniform float ppm;
varying vec4 vColor;
varying vec4 vFx;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  vec4 near = projectionMatrix * (mv + vec4(0.0, 0.0, psize * 0.8, 0.0));
  gl_Position.z = near.z;
  gl_PointSize = psize * ppm * mix(1.0, 1.3, pfx.w);
  vColor = pcolor;
  vFx = pfx;
}
`;
/**
 * Blasts on the Map view: a puff that glows is a soft disc; one of fire, smoke, or dust has a rim that billows and is
 * eaten away as it ages, and a grain within, at the full sharpness of the screen. Its colour is the light it gives
 * plus its smoke times its opacity, so that one puff goes from fire to smoke.
 */
const PUFFS_FRAGMENT = `
varying vec4 vColor;
varying vec4 vFx;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return s;
}
void main() {
  vec2 q = (gl_PointCoord - 0.5) * 2.0;
  float d = length(q);
  if (vFx.w < 0.5) {
    float g = clamp(1.0 - d, 0.0, 1.0);
    g *= g;
    gl_FragColor = vec4(vColor.rgb * g, vColor.a * g);
    return;
  }
  float c = cos(vFx.x), s = sin(vFx.x);
  vec2 uv = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  vec2 o = vec2(vFx.y * 53.1, vFx.y * 17.7);
  float n = fbm(uv * 1.9 + o + vec2(0.0, -vFx.z * 0.9));
  float edge = 1.0 - d * 1.08 - (n - 0.45) * 1.15 - vFx.z * 0.18;
  float m = smoothstep(0.0, 0.24, edge);
  float core = smoothstep(0.1, 0.9, edge);
  float fine = fbm(uv * 4.3 + o * 1.7 + 9.0);
  vec3 rgb = vColor.rgb * (0.55 + 0.75 * core + 0.6 * (fine - 0.5));
  gl_FragColor = vec4(rgb * m, vColor.a * m * (0.75 + 0.5 * fine));
}
`;
/**
 * Blasts on the Map view: the smoke and the dust of the Blasts and of the flames are drawn in this many steps of
 * opacity, up to this opacity, and at most this many puffs of them are drawn.
 */
const SMOKE_STEPS = 6;
const SMOKE_OPACITY_MOST = 0.62;
const BLAST_SMOKE_MOST = 420;
/**
 * PCAT, Panel, Voxel outlines: the outlines are drawn this far toward the camera, in metres, so that they lie over the
 * look of a Piece, which follows its Voxels to within a Voxel; and a name on the floor is this high, in metres.
 */
const OUTLINES_TOWARD = 0.09;
const OUTLINES_OPACITY = 0.85;
const FLOOR_NAME_HEIGHT = 0.26;
/** CSIM, PoV view, Line of fire: how opaque a Voxel is, so that the figure or the cover behind it still shows. */
const VOXELS_OF_FIRE_OPACITY = 0.62;
/**
 * Voxel outlines: a box is drawn with a line wherever two Voxels meet on its faces. Where a Voxel is too small on the
 * screen for its lines to be told apart, the face is tinted evenly instead.
 */
const OUTLINES_VERTEX = `
varying vec3 vPlace;
varying vec3 vFace;
varying vec3 vColour;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vPlace = world.xyz * ${(1 / VOXEL).toFixed(4)};
  vFace = abs(normal);
  vColour = instanceColor;
  vec4 seen = viewMatrix * world;
  seen.z += ${OUTLINES_TOWARD.toFixed(4)};
  gl_Position = projectionMatrix * seen;
}
`;
const OUTLINES_FRAGMENT = `
uniform float opacity;
uniform float whole;
uniform float fill;
varying vec3 vPlace;
varying vec3 vFace;
varying vec3 vColour;
void main() {
  vec3 across = 1.0 - step(0.5, vFace);
  vec3 near = abs(fract(vPlace - 0.5) - 0.5);
  vec3 wide = fwidth(vPlace);
  vec3 on = (1.0 - smoothstep(wide * 0.6, wide * 1.6, near)) * across;
  float line = max(max(on.x, on.y), on.z);
  float coarse = max(max(wide.x * across.x, wide.y * across.y), wide.z * across.z);
  float alpha = max(mix(line, 0.4, smoothstep(0.2, 0.5, coarse)) * opacity, fill);
  if (whole < 0.5 && alpha < 0.03) {
    discard;
  }
  gl_FragColor = vec4(vColour, alpha);
  #include <colorspace_fragment>
}
`;
/**
 * CSIM, Symbols, Combatant outlines: a figure is drawn grown by some pixels of the screen at every zoom: each corner
 * goes outward along its normal as the screen shows it. The pixels of the figures themselves are left out by the
 * stencil, so that the outline alone is seen, and nothing in front hides it.
 */
const FIGURE_OUTLINE_VERTEX = `
uniform vec2 resolution;
uniform float wide;
varying vec3 vColour;
void main() {
  mat4 placed = projectionMatrix * modelViewMatrix * instanceMatrix;
  vColour = instanceColor;
  gl_Position = placed * vec4(position, 1.0);
  vec2 away = (placed * vec4(normal, 0.0)).xy * resolution;
  float far = length(away);
  if (far > 0.0) {
    gl_Position.xy += (away / far) * wide * 2.0 / resolution * gl_Position.w;
  }
}
`;
const FIGURE_OUTLINE_FRAGMENT = `
varying vec3 vColour;
void main() {
  gl_FragColor = vec4(vColour, 1.0);
  #include <colorspace_fragment>
}
`;
const SHADE_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
/**
 * CSIM, Sight: the black line along an Edge between a shaded Tile and one that is not is this wide on each side of
 * the Edge, as a share of the side of a Tile, and no thinner on the screen than this many pixels on each side. It is
 * this opaque.
 */
const SIGHT_RIM = 0.05;
const SIGHT_RIM_PIXELS = 1.1;
const RIM_OPACITY = 0.9;
/** The shade of a Tile in Sight is as opaque as the first value of its point says, as `shadeTexels` writes it. */
const SHADE_FRAGMENT = `
uniform sampler2D strengths;
uniform vec2 tiles;
uniform vec3 colour;
uniform vec3 rim;
varying vec2 vUv;
float levelOf(vec2 tile) {
  if (tile.x < 0.0 || tile.y < 0.0 || tile.x >= tiles.x || tile.y >= tiles.y) {
    return 0.0;
  }
  return floor(texture2D(strengths, (tile + 0.5) / tiles).r * 255.0 + 0.5);
}
float rimOf(float level, float other, float away, float pixel) {
  float sightRim = max(${SIGHT_RIM.toFixed(3)}, pixel * ${SIGHT_RIM_PIXELS.toFixed(2)});
  if ((level > 0.5) != (other > 0.5) && away < sightRim) {
    return 1.0;
  }
  return 0.0;
}
void main() {
  vec2 place = vUv * tiles;
  vec2 tile = floor(place);
  vec2 within = place - tile;
  vec2 pixel = fwidth(place);
  vec4 point = texture2D(strengths, (tile + 0.5) / tiles);
  float level = floor(point.r * 255.0 + 0.5);
  float fill = level / 255.0;
  float line = max(
    max(rimOf(level, levelOf(tile + vec2(-1.0, 0.0)), within.x, pixel.x),
      rimOf(level, levelOf(tile + vec2(1.0, 0.0)), 1.0 - within.x, pixel.x)),
    max(rimOf(level, levelOf(tile + vec2(0.0, -1.0)), within.y, pixel.y),
      rimOf(level, levelOf(tile + vec2(0.0, 1.0)), 1.0 - within.y, pixel.y)));
  if (line > 0.5) {
    gl_FragColor = vec4(rim, ${RIM_OPACITY.toFixed(2)});
  } else {
    if (fill <= 0.0) {
      discard;
    }
    gl_FragColor = vec4(colour, fill);
  }
  #include <colorspace_fragment>
}
`;
const RING_LIFT = 0.03;
const FLOOR_MARK_LIFT = 0.04;
const PATH_LIFT = 0.05;
/** The line of a Path is a strip this wide and this high, and the marks of Tiles are as high. */
const PATH_WIDTH = 0.12;
const PATH_HEIGHT = 0.03;
/** CSIM, Symbols: a symbol is never smaller on the screen than this many points, however far the camera is zoomed out. */
const SYMBOL_LEAST_POINTS = 22;
/** CSIM, Symbols: the picture of a symbol is this many points on a side. */
const SYMBOL_PIXELS = 96;
/** CSIM, Symbols: the picture of a name is this many pixels high. */
const NAME_PIXELS = 56;
/** CSIM, Log lines: the frame around a marked Combatant is this large, in metres, and its middle this high. */
const FRAME_SIZE = 2.5;
const FRAME_HEIGHT = 0.9;
/** CSIM, Log lines: one pulse of the frame takes this long, in milliseconds. */
const FRAME_PULSE = 1100;
/** SSIM, Firing cone and Hit chance, On the Map view: at most this many Aims are filled at once. */
const AIM_FILLS = 8;
/** SSIM, On the Map view: the dashes of the lines at half the Firing cone, and the gaps between them, are this long. */
const AIM_DASH = 0.35;
const AIM_GAP = 0.25;
/** CSIM, Sight, Firing cone: what stands beside the figure stands this high above the floor, in metres. */
const CONE_LABEL_HEIGHT = 0.8;
/** The picture of what stands there is this wide, in its heights: enough for its widest text, e.g. "45.0° · 100.0%". */
const CONE_LABEL_WIDTH = 5;
/** SSIM, Sights view: the camera of the sights sees nothing nearer to it than this, in metres. */
const SIGHTS_NEAR = 0.05;

/**
 * SSIM, Firing cone and Hit chance, Sights view: a camera that sees as a shooter does: from `eye`, toward `target`, with an
 * angle of view from its top edge to its bottom edge of `fov` degrees. Points are in metres, as in `combat-view.ts`.
 */
export interface SightsCamera {
  readonly eye: ScenePoint;
  readonly target: ScenePoint;
  readonly fov: number;
  /**
   * SSIM, Firing cone and Hit chance, Sights view: how many times the view is zoomed in, from 1, at which it shows what the
   * camera above sees, and the point of that view, in pixels right of and below its middle, that the middle of the
   * view shows; at 1 where left out.
   */
  readonly zoom?: { readonly scale: number; readonly x: number; readonly y: number };
}
/** What is read over everything is this opaque. */
const OVER_OPACITY = 0.92;
/**
 * Fire: at most this many shots light what is around them at once, and at most this many puffs of smoke and of dust
 * are drawn.
 */
const SHOT_LIGHTS = 4;
const SMOKE_PUFFS = 64;
/** Fire: the light of the strongest flash, how far it reaches in metres, and how it falls off. */
const SHOT_LIGHT_POWER = 5;
const SHOT_LIGHT_REACH = 6;
const SHOT_LIGHT_DECAY = 1.2;

/** CSIM, Drawing of the Pieces: a PieceMaterial that is seen through is this opaque. */
const SEE_THROUGH_OPACITY = 0.4;

/** MAPED, Checks: the cross on a marked Tile: two bars of this length, width, and height, in metres. */
const MARK_LENGTH = 0.8;
const MARK_WIDTH = 0.1;
const MARK_HEIGHT = 0.03;

function gridPositions(map: Pick<Layout, 'width' | 'height'>): Float32Array {
  const positions: number[] = [];
  for (let x = 0; x <= map.width; x += 1) {
    positions.push(x, GRID_LIFT, 0, x, GRID_LIFT, map.height);
  }
  for (let z = 0; z <= map.height; z += 1) {
    positions.push(0, GRID_LIFT, z, map.width, GRID_LIFT, z);
  }
  return new Float32Array(positions);
}

/**
 * Mounts the Map view in `host`, which it fills, showing `map`. The caller has checked `webgl2Offered()`. It resolves
 * once three.js is loaded and the first frame is drawn.
 */
export async function mountMapScene(
  host: HTMLElement,
  options: {
    map: MapShown;
    cutWalls: boolean;
    /** CSIM, Drawing of the Pieces: the look of the Map view, and whether roofs are shown. */
    look: MapLook;
    roofs: boolean;
    /** CSIM, Drawing of the Pieces, Crown: whether the Crowns are shown; they are where left out. */
    crowns?: boolean;
    /** CSIM, Layout, Grid: whether the grid of Tiles is shown. */
    grid: boolean;
    /**
     * CSIM, Map view: whether the Starting areas are drawn on the floor; SSIM, Ground: the Shooting simulator draws
     * none; MSCR: only that of one side. Both are drawn where left out.
     */
    startingAreas?: boolean | Side;
    palette: MapPalette;
    /**
     * MAPED, Strokes, and CSIM: hears what the pointer does while the Map editor is open or a Tactical combat is
     * acted on. Its answer to a `press` is whether it takes the press; its answer to every other kind is not read.
     */
    onPointer?: (event: MapPointerEvent) => boolean;
  },
): Promise<MapSceneHandle> {
  const THREE = await import('three');
  const { palette } = options;
  /** What is shown of the Combat map, with its Open Doors and the broken Voxel columns of its Pieces. */
  let shown = options.map;
  /** What stands where on the Combat map shown, from which the scene reads its size and its Starting areas. */
  let map: Layout = shown.layout;
  /** CSIM, Camera: its size, and how high its highest Piece reaches, by which the whole of it is in view. */
  let extent: MapSize = mapSizeOf(shown);
  let cutWalls = options.cutWalls;
  let look: MapLook = options.look;
  let roofsShown = options.roofs;
  let crownsShown = options.crowns !== false;
  let gridShown = options.grid;
  /** The lines of the grid of Tiles of the ground built last. */
  let gridLines: { visible: boolean } | null = null;
  /**
   * CSIM, Blasts on the Map view: the Blasts of the Tactical combat drawn that have burst at the time drawn, by
   * which glass is drawn no more, a roof is broken, and what stands near is darkened by soot.
   */
  let bursts: readonly Burst[] = [];
  let burstsKey = '';
  /** Demolition simulator, Roofs: where the roofs are open besides, and those places after the Blasts. */
  let roofHoles: readonly Burst[] = [];
  let opened: readonly Burst[] = bursts;

  const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(palette.background);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  host.append(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  /** SSIM, Sights view: the camera of the sights, which draws the scene in place of `camera` while `sights` is set. */
  const sightsCamera = new THREE.PerspectiveCamera(30, 1, SIGHTS_NEAR, 1000);
  let sights: SightsCamera | null = null;
  /** The camera the scene is drawn through. */
  const shownCamera = (): Three.Camera => (sights === null ? camera : sightsCamera);

  // CSIM, Drawing of the Pieces: lit by one sun and by the sky; the sun casts soft shadows on the floor.
  const sky = new THREE.HemisphereLight('#ffffff', '#5a574c', 1.7);
  const sun = new THREE.DirectionalLight('#fff4dc', 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  scene.add(sky, sun, sun.target);

  /** What belongs to the Combat map shown, built again for another one. */
  const ground = new THREE.Group();
  /** The Pieces, built again whenever one may have changed between standing and cut down. */
  const pieces = new THREE.Group();
  /** MAPED, Checks: the crosses on the Tiles a failed check is about. */
  const marks = new THREE.Group();
  /** MAPED, Strokes: the highlight of what a Stroke covers, drawn over everything, so that no wall hides it. */
  const highlight = new THREE.Group();
  highlight.renderOrder = 10;
  /** MAPED, Regions: the outline of the Region marked, drawn over everything as the highlight is. */
  const regionOutline = new THREE.Group();
  /** CSIM: the Tactical combat drawn over the Combat map. */
  const combat = new THREE.Group();
  /** PCAT, Panel, Voxel outlines: the outlines of the Voxels of the Pieces shown and of the bodies given. */
  const outlines = new THREE.Group();
  const pieceOutlines = new THREE.Group();
  const bodyOutlines = new THREE.Group();
  const voxelsOfFire = new THREE.Group();
  outlines.add(pieceOutlines, bodyOutlines, voxelsOfFire);
  /** SSIM, Fire mode, Marks: the dots where the shots fired ended. */
  const shotMarks = new THREE.Group();
  scene.add(ground, pieces, marks, combat, highlight, regionOutline, outlines, shotMarks);
  /** CSIM, Drawing of the Pieces: the textured look and the look of mono colours, and what every look shares. */
  const looks = mountLook(THREE, {
    floor: palette.floor,
    mono: palette.mono,
    textureSizeMost: renderer.capabilities.maxTextureSize,
    chunksInto: combat,
  });
  scene.add(looks.group);

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitTile = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  /**
   * CSIM, Drawing of the Pieces, Flat colours: one material for each `color` of a PieceMaterial, flat in colour, and
   * another for each that is seen through. Each shows the soot of the Blasts.
   */
  const pieceMaterials = new Map<string, Three.MeshLambertMaterial>();
  const materialOf = (colour: string, seeThrough: boolean): Three.MeshLambertMaterial => {
    const key = `${colour}${seeThrough ? ':through' : ''}`;
    let material = pieceMaterials.get(key);
    if (material === undefined) {
      material = looks.sooted(
        seeThrough
          ? new THREE.MeshLambertMaterial({
              color: colour,
              transparent: true,
              opacity: SEE_THROUGH_OPACITY,
              depthWrite: false,
            })
          : new THREE.MeshLambertMaterial({ color: colour }),
      );
      pieceMaterials.set(key, material);
    }
    return material;
  };
  // CSIM, Drawing of the Pieces: the floor shows the picture of the ground of the look, in which bare ground is the
  // plain floor.
  const floorMaterial = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const gridMaterial = new THREE.LineBasicMaterial({ color: palette.grid });
  const gridOverPatterns = new THREE.LineBasicMaterial({
    color: GRID_OVER_PATTERNS.colour,
    transparent: true,
    opacity: GRID_OVER_PATTERNS.opacity,
    depthWrite: false,
  });
  /**
   * CSIM, Drawing of the Pieces, Starting area: diagonal stripes, two to a Tile, which run on from one Tile to the
   * next. The picture is white, so that each side gives it its grey, and each stripe has a dark rim, by which it is
   * told from the pattern of the ground under it, e.g. from grass and from paving alike.
   */
  const stripes = ((): Three.CanvasTexture => {
    const size = 64;
    const picture = document.createElement('canvas');
    picture.width = size;
    picture.height = size;
    const pen = picture.getContext('2d');
    if (pen !== null) {
      for (const [colour, width] of [
        ['#1a1a1a', size / 5],
        ['#ffffff', size / 8],
      ] as const) {
        pen.strokeStyle = colour;
        pen.lineWidth = width;
        for (let start = -size; start <= size * 2; start += size / 2) {
          pen.beginPath();
          pen.moveTo(start, 0);
          pen.lineTo(start - size, size);
          pen.stroke();
        }
      }
    }
    const texture = new THREE.CanvasTexture(picture);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  })();
  const tintMaterials: Record<Side, Three.MeshBasicMaterial> = {
    agents: new THREE.MeshBasicMaterial({
      color: palette.startingAreas.agents,
      map: stripes,
      transparent: true,
      opacity: STRIPES_OPACITY.plain,
      depthWrite: false,
    }),
    enemies: new THREE.MeshBasicMaterial({
      color: palette.startingAreas.enemies,
      map: stripes,
      transparent: true,
      opacity: STRIPES_OPACITY.plain,
      depthWrite: false,
    }),
  };

  const highlightMaterials = {
    edges: new THREE.MeshBasicMaterial({
      color: palette.highlight,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      depthWrite: false,
    }),
    tiles: new THREE.MeshBasicMaterial({
      color: palette.highlight,
      transparent: true,
      opacity: 0.35,
      depthTest: false,
      depthWrite: false,
    }),
    // MAPED, Strokes: the Tiles of a Tile object that would not be put are highlighted in Danger.
    refused: new THREE.MeshBasicMaterial({
      color: palette.refused,
      transparent: true,
      opacity: 0.5,
      depthTest: false,
      depthWrite: false,
    }),
    // MAPED, Regions: the Map view outlines the Region in Accent.
    region: new THREE.MeshBasicMaterial({
      color: palette.region,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      depthWrite: false,
    }),
  };
  const markMaterial = new THREE.MeshBasicMaterial({ color: palette.mark });
  // SSIM, Fire mode, Marks: a round dot, drawn over everything, of one size on the screen.
  const shotMarkTexture = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = SHOT_MARK_TEXTURE;
    canvas.height = SHOT_MARK_TEXTURE;
    const context = canvas.getContext('2d');
    if (context !== null) {
      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(SHOT_MARK_TEXTURE / 2, SHOT_MARK_TEXTURE / 2, SHOT_MARK_TEXTURE / 2 - 1, 0, 2 * Math.PI);
      context.fill();
    }
    return new THREE.CanvasTexture(canvas);
  })();
  const shotMarkMaterial = new THREE.PointsMaterial({
    size: SHOT_MARK_PIXELS,
    sizeAttenuation: false,
    vertexColors: true,
    map: shotMarkTexture,
    alphaTest: SHOT_MARK_FAINT / 2,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const shotMarkColours = {
    positive: new THREE.Color(palette.shotMarks.positive),
    secondary: new THREE.Color(palette.shotMarks.secondary),
    danger: new THREE.Color(palette.shotMarks.danger),
  };
  const buildShotMarks = (list: readonly ShotMark[]): void => {
    for (const child of [...shotMarks.children]) {
      shotMarks.remove(child);
      (child as Three.Points).geometry.dispose();
    }
    if (list.length === 0) {
      return;
    }
    const positions = new Float32Array(list.length * 3);
    const colours = new Float32Array(list.length * 4);
    list.forEach((mark, index) => {
      positions.set([mark.point.x, mark.point.y, mark.point.z], index * 3);
      const colour = shotMarkColours[mark.tone];
      colours.set([colour.r, colour.g, colour.b, mark.faint ? SHOT_MARK_FAINT : 1], index * 4);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 4));
    const points = new THREE.Points(geometry, shotMarkMaterial);
    points.renderOrder = 12;
    points.frustumCulled = false;
    shotMarks.add(points);
  };
  // PCAT, Panel, Voxel outlines: the boxes are drawn twice, after everything else: first without colour, so that of
  // two boxes the nearer one hides the other, and then their lines, only where a box is the nearest.
  const outlineMaterials = {
    hull: new THREE.ShaderMaterial({
      vertexShader: OUTLINES_VERTEX,
      fragmentShader: OUTLINES_FRAGMENT,
      // The whole of each face has its depth, not only its lines.
      uniforms: { opacity: { value: 1 }, whole: { value: 1 }, fill: { value: 0 } },
      transparent: true,
      colorWrite: false,
      depthWrite: true,
    }),
    lines: new THREE.ShaderMaterial({
      vertexShader: OUTLINES_VERTEX,
      fragmentShader: OUTLINES_FRAGMENT,
      uniforms: { opacity: { value: OUTLINES_OPACITY }, whole: { value: 0 }, fill: { value: 0 } },
      transparent: true,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
    }),
    /** CSIM, PoV view, Line of fire: the lines, with the faces between them filled. */
    filled: new THREE.ShaderMaterial({
      vertexShader: OUTLINES_VERTEX,
      fragmentShader: OUTLINES_FRAGMENT,
      uniforms: {
        opacity: { value: OUTLINES_OPACITY },
        whole: { value: 0 },
        fill: { value: VOXELS_OF_FIRE_OPACITY },
      },
      transparent: true,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
    }),
  };
  const voxelOfFireColours = Object.fromEntries(
    FIRE_VOXEL_KINDS.map((kind) => [kind, new THREE.Color(palette.voxelsOfFire[kind])]),
  ) as Record<FireVoxelKind, Three.Color>;
  const outlineColours = {
    stops: new THREE.Color(palette.outlines.stops),
    passes: new THREE.Color(palette.outlines.passes),
    // SSIM, Layout, Voxels: the body of a Combatant in its Side colour.
    sides: {
      agents: new THREE.Color(palette.areas.agents),
      enemies: new THREE.Color(palette.areas.enemies),
    },
  };

  // CSIM, Combatants on the Map view: a figure is lit as the Pieces are; what is read off the floor is not, and what
  // is read over everything is hidden by no wall. Each material is white, and each solid drawn with it has its colour.
  const overAll = (opacity: number): Three.MeshBasicMaterial =>
    new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity,
      depthTest: false,
      depthWrite: false,
    });
  const combatMaterials = {
    /** Each corner of a part of a figure has the colour of what it is made of. */
    figure: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
    /**
     * What each side knows: the figure of a Contact is half see-through. It is drawn twice, first without colour, so
     * that only the nearest of its parts are left, and then their colours, so that no part is seen through another.
     */
    ghostHull: new THREE.MeshBasicMaterial({ transparent: true, colorWrite: false }),
    ghost: new THREE.MeshLambertMaterial({
      color: '#ffffff',
      vertexColors: true,
      transparent: true,
      opacity: GHOST_OPACITY,
      depthWrite: false,
    }),
    over: overAll(OVER_OPACITY),
    faint: overAll(FAINT_OPACITY),
    fainter: overAll(FAINTER_OPACITY),
    ring: overAll(1),
    /** Orders by pointer, Blast: the tint of a Tile that would burn, on the floor. */
    burning: new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: BURNING_OPACITY,
      depthWrite: false,
    }),
    /** Blasts on the Map view: the chunks, the rubble, and the Explosives are lit as the Pieces are. */
    lit: new THREE.MeshLambertMaterial({ color: '#ffffff' }),
    /** Demolition simulator: Elerium, which is as bright in the dark as in the light. */
    crystal: new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true }),
    /** Fire: what glows adds its light to what lies behind it, so a fading part is a darker one. */
    glow: new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  };
  const colourOf = (colour: string): Three.Color => new THREE.Color(colour);
  /** What each part of a figure of a side is made of, as its colour, in the order of the materials. */
  const figureColours = (side: Side): Three.Color[] =>
    FIGURE_MATERIALS.map((material) => {
      const colour = palette.combat.figure[material];
      return colourOf(typeof colour === 'string' ? colour : colour[side]);
    });
  const combatColours = {
    figure: { agents: figureColours('agents'), enemies: figureColours('enemies') },
    ring: colourOf(palette.combat.ring),
    /** Symbols: a Task symbol is in Text, and the Go to of a Combatant in the colour of the Starting area of its side. */
    text: colourOf(palette.highlight),
    warning: colourOf(palette.combat.warning),
    /** Orders by pointer, Blast: the ring of how far a Blast would harm, and each Voxel column that would break. */
    danger: colourOf(palette.combat.tints.danger),
    flash: { armor: colourOf(palette.combat.flash.armor), health: colourOf(palette.combat.flash.health) },
    areas: { agents: colourOf(palette.areas.agents), enemies: colourOf(palette.areas.enemies) },
    path: colourOf(palette.combat.path),
    destination: colourOf(palette.combat.destination),
    outline: colourOf(palette.combat.outline),
    aim: colourOf(palette.combat.aim),
    outlookBar: colourOf(palette.combat.outlookBar),
    lines: {
      each: colourOf(palette.combat.lines.each),
      selectedOnly: colourOf(palette.combat.lines.selectedOnly),
      otherOnly: colourOf(palette.combat.lines.otherOnly),
    },
    shots: {
      muzzle: colourOf(palette.combat.shots.muzzle),
      tracer: colourOf(palette.combat.shots.tracer),
      tracerRed: colourOf(palette.combat.shots.tracerRed),
      beam: colourOf(palette.combat.shots.beam),
      beamFringe: colourOf(palette.combat.shots.beamFringe),
    } satisfies Record<EffectColour, Three.Color>,
  };
  /** CSIM, Sight: the shade of a Tile in sight of a Combatant is in Sight. */
  const shadeColour = new THREE.Color(palette.combat.sight);
  /** CSIM, Symbols, Go to marks: the outline of a Go to mark is black. */
  const markOutline = new THREE.Color('#000000');
  const tintColours: Record<TintColour, readonly [number, number, number]> = {
    agents: rgbOf(palette.combat.tints.agents),
    enemies: rgbOf(palette.combat.tints.enemies),
    positive: rgbOf(palette.combat.tints.positive),
    danger: rgbOf(palette.combat.tints.danger),
  };
  // Orders by pointer: the ring of the selected Combatant, and the thinner one of each other Combatant of the Selection.
  const ringGeometry = new THREE.RingGeometry(...SELECTED_RING, 40).rotateX(-Math.PI / 2);
  const thinRingGeometry = new THREE.RingGeometry(...THIN_RING, 40).rotateX(-Math.PI / 2);
  const ballGeometry = new THREE.IcosahedronGeometry(1, 2);
  // Blasts on the Map view: a cylinder and a cone, each 1 long along +z and 1 wide, the cone with its point ahead; the
  // ring of a Blast, 1 in radius; and the picture of a mark of soot, which fades toward its ragged rim.
  const cylinderGeometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 14).rotateX(Math.PI / 2);
  const coneGeometry = new THREE.ConeGeometry(0.5, 1, 14).rotateX(Math.PI / 2);
  // Demolition simulator: a crystal of Elerium, 1 long along +z and 1 wide, with six sides and two points. It glows, so no
  // light tells its faces apart: each has a brightness of its own.
  const crystalGeometry = new THREE.LatheGeometry(
    [
      [0.001, -0.5],
      [0.5, -0.16],
      [0.42, 0.2],
      [0.001, 0.5],
    ].map(([out, along]) => new THREE.Vector2(out, along)),
    6,
  )
    .rotateX(Math.PI / 2)
    .toNonIndexed();
  const crystalShades = new Float32Array(crystalGeometry.getAttribute('position').count * 3);
  for (let corner = 0; corner < crystalShades.length / 3; corner += 1) {
    // Two triangles make one side, and six corners one pair of them.
    const side = Math.floor(corner / 6);
    crystalShades.fill([0.62, 1, 0.8, 1.25, 0.7, 1.1, 0.9][(side * 3) % 7] ?? 1, corner * 3, corner * 3 + 3);
  }
  crystalGeometry.setAttribute('color', new THREE.BufferAttribute(crystalShades, 3));
  const blastRingGeometry = new THREE.RingGeometry(0.93, 1, 72).rotateX(-Math.PI / 2);
  const scorchTexture = ((): Three.CanvasTexture => {
    const size = 256;
    const picture = document.createElement('canvas');
    picture.width = size;
    picture.height = size;
    const pen = picture.getContext('2d');
    if (pen !== null) {
      // One wide blot, and smaller ones around it, so that no mark of soot is a clean disc.
      const blot = (x: number, y: number, radius: number, opacity: number): void => {
        const fade = pen.createRadialGradient(x, y, 0, x, y, radius);
        fade.addColorStop(0, `rgba(255, 255, 255, ${String(opacity)})`);
        fade.addColorStop(0.55, `rgba(255, 255, 255, ${String(opacity * 0.8)})`);
        fade.addColorStop(1, 'rgba(255, 255, 255, 0)');
        pen.fillStyle = fade;
        pen.fillRect(0, 0, size, size);
      };
      blot(size / 2, size / 2, size * 0.42, 1);
      for (let around = 0; around < 9; around += 1) {
        const angle = (around / 9) * Math.PI * 2 + Math.sin(around * 12.9898) * 0.5;
        const out = size * (0.26 + 0.08 * Math.sin(around * 78.233));
        blot(
          size / 2 + Math.cos(angle) * out,
          size / 2 + Math.sin(angle) * out,
          size * (0.12 + 0.05 * Math.sin(around * 3.7)),
          0.7,
        );
      }
      // Streaks of soot run out from its middle, each as long and as wide as its place has it.
      pen.lineCap = 'round';
      for (let streak = 0; streak < 34; streak += 1) {
        const chance = (salt: number): number => {
          const value = Math.sin(streak * 127.1 + salt * 311.7) * 43758.5453;
          return value - Math.floor(value);
        };
        const angle = (streak / 34) * Math.PI * 2 + (chance(1) - 0.5) * 0.4;
        const from = size * (0.06 + 0.1 * chance(2));
        const to = size * (0.3 + 0.19 * chance(3));
        const fade = pen.createLinearGradient(
          size / 2 + Math.cos(angle) * from,
          size / 2 + Math.sin(angle) * from,
          size / 2 + Math.cos(angle) * to,
          size / 2 + Math.sin(angle) * to,
        );
        fade.addColorStop(0, `rgba(255, 255, 255, ${String(0.35 + 0.4 * chance(4))})`);
        fade.addColorStop(1, 'rgba(255, 255, 255, 0)');
        pen.strokeStyle = fade;
        pen.lineWidth = size * (0.008 + 0.022 * chance(5));
        pen.beginPath();
        pen.moveTo(size / 2 + Math.cos(angle) * from, size / 2 + Math.sin(angle) * from);
        pen.lineTo(size / 2 + Math.cos(angle) * to, size / 2 + Math.sin(angle) * to);
        pen.stroke();
      }
    }
    return new THREE.CanvasTexture(picture);
  })();
  const blastMaterials = {
    /** The scorch on the floor: under every tint, and hidden by what stands on it. */
    scorch: new THREE.MeshBasicMaterial({
      color: '#ffffff',
      map: scorchTexture,
      transparent: true,
      opacity: SCORCH_OPACITY,
      depthWrite: false,
    }),
    /** The flash of a Blast over the whole Map view. */
    flash: new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
    }),
    /** The smoke and the dust: a solid has one opacity for all it draws, so each step of opacity has its own. */
    smoke: Array.from(
      { length: SMOKE_STEPS },
      (_, step) =>
        new THREE.MeshLambertMaterial({
          color: '#ffffff',
          transparent: true,
          opacity: ((step + 1) / SMOKE_STEPS) * SMOKE_OPACITY_MOST,
          depthWrite: false,
        }),
    ),
  };
  const blastColours = {
    heat: palette.combat.blast.heat.map(colourOf),
    white: colourOf('#ffffff'),
    smokeDark: colourOf(palette.combat.blast.smokeDark),
    smokeLight: colourOf(palette.combat.blast.smokeLight),
    dust: colourOf(palette.combat.blast.dust),
    scorch: colourOf(palette.combat.blast.scorch),
    shapes: {
      frag: colourOf(palette.combat.blast.shapes.frag),
      can: colourOf(palette.combat.blast.shapes.can),
      rocket: colourOf(palette.combat.blast.shapes.rocket),
      nose: colourOf(palette.combat.blast.shapes.nose),
      pack: colourOf(palette.combat.blast.shapes.pack),
      tube: colourOf(palette.combat.blast.shapes.tube),
      canister: colourOf(palette.combat.blast.shapes.canister),
      shell: colourOf(palette.combat.blast.shapes.shell),
      brace: colourOf(palette.combat.blast.shapes.brace),
      elerium: colourOf(palette.combat.blast.shapes.elerium),
    } satisfies Record<BlastShape['colour'], Three.Color>,
  };
  /** Breaking: a chunk has the `color` of the PieceMaterial it is of. */
  const chunkColours = new Map<string, Three.Color>();
  const chunkColourOf = (colour: string): Three.Color => {
    let made = chunkColours.get(colour);
    if (made === undefined) {
      made = colourOf(colour);
      chunkColours.set(colour, made);
    }
    return made;
  };
  /** The flash of a Blast over the whole Map view: a sheet before the camera, which goes with it. */
  const flashSheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blastMaterials.flash);
  flashSheet.position.z = -1;
  flashSheet.renderOrder = 30;
  flashSheet.frustumCulled = false;
  flashSheet.visible = false;
  camera.add(flashSheet);
  scene.add(camera);

  /**
   * CSIM, Combatants on the Map view: solids of one geometry and one material, each with its own place and colour,
   * drawn as one instanced mesh that is filled anew at every draw and grows when it is too small, so that a Tactical
   * combat that runs is drawn at every frame without building anything.
   */
  interface Pool {
    begin(): void;
    put(matrix: Three.Matrix4, colour: Three.Color): void;
    end(): void;
    dispose(): void;
  }
  const poolOf = (
    geometry: Three.BufferGeometry,
    material: Three.Material,
    look: { shadows?: boolean; order?: number } = {},
  ): Pool => {
    let capacity = 32;
    let filled = 0;
    const white = new THREE.Color(1, 1, 1);
    const make = (): Three.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      mesh.count = 0;
      mesh.visible = false;
      // Its solids move at every draw, so the bounds it had when it was first drawn say nothing.
      mesh.frustumCulled = false;
      mesh.castShadow = look.shadows === true;
      mesh.receiveShadow = look.shadows === true;
      mesh.renderOrder = look.order ?? 0;
      mesh.setColorAt(0, white);
      combat.add(mesh);
      return mesh;
    };
    let mesh = make();
    return {
      begin() {
        filled = 0;
      },
      put(matrix, colour) {
        if (filled === capacity) {
          const small = mesh;
          capacity *= 2;
          mesh = make();
          mesh.instanceMatrix.array.set(small.instanceMatrix.array);
          if (small.instanceColor !== null) {
            mesh.instanceColor?.array.set(small.instanceColor.array);
          }
          combat.remove(small);
          small.dispose();
        }
        mesh.setMatrixAt(filled, matrix);
        mesh.setColorAt(filled, colour);
        filled += 1;
      },
      end() {
        mesh.count = filled;
        mesh.visible = filled > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor !== null) {
          mesh.instanceColor.needsUpdate = true;
        }
      },
      dispose() {
        combat.remove(mesh);
        mesh.dispose();
      },
    };
  };
  /**
   * CSIM, Combatants on the Map view: the parts of the figures, each mesh of each side in a pool of its own, made
   * when a figure first needs it, so that only what stands on the Combat map is modelled.
   */
  const figurePools = new Map<string, { readonly pool: Pool; readonly geometry: Three.BufferGeometry }>();
  const figurePool = (key: FigureMeshKey, side: Side): Pool => {
    const id = `${side}/${key}`;
    let made = figurePools.get(id);
    if (made === undefined) {
      const mesh = figureMesh(key);
      const colours = new Float32Array(mesh.materials.length * 3);
      mesh.materials.forEach((material, corner) => {
        const colour = combatColours.figure[side][material];
        if (colour !== undefined) {
          colours.set([colour.r, colour.g, colour.b], corner * 3);
        }
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
      geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
      made = { pool: poolOf(geometry, combatMaterials.figure, { shadows: true }), geometry };
      figurePools.set(id, made);
    }
    return made.pool;
  };
  /** CSIM, What each side knows: the pools of the same parts of a figure that stands for a Contact. */
  const ghostPools = new Map<string, readonly [Pool, Pool]>();
  const ghostPoolsOf = (key: FigureMeshKey, side: Side): readonly [Pool, Pool] => {
    const id = `${side}/${key}`;
    let made = ghostPools.get(id);
    if (made === undefined) {
      figurePool(key, side);
      const { geometry } = figurePools.get(id) as { readonly geometry: Three.BufferGeometry };
      made = [
        poolOf(geometry, combatMaterials.ghostHull, { order: 2.8 }),
        poolOf(geometry, combatMaterials.ghost, { order: 2.9 }),
      ];
      ghostPools.set(id, made);
    }
    return made;
  };
  /**
   * CSIM, Combatants on the Map view, Fire: the flash of a hit is the figure of its target drawn once more over
   * itself in one colour, the more opaque the stronger the flash. A solid has one opacity for all it draws, so each
   * of some steps of opacity has pools of its own, made when a flash first needs them.
   */
  const FLASH_STEPS = 8;
  const flashMaterials = Array.from(
    { length: FLASH_STEPS },
    (_, step) =>
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: (step + 1) / FLASH_STEPS,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        toneMapped: false,
      }),
  );
  const flashGeometries = new Map<FigureMeshKey, Three.BufferGeometry>();
  const flashPools = new Map<string, Pool>();
  const flashPool = (key: FigureMeshKey, step: number): Pool => {
    const id = `${step}/${key}`;
    let pool = flashPools.get(id);
    if (pool === undefined) {
      let geometry = flashGeometries.get(key);
      if (geometry === undefined) {
        const mesh = figureMesh(key);
        geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
        geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
        flashGeometries.set(key, geometry);
      }
      pool = poolOf(geometry, flashMaterials[step] as Three.Material, { order: 3 });
      flashPools.set(id, pool);
    }
    return pool;
  };
  /**
   * CSIM, Symbols, Combatant outlines: each part of a figure that is outlined is drawn three times more, over
   * everything: first only into the stencil, which marks the pixels of all the figures; then grown by the width of the
   * outline in the colour of its side, where nothing is marked, which marks those pixels too; and then grown by its rim
   * as well, in black, where still nothing is marked.
   */
  const outlineResolution = new THREE.Vector2(1, 1);
  const grownBy = (pixels: number): Three.ShaderMaterial =>
    new THREE.ShaderMaterial({
      vertexShader: FIGURE_OUTLINE_VERTEX,
      fragmentShader: FIGURE_OUTLINE_FRAGMENT,
      uniforms: {
        resolution: { value: outlineResolution },
        wide: { value: pixels * renderer.getPixelRatio() },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      stencilWrite: true,
      stencilFunc: THREE.EqualStencilFunc,
      stencilRef: 0,
      stencilZPass: THREE.IncrementStencilOp,
    });
  const figureOutlineMaterials = {
    mask: new THREE.MeshBasicMaterial({
      transparent: true,
      colorWrite: false,
      depthTest: false,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilZPass: THREE.ReplaceStencilOp,
    }),
    line: grownBy(FIGURE_OUTLINE_PIXELS),
    rim: grownBy(FIGURE_OUTLINE_PIXELS + FIGURE_OUTLINE_RIM_PIXELS),
  };
  const figureOutlineColours = {
    agents: colourOf(palette.figureOutlines.agents),
    enemies: colourOf(palette.figureOutlines.enemies),
  };
  interface FigureOutlinePools {
    readonly mask: Pool;
    readonly line: Pool;
    readonly rim: Pool;
    readonly geometry: Three.BufferGeometry;
  }
  const figureOutlinePools = new Map<FigureMeshKey, FigureOutlinePools>();
  const figureOutlinePoolsOf = (key: FigureMeshKey): FigureOutlinePools => {
    let made = figureOutlinePools.get(key);
    if (made === undefined) {
      const mesh = figureMesh(key);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(outwardNormals(mesh), 3));
      geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
      made = {
        mask: poolOf(geometry, figureOutlineMaterials.mask, { order: 8.1 }),
        line: poolOf(geometry, figureOutlineMaterials.line, { order: 8.2 }),
        rim: poolOf(geometry, figureOutlineMaterials.rim, { order: 8.3 }),
        geometry,
      };
      figureOutlinePools.set(key, made);
    }
    return made;
  };
  const putFigureOutline = (parts: readonly PlacedPart[], side: Side): void => {
    for (const part of parts) {
      const { mask, line, rim } = figureOutlinePoolsOf(part.mesh);
      drawn.matrix.fromArray(part.matrix);
      mask.put(drawn.matrix, markOutline);
      line.put(drawn.matrix, figureOutlineColours[side]);
      rim.put(drawn.matrix, markOutline);
    }
  };
  const pools = {
    // Over everything, so that no wall hides it: the bars of the outlook, the marks of Tiles, the Path, and the lines.
    over: poolOf(unitBox, combatMaterials.over, { order: 9 }),
    faint: poolOf(unitBox, combatMaterials.faint, { order: 9 }),
    fainter: poolOf(unitBox, combatMaterials.fainter, { order: 9 }),
    // Symbols, Go to marks: fully opaque over everything, each bar over a black one a little larger, its outline.
    markOutlines: poolOf(unitBox, combatMaterials.ring, { order: 9.1 }),
    marks: poolOf(unitBox, combatMaterials.ring, { order: 9.2 }),
    rings: poolOf(ringGeometry, combatMaterials.ring, { order: 9 }),
    thinRings: poolOf(thinRingGeometry, combatMaterials.ring, { order: 9 }),
    // Orders by pointer, Blast: the tint of a Tile that would burn lies on the floor, so a wall and a figure hide it.
    burning: poolOf(unitTile, combatMaterials.burning, { order: 1 }),
    // Fire: what glows is drawn last, and a wall in front hides it as it hides a figure.
    streaks: poolOf(unitBox, combatMaterials.glow, { order: 10 }),
    balls: poolOf(ballGeometry, combatMaterials.glow, { order: 10 }),
    // Demolition simulator: the beams of the rail weapons.
    beams: poolOf(cylinderGeometry, combatMaterials.glow, { order: 10 }),
    // Blasts on the Map view: the chunks, the rubble, and the solids of the Explosives, which cast shadows; the scorch
    // on the floor, under every tint; and the ring of a Blast, which glows on the floor.
    chunks: poolOf(unitBox, combatMaterials.lit, { shadows: true }),
    shapeBalls: poolOf(ballGeometry, combatMaterials.lit, { shadows: true }),
    cylinders: poolOf(cylinderGeometry, combatMaterials.lit, { shadows: true }),
    cones: poolOf(coneGeometry, combatMaterials.lit, { shadows: true }),
    crystals: poolOf(crystalGeometry, combatMaterials.crystal),
    scorch: poolOf(unitTile, blastMaterials.scorch, { order: -1 }),
    blastRings: poolOf(blastRingGeometry, combatMaterials.glow, { order: 2 }),
    // Flames: the glow on the floor of a Burning Tile, and the tongues of flame over it.
    tileGlows: poolOf(unitTile, combatMaterials.glow, { order: 2 }),
    tongues: poolOf(coneGeometry, combatMaterials.glow, { order: 10 }),
  };
  /**
   * SSIM, Firing cone and Hit chance, On the Map view: the faint fill between the two lines beside the line of an Aim that
   * asks for one, a triangle from the weapon to the ends of those lines, over everything as the lines are.
   */
  const aimFillPositions = new Float32Array(AIM_FILLS * 9);
  const aimFillGeometry = new THREE.BufferGeometry();
  aimFillGeometry.setAttribute('position', new THREE.BufferAttribute(aimFillPositions, 3));
  aimFillGeometry.setDrawRange(0, 0);
  const aimFillMaterial = new THREE.MeshBasicMaterial({
    color: palette.combat.aim,
    transparent: true,
    opacity: AIM_FILL_OPACITY,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const aimFill = new THREE.Mesh(aimFillGeometry, aimFillMaterial);
  aimFill.frustumCulled = false;
  aimFill.renderOrder = 9;
  combat.add(aimFill);
  /** CSIM, Sight, Firing cone: the faint fill of the cone, in Accent, as the fill of an Aim is drawn. */
  const coneFillPositions = new Float32Array(9);
  const coneFillGeometry = new THREE.BufferGeometry();
  coneFillGeometry.setAttribute('position', new THREE.BufferAttribute(coneFillPositions, 3));
  coneFillGeometry.setDrawRange(0, 0);
  const coneFillMaterial = new THREE.MeshBasicMaterial({
    color: palette.combat.ring,
    transparent: true,
    opacity: AIM_FILL_OPACITY,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const coneFill = new THREE.Mesh(coneFillGeometry, coneFillMaterial);
  coneFill.frustumCulled = false;
  coneFill.renderOrder = 9;
  combat.add(coneFill);
  /** Blasts on the Map view: the smoke and the dust, by their step of opacity, drawn before what glows. */
  const smokePools = blastMaterials.smoke.map((material) => poolOf(ballGeometry, material, { order: 9.7 }));
  /** Blasts on the Map view, Size: the bubble of a Blast, a ball of light whose far side adds to its near side. */
  const bubbleGeometry = new THREE.SphereGeometry(1, 28, 18);
  const bubbleMaterial = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const bubblePool = poolOf(bubbleGeometry, bubbleMaterial, { order: 4 });
  // What glows is added to what lies behind it as the screen shows it, so it fades in the colours of the screen, as
  // an opacity fades it, rather than in the colours that light adds up in.
  const blastRingColour = colourOf(BLAST_RING_COLOUR).convertLinearToSRGB();
  const blastBubbleColour = colourOf(BLAST_BUBBLE_COLOUR).convertLinearToSRGB();
  /**
   * Blasts on the Map view: the puffs and the sparks of the Blasts, written at each draw into room that is kept, and
   * drawn as many points and as many streaks, so that a frame of many Blasts builds nothing.
   */
  const blastRoom = { puffs: puffsOf(), sparks: sparksOf() };
  const puffGeometry = new THREE.BufferGeometry();
  const puffAttributes = {
    position: new THREE.BufferAttribute(blastRoom.puffs.position, 3).setUsage(THREE.DynamicDrawUsage),
    pcolor: new THREE.BufferAttribute(blastRoom.puffs.colour, 4).setUsage(THREE.DynamicDrawUsage),
    psize: new THREE.BufferAttribute(blastRoom.puffs.size, 1).setUsage(THREE.DynamicDrawUsage),
    pfx: new THREE.BufferAttribute(blastRoom.puffs.fx, 4).setUsage(THREE.DynamicDrawUsage),
  };
  for (const [name, attribute] of Object.entries(puffAttributes)) {
    puffGeometry.setAttribute(name, attribute);
  }
  puffGeometry.setDrawRange(0, 0);
  /** How many pixels of the canvas a metre is wide, by which a puff has its size on the screen. */
  const puffScale = { value: 40 };
  const puffMaterial = new THREE.ShaderMaterial({
    uniforms: { ppm: puffScale },
    vertexShader: PUFFS_VERTEX,
    fragmentShader: PUFFS_FRAGMENT,
    transparent: true,
    depthWrite: false,
    // What a puff glows is added to what lies behind it, and its smoke hides that as far as it is opaque.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const puffPoints = new THREE.Points(puffGeometry, puffMaterial);
  puffPoints.frustumCulled = false;
  puffPoints.renderOrder = 5;
  combat.add(puffPoints);
  const sparkGeometry = new THREE.BufferGeometry();
  const sparkAttributes = {
    position: new THREE.BufferAttribute(blastRoom.sparks.position, 3).setUsage(THREE.DynamicDrawUsage),
    color: new THREE.BufferAttribute(blastRoom.sparks.colour, 3).setUsage(THREE.DynamicDrawUsage),
  };
  sparkGeometry.setAttribute('position', sparkAttributes.position);
  sparkGeometry.setAttribute('color', sparkAttributes.color);
  sparkGeometry.setDrawRange(0, 0);
  const sparkLines = new THREE.LineSegments(
    sparkGeometry,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  sparkLines.frustumCulled = false;
  sparkLines.renderOrder = 6;
  combat.add(sparkLines);
  /** Sends the first `count` items of each attribute to the graphics card, and no more than those. */
  const sendFirst = (attributes: Readonly<Record<string, Three.BufferAttribute>>, count: number): void => {
    // A range of nothing would send the whole of each.
    if (count === 0) {
      return;
    }
    for (const attribute of Object.values(attributes)) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  };

  // Fire: the lights of the shots are in the scene from the start, dark, so that lighting one compiles nothing anew.
  const shotLights = Array.from({ length: SHOT_LIGHTS }, () => {
    const light = new THREE.PointLight('#ffffff', 0, SHOT_LIGHT_REACH, SHOT_LIGHT_DECAY);
    scene.add(light);
    return light;
  });
  // Blasts on the Map view: the lights of the Blasts and of the flames are in the scene from the start too.
  const blastLights = Array.from({ length: BLAST_LIGHTS }, () => {
    const light = new THREE.PointLight('#ffffff', 0, SHOT_LIGHT_REACH, 1);
    scene.add(light);
    return light;
  });
  /**
   * Fire: the puffs of smoke, each a ball with its own opacity. The first is in the scene from the start, so that no
   * frame waits for the graphics card when smoke first rises; the others are made when first needed, and all are kept.
   */
  const smokePuff = (): Three.Mesh<Three.BufferGeometry, Three.MeshLambertMaterial> => {
    const mesh = new THREE.Mesh(
      ballGeometry,
      new THREE.MeshLambertMaterial({
        color: palette.combat.smoke,
        transparent: true,
        depthWrite: false,
      }),
    );
    mesh.renderOrder = 10;
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  };
  const smokePuffs = [smokePuff()];

  /** The tints of Tiles: one picture with a point for each Tile, laid over the floor of the Combat map shown. */
  let tileTints: {
    readonly mesh: Three.Mesh<Three.BufferGeometry, Three.MeshBasicMaterial>;
    readonly texture: Three.DataTexture;
    readonly width: number;
    readonly height: number;
  } | null = null;
  let tinted: readonly TileTint[] = [];
  /** CSIM, Sight: the shade of the Tiles in sight: one picture with a point for each Tile, drawn over the tints. */
  let tileShade: {
    readonly mesh: Three.Mesh<Three.BufferGeometry, Three.ShaderMaterial>;
    readonly texture: Three.DataTexture;
  } | null = null;
  let shaded: readonly ShadedTile[] = [];

  let view: CameraState = openingView(extent, 1);
  let quarter = '';
  let disposed = false;
  let frame = 0;

  /**
   * How large the Map view is, in pixels of the page, as `fitHost` found it last. Asking the page for it has the browser
   * lay the page out anew wherever something on it changed, so it is asked only when the Map view is resized, and not
   * for each symbol of each frame.
   */
  let hostWidth = host.clientWidth;
  let hostHeight = host.clientHeight;
  const aspect = (): number => (hostHeight > 0 ? hostWidth / hostHeight : 1);

  /** Whether the Pieces drawn may differ from what is to be shown, so that they are looked at before the next frame. */
  let piecesStale = true;
  const draw = (): void => {
    frame = 0;
    if (!disposed) {
      // PERF, Profiling a Tactical combat, In the browser: the time of drawing a frame.
      inDrawing(() => {
        if (piecesStale) {
          piecesStale = false;
          showPieces();
        }
        renderer.render(scene, shownCamera());
      });
      if (!warmed) {
        warmed = true;
        requestAnimationFrame(warmUp);
      }
    }
  };
  /**
   * CSIM, Blasts on the Map view: no frame waits for the graphics card to be made ready for what the frame shows
   * first, e.g. the fireball, the chunks, and the flames of the first Blast. So once the scene is first drawn, all
   * that it holds is drawn once more, whether it is shown or not, onto one point of the Map view, since what is
   * drawn elsewhere than on the Map view makes the graphics card ready for another output. What is empty still, e.g.
   * the glow of the shots before the first one, has one solid for that draw, since the graphics card is made ready only
   * for what is drawn. The frame as it is shown is drawn over it at once.
   */
  let warmed = false;
  const warmUp = (): void => {
    if (disposed) {
      return;
    }
    // The figure of a Contact and the flash of a hit are made when a figure first needs them, which is too late here.
    ghostPoolsOf(weaponMeshKey('blade'), 'agents');
    flashPool(weaponMeshKey('blade'), 0);
    figureOutlinePoolsOf(weaponMeshKey('blade'));
    const hidden: Three.Object3D[] = [];
    const culled: Three.Object3D[] = [];
    const emptyPools: Three.InstancedMesh[] = [];
    const emptyRanges: Three.BufferGeometry[] = [];
    scene.traverse((object) => {
      if (!object.visible) {
        hidden.push(object);
        object.visible = true;
      }
      if (object.frustumCulled) {
        culled.push(object);
        object.frustumCulled = false;
      }
      // A pool counts its solids, and whatever else is empty draws none of its geometry.
      const { count, geometry } = object as Partial<Three.InstancedMesh>;
      if (count === 0) {
        const pool = object as Three.InstancedMesh;
        pool.count = 1;
        emptyPools.push(pool);
      }
      if (geometry?.drawRange.count === 0) {
        geometry.setDrawRange(0, 6);
        emptyRanges.push(geometry);
      }
    });
    renderer.setScissor(0, 0, 1, 1);
    renderer.setScissorTest(true);
    renderer.render(scene, shownCamera());
    renderer.setScissorTest(false);
    for (const object of hidden) {
      object.visible = false;
    }
    for (const object of culled) {
      object.frustumCulled = true;
    }
    for (const pool of emptyPools) {
      pool.count = 0;
    }
    for (const geometry of emptyRanges) {
      geometry.setDrawRange(0, 0);
    }
    renderer.render(scene, shownCamera());
  };
  /** Draws one frame soon; several changes before it share the frame. */
  const requestDraw = (): void => {
    if (frame === 0 && !disposed) {
      frame = requestAnimationFrame(draw);
    }
  };

  const emptyGroup = (group: Three.Group, disposeGeometry: boolean): void => {
    for (const child of [...group.children]) {
      group.remove(child);
      if (disposeGeometry && 'geometry' in child) {
        (child as Three.Mesh).geometry.dispose();
      }
      if ('dispose' in child && typeof child.dispose === 'function') {
        (child as Three.InstancedMesh).dispose();
      }
    }
  };

  /** What the boxes of the flat look were built from, by which a change is told from none. */
  let boxesOf: { shown: MapShown; cut: string; bursts: readonly Burst[]; crowns: boolean } | null = null;
  /**
   * CSIM, Drawing of the Pieces, Flat colours: the boxes of one `color` are one instanced mesh, and those that are
   * seen through another, so a whole Combat map is a few draws.
   */
  const buildPieces = (): void => {
    const cut = cutWalls ? viewQuarter(viewDirection(view)) : 'whole';
    if (
      boxesOf !== null &&
      boxesOf.shown === shown &&
      boxesOf.cut === cut &&
      boxesOf.bursts === bursts &&
      boxesOf.crowns === crownsShown
    ) {
      return;
    }
    boxesOf = { shown, cut, bursts, crowns: crownsShown };
    emptyGroup(pieces, false);
    const byLook = new Map<string, Box[]>();
    for (const box of mapBoxes(shown, { cutWalls, view: viewDirection(view), bursts, crowns: crownsShown })) {
      const key = `${box.colour}${box.seeThrough ? ':through' : ''}`;
      const boxes = byLook.get(key);
      if (boxes === undefined) {
        byLook.set(key, [box]);
      } else {
        boxes.push(box);
      }
    }
    const matrix = new THREE.Matrix4();
    for (const boxes of byLook.values()) {
      const [first] = boxes;
      if (first === undefined) {
        continue;
      }
      const mesh = new THREE.InstancedMesh(unitBox, materialOf(first.colour, first.seeThrough), boxes.length);
      boxes.forEach((box, index) => {
        matrix.makeScale(box.sizeX, box.sizeY, box.sizeZ).setPosition(box.x, box.y, box.z);
        mesh.setMatrixAt(index, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      // What is seen through casts no shadow, and is drawn after what stands behind it.
      mesh.castShadow = !first.seeThrough;
      mesh.receiveShadow = !first.seeThrough;
      mesh.renderOrder = first.seeThrough ? 1 : 0;
      pieces.add(mesh);
    }
  };

  /** PCAT, Panel, Voxel outlines: the boxes given besides those of the Pieces, or null while no outline is drawn. */
  let outlineBodies: readonly OutlineBox[] | null = null;
  /** What the outlines were built from, by which a change is told from none. */
  let outlinesOf: { shown: MapShown; cut: string; crowns: boolean } | null = null;
  let outlinesOfBodies: readonly OutlineBox[] | null = null;
  /**
   * PCAT, Panel, Voxel outlines: the outline of every Voxel of each Piece shown, as it stands and as walls are cut
   * down, and of the boxes given. Glass that a Blast shattered is drawn no more and still has its Voxels, so its
   * outlines stay; Crowns that are hidden have none. The outlines of the Pieces and those of the boxes given are built
   * apart, so that a Combatant that moves has none of a Piece built again.
   */
  const buildOutlines = (): void => {
    if (outlineBodies === null) {
      if (outlinesOf !== null) {
        outlinesOf = null;
        outlinesOfBodies = null;
        emptyGroup(pieceOutlines, false);
        emptyGroup(bodyOutlines, false);
      }
      return;
    }
    if (outlinesOfBodies !== outlineBodies) {
      outlinesOfBodies = outlineBodies;
      emptyGroup(bodyOutlines, false);
      drawOutlines(bodyOutlines, outlineBodies);
    }
    const cut = cutWalls ? viewQuarter(viewDirection(view)) : 'whole';
    if (
      outlinesOf !== null &&
      outlinesOf.shown === shown &&
      outlinesOf.cut === cut &&
      outlinesOf.crowns === crownsShown
    ) {
      return;
    }
    outlinesOf = { shown, cut, crowns: crownsShown };
    emptyGroup(pieceOutlines, false);
    drawOutlines(
      pieceOutlines,
      mapBoxes(shown, { cutWalls, view: viewDirection(view), crowns: crownsShown }).map((box) => ({
        ...box,
        stopsShots: shown.pieces.material(box.material)?.stopsShots === true,
      })),
    );
  };
  /** Voxel outlines: draws the outlines of some boxes into a group. */
  const drawOutlines = (group: Three.Group, boxes: readonly OutlineBox[]): void => {
    drawBoxes(group, boxes, outlineMaterials.lines, 20, (box) =>
      box.side !== undefined
        ? outlineColours.sides[box.side]
        : box.stopsShots
          ? outlineColours.stops
          : outlineColours.passes,
    );
  };
  /** Draws some boxes into a group: their depth from the order `order` on, and then what `look` draws of them. */
  const drawBoxes = <Box extends VoxelBox>(
    group: Three.Group,
    boxes: readonly Box[],
    look: Three.Material,
    order: number,
    colourOfBox: (box: Box) => Three.Color,
  ): Three.InstancedMesh | null => {
    if (boxes.length === 0) {
      return null;
    }
    const hull = new THREE.InstancedMesh(unitBox, outlineMaterials.hull, boxes.length);
    const matrix = new THREE.Matrix4();
    boxes.forEach((box, index) => {
      matrix.makeScale(box.sizeX, box.sizeY, box.sizeZ).setPosition(box.x, box.y, box.z);
      hull.setMatrixAt(index, matrix);
      hull.setColorAt(index, colourOfBox(box));
    });
    hull.instanceMatrix.needsUpdate = true;
    if (hull.instanceColor !== null) {
      hull.instanceColor.needsUpdate = true;
    }
    hull.renderOrder = order;
    hull.frustumCulled = false;
    // The lines are drawn from the very boxes of the hull, so that each lies exactly where the hull has its depth.
    const lines = new THREE.InstancedMesh(unitBox, look, boxes.length);
    lines.instanceMatrix = hull.instanceMatrix;
    lines.instanceColor = hull.instanceColor;
    lines.renderOrder = order + 1;
    lines.frustumCulled = false;
    group.add(hull, lines);
    return hull;
  };

  /**
   * CSIM, Drawing of the Pieces: shows the Pieces of what is shown in the look of the Map view. In the textured look
   * and in the look of mono colours the shapes of a Combat map are made once, and a change makes only what it changed;
   * in the look of flat colours the boxes are built again. Where some Voxel columns of a Piece are broken, what stands
   * beside the gap is darkened by the soot of the Blast, in every look.
   */
  const showPieces = (): void => {
    looks.setSoot(map, bursts);
    if (look !== 'flat') {
      looks.setPieces(shown, { cutWalls, view: viewDirection(view) }, opened);
    } else {
      buildPieces();
    }
    pieces.visible = look === 'flat';
    // Walls cut down: while walls are cut down, no roof is drawn.
    looks.setShown(look, roofsShown && !cutWalls, crownsShown);
    buildOutlines();
  };
  /** Has the Pieces looked at before the next frame, which several changes share. */
  const markPieces = (): void => {
    piecesStale = true;
    requestDraw();
  };

  const buildGround = (): void => {
    emptyGroup(ground, true);
    // The picture of the ground has its first row in the north.
    const floorGeometry = new THREE.BufferGeometry();
    floorGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([0, 0, 0, map.width, 0, 0, 0, 0, map.height, map.width, 0, map.height]),
        3,
      ),
    );
    floorGeometry.setAttribute(
      'normal',
      new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3),
    );
    floorGeometry.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2),
    );
    floorGeometry.setIndex([0, 2, 1, 2, 3, 1]);
    const floor = new THREE.Mesh(floorGeometry, floorMaterial);
    floor.receiveShadow = true;
    const picture = looks.groundPicture(shown, look);
    floorMaterial.map = picture;
    floorMaterial.needsUpdate = true;
    // The thin lines of the grid are dark over the patterns of the ground, so that they are seen on each of them.
    const covered = shown.map.ground.some((row) => /[^.]/.test(row));
    const patterned = look === 'textured' && covered;
    const grid = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(gridPositions(map), 3)),
      patterned ? gridOverPatterns : gridMaterial,
    );
    grid.visible = gridShown;
    gridLines = grid;
    ground.add(floor, grid);

    const { startingAreas = true } = options;
    const tints = startingAreaTints(map).filter(({ side }) =>
      typeof startingAreas === 'boolean' ? startingAreas : startingAreas === side,
    );
    const matrix = new THREE.Matrix4();
    for (const side of ['agents', 'enemies'] as const) {
      tintMaterials[side].opacity = covered ? STRIPES_OPACITY.covered : STRIPES_OPACITY.plain;
      const tiles = tints.filter((tint) => tint.side === side);
      if (tiles.length === 0) {
        continue;
      }
      // The shared tile geometry is kept for the next Combat map, so it is not a child that owns its geometry.
      const mesh = new THREE.InstancedMesh(unitTile.clone(), tintMaterials[side], tiles.length);
      tiles.forEach((tint, index) => {
        matrix.makeTranslation(tint.tile.x + 0.5, TINT_LIFT, tint.tile.y + 0.5);
        mesh.setMatrixAt(index, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      ground.add(mesh);
    }

    // The sun stands to the south-west of the Combat map, high enough for short shadows that fall inside rooms.
    const reach = Math.hypot(map.width, map.height) / 2 + 4;
    sun.target.position.set(map.width / 2, 0, map.height / 2);
    sun.position.set(map.width / 2 - reach * 0.55, reach * 1.5, map.height / 2 + reach * 0.35);
    const shadow = sun.shadow.camera;
    shadow.left = -reach;
    shadow.right = reach;
    shadow.top = reach;
    shadow.bottom = -reach;
    shadow.near = 0.5;
    shadow.far = reach * 4;
    shadow.updateProjectionMatrix();
    sun.target.updateMatrixWorld();
  };

  const buildHighlight = (cover: Cover | null): void => {
    emptyGroup(highlight, false);
    if (cover === null) {
      return;
    }
    const matrix = new THREE.Matrix4();
    if (cover.tiles.length > 0) {
      const mesh = new THREE.InstancedMesh(
        unitTile,
        cover.refused ? highlightMaterials.refused : highlightMaterials.tiles,
        cover.tiles.length,
      );
      cover.tiles.forEach((tile, index) => {
        matrix.makeTranslation(tile.x + 0.5, GRID_LIFT * 2, tile.y + 0.5);
        mesh.setMatrixAt(index, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.renderOrder = 10;
      highlight.add(mesh);
    }
    if (cover.edges.length > 0) {
      const mesh = new THREE.InstancedMesh(unitBox, highlightMaterials.edges, cover.edges.length);
      cover.edges.forEach((edge, index) => {
        // A north Edge runs from west to east along the north side of its Tile, and a west Edge from north to south.
        if (edge.line === 'north') {
          matrix
            .makeScale(1, HIGHLIGHT_HEIGHT, HIGHLIGHT_WIDTH)
            .setPosition(edge.x + 0.5, HIGHLIGHT_HEIGHT / 2, edge.y);
        } else {
          matrix
            .makeScale(HIGHLIGHT_WIDTH, HIGHLIGHT_HEIGHT, 1)
            .setPosition(edge.x, HIGHLIGHT_HEIGHT / 2, edge.y + 0.5);
        }
        mesh.setMatrixAt(index, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.renderOrder = 11;
      highlight.add(mesh);
    }
  };

  // MAPED, Regions: four thin bars along the outline of the Region, over the highlight of what a Paste would cover.
  const buildRegion = (region: Region | null): void => {
    emptyGroup(regionOutline, false);
    if (region === null) {
      return;
    }
    const { x, y, width, height } = region;
    const thick = HIGHLIGHT_WIDTH / 2;
    const bars: readonly (readonly [number, number, number, number])[] = [
      // The centre and the size on the floor of each bar: north, south, west, and east.
      [x + width / 2, y, width + thick, thick],
      [x + width / 2, y + height, width + thick, thick],
      [x, y + height / 2, thick, height + thick],
      [x + width, y + height / 2, thick, height + thick],
    ];
    const mesh = new THREE.InstancedMesh(unitBox, highlightMaterials.region, bars.length);
    const matrix = new THREE.Matrix4();
    bars.forEach(([centreX, centreZ, across, along], index) => {
      matrix.makeScale(across, HIGHLIGHT_HEIGHT, along).setPosition(centreX, HIGHLIGHT_HEIGHT / 2, centreZ);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.renderOrder = 12;
    regionOutline.add(mesh);
  };

  const buildMarks = (tiles: readonly TilePosition[]): void => {
    emptyGroup(marks, false);
    if (tiles.length === 0) {
      return;
    }
    const mesh = new THREE.InstancedMesh(unitBox, markMaterial, tiles.length * 2);
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3(MARK_LENGTH, MARK_HEIGHT, MARK_WIDTH);
    const up = new THREE.Vector3(0, 1, 0);
    const turns = [Math.PI / 4, -Math.PI / 4].map((angle) =>
      new THREE.Quaternion().setFromAxisAngle(up, angle),
    );
    tiles.forEach((tile, index) => {
      position.set(tile.x + 0.5, MARK_HEIGHT / 2 + GRID_LIFT, tile.y + 0.5);
      turns.forEach((turn, bar) => {
        mesh.setMatrixAt(index * 2 + bar, matrix.compose(position, turn, scale));
      });
    });
    mesh.instanceMatrix.needsUpdate = true;
    marks.add(mesh);
  };

  /** The tints of Tiles are one picture as large as the Combat map shown, made anew when its size changes. */
  const buildTileTints = (): void => {
    if (tileTints !== null && tileTints.width === map.width && tileTints.height === map.height) {
      return;
    }
    dropTileTints();
    const texture = new THREE.DataTexture(
      new Uint8Array(map.width * map.height * 4),
      map.width,
      map.height,
      THREE.RGBAFormat,
    );
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.needsUpdate = true;
    // The picture has its first row in the north, as `tintTexels` writes it.
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([0, 0, 0, map.width, 0, 0, 0, 0, map.height, map.width, 0, map.height]),
        3,
      ),
    );
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
    geometry.setIndex([0, 2, 1, 2, 3, 1]);
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
    );
    mesh.position.y = TILE_TINT_LIFT;
    // Over the tints of the Starting areas, which lie in the same plane of the picture drawn.
    mesh.renderOrder = 1;
    mesh.visible = false;
    scene.add(mesh);
    tileTints = { mesh, texture, width: map.width, height: map.height };
    tinted = [];
    const shadeTexture = new THREE.DataTexture(
      new Uint8Array(map.width * map.height * 4),
      map.width,
      map.height,
      THREE.RGBAFormat,
    );
    shadeTexture.magFilter = THREE.NearestFilter;
    shadeTexture.minFilter = THREE.NearestFilter;
    shadeTexture.needsUpdate = true;
    // Sight: each Tile in sight of a Combatant is covered in Sight, as opaque as its shade, with a black line at the
    // rim.
    const shadeMesh = new THREE.Mesh(
      geometry.clone(),
      new THREE.ShaderMaterial({
        uniforms: {
          strengths: { value: shadeTexture },
          tiles: { value: new THREE.Vector2(map.width, map.height) },
          colour: { value: shadeColour },
          rim: { value: new THREE.Color('#000000') },
        },
        vertexShader: SHADE_VERTEX,
        fragmentShader: SHADE_FRAGMENT,
        transparent: true,
        depthWrite: false,
      }),
    );
    shadeMesh.position.y = TILE_TINT_LIFT * 1.5;
    shadeMesh.renderOrder = 2;
    shadeMesh.visible = false;
    scene.add(shadeMesh);
    tileShade = { mesh: shadeMesh, texture: shadeTexture };
    shaded = [];
  };
  const dropTileTints = (): void => {
    if (tileTints !== null) {
      scene.remove(tileTints.mesh);
      tileTints.mesh.geometry.dispose();
      tileTints.mesh.material.dispose();
      tileTints.texture.dispose();
      tileTints = null;
    }
    if (tileShade !== null) {
      scene.remove(tileShade.mesh);
      tileShade.mesh.geometry.dispose();
      tileShade.mesh.material.dispose();
      tileShade.texture.dispose();
      tileShade = null;
    }
  };
  const drawTileTints = (tints: readonly TileTint[]): void => {
    // The same tints, e.g. none at all, are not written again.
    if (tileTints === null || tints === tinted || (tints.length === 0 && tinted.length === 0)) {
      return;
    }
    tinted = tints;
    tileTints.mesh.visible = tints.length > 0;
    tileTints.texture.image.data.set(tintTexels(tileTints.width, tileTints.height, tints, tintColours));
    tileTints.texture.needsUpdate = true;
  };

  const drawTileShade = (shade: readonly ShadedTile[]): void => {
    if (
      tileShade === null ||
      tileTints === null ||
      shade === shaded ||
      (shade.length === 0 && shaded.length === 0)
    ) {
      return;
    }
    shaded = shade;
    tileShade.mesh.visible = shade.length > 0;
    tileShade.texture.image.data.set(shadeTexels(tileTints.width, tileTints.height, shade));
    tileShade.texture.needsUpdate = true;
  };

  /** The last Tactical combat drawn, which is drawn again on the Combat map as a change left it. */
  let combatView: CombatView | null = null;
  /**
   * Blasts on the Map view, Light and shake: how far the Blasts of the moment move the camera, to its right and up, in
   * metres. The point it looks at stays where it is for the pointer.
   */
  const STILL: { readonly x: number; readonly y: number } = { x: 0, y: 0 };
  let shaken = STILL;
  /** Sets the camera where the view has it, moved by the shake of the moment. */
  const aimCamera = (): void => {
    const position = cameraPosition(view, Math.hypot(map.width, map.height) * 2 + 50);
    camera.position.set(position.x, position.y, position.z);
    camera.lookAt(view.targetX, 0, view.targetZ);
    if (shaken.x !== 0 || shaken.y !== 0) {
      camera.translateX(shaken.x);
      camera.translateY(shaken.y);
    }
  };
  const drawn = {
    matrix: new THREE.Matrix4(),
    position: new THREE.Vector3(),
    scale: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    euler: new THREE.Euler(0, 0, 0, 'YXZ'),
    along: new THREE.Vector3(),
    ahead: new THREE.Vector3(0, 0, 1),
    level: new THREE.Quaternion(),
    colour: new THREE.Color(),
  };
  /** A solid, turned around the upright axis and then tipped around its own axis from side to side. */
  const putSolid = (pool: Pool, solid: Solid, colour: Three.Color): void => {
    drawn.position.set(solid.x, solid.y, solid.z);
    drawn.scale.set(solid.sizeX, solid.sizeY, solid.sizeZ);
    drawn.quaternion.setFromEuler(drawn.euler.set(solid.pitch, solid.turn, 0, 'YXZ'));
    pool.put(drawn.matrix.compose(drawn.position, drawn.quaternion, drawn.scale), colour);
  };
  /** A bar of a square section from one point to another. */
  const putBetween = (
    pool: Pool,
    from: ScenePoint,
    to: ScenePoint,
    width: number,
    colour: Three.Color,
  ): void => {
    drawn.along.set(to.x - from.x, to.y - from.y, to.z - from.z);
    const length = drawn.along.length();
    if (length <= 0) {
      return;
    }
    drawn.quaternion.setFromUnitVectors(drawn.ahead, drawn.along.divideScalar(length));
    drawn.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    drawn.scale.set(width, width, length);
    pool.put(drawn.matrix.compose(drawn.position, drawn.quaternion, drawn.scale), colour);
  };
  /** A dashed line of bars from one point to another, each dash `AIM_DASH` long after a gap of `AIM_GAP`. */
  const putDashes = (
    pool: Pool,
    from: ScenePoint,
    to: ScenePoint,
    width: number,
    colour: Three.Color,
  ): void => {
    const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    const at = (along: number): ScenePoint => {
      const share = Math.min(1, along / length);
      return {
        x: from.x + (to.x - from.x) * share,
        y: from.y + (to.y - from.y) * share,
        z: from.z + (to.z - from.z) * share,
      };
    };
    for (let along = 0; along < length; along += AIM_DASH + AIM_GAP) {
      putBetween(pool, at(along), at(along + AIM_DASH), width, colour);
    }
  };
  /**
   * Blasts on the Map view: the colour of what glows this hot, this bright: from a dark red over Accent and Warning to
   * a pale yellow, and white above that. What glows is the darker the less it glows.
   */
  const heatColour = (heat: number, glow: number): Three.Color => {
    const stops = blastColours.heat;
    const at = Math.min(1, Math.max(0, heat)) * (stops.length - 1);
    const low = Math.min(stops.length - 2, Math.floor(at));
    drawn.colour.copy(stops[low] as Three.Color).lerp(stops[low + 1] as Three.Color, at - low);
    if (heat > 1) {
      drawn.colour.lerp(blastColours.white, Math.min(1, (heat - 1) / 0.2));
    }
    return drawn.colour.multiplyScalar(glow);
  };
  /** Blasts on the Map view: one solid of an Explosive, or of what a figure holds over its Release. */
  const putShape = (shape: BlastShape): void => {
    const colour = blastColours.shapes[shape.colour];
    if (shape.shape === 'ball') {
      drawn.position.set(shape.from.x, shape.from.y, shape.from.z);
      pools.shapeBalls.put(
        drawn.matrix.compose(drawn.position, drawn.level, drawn.scale.setScalar(shape.width / 2)),
        colour,
      );
      return;
    }
    putBetween(
      { box: pools.chunks, cone: pools.cones, cylinder: pools.cylinders, crystal: pools.crystals }[
        shape.shape
      ],
      shape.from,
      shape.to,
      shape.width,
      colour,
    );
  };
  /**
   * CSIM, Symbols, Go to marks: the mark of the Tile a Go to names, fully opaque in its colour and outlined in black,
   * so that it stands out on every floor of the textured look.
   */
  const putGoToMark = (tile: TilePosition, colour: Three.Color): void => {
    for (const bar of destinationMark(tile)) {
      putFloorBar(
        { ...bar, sizeX: bar.sizeX + GO_TO_OUTLINE * 2, sizeZ: bar.sizeZ + GO_TO_OUTLINE * 2 },
        FLOOR_MARK_LIFT,
        markOutline,
        pools.markOutlines,
      );
    }
    for (const bar of destinationMark(tile)) {
      putFloorBar(bar, FLOOR_MARK_LIFT, colour, pools.marks);
    }
  };
  /** A flat bar that lies on the floor. */
  const putFloorBar = (bar: FloorBar, lift: number, colour: Three.Color, pool: Pool = pools.over): void => {
    putSolid(
      pool,
      {
        x: bar.x,
        y: lift,
        z: bar.z,
        sizeX: bar.sizeX,
        sizeY: PATH_HEIGHT,
        sizeZ: bar.sizeZ,
        turn: 0,
        pitch: 0,
      },
      colour,
    );
  };

  /**
   * The pen of a picture that is drawn while a Tactical combat runs, e.g. a name. Such a picture is kept in memory: on
   * the graphics card a small one can hold up several frames before it is drawn and copied into its texture.
   */
  const penOf = (picture: HTMLCanvasElement): CanvasRenderingContext2D | null =>
    picture.getContext('2d', { willReadFrequently: true });
  /**
   * CSIM, Symbols: the picture of a symbol, in white, so that each use gives it its colour. The symbol of a Task
   * stands on a dark disc, and the triangle of the Exposure has a dark rim, so that both read over any ground.
   */
  const symbolTextures = new Map<SymbolId, Three.CanvasTexture>();
  const symbolTexture = (id: SymbolId): Three.CanvasTexture => {
    let made = symbolTextures.get(id);
    if (made === undefined) {
      const picture = document.createElement('canvas');
      picture.width = SYMBOL_PIXELS;
      picture.height = SYMBOL_PIXELS;
      const pen = penOf(picture);
      if (pen !== null) {
        const shape = SYMBOLS[id];
        const onDisc = id !== 'triangle';
        if (onDisc) {
          pen.fillStyle = 'rgba(13, 13, 11, 0.85)';
          pen.beginPath();
          pen.arc(SYMBOL_PIXELS / 2, SYMBOL_PIXELS / 2, SYMBOL_PIXELS / 2 - 1, 0, Math.PI * 2);
          pen.fill();
        }
        const inset = SYMBOL_PIXELS * (onDisc ? 0.2 : 0.08);
        const scale = (SYMBOL_PIXELS - inset * 2) / SYMBOL_BOX;
        pen.translate(inset, inset);
        pen.scale(scale, scale);
        pen.lineCap = 'round';
        pen.lineJoin = 'round';
        if (!onDisc) {
          pen.strokeStyle = 'rgba(13, 13, 11, 0.9)';
          pen.lineWidth = 3;
          pen.stroke(new Path2D(shape.fill));
        }
        pen.fillStyle = '#ffffff';
        pen.strokeStyle = '#ffffff';
        pen.lineWidth = SYMBOL_STROKE;
        if (shape.fill !== '') {
          pen.fill(new Path2D(shape.fill));
        }
        if (shape.stroke !== '') {
          pen.stroke(new Path2D(shape.stroke));
        }
      }
      made = new THREE.CanvasTexture(picture);
      made.colorSpace = THREE.SRGBColorSpace;
      symbolTextures.set(id, made);
    }
    return made;
  };
  /**
   * CSIM, Symbols: the symbols over the Combatants, each a picture that is turned to the camera and seen through
   * walls. They are kept from one draw to the next, and those a draw does not need are hidden.
   */
  const symbolSprites: Three.Sprite[] = [];
  let symbolsPut = 0;
  /** How large a symbol is, in metres: its size, or what its least size on the screen comes to as the camera stands. */
  const symbolSize = (): number =>
    Math.max(SYMBOL_SIZE, hostHeight > 0 ? (SYMBOL_LEAST_POINTS * view.viewHeight) / hostHeight : 0);
  /** `centre` says which point of the picture stands over the Combatant, from 0 at its left edge to 1 at its right. */
  const putSymbol = (
    id: SymbolId,
    at: FloorPoint,
    centre: number,
    colour: Three.Color,
    opacity: number,
    height = SYMBOL_HEIGHT,
  ): void => {
    let sprite = symbolSprites[symbolsPut];
    if (sprite === undefined) {
      sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }),
      );
      sprite.renderOrder = 11;
      combat.add(sprite);
      symbolSprites.push(sprite);
    }
    symbolsPut += 1;
    const texture = symbolTexture(id);
    if (sprite.material.map !== texture) {
      sprite.material.map = texture;
      sprite.material.needsUpdate = true;
    }
    sprite.material.color.copy(colour);
    sprite.material.opacity = opacity;
    sprite.center.set(centre, 0.5);
    sprite.scale.setScalar(symbolSize());
    sprite.position.set(at.x, height, at.z);
    sprite.visible = true;
  };

  /**
   * CSIM, Symbols, Health bars and Strain bars; What each side knows: the strips under the Combatants, each a plain
   * rectangle that is turned to the camera and seen through walls. They are kept from one draw to the next, and those a
   * draw does not need are hidden.
   */
  const stripSprites: Three.Sprite[] = [];
  let stripsPut = 0;
  const stripColours = { back: new THREE.Color('#14130f'), fill: new THREE.Color() };
  /**
   * One strip over a Combatant: `left` and `top` say where its left and its top edge lie, to the right of and below
   * the point where the symbol of the Task stands, in metres as the camera shows them.
   */
  const putStrip = (
    at: FloorPoint,
    left: number,
    top: number,
    width: number,
    height: number,
    colour: Three.Color,
    order: number,
  ): void => {
    if (width <= 0) {
      return;
    }
    let sprite = stripSprites[stripsPut];
    if (sprite === undefined) {
      sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }),
      );
      combat.add(sprite);
      stripSprites.push(sprite);
    }
    stripsPut += 1;
    sprite.renderOrder = order;
    sprite.material.color.copy(colour);
    sprite.center.set(-left / width, 1 + top / height);
    sprite.scale.set(width, height, 1);
    // Health bars: a strip hangs from the floor under the feet of its Combatant.
    sprite.position.set(at.x, 0, at.z);
    sprite.visible = true;
  };
  const stripColourOf: Readonly<Record<StripColour, Three.Color>> = {
    text: combatColours.text,
    warning: combatColours.warning,
    accent: combatColours.ring,
    danger: combatColours.danger,
    beam: combatColours.shots.beam,
  };
  /**
   * The strips under a Combatant, one under the other on a dark ground: the thin one of its armor, the thicker one of
   * its health, and the thin ones of its Time left and of its strain, each only where it has it. Gives how far down
   * they reach, as a share of the size of a symbol: 0 where it has none.
   */
  const putStrips = (item: FigureSymbols): number => {
    const strips: { readonly share: number; readonly high: number; readonly colour: Three.Color | string }[] =
      [];
    const thin = (strip: FigureStrip): void => {
      strips.push({ share: strip.share, high: STRIP_THIN, colour: stripColourOf[strip.colour] });
    };
    if (item.health !== null) {
      if (item.health.armor !== null) {
        strips.push({ share: item.health.armor, high: STRIP_THIN, colour: combatColours.flash.armor });
      }
      strips.push({
        share: item.health.health,
        high: STRIP_THICK,
        colour: healthBarHex(item.health.health),
      });
    }
    if (item.timeLeft !== null) {
      strips.push({ share: item.timeLeft, high: STRIP_THIN, colour: combatColours.outlookBar });
    }
    item.strain.forEach(thin);
    if (strips.length === 0) {
      return 0;
    }
    const size = symbolSize();
    const width = size * 1.5;
    const rim = size * STRIP_RIM;
    const high = strips.reduce((sum, strip) => sum + strip.high * size + rim, rim);
    let top = size * STRIP_TOP;
    putStrip(item.at, -width / 2 - rim, top - rim, width + 2 * rim, high, stripColours.back, 12);
    for (const strip of strips) {
      putStrip(
        item.at,
        -width / 2,
        top,
        width * strip.share,
        strip.high * size,
        stripColours.fill.set(strip.colour),
        13,
      );
      top += strip.high * size + rim;
    }
    return top / size;
  };
  /**
   * CSIM, Symbols: the picture of a name, in white on a dark ground, as wide as the name asks for.
   */
  const nameTextures = new Map<string, { texture: Three.CanvasTexture; aspect: number }>();
  const nameTexture = (name: string): { texture: Three.CanvasTexture; aspect: number } => {
    let made = nameTextures.get(name);
    if (made === undefined) {
      const picture = document.createElement('canvas');
      const pen = penOf(picture);
      const font = `600 ${Math.round(NAME_PIXELS * 0.6)}px ${getComputedStyle(host).fontFamily || 'sans-serif'}`;
      let width = NAME_PIXELS * 3;
      if (pen !== null) {
        pen.font = font;
        width = Math.ceil(pen.measureText(name).width + NAME_PIXELS * 0.6);
      }
      // Sizing the picture clears what the pen was set to.
      picture.width = width;
      picture.height = NAME_PIXELS;
      if (pen !== null) {
        pen.fillStyle = 'rgba(13, 13, 11, 0.85)';
        pen.beginPath();
        pen.roundRect(0, 0, width, NAME_PIXELS, NAME_PIXELS * 0.25);
        pen.fill();
        pen.font = font;
        pen.fillStyle = '#ffffff';
        pen.textAlign = 'center';
        pen.textBaseline = 'middle';
        pen.fillText(name, width / 2, NAME_PIXELS / 2 + 2);
      }
      const texture = new THREE.CanvasTexture(picture);
      texture.colorSpace = THREE.SRGBColorSpace;
      made = { texture, aspect: width / NAME_PIXELS };
      nameTextures.set(name, made);
    }
    return made;
  };
  /** The names under the Combatants, each turned to the camera and seen through walls, kept as the symbols are. */
  const nameSprites: Three.Sprite[] = [];
  let namesPut = 0;
  const nameHeight = (): number => symbolSize() * NAME_SHARE;
  /**
   * `under` says how far down the strips under the Combatant reach, as `putStrips` gives it, `line` which line of text
   * under the Combatant it is, from 0, and `side` in whose colour it is; a name is in Text.
   */
  const putName = (
    at: FloorPoint,
    name: string,
    under: number,
    { onFloor = false, line = 0, side = null as Side | null } = {},
  ): void => {
    let sprite = nameSprites[namesPut];
    if (sprite === undefined) {
      sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }),
      );
      sprite.renderOrder = 14;
      combat.add(sprite);
      nameSprites.push(sprite);
    }
    namesPut += 1;
    const { texture, aspect } = nameTexture(name);
    if (sprite.material.map !== texture) {
      sprite.material.map = texture;
      sprite.material.needsUpdate = true;
    }
    sprite.material.color.copy(side === null ? combatColours.text : combatColours.areas[side]);
    sprite.userData['aspect'] = aspect;
    sprite.userData['onFloor'] = onFloor;
    // The top edge of the name stands a little under the feet, and under the strips where some are drawn. PCAT, All
    // kinds: a name on the floor stands on its point, as large as the floor has it whatever the zoom, and what stands
    // in front of it hides it, so that it is read as the name of the Piece behind it and of no other.
    sprite.center.set(
      0.5,
      onFloor ? 0 : 1 + line * TEXT_LINE + (under > 0 ? under + NAME_UNDER_STRIPS : NAME_UNDER) / NAME_SHARE,
    );
    sprite.material.depthTest = onFloor;
    const high = onFloor ? FLOOR_NAME_HEIGHT : nameHeight();
    sprite.scale.set(high * aspect, high, 1);
    sprite.position.set(at.x, 0, at.z);
    sprite.visible = true;
  };
  /**
   * CSIM, Sight, Firing cone: the Firing cone and the Hit chance beside the figure of the selected Combatant, in Accent on a
   * dark ground, turned to the camera and seen through walls. Its picture is drawn again whenever its text changes,
   * during an Aim as often as every frame, so it is as wide as the widest text: its texture keeps its size, and the
   * graphics card only writes it anew.
   */
  const coneLabel = (() => {
    const picture = document.createElement('canvas');
    picture.width = NAME_PIXELS * CONE_LABEL_WIDTH;
    picture.height = NAME_PIXELS;
    const texture = new THREE.CanvasTexture(picture);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false }),
    );
    sprite.renderOrder = 14;
    sprite.visible = false;
    combat.add(sprite);
    let shown = '';
    const size = (): void => {
      const high = nameHeight();
      const aspect = picture.width / picture.height;
      sprite.scale.set(high * aspect, high, 1);
      // It stands beside the figure: its left edge its height right of the middle of the figure.
      sprite.center.set(-1 / aspect, 0.5);
    };
    return {
      put(at: FloorPoint, text: string): void {
        const pen = text === shown ? null : penOf(picture);
        if (pen !== null) {
          shown = text;
          pen.font = `600 ${Math.round(NAME_PIXELS * 0.6)}px ${getComputedStyle(host).fontFamily || 'sans-serif'}`;
          const width = Math.ceil(pen.measureText(text).width + NAME_PIXELS * 0.6);
          pen.clearRect(0, 0, picture.width, picture.height);
          pen.fillStyle = 'rgba(13, 13, 11, 0.85)';
          pen.beginPath();
          pen.roundRect(0, 0, width, NAME_PIXELS, NAME_PIXELS * 0.25);
          pen.fill();
          pen.fillStyle = palette.combat.ring;
          pen.textAlign = 'center';
          pen.textBaseline = 'middle';
          pen.fillText(text, width / 2, NAME_PIXELS / 2 + 2);
          texture.needsUpdate = true;
        }
        size();
        sprite.position.set(at.x, CONE_LABEL_HEIGHT, at.z);
        sprite.visible = true;
      },
      hide(): void {
        sprite.visible = false;
      },
      size,
      dispose(): void {
        combat.remove(sprite);
        sprite.material.dispose();
        texture.dispose();
      },
    };
  })();

  /**
   * CSIM, Log lines: the frame around a Combatant that the pressed line of the Tactical log names: four corners in
   * Accent, turned to the camera and seen through walls, which pulse.
   */
  let frameTexture: Three.CanvasTexture | null = null;
  const frameTextureOf = (): Three.CanvasTexture => {
    if (frameTexture === null) {
      const picture = document.createElement('canvas');
      picture.width = SYMBOL_PIXELS * 2;
      picture.height = SYMBOL_PIXELS * 2;
      const pen = penOf(picture);
      if (pen !== null) {
        const size = picture.width;
        const inset = 10;
        const arm = size * 0.24;
        const corners = new Path2D();
        for (const [x, y, dx, dy] of [
          [inset, inset, 1, 1],
          [size - inset, inset, -1, 1],
          [size - inset, size - inset, -1, -1],
          [inset, size - inset, 1, -1],
        ] as const) {
          corners.moveTo(x + dx * arm, y);
          corners.lineTo(x, y);
          corners.lineTo(x, y + dy * arm);
        }
        pen.lineCap = 'round';
        pen.lineJoin = 'round';
        pen.strokeStyle = 'rgba(13, 13, 11, 0.9)';
        pen.lineWidth = 16;
        pen.stroke(corners);
        pen.strokeStyle = '#ffffff';
        pen.lineWidth = 9;
        pen.stroke(corners);
      }
      frameTexture = new THREE.CanvasTexture(picture);
      frameTexture.colorSpace = THREE.SRGBColorSpace;
    }
    return frameTexture;
  };
  const frameSprites: Three.Sprite[] = [];
  let framesPut = 0;
  /** While the Player asks for reduced motion, the frame stands still. */
  const stillFrames =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Sizes the frames as the pulse stands now: each swells and fades a little, and comes back. */
  const sizeFrames = (): void => {
    const swing = stillFrames ? 0 : Math.sin(((performance.now() % FRAME_PULSE) / FRAME_PULSE) * Math.PI * 2);
    const size = Math.max(FRAME_SIZE, symbolSize() * 3) * (1 + 0.07 * swing);
    for (let index = 0; index < framesPut; index += 1) {
      const sprite = frameSprites[index] as Three.Sprite;
      sprite.scale.set(size, size, 1);
      sprite.material.opacity = 0.8 - 0.2 * swing;
    }
  };
  const putFrame = (at: FloorPoint): void => {
    let sprite = frameSprites[framesPut];
    if (sprite === undefined) {
      sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: frameTextureOf(),
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      sprite.renderOrder = 10;
      combat.add(sprite);
      frameSprites.push(sprite);
    }
    framesPut += 1;
    sprite.material.color.copy(combatColours.ring);
    sprite.position.set(at.x, FRAME_HEIGHT, at.z);
    sprite.visible = true;
  };
  /** The frames pulse by drawing a frame of the Map view after each other for as long as one of them stands. */
  let pulseFrame = 0;
  const pulse = (): void => {
    pulseFrame = 0;
    if (disposed || framesPut === 0) {
      return;
    }
    inDrawing(() => {
      sizeFrames();
      renderer.render(scene, shownCamera());
    });
    pulseFrame = requestAnimationFrame(pulse);
  };

  /**
   * CSIM, Combatants on the Map view: the Tactical combat as it is at one moment, drawn anew whenever it is told:
   * the tints of Tiles, the figures, what is read over them, and each shot as far as it has come at the time given.
   */
  const drawCombat = (view: CombatView | null): void => {
    combatView = view;
    for (const pool of Object.values(pools)) {
      pool.begin();
    }
    for (const { pool } of figurePools.values()) {
      pool.begin();
    }
    for (const pool of [...ghostPools.values()].flat()) {
      pool.begin();
    }
    for (const pool of flashPools.values()) {
      pool.begin();
    }
    for (const { mask, line, rim } of figureOutlinePools.values()) {
      mask.begin();
      line.begin();
      rim.begin();
    }
    for (const pool of [...smokePools, bubblePool]) {
      pool.begin();
    }
    looks.chunks.begin();
    /** SSIM, On the Map view: how many Aims have their fill written. */
    let aimFills = 0;
    /** CSIM, Sight, Firing cone: whether the cone is drawn. */
    let coned = false;
    // Blasts on the Map view: the Blasts that have burst at the time drawn, in the order of their Releases.
    const burst = (view?.blasts ?? []).filter(
      (blast) => blast.burst && view !== null && view.time >= blast.burstsAt,
    );
    const nextKey = burst.map((blast) => blast.index).join(',');
    const holes = view?.roofHoles ?? NO_HOLES;
    const isOpenedElsewhere = holes !== roofHoles;
    roofHoles = holes;
    if (nextKey !== burstsKey) {
      burstsKey = nextKey;
      bursts = burst.map((blast) => ({
        x: blast.point.x,
        z: blast.point.z,
        breachRadius: blast.breachRadius,
        blastRadius: blast.blastRadius,
      }));
      opened = holes.length === 0 ? bursts : [...bursts, ...holes];
      piecesStale = true;
    } else if (isOpenedElsewhere) {
      opened = [...bursts, ...holes];
      piecesStale = true;
    }
    symbolsPut = 0;
    stripsPut = 0;
    namesPut = 0;
    framesPut = 0;
    drawTileTints(view?.tints ?? []);
    drawTileShade(view?.shade ?? []);
    const effects = shotEffects(view?.shots ?? [], view?.time ?? 0, view?.eye ?? null);
    // Blasts on the Map view: each Explosive, its Blast, the rubble and the scorch, and the flames, as they stand at
    // the time of the view. The camera stays still while the system asks for reduced motion.
    const blasts =
      view === null
        ? null
        : blastParts(
            view.blasts,
            view.flames,
            view.scorched,
            view.time,
            stillFrames,
            blastRoom,
            view.thrown ?? [],
          );
    // Demolition simulator, Rail weapons: the beams, and the puffs, the sparks, and the lights after those of the Blasts.
    const rail = railParts(view?.rail ?? [], view?.time ?? 0, blastRoom);

    if (view !== null) {
      for (const figure of view.figures) {
        // What each side knows: the figure of a Contact tells nothing of what becomes of its Combatant.
        if (figure.ghost === true) {
          const shade = drawn.colour.setScalar(figureShade(figure));
          const parts = figureParts(figure);
          if (view.outlined?.has(figure.id) === true) {
            putFigureOutline(parts, figure.side);
          }
          for (const part of parts) {
            drawn.matrix.fromArray(part.matrix);
            for (const pool of ghostPoolsOf(part.mesh, figure.side)) {
              pool.put(drawn.matrix, shade);
            }
          }
          continue;
        }
        // Fire: a hit shakes the figure of its target.
        const pose = movedPose(figure, hitShake(view.shots, view.time, figure.id));
        // Fallen: a figure darkens as it falls.
        const shade = drawn.colour.setScalar(figureShade(pose));
        // Fire, and Blasts on the Map view, Harm: a hit, a Blast, or a burn that took armor or health makes the figure
        // flash; of several, the strongest flash is seen.
        const hit = hitFlash(view.shots, view.time, figure.id);
        const harmed = harmFlash(view.harms, view.time, figure.id);
        const flash = harmed !== null && (hit === null || harmed.strength > hit.strength) ? harmed : hit;
        const flashStep =
          flash === null ? -1 : Math.min(FLASH_STEPS, Math.round(flash.strength * FLASH_STEPS)) - 1;
        const parts = figureParts(pose);
        if (view.outlined?.has(figure.id) === true) {
          putFigureOutline(parts, pose.side);
        }
        for (const part of parts) {
          figurePool(part.mesh, pose.side).put(drawn.matrix.fromArray(part.matrix), shade);
          if (flash !== null && flashStep >= 0) {
            flashPool(part.mesh, flashStep).put(drawn.matrix, combatColours.flash[flash.took]);
          }
        }
        // Release: the Explosive in its hand, the tube it launches from, or the Explosive it has set down.
        for (const shape of heldShapes(pose)) {
          putShape(shape);
        }
        if (figure.ring !== null) {
          const ring = standingPoint(figure);
          drawn.position.set(ring.x, RING_LIFT, ring.z);
          (figure.ring === 'selected' ? pools.rings : pools.thinRings).put(
            drawn.matrix.compose(drawn.position, drawn.level, drawn.scale.set(1, 1, 1)),
            combatColours.ring,
          );
        }
        const aim = aimLine(pose);
        if (aim !== null) {
          putBetween(pools.faint, aim.from, aim.to, AIM_WIDTH, combatColours.aim);
          // The two lines beside it open from the weapon by the Firing cone, and close as the Aim narrows it.
          for (const beside of aim.beside) {
            putBetween(pools.fainter, aim.from, beside, AIM_SPREAD_WIDTH, combatColours.aim);
          }
          // SSIM, On the Map view: dashed lines at half the Firing cone to either side, within which half the shots fall.
          if (pose.aim?.half === true) {
            for (const half of aim.half) {
              putDashes(pools.fainter, aim.from, half, AIM_SPREAD_WIDTH, combatColours.aim);
            }
          }
          // SSIM, On the Map view: between them a faint fill, so that the Firing cone reads far off.
          if (pose.aim?.fill === true && aimFills < AIM_FILLS) {
            aimFillPositions.set(
              [
                aim.from.x,
                aim.from.y,
                aim.from.z,
                aim.beside[0].x,
                aim.beside[0].y,
                aim.beside[0].z,
                aim.beside[1].x,
                aim.beside[1].y,
                aim.beside[1].z,
              ],
              aimFills * 9,
            );
            aimFills += 1;
          }
        }
        // CSIM, Sight, Firing cone: as the Shooting simulator draws an Aim, in Accent, with the Firing cone and the Hit
        // chance beside the figure.
        const cone = view.cone ?? null;
        const coneLines = cone !== null && cone.combatant === figure.id ? spreadConeLines(pose, cone) : null;
        if (cone !== null && coneLines !== null) {
          coned = true;
          putBetween(pools.faint, coneLines.from, coneLines.to, CONE_WIDTH, combatColours.ring);
          for (const beside of coneLines.beside) {
            putBetween(pools.faint, coneLines.from, beside, CONE_WIDTH, combatColours.ring);
          }
          for (const half of coneLines.half) {
            putDashes(pools.faint, coneLines.from, half, CONE_WIDTH, combatColours.ring);
          }
          coneFillPositions.set([
            coneLines.from.x,
            coneLines.from.y,
            coneLines.from.z,
            coneLines.beside[0].x,
            coneLines.beside[0].y,
            coneLines.beside[0].z,
            coneLines.beside[1].x,
            coneLines.beside[1].y,
            coneLines.beside[1].z,
          ]);
          coneLabel.put(standingPoint(pose), cone.label);
        }
      }

      // Blasts on the Map view: the solids of the Explosives under way, the chunks that fly and the rubble, each in
      // the colour of its Piece, the darker the more soot is on it, and the scorch on the floor, each mark turned its
      // own way.
      if (blasts !== null) {
        for (const shape of blasts.shapes) {
          putShape(shape);
        }
        // Breaking: in the textured look a chunk shows the pattern of its PieceMaterial, in the look of flat colours
        // its plain `color`, and in the look of mono colours Mono piece.
        for (const chunk of blasts.chunks) {
          const { solid } = chunk;
          const lies =
            look !== 'flat' ? looks.layerOf(chunk.material) : { layer: WHITE_LAYER, repeat: [1, 1] as const };
          drawn.position.set(solid.x, solid.y, solid.z);
          drawn.scale.set(solid.sizeX, solid.sizeY, solid.sizeZ);
          drawn.quaternion.setFromEuler(drawn.euler.set(solid.pitch, solid.turn, 0, 'YXZ'));
          looks.chunks.put(
            drawn.matrix.compose(drawn.position, drawn.quaternion, drawn.scale),
            look !== 'flat'
              ? drawn.colour.setScalar(chunk.shade)
              : drawn.colour.copy(chunkColourOf(chunk.colour)).multiplyScalar(chunk.shade),
            lies.layer,
            [solid.sizeX, solid.sizeY, solid.sizeZ],
            lies.repeat,
            chunk.place,
          );
        }
        for (const mark of blasts.scorch) {
          drawn.position.set(mark.x, SCORCH_LIFT, mark.z);
          drawn.quaternion.setFromEuler(drawn.euler.set(0, mark.x * 12.9898 + mark.z * 78.233, 0, 'YXZ'));
          pools.scorch.put(
            drawn.matrix.compose(
              drawn.position,
              drawn.quaternion,
              drawn.scale.set(mark.radius * 2, 1, mark.radius * 2),
            ),
            blastColours.scorch,
          );
        }
      }
      // Orders by pointer, Blast: what the Blast of the Use explosive under the pointer would do. A ring around the Blast
      // point marks how far it would break Voxel columns, in Accent, and a thinner one how far it would harm
      // Combatants, in Danger; each Voxel column that would break is tinted in Danger, and each Tile that would burn
      // in Warning.
      const preview = view.blastPreview;
      if (preview !== null) {
        for (const tile of preview.burning) {
          drawn.position.set(tile.x + 0.5, BURNING_LIFT, tile.y + 0.5);
          pools.burning.put(
            drawn.matrix.compose(drawn.position, drawn.level, drawn.scale.set(1, 1, 1)),
            combatColours.warning,
          );
        }
        for (const column of preview.columns) {
          putSolid(pools.faint, column, combatColours.danger);
        }
        const rings = [
          { radius: preview.breachRadius, width: BREACH_RING_WIDTH, colour: combatColours.ring },
          { radius: preview.blastRadius, width: BLAST_RING_WIDTH, colour: combatColours.danger },
        ];
        for (const ring of rings) {
          for (const stretch of ringStretches(preview.at, ring.radius)) {
            putSolid(
              pools.over,
              {
                x: stretch.x,
                y: PATH_LIFT,
                z: stretch.z,
                sizeX: ring.width,
                sizeY: PATH_HEIGHT,
                sizeZ: stretch.length,
                turn: stretch.turn,
                pitch: 0,
              },
              ring.colour,
            );
          }
        }
      }

      for (const bar of view.bars) {
        putSolid(pools.over, { ...bar, y: bar.sizeY / 2, turn: 0, pitch: 0 }, combatColours.outlookBar);
      }
      // Symbols, Go to marks: the Tile that the Go to of each Combatant names, and the Path to it, in the colour of
      // the Starting area of its side.
      for (const mark of view.goTos) {
        const colour = combatColours.areas[mark.side];
        if (mark.tile !== null) {
          putGoToMark(mark.tile, colour);
        }

        for (const stretch of mark.path) {
          putSolid(
            pools.over,
            {
              x: stretch.x,
              y: PATH_LIFT,
              z: stretch.z,
              sizeX: GO_TO_PATH_WIDTH,
              sizeY: PATH_HEIGHT,
              sizeZ: stretch.length,
              turn: stretch.turn,
              pitch: 0,
            },
            colour,
          );
        }
      }
      // Symbols: the symbol of its Task stands over each Combatant, with its left half over it when the triangle of
      // its Exposure stands beside it at the right.
      const strips: { readonly at: FloorPoint; readonly under: number }[] = [];
      for (const item of view.symbols) {
        if (item.task !== null) {
          putSymbol(item.task, item.at, 1.03, stripColourOf[item.colour], 1);
        }
        const under = putStrips(item);
        if (under > 0) {
          strips.push({ at: item.at, under });
        }
        if (item.severity !== null) {
          putSymbol(
            'triangle',
            item.at,
            -0.03,
            drawn.colour.set(dangerScaleHex(item.severity)),
            exposureOpacity(item.severity),
          );
        }
      }
      // Symbols, and Log lines: the name under a Combatant, and the frame around one that a pressed line names.
      const underAt = (at: FloorPoint): number =>
        strips.find((item) => item.at.x === at.x && item.at.z === at.z)?.under ?? 0;
      for (const label of view.labels) {
        if (label.framed) {
          putFrame(label.at);
        }
        if (label.name !== null) {
          putName(label.at, label.name, underAt(label.at), { onFloor: label.onFloor === true });
        }
      }
      // What each side knows: a question mark over the Tile of each Contact of a Combatant that is not Spotted, in the
      // Side colour of the Combatant, with a ring on the floor where no figure stands for it and a dashed line from
      // there to where it really is.
      for (const mark of view.contacts) {
        const colour = combatColours.areas[mark.side];
        putSymbol('question', mark.at, 0.5, colour, 1, mark.figure ? SYMBOL_HEIGHT : CONTACT_HEIGHT);
        if (!mark.figure) {
          drawn.position.set(mark.at.x, RING_LIFT, mark.at.z);
          pools.thinRings.put(
            drawn.matrix.compose(drawn.position, drawn.level, drawn.scale.set(1, 1, 1)),
            colour,
          );
        }
        if (mark.really !== null) {
          for (const stretch of floorLineStretches(mark.at, mark.really, true)) {
            putSolid(
              pools.over,
              {
                x: stretch.x,
                y: PATH_LIFT,
                z: stretch.z,
                sizeX: GO_TO_PATH_WIDTH,
                sizeY: PATH_HEIGHT,
                sizeZ: stretch.length,
                turn: stretch.turn,
                pitch: 0,
              },
              colour,
            );
          }
        }
      }
      for (const tile of view.destinationTiles) {
        putGoToMark(tile, combatColours.destination);
      }
      // Plans and Jobs: the lines and the ways on the floor, the Tiles outlined, and the lines of text, which
      // stand under the name of the Combatant where that is shown.
      const commands = view.commands ?? null;
      if (commands !== null) {
        const putThin = (stretches: readonly Segment[], side: Side): void => {
          for (const stretch of stretches) {
            putSolid(
              pools.over,
              {
                x: stretch.x,
                y: PATH_LIFT,
                z: stretch.z,
                sizeX: GO_TO_PATH_WIDTH,
                sizeY: PATH_HEIGHT,
                sizeZ: stretch.length,
                turn: stretch.turn,
                pitch: 0,
              },
              combatColours.areas[side],
            );
          }
        };
        for (const { from, to, dashed, side } of commands.lines) {
          putThin(floorLineStretches(from, to, dashed), side);
        }
        for (const { segments, side } of commands.paths) {
          putThin(segments, side);
        }
        for (const mark of commands.outlines) {
          for (const bar of tileOutline(mark.tile)) {
            putFloorBar(bar, FLOOR_MARK_LIFT, combatColours.areas[mark.side]);
          }
        }
        for (const { at, lines, side } of commands.texts) {
          const first = view.labels.some(
            (label) => label.name !== null && label.at.x === at.x && label.at.z === at.z,
          )
            ? 1
            : 0;
          lines.forEach((text, place) => {
            putName(at, text, underAt(at), { line: first + place, side });
          });
        }
      }
      for (const stretch of view.path) {
        putSolid(
          pools.over,
          {
            x: stretch.x,
            y: PATH_LIFT,
            z: stretch.z,
            sizeX: PATH_WIDTH,
            sizeY: PATH_HEIGHT,
            sizeZ: stretch.length,
            turn: stretch.turn,
            pitch: 0,
          },
          combatColours.path,
        );
      }
      // Sight: the Sight lines run between Combatants at the height of the shoulders.
      for (const line of view.lines) {
        const { width } = LINE_LOOKS[line.look];
        for (const stretch of lineStretches(line)) {
          putSolid(
            pools.over,
            {
              x: stretch.x,
              y: SHOULDER_HEIGHT,
              z: stretch.z,
              sizeX: width,
              sizeY: width,
              sizeZ: stretch.length,
              turn: stretch.turn,
              pitch: 0,
            },
            combatColours.lines[line.look],
          );
        }
      }
    }

    for (let index = symbolsPut; index < symbolSprites.length; index += 1) {
      (symbolSprites[index] as Three.Sprite).visible = false;
    }
    for (let index = stripsPut; index < stripSprites.length; index += 1) {
      (stripSprites[index] as Three.Sprite).visible = false;
    }
    for (let index = namesPut; index < nameSprites.length; index += 1) {
      (nameSprites[index] as Three.Sprite).visible = false;
    }
    for (let index = framesPut; index < frameSprites.length; index += 1) {
      (frameSprites[index] as Three.Sprite).visible = false;
    }
    sizeFrames();
    if (framesPut > 0 && pulseFrame === 0 && !stillFrames && !disposed) {
      pulseFrame = requestAnimationFrame(pulse);
    }

    // Fire: what glows is the darker the less it glows, since its light is added to what lies behind it.
    for (const streak of effects.streaks) {
      putBetween(
        pools.streaks,
        streak.from,
        streak.to,
        streak.width,
        drawn.colour.copy(combatColours.shots[streak.colour]).multiplyScalar(streak.glow),
      );
    }
    for (const ball of effects.balls) {
      drawn.position.set(ball.at.x, ball.at.y, ball.at.z);
      pools.balls.put(
        drawn.matrix.compose(drawn.position, drawn.level, drawn.scale.setScalar(ball.radius)),
        drawn.colour.copy(combatColours.shots[ball.colour]).multiplyScalar(ball.glow),
      );
    }
    // The strongest lights are lit, as many as there are lights.
    const lit = [...effects.lights].sort((a, b) => b.strength - a.strength);
    shotLights.forEach((light, index) => {
      const from = lit[index];
      light.intensity = from === undefined ? 0 : from.strength * SHOT_LIGHT_POWER;
      if (from !== undefined) {
        light.position.set(from.at.x, from.at.y, from.at.z);
        light.color.copy(combatColours.shots[from.colour]);
      }
    });
    effects.smoke.slice(0, SMOKE_PUFFS).forEach((puff, index) => {
      let mesh = smokePuffs[index];
      if (mesh === undefined) {
        mesh = smokePuff();
        smokePuffs.push(mesh);
      }
      mesh.visible = true;
      mesh.position.set(puff.at.x, puff.at.y, puff.at.z);
      mesh.scale.setScalar(puff.radius);
      mesh.material.opacity = puff.opacity;
    });
    for (const mesh of smokePuffs.slice(effects.smoke.length)) {
      mesh.visible = false;
    }

    // Blasts on the Map view: what glows of the Blasts and of the flames, their rings on the floor, their smoke and
    // dust, and the light they throw on the Pieces and the figures around them.
    if (blasts !== null) {
      for (const streak of blasts.streaks) {
        putBetween(pools.streaks, streak.from, streak.to, streak.width, heatColour(streak.heat, streak.glow));
      }
      for (const ball of blasts.balls) {
        drawn.position.set(ball.at.x, ball.at.y, ball.at.z);
        pools.balls.put(
          drawn.matrix.compose(drawn.position, drawn.level, drawn.scale.setScalar(ball.radius)),
          heatColour(ball.heat, ball.glow),
        );
      }
      for (const tongue of blasts.tongues) {
        putBetween(pools.tongues, tongue.from, tongue.to, tongue.width, heatColour(tongue.heat, tongue.glow));
      }
      for (const tile of blasts.glows) {
        drawn.position.set(tile.x, BURNING_LIFT, tile.z);
        pools.tileGlows.put(
          drawn.matrix.compose(drawn.position, drawn.level, drawn.scale.set(1, 1, 1)),
          heatColour(tile.heat, tile.glow),
        );
      }
      for (const ring of blasts.rings) {
        drawn.position.set(ring.at.x, BLAST_RING_LIFT, ring.at.z);
        pools.blastRings.put(
          drawn.matrix.compose(drawn.position, drawn.level, drawn.scale.set(ring.radius, 1, ring.radius)),
          drawn.colour.copy(blastRingColour).multiplyScalar(ring.glow).convertSRGBToLinear(),
        );
      }
      for (const bubble of blasts.bubbles) {
        drawn.position.set(bubble.at.x, bubble.at.y, bubble.at.z);
        bubblePool.put(
          drawn.matrix.compose(drawn.position, drawn.level, drawn.scale.setScalar(bubble.radius)),
          drawn.colour.copy(blastBubbleColour).multiplyScalar(bubble.glow).convertSRGBToLinear(),
        );
      }
      const puffs = Math.min(blasts.smoke.length, BLAST_SMOKE_MOST);
      for (let index = 0; index < puffs; index += 1) {
        const puff = blasts.smoke[index] as (typeof blasts.smoke)[number];
        const step = Math.min(SMOKE_STEPS, Math.round((puff.opacity / SMOKE_OPACITY_MOST) * SMOKE_STEPS)) - 1;
        if (step < 0) {
          continue;
        }
        drawn.position.set(puff.at.x, puff.at.y, puff.at.z);
        (smokePools[step] as Pool).put(
          drawn.matrix.compose(drawn.position, drawn.level, drawn.scale.setScalar(puff.radius)),
          puff.dust
            ? blastColours.dust
            : drawn.colour.copy(blastColours.smokeDark).lerp(blastColours.smokeLight, puff.tone),
        );
      }
    }
    for (const { from, to, width, colour, glow } of rail.beams) {
      putBetween(
        pools.beams,
        from,
        to,
        width,
        drawn.colour.set(colour).convertLinearToSRGB().multiplyScalar(glow).convertSRGBToLinear(),
      );
    }
    // The puffs and the sparks of the Blasts, as many as were written.
    const puffCount = blasts?.puffs.count ?? 0;
    const sparkCount = blasts?.sparks.count ?? 0;
    puffGeometry.setDrawRange(0, puffCount);
    sparkGeometry.setDrawRange(0, sparkCount * 2);
    sendFirst(puffAttributes, puffCount);
    sendFirst(sparkAttributes, sparkCount * 2);
    const lamps = [...(blasts?.lights ?? []), ...rail.lights].sort((a, b) => b.strength - a.strength);
    blastLights.forEach((light, index) => {
      const from = lamps[index];
      light.intensity = from === undefined ? 0 : from.strength;
      if (from !== undefined) {
        light.position.set(from.at.x, from.at.y, from.at.z);
        light.distance = from.reach;
        light.decay = from.decay;
        if (from.colour === null) {
          light.color.copy(heatColour(from.heat, 1));
        } else {
          light.color.set(from.colour);
        }
      }
    });
    // Light and shake: the camera is moved by the Blasts of the moment, and a flash lies over the whole Map view.
    const shake = blasts?.shake ?? STILL;
    if (shake.x !== shaken.x || shake.y !== shaken.y) {
      shaken = { x: shake.x, y: shake.y };
      aimCamera();
    }
    const flashed = blasts?.flash ?? 0;
    flashSheet.visible = flashed > 0;
    blastMaterials.flash.opacity = flashed;
    aimFillGeometry.setDrawRange(0, aimFills * 3);
    aimFillGeometry.getAttribute('position').needsUpdate = true;
    coneFillGeometry.setDrawRange(0, coned ? 3 : 0);
    coneFillGeometry.getAttribute('position').needsUpdate = true;
    if (!coned) {
      coneLabel.hide();
    }

    for (const pool of [...smokePools, bubblePool]) {
      pool.end();
    }
    looks.chunks.end();
    for (const pool of Object.values(pools)) {
      pool.end();
    }
    for (const { pool } of figurePools.values()) {
      pool.end();
    }
    for (const pool of [...ghostPools.values()].flat()) {
      pool.end();
    }
    for (const pool of flashPools.values()) {
      pool.end();
    }
    for (const { mask, line, rim } of figureOutlinePools.values()) {
      mask.end();
      line.end();
      rim.end();
    }
  };

  const placeCamera = (): void => {
    const ratio = aspect();
    const half = view.viewHeight / 2;
    camera.left = -half * ratio;
    camera.right = half * ratio;
    camera.top = half;
    camera.bottom = -half;
    const distance = Math.hypot(map.width, map.height) * 2 + 50;
    camera.near = 0.1;
    camera.far = distance * 2;
    aimCamera();
    camera.updateProjectionMatrix();
    // The flash of a Blast covers the whole of what the camera shows, and a puff is as wide on the screen as it is.
    flashSheet.scale.set(half * ratio, half, 1);
    puffScale.value = canvas.height / view.viewHeight;
    outlineResolution.set(canvas.width, canvas.height);
    // CSIM, Symbols: the symbols keep their least size on the screen as the camera zooms.
    for (const sprite of symbolSprites) {
      sprite.scale.setScalar(symbolSize());
    }
    for (const sprite of nameSprites) {
      const high = sprite.userData['onFloor'] === true ? FLOOR_NAME_HEIGHT : nameHeight();
      sprite.scale.set(high * ((sprite.userData['aspect'] as number | undefined) ?? 1), high, 1);
    }
    coneLabel.size();
    sizeFrames();
    // CSIM, Walls cut down: the cut-down Pieces follow the camera as it turns.
    if (viewQuarter(viewDirection(view)) !== quarter) {
      quarter = viewQuarter(viewDirection(view));
      piecesStale = true;
    }
    requestDraw();
  };

  const setView = (next: CameraState): void => {
    view = next;
    placeCamera();
  };

  /** Reads how large the Map view is, and draws it so large. */
  const sizeToHost = (): void => {
    hostWidth = host.clientWidth;
    hostHeight = host.clientHeight;
    renderer.setSize(Math.max(1, hostWidth), Math.max(1, hostHeight), false);
  };
  const fitHost = (): void => {
    sizeToHost();
    // The zoom stays within its limits in the new shape of the Map view.
    setView(zoomed(view, 0, extent, aspect()));
    placeSights();
  };

  /** SSIM, Sights view: sets the camera of the sights where `sights` has it, in the shape of the view. */
  function placeSights(): void {
    if (sights === null) {
      return;
    }
    sightsCamera.fov = sights.fov;
    sightsCamera.aspect = aspect();
    sightsCamera.near = SIGHTS_NEAR;
    sightsCamera.far = (Math.hypot(map.width, map.height) + 10) * 2;
    sightsCamera.position.set(sights.eye.x, sights.eye.y, sights.eye.z);
    sightsCamera.up.set(0, 1, 0);
    sightsCamera.lookAt(sights.target.x, sights.target.y, sights.target.z);
    // Zoomed in, the view is the part of a view as many times larger that lies round the point it shows in its middle.
    const zoom = sights.zoom;
    if (zoom === undefined || zoom.scale <= 1) {
      sightsCamera.clearViewOffset();
    } else {
      const width = Math.max(1, hostWidth);
      const height = Math.max(1, hostHeight);
      sightsCamera.setViewOffset(
        width * zoom.scale,
        height * zoom.scale,
        (width / 2 + zoom.x) * zoom.scale - width / 2,
        (height / 2 + zoom.y) * zoom.scale - height / 2,
        width,
        height,
      );
    }
    sightsCamera.updateProjectionMatrix();
    requestDraw();
  }

  // MAPED, Strokes, and CSIM, Combatants on the Map view: the pointer is read on the floor.
  let editing = false;
  let acting = false;
  /** Whether what the pointer does is reported. */
  const reporting = (): boolean => editing || acting;
  /**
   * Reports what the pointer does, and gives the listener's answer. `keys` tells which keys were held, where it is not
   * the event itself, e.g. for a box, which is reported at the point where it was pressed.
   */
  const report = (
    kind: MapPointerEvent['kind'],
    event: { clientX: number; clientY: number } | null,
    button: MapPointerEvent['button'] = null,
    inBox: MapPointerEvent['inBox'] = null,
    keys: Pick<MouseEvent, 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'> | null = null,
  ): boolean => {
    const held = keys ?? (event instanceof MouseEvent ? event : null);
    const shift = held?.shiftKey ?? false;
    const ctrl = (held?.ctrlKey ?? false) || (held?.metaKey ?? false);
    const alt = held?.altKey ?? false;
    // The camera looks down at the middle of its view from a point over the floor, so what stands over the floor is
    // seen further along the way it looks.
    const eye = cameraPosition(view, 1);
    const lean = { x: (view.targetX - eye.x) / eye.y, z: (view.targetZ - eye.z) / eye.y };
    if (event === null) {
      return (
        options.onPointer?.({ kind, point: null, inWindow: null, lean, button, shift, ctrl, alt, inBox }) ??
        false
      );
    }
    const box = canvas.getBoundingClientRect();
    const point = floorPointAt(
      view,
      event.clientX - box.left - box.width / 2,
      event.clientY - box.top - box.height / 2,
      Math.max(1, box.height),
    );
    const inWindow = { x: event.clientX, y: event.clientY };
    return options.onPointer?.({ kind, point, inWindow, lean, button, shift, ctrl, alt, inBox }) ?? false;
  };

  // CSIM, Orders by pointer, Selection box: a thin outline in Accent over a faint Accent fill, from where the drag
  // was pressed to the pointer.
  let boxing = false;
  const boxSheet = document.createElement('div');
  Object.assign(boxSheet.style, {
    position: 'absolute',
    display: 'none',
    pointerEvents: 'none',
    boxSizing: 'border-box',
    border: `1px solid ${palette.combat.ring}`,
    background: `${palette.combat.ring}1f`,
  });
  host.appendChild(boxSheet);
  const showBox = (box: { startX: number; startY: number; x: number; y: number } | null): void => {
    if (box === null) {
      boxSheet.style.display = 'none';
      return;
    }
    const frame = host.getBoundingClientRect();
    Object.assign(boxSheet.style, {
      display: 'block',
      left: `${Math.min(box.startX, box.x) - frame.left}px`,
      top: `${Math.min(box.startY, box.y) - frame.top}px`,
      width: `${Math.abs(box.x - box.startX)}px`,
      height: `${Math.abs(box.y - box.startY)}px`,
    });
  };
  /** Whether a point of the scene is seen within the box between two points of the screen, in client pixels. */
  const seenIn = (box: {
    startX: number;
    startY: number;
    x: number;
    y: number;
  }): MapPointerEvent['inBox'] => {
    camera.updateMatrixWorld();
    const frame = canvas.getBoundingClientRect();
    const left = Math.min(box.startX, box.x);
    const right = Math.max(box.startX, box.x);
    const top = Math.min(box.startY, box.y);
    const bottom = Math.max(box.startY, box.y);
    const seen = new THREE.Vector3();
    return (point) => {
      seen.set(point.x, point.y, point.z).project(camera);
      const x = frame.left + ((seen.x + 1) / 2) * frame.width;
      const y = frame.top + ((1 - seen.y) / 2) * frame.height;
      return x >= left && x <= right && y >= top && y <= bottom;
    };
  };

  // CSIM, Camera: a drag with the middle mouse button, or with the primary one where that draws no Selection box,
  // pans, and a drag with the secondary one turns the camera. A press released before the pointer was more than a few
  // pixels away is a click instead, which is reported while the Map editor is open or a Tactical combat is acted on.
  // MAPED, Strokes, and CSIM, Placement, Drag: a press of the primary mouse button that the listener takes is
  // reported to its end, and does nothing to the camera.
  type Press =
    | { readonly kind: 'taken' }
    | {
        readonly kind: 'camera' | 'box';
        readonly button: MouseButton;
        readonly startX: number;
        readonly startY: number;
        x: number;
        y: number;
        /** Whether the pointer was ever far enough for a drag, after which the press is no click. */
        dragging: boolean;
      };
  let press: Press | null = null;
  const onPointerDown = (event: PointerEvent): void => {
    const button = mouseButtonOf(event.button);
    // One press at a time: a second button that goes down during a press changes nothing.
    if (button === null || press !== null) {
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    if (reporting() && button === 'primary' && report('press', event)) {
      press = { kind: 'taken' };
      return;
    }
    press = {
      // Orders by pointer, Selection box: while it is on, a drag with the primary mouse button draws a box.
      kind: boxing && reporting() && button === 'primary' ? 'box' : 'camera',
      button,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      dragging: false,
    };
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (press === null || press.kind === 'taken') {
      if (reporting()) {
        report('move', event);
      }
      return;
    }
    if (!press.dragging) {
      if (staysClick(event.clientX - press.startX, event.clientY - press.startY)) {
        return;
      }
      // The drag starts here, so that the camera does not jump by what the pointer travelled as a click.
      press.dragging = true;
      press.x = event.clientX;
      press.y = event.clientY;
      if (reporting()) {
        // The floor moves under the pointer while the camera does, so nothing is highlighted until it rests.
        report('leave', null);
      }
      if (press.kind === 'box') {
        showBox({ startX: press.startX, startY: press.startY, x: event.clientX, y: event.clientY });
      }
      return;
    }
    if (press.kind === 'box') {
      press.x = event.clientX;
      press.y = event.clientY;
      showBox(press);
      return;
    }
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    press.x = event.clientX;
    press.y = event.clientY;
    setView(
      cameraDragOf(press.button) === 'turn'
        ? turned(view, dx * TURN_PER_PIXEL)
        : moved(view, dx, dy, Math.max(1, hostHeight), extent),
    );
  };
  const onPointerUp = (event: PointerEvent): void => {
    const ended = press;
    press = null;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    if (ended === null) {
      return;
    }
    const cancelled = event.type === 'pointercancel';
    if (ended.kind === 'box') {
      showBox(null);
    }
    if (ended.kind === 'taken') {
      report(cancelled ? 'cancel' : 'release', event);
    } else if (!reporting()) {
      return;
    } else if (ended.kind === 'box' && ended.dragging && !cancelled) {
      // The box is reported with the point of the floor where the drag was pressed.
      report(
        'box',
        { clientX: ended.startX, clientY: ended.startY },
        null,
        seenIn({ ...ended, x: event.clientX, y: event.clientY }),
        event,
      );
      report('move', event);
    } else if (ended.dragging || cancelled || ended.button === 'middle') {
      report('move', event);
    } else {
      report('click', event, ended.button);
    }
  };
  const onPointerLeave = (): void => {
    if (reporting() && press === null) {
      report('leave', null);
    }
  };
  /** The middle mouse button pans the camera, so it must not start the scrolling a browser gives it. */
  const onMouseDown = (event: MouseEvent): void => {
    if (event.button === 1) {
      event.preventDefault();
    }
  };
  /** CSIM, Camera: the Map view never opens the context menu of the browser. */
  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };
  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (event.deltaY !== 0) {
      setView(zoomed(view, event.deltaY < 0 ? 1 : -1, extent, aspect()));
      if (reporting()) {
        report('move', event);
      }
    }
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  const observer = new ResizeObserver(fitHost);
  observer.observe(host);

  // CSIM, Camera, Turn: frames run only while a key turns the camera, and each turns it by the time that passed, so
  // that the rate is the same on every display.
  let keyTurning: -1 | 0 | 1 = 0;
  let turnFrame = 0;
  let turnedAt = 0;
  const turnOn = (): void => {
    turnFrame = 0;
    if (disposed || keyTurning === 0) {
      return;
    }
    // One clock for the frames and for the press and the release of a key.
    const now = performance.now();
    setView(turned(view, keyTurn(keyTurning, (now - turnedAt) / 1000)));
    turnedAt = now;
    turnFrame = requestAnimationFrame(turnOn);
  };

  /** The ground of the Combat map shown, with the tints of Tiles of the Tactical combat drawn laid over it again. */
  const showGround = (): void => {
    buildGround();
    buildTileTints();
    drawTileTints(combatView?.tints ?? []);
    drawTileShade(combatView?.shade ?? []);
  };
  const showMap = (): void => {
    showGround();
    quarter = '';
    sizeToHost();
    setView(openingView(extent, aspect()));
  };
  showMap();

  return {
    setMap(next) {
      shown = next;
      map = next.layout;
      extent = mapSizeOf(next);
      showMap();
    },
    updateMap(next) {
      const resized = next.layout.width !== map.width || next.layout.height !== map.height;
      // A Tactical combat changes which Doors are open and which Voxel columns are broken, and nothing of the ground.
      const sameGround = next.layout === shown.layout;
      shown = next;
      map = next.layout;
      if (!sameGround) {
        extent = mapSizeOf(next);
        showGround();
      }
      quarter = '';
      // The camera stays where it stands. A Combat map of another size is shown whole, from the side it stands on.
      setView(resized ? { ...openingView(extent, aspect()), azimuth: view.azimuth } : view);
    },
    setEditing(on) {
      editing = on;
      press = press?.kind === 'taken' ? null : press;
      canvas.style.cursor = editing ? 'crosshair' : acting ? 'default' : '';
    },
    setActing(on) {
      acting = on;
      press = press?.kind === 'taken' ? null : press;
      canvas.style.cursor = editing ? 'crosshair' : acting ? 'default' : '';
    },
    setBoxing(on) {
      boxing = on;
      if (!on && press?.kind === 'box') {
        press = null;
        showBox(null);
      }
    },
    setCombatView(next) {
      inDrawing(() => drawCombat(next));
      requestDraw();
    },
    setHighlight(cover) {
      buildHighlight(cover);
      requestDraw();
    },
    setRegion(region) {
      buildRegion(region);
      requestDraw();
    },
    setMarks(tiles) {
      buildMarks(tiles);
      requestDraw();
    },
    setShotMarks(list) {
      buildShotMarks(list);
      requestDraw();
    },
    setCutWalls(on) {
      cutWalls = on;
      markPieces();
    },
    setLook(next) {
      if (look !== next) {
        look = next;
        showGround();
        markPieces();
      }
    },
    setRoofs(on) {
      roofsShown = on;
      markPieces();
    },
    setCrowns(on) {
      crownsShown = on;
      markPieces();
    },
    setGrid(on) {
      gridShown = on;
      if (gridLines !== null) {
        gridLines.visible = on;
      }
      requestDraw();
    },
    resetView() {
      setView(openingView(extent, aspect()));
    },
    lookAt(x, z) {
      setView(lookingAt(view, x, z, extent));
    },
    camera: () => view,
    setCamera(camera) {
      setView(zoomed(camera, 0, extent, aspect()));
    },
    setVoxelOutlines(bodies) {
      const turned = (bodies === null) !== (outlineBodies === null);
      outlineBodies = bodies;
      if (turned) {
        markPieces();
      } else {
        // Other bodies alone leave the Pieces as they are.
        buildOutlines();
        requestDraw();
      }
    },
    setVoxelsOfFire(boxes) {
      emptyGroup(voxelsOfFire, false);
      const hull = drawBoxes(
        voxelsOfFire,
        boxes ?? [],
        outlineMaterials.filled,
        22,
        ({ kind }) => voxelOfFireColours[kind],
      );
      if (hull !== null) {
        // They are drawn after everything that a wall can hide, and nothing drawn before them hides them.
        hull.onBeforeRender = () => {
          renderer.state.buffers.depth.setMask(true);
          renderer.clearDepth();
        };
      }
      requestDraw();
    },
    setKeyTurn(direction) {
      // The time since the last frame is turned first, so that a key turns for exactly as long as it is held.
      if (turnFrame !== 0 && keyTurning !== 0 && !disposed) {
        const now = performance.now();
        setView(turned(view, keyTurn(keyTurning, (now - turnedAt) / 1000)));
        turnedAt = now;
      }
      keyTurning = direction;
      if (direction === 0) {
        if (turnFrame !== 0) {
          cancelAnimationFrame(turnFrame);
          turnFrame = 0;
        }
        return;
      }
      if (turnFrame === 0 && !disposed) {
        turnedAt = performance.now();
        turnFrame = requestAnimationFrame(turnOn);
      }
    },
    setSights(next) {
      sights = next;
      placeSights();
      requestDraw();
    },
    dispose() {
      disposed = true;
      buildShotMarks([]);
      shotMarkMaterial.dispose();
      shotMarkTexture.dispose();
      combat.remove(aimFill);
      aimFillGeometry.dispose();
      aimFillMaterial.dispose();
      combat.remove(coneFill);
      coneFillGeometry.dispose();
      coneFillMaterial.dispose();
      coneLabel.dispose();
      if (turnFrame !== 0) {
        cancelAnimationFrame(turnFrame);
      }
      if (frame !== 0) {
        cancelAnimationFrame(frame);
      }
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('wheel', onWheel);
      emptyGroup(pieces, false);
      emptyGroup(marks, false);
      emptyGroup(highlight, false);
      emptyGroup(regionOutline, false);
      emptyGroup(pieceOutlines, false);
      emptyGroup(bodyOutlines, false);
      outlineMaterials.hull.dispose();
      outlineMaterials.lines.dispose();
      for (const pool of [...Object.values(pools), ...smokePools, bubblePool]) {
        pool.dispose();
      }
      for (const light of blastLights) {
        scene.remove(light);
        light.dispose();
      }
      camera.remove(flashSheet);
      flashSheet.geometry.dispose();
      scene.remove(camera);
      looks.dispose();
      scene.remove(looks.group);
      gridOverPatterns.dispose();
      for (const material of [blastMaterials.scorch, blastMaterials.flash, ...blastMaterials.smoke]) {
        material.dispose();
      }
      scorchTexture.dispose();
      cylinderGeometry.dispose();
      coneGeometry.dispose();
      blastRingGeometry.dispose();
      bubbleGeometry.dispose();
      bubbleMaterial.dispose();
      combat.remove(puffPoints, sparkLines);
      puffGeometry.dispose();
      puffMaterial.dispose();
      sparkGeometry.dispose();
      sparkLines.material.dispose();
      for (const pool of [...ghostPools.values()].flat()) {
        pool.dispose();
      }
      ghostPools.clear();
      for (const { pool, geometry } of figurePools.values()) {
        pool.dispose();
        geometry.dispose();
      }
      figurePools.clear();
      for (const pool of flashPools.values()) {
        pool.dispose();
      }
      flashPools.clear();
      for (const geometry of flashGeometries.values()) {
        geometry.dispose();
      }
      flashGeometries.clear();
      for (const { mask, line, rim, geometry } of figureOutlinePools.values()) {
        mask.dispose();
        line.dispose();
        rim.dispose();
        geometry.dispose();
      }
      figureOutlinePools.clear();
      for (const material of Object.values(figureOutlineMaterials)) {
        material.dispose();
      }
      for (const material of flashMaterials) {
        material.dispose();
      }
      for (const sprite of stripSprites) {
        combat.remove(sprite);
        sprite.material.dispose();
      }
      for (const sprite of symbolSprites) {
        combat.remove(sprite);
        sprite.material.dispose();
      }
      if (pulseFrame !== 0) {
        cancelAnimationFrame(pulseFrame);
      }
      for (const sprite of [...nameSprites, ...frameSprites]) {
        combat.remove(sprite);
        sprite.material.dispose();
      }
      for (const { texture } of nameTextures.values()) {
        texture.dispose();
      }
      frameTexture?.dispose();
      for (const texture of symbolTextures.values()) {
        texture.dispose();
      }
      stripes.dispose();
      for (const light of shotLights) {
        scene.remove(light);
        light.dispose();
      }
      for (const puff of smokePuffs) {
        scene.remove(puff);
        puff.material.dispose();
      }
      dropTileTints();
      emptyGroup(ground, true);
      ringGeometry.dispose();
      thinRingGeometry.dispose();
      ballGeometry.dispose();
      unitBox.dispose();
      unitTile.dispose();
      floorMaterial.dispose();
      gridMaterial.dispose();
      for (const material of [
        ...pieceMaterials.values(),
        ...Object.values(tintMaterials),
        ...Object.values(highlightMaterials),
        markMaterial,
        ...Object.values(combatMaterials),
      ]) {
        material.dispose();
      }
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      boxSheet.remove();
    },
  };
}
