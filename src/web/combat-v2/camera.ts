/**
 * CSIM2, Camera: where the camera of the Map view stands and how it is turned, zoomed, and moved. It draws without
 * perspective and always looks down at the isometric angle, so its whole state is the point of the floor it looks at,
 * the side it looks from, and how much of the floor fits the height of the Map view. Nothing here reads a browser.
 * East is +x, south is +z, and up is +y, in metres.
 */
/** The opening view leaves room for what stands this high on a Combat map, in metres, e.g. a Wall, at the least. */
export const WALL_HEIGHT = 2.5;

/** The size of a Combat map in Tiles, which are 1 metre on a side. */
export interface MapSize {
  readonly width: number;
  readonly height: number;
  /**
   * How far over the centre of the floor the highest point of a Piece is seen, in metres across the line of sight,
   * from the side from which it is seen highest, e.g. the crown of a tree at the rim; see `riseOf`. Left out where the
   * Pieces are not known.
   */
  readonly rise?: number;
}

export interface CameraState {
  /** The point of the floor the camera looks at. */
  readonly targetX: number;
  readonly targetZ: number;
  /** The side the camera stands on, as an angle in radians from east toward south: 0 is east, a quarter turn south. */
  readonly azimuth: number;
  /** How many metres the height of the Map view shows, across the camera's line of sight. */
  readonly viewHeight: number;
}

/** CSIM2, Camera: it looks down along the diagonal of a cube, i.e. the isometric angle, about 35.26° below level. */
export const ELEVATION = Math.atan(1 / Math.SQRT2);

/** CSIM2, Camera: in the opening view it looks from the south-east. */
export const OPENING_AZIMUTH = Math.PI / 4;

/** CSIM2, Camera, Turn: while the Q key or the E key is held it turns at a steady 90° a second, in radians. */
export const KEY_TURN_RATE = Math.PI / 2;

/** Which of the two keys that turn the camera are held: Q turns it to the left, E to the right. */
export interface TurnKeys {
  readonly left: boolean;
  readonly right: boolean;
}

/** CSIM2, Camera, Turn: to which side the held keys turn the camera: 1 to the left, -1 to the right, 0 for both or none. */
export function keyTurnDirection(keys: TurnKeys): -1 | 0 | 1 {
  return keys.left === keys.right ? 0 : keys.left ? 1 : -1;
}

/** CSIM2, Camera, Turn: the angle the camera turns in `seconds` while it turns to `direction`; positive is to the left. */
export function keyTurn(direction: -1 | 0 | 1, seconds: number): number {
  return direction * KEY_TURN_RATE * Math.max(0, seconds);
}

/** CSIM2, Camera, Zoom: the closest view shows 6 Tiles across the height of the Map view. */
export const CLOSEST_VIEW_TILES = 6;

/** How far a drag of one pixel turns the camera, in radians. */
export const TURN_PER_PIXEL = 0.006;

/** How much one notch of the mouse wheel zooms: the view height is multiplied or divided by this. */
export const ZOOM_STEP = 1.15;

/** The margin left around the whole Combat map in view, as a share of the view. */
const FIT_MARGIN = 1.06;

/**
 * How far over the centre of the floor a point is seen, in metres across the line of sight, from the side from which
 * it is seen highest: a point `distance` metres from that centre along the floor and `height` metres over the floor.
 */
export function riseOf(distance: number, height: number): number {
  return distance * Math.sin(ELEVATION) + height * Math.cos(ELEVATION);
}

/**
 * CSIM2, Camera, Zoom: the view height at which the whole Combat map is in view from every side, in a Map view
 * `aspect` times as wide as it is high. The Combat map lies within a circle around its centre, which the camera sees
 * as an ellipse, and its Pieces rise above the floor: a Wall at the rim at the least, and a higher Piece as high as it
 * is seen from the side from which it is seen highest. The view is centred on the floor, so the room the Pieces need
 * above it is left below it as well.
 */
export function wholeMapViewHeight(size: MapSize, aspect: number): number {
  const diameter = Math.hypot(size.width, size.height);
  const tall = 2 * Math.max(riseOf(diameter / 2, WALL_HEIGHT), size.rise ?? 0);
  const wide = diameter / aspect;
  return Math.max(tall, wide, CLOSEST_VIEW_TILES) * FIT_MARGIN;
}

/** CSIM2, Camera: the opening view: at the centre of the Combat map, from the south-east, the whole Combat map in view. */
export function openingView(size: MapSize, aspect: number): CameraState {
  return {
    targetX: size.width / 2,
    targetZ: size.height / 2,
    azimuth: OPENING_AZIMUTH,
    viewHeight: wholeMapViewHeight(size, aspect),
  };
}

/** CSIM2, Camera, Turn: around the vertical line through the point it looks at; a positive angle goes to its left. */
export function turned(camera: CameraState, angle: number): CameraState {
  const full = 2 * Math.PI;
  return { ...camera, azimuth: (((camera.azimuth + angle) % full) + full) % full };
}

/**
 * CSIM2, Camera, Zoom: `notches` of the mouse wheel in, or out when negative, between the whole Combat map in view
 * and 6 Tiles across the height of the Map view.
 */
export function zoomed(camera: CameraState, notches: number, size: MapSize, aspect: number): CameraState {
  const viewHeight = camera.viewHeight / ZOOM_STEP ** notches;
  return {
    ...camera,
    viewHeight: Math.min(wholeMapViewHeight(size, aspect), Math.max(CLOSEST_VIEW_TILES, viewHeight)),
  };
}

/** The direction the camera looks along the floor, of length 1. */
export function viewDirection(camera: CameraState): { x: number; z: number } {
  return { x: -Math.cos(camera.azimuth), z: -Math.sin(camera.azimuth) };
}

/** Where the camera stands, `distance` metres from the point it looks at. */
export function cameraPosition(camera: CameraState, distance: number): { x: number; y: number; z: number } {
  const level = distance * Math.cos(ELEVATION);
  return {
    x: camera.targetX + level * Math.cos(camera.azimuth),
    y: distance * Math.sin(ELEVATION),
    z: camera.targetZ + level * Math.sin(camera.azimuth),
  };
}

/**
 * MAPED, Strokes: the pointer is read on the floor. The point of the floor under a pointer `right` pixels to the right
 * of the centre of a Map view `viewPixels` high and `down` pixels below it, whatever stands in front of that point.
 */
export function floorPointAt(
  camera: CameraState,
  right: number,
  down: number,
  viewPixels: number,
): { x: number; z: number } {
  const metresPerPixel = camera.viewHeight / viewPixels;
  const view = viewDirection(camera);
  const across = right * metresPerPixel;
  // The floor is seen at a slant, so a pixel down covers more of it, toward the camera.
  const toward = (down * metresPerPixel) / Math.sin(ELEVATION);
  return {
    x: camera.targetX + Math.sin(camera.azimuth) * across - view.x * toward,
    z: camera.targetZ - Math.cos(camera.azimuth) * across - view.z * toward,
  };
}

/**
 * PCAT, Panel, Kinds: the camera as it looks at a point of the floor, turned and zoomed as it is, and never past the
 * rim of the Combat map.
 */
export function lookingAt(camera: CameraState, x: number, z: number, size: MapSize): CameraState {
  return {
    ...camera,
    targetX: Math.min(size.width, Math.max(0, x)),
    targetZ: Math.min(size.height, Math.max(0, z)),
  };
}

/** A mouse button the Map view answers. */
export type MouseButton = 'primary' | 'middle' | 'secondary';

/** The mouse button of a pointer event's `button`, or none for one the Map view does not answer. */
export function mouseButtonOf(button: number): MouseButton | null {
  return button === 0 ? 'primary' : button === 1 ? 'middle' : button === 2 ? 'secondary' : null;
}

/**
 * CSIM2, Camera: what a drag with a mouse button that moves the camera does. The primary one, where it draws no
 * Selection box, and the middle one pan, and the secondary one turns the camera.
 */
export function cameraDragOf(button: MouseButton): 'pan' | 'turn' {
  return button === 'secondary' ? 'turn' : 'pan';
}

/** CSIM2, Camera: how far from where it was pressed the pointer of a click may be, in pixels. */
export const CLICK_TRAVEL_PIXELS = 4;

/**
 * CSIM2, Camera: whether a press is still a click while the pointer is `dx` pixels to the right of where the button
 * was pressed and `dy` pixels below it. A press that was once farther is a drag, and never a click again.
 */
export function staysClick(dx: number, dy: number): boolean {
  return dx * dx + dy * dy <= CLICK_TRAVEL_PIXELS * CLICK_TRAVEL_PIXELS;
}

/**
 * CSIM2, Camera, Pan: a drag of `dx` pixels to the right and `dy` pixels down in a Map view `viewPixels` high moves
 * the point the camera looks at, so that the floor follows the pointer, and never past the rim of the Combat map.
 */
export function moved(
  camera: CameraState,
  dx: number,
  dy: number,
  viewPixels: number,
  size: MapSize,
): CameraState {
  const metresPerPixel = camera.viewHeight / viewPixels;
  const view = viewDirection(camera);
  // To the camera's right along the floor.
  const right = { x: Math.sin(camera.azimuth), z: -Math.cos(camera.azimuth) };
  const across = -dx * metresPerPixel;
  // The floor is seen at a slant, so a pixel up or down covers more of it.
  const ahead = (dy * metresPerPixel) / Math.sin(ELEVATION);
  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));
  return {
    ...camera,
    targetX: clamp(camera.targetX + right.x * across + view.x * ahead, size.width),
    targetZ: clamp(camera.targetZ + right.z * across + view.z * ahead, size.height),
  };
}
