/**
 * CSIM2, Map view: the three.js scene that draws a Combat map, as a plain module that React only mounts, as the globe
 * is. It loads three.js when it is first mounted, draws a frame only when something changed, and holds no rule: what
 * is drawn comes from `map-model.ts` and where the camera stands from `camera.ts`.
 */
import type * as Three from 'three';
import type { CombatMap, PieceKindId, Side, TilePosition } from '../../engine/index.ts';
import {
  keyTurn,
  TURN_PER_PIXEL,
  cameraDragOf,
  cameraPosition,
  floorPointAt,
  mouseButtonOf,
  moved,
  openingView,
  staysClick,
  turned,
  viewDirection,
  zoomed,
  type CameraState,
  type MouseButton,
} from './camera.ts';
import { REACH_LEVELS, type CombatOverlay, type FigurePart } from './combat-model.ts';
import type { Cover } from './map-editor.ts';
import { mapBoxes, startingAreaTints, viewQuarter, type Box } from './map-model.ts';
import type { MapPalette } from './palette.ts';

/**
 * MAPED, Strokes, and CSIM2, Combatants on the Map view: what the pointer does on the Map view while the Map editor is
 * open or a Tactical combat is acted on, with the point of the floor under it, in metres east and south of the
 * north-west corner of the Combat map.
 *
 * - `move`: the pointer moved, or rests after the camera did.
 * - `press`: the primary mouse button went down. The listener answers whether it takes the press, as a Stroke or the
 *   drag of a Combatant does; a press it leaves moves the camera or becomes a click.
 * - `release`, `cancel`: the end of a press that was taken; `cancel` when the browser took it away.
 * - `click`: the primary or the secondary mouse button was pressed and released as a click (CSIM2, Camera), with the
 *   button and whether the Shift key was held.
 * - `leave`: the pointer left, or the camera started to move; it has no point.
 */
export interface MapPointerEvent {
  readonly kind: 'move' | 'press' | 'release' | 'cancel' | 'leave' | 'click';
  readonly point: { readonly x: number; readonly z: number } | null;
  /** Of a click: the mouse button. Null for every other kind. */
  readonly button: 'primary' | 'secondary' | null;
  /** Of a click: whether the Shift key was held. */
  readonly shift: boolean;
}

export interface MapSceneHandle {
  /** Shows another Combat map, in the opening view. */
  setMap(map: CombatMap): void;
  /** MAPED: shows the Combat map shown as a change left it, with the camera where it stands. */
  updateMap(map: CombatMap): void;
  /**
   * MAPED, Opening the Map editor: while on, the pointer events are reported and the cursor is that of drawing. The
   * listener takes each press of the primary mouse button as a Stroke, so the middle one alone pans the camera.
   */
  setEditing(on: boolean): void;
  /**
   * CSIM2, Combatants on the Map view: while on, the pointer events are reported, so that a click on the Map view
   * acts and a drag still moves the camera.
   */
  setActing(on: boolean): void;
  /** CSIM2, Combatants on the Map view and Tactical rounds: draws a Tactical combat over the Combat map, or none. */
  setOverlay(overlay: CombatOverlay | null): void;
  /** MAPED, Strokes: highlights the Edges and Tiles a Stroke covers, or nothing for null. */
  setHighlight(cover: Cover | null): void;
  /** MAPED, Checks: marks Tiles with a cross. */
  setMarks(tiles: readonly TilePosition[]): void;
  /** CSIM2, Walls cut down: turns cutting walls down on or off. */
  setCutWalls(on: boolean): void;
  /** CSIM2, Layout, Reset view: brings the camera back to the opening view. */
  resetView(): void;
  /** CSIM2, Camera, Turn: the Q key turns it one step to the left, and the E key one step to the right. */
  /** CSIM2, Camera, Turn: turns the camera steadily to the left (1) or to the right (-1) until told 0. */
  setKeyTurn(direction: -1 | 0 | 1): void;
  dispose(): void;
}

/** CSIM2, Map view: whether the browser offers WebGL 2, without which the Map view shows its message. */
export function webgl2Offered(): boolean {
  try {
    const context = document.createElement('canvas').getContext('webgl2');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return context !== null;
  } catch {
    return false;
  }
}

/** How high above the floor the tints and the grid lie, so that they do not flicker against it. */
const TINT_LIFT = 0.004;
const GRID_LIFT = 0.008;

/** MAPED, Strokes: the highlight of an Edge is a strip along it, this wide and this high, in metres. */
const HIGHLIGHT_WIDTH = 0.26;
const HIGHLIGHT_HEIGHT = 0.08;

/** CSIM2, Tactical rounds: how high above the floor the tints, the wedge, the ring, and the lines lie, in metres. */
const REACH_LIFT = 0.012;
const CONE_LIFT = 0.02;
const RING_LIFT = 0.03;
const PATH_LIFT = 0.05;
/** The line of a Path is a strip this wide and this high; the line to a Combatant in Line of sight is thinner. */
const PATH_WIDTH = 0.12;
const PATH_HEIGHT = 0.03;
const SIGHT_WIDTH = 0.04;
/** A line of sight runs at the height of the eyes of a figure. */
const SIGHT_HEIGHT = 1.55;
/** Aiming: the line of a shot that hit is this wide and high, and that of one that missed thinner. */
const HIT_WIDTH = 0.08;
const MISS_WIDTH = 0.03;
/** The faintest tint of Reach, and how much stronger each next strength is. */
const REACH_OPACITY = 0.14;
const REACH_OPACITY_STEP = 0.12;

/** MAPED, Checks: the cross on a marked Tile: two bars of this length, width, and height, in metres. */
const MARK_LENGTH = 0.8;
const MARK_WIDTH = 0.1;
const MARK_HEIGHT = 0.03;

function gridPositions(map: CombatMap): Float32Array {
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
    map: CombatMap;
    cutWalls: boolean;
    palette: MapPalette;
    /**
     * MAPED, Strokes, and CSIM2: hears what the pointer does while the Map editor is open or a Tactical combat is
     * acted on. Its answer to a `press` is whether it takes the press; its answer to every other kind is not read.
     */
    onPointer?: (event: MapPointerEvent) => boolean;
  },
): Promise<MapSceneHandle> {
  const THREE = await import('three');
  const { palette } = options;
  let map = options.map;
  let cutWalls = options.cutWalls;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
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

  // CSIM2, Drawing of the Pieces: lit by one sun and by the sky; the sun casts soft shadows on the floor.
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
  /** CSIM2: the Tactical combat drawn over the Combat map, and the wedge of a Cone, which owns its geometry. */
  const combat = new THREE.Group();
  const wedge = new THREE.Group();
  scene.add(ground, pieces, marks, combat, wedge, highlight);

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitTile = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const pieceMaterials = new Map<PieceKindId, Three.MeshLambertMaterial>();
  const materialOf = (colour: PieceKindId): Three.MeshLambertMaterial => {
    let material = pieceMaterials.get(colour);
    if (material === undefined) {
      material = new THREE.MeshLambertMaterial({ color: palette.pieces[colour] });
      pieceMaterials.set(colour, material);
    }
    return material;
  };
  const floorMaterial = new THREE.MeshLambertMaterial({ color: palette.floor });
  const gridMaterial = new THREE.LineBasicMaterial({ color: palette.grid });
  const tintMaterials: Record<Side, Three.MeshBasicMaterial> = {
    agents: new THREE.MeshBasicMaterial({
      color: palette.areas.agents,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    }),
    enemies: new THREE.MeshBasicMaterial({
      color: palette.areas.enemies,
      transparent: true,
      opacity: 0.3,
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
  };
  const markMaterial = new THREE.MeshBasicMaterial({ color: palette.mark });

  // CSIM2, Combatants on the Map view: a figure is lit as the Pieces are; what is read off the floor is not.
  const overFloor = (color: string, opacity: number): Three.MeshBasicMaterial =>
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  const overAll = (color: string, opacity: number): Three.MeshBasicMaterial =>
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
  const figureMaterials: Record<FigurePart['part'], Record<Side, Three.MeshLambertMaterial>> = {
    body: {
      agents: new THREE.MeshLambertMaterial({ color: palette.areas.agents }),
      enemies: new THREE.MeshLambertMaterial({ color: palette.areas.enemies }),
    },
    head: {
      agents: new THREE.MeshLambertMaterial({ color: palette.combat.head }),
      enemies: new THREE.MeshLambertMaterial({ color: palette.combat.head }),
    },
    bar: {
      agents: new THREE.MeshLambertMaterial({ color: palette.combat.bar }),
      enemies: new THREE.MeshLambertMaterial({ color: palette.combat.bar }),
    },
  };
  // Fallen: the figure of a Combatant that is not Able to fight is darkened.
  const fallenMaterials: Record<'body' | 'head', Record<Side, Three.MeshLambertMaterial>> = {
    body: {
      agents: new THREE.MeshLambertMaterial({ color: palette.combat.fallen.agents }),
      enemies: new THREE.MeshLambertMaterial({ color: palette.combat.fallen.enemies }),
    },
    head: {
      agents: new THREE.MeshLambertMaterial({ color: palette.combat.fallenHead }),
      enemies: new THREE.MeshLambertMaterial({ color: palette.combat.fallenHead }),
    },
  };
  const combatMaterials = {
    hit: overAll(palette.combat.hit, 1),
    miss: overAll(palette.combat.miss, 0.45),
    ring: overAll(palette.combat.ring, 1),
    path: overAll(palette.combat.path, 0.95),
    sight: overAll(palette.combat.sight, 0.85),
    cover: overAll(palette.combat.cover, 0.85),
    cone: overFloor(palette.combat.cone, 0.1),
    reach: Array.from({ length: REACH_LEVELS }, (_, level) =>
      overFloor(palette.combat.reach, REACH_OPACITY + REACH_OPACITY_STEP * level),
    ),
  };
  combatMaterials.cone.side = THREE.DoubleSide;
  const ringGeometry = new THREE.RingGeometry(0.34, 0.46, 40).rotateX(-Math.PI / 2);

  let view: CameraState = openingView(map, 1);
  let quarter = '';
  let disposed = false;
  let frame = 0;

  const aspect = (): number => (host.clientHeight > 0 ? host.clientWidth / host.clientHeight : 1);

  const draw = (): void => {
    frame = 0;
    if (!disposed) {
      renderer.render(scene, camera);
    }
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

  /** CSIM2, Drawing of the Pieces: each kind of Piece is one instanced mesh, so a whole Combat map is a few draws. */
  const buildPieces = (): void => {
    emptyGroup(pieces, false);
    const byColour = new Map<PieceKindId, Box[]>();
    for (const box of mapBoxes(map, { cutWalls, view: viewDirection(view) })) {
      byColour.set(box.colour, [...(byColour.get(box.colour) ?? []), box]);
    }
    const matrix = new THREE.Matrix4();
    for (const [colour, boxes] of byColour) {
      const mesh = new THREE.InstancedMesh(unitBox, materialOf(colour), boxes.length);
      boxes.forEach((box, index) => {
        matrix.makeScale(box.sizeX, box.sizeY, box.sizeZ).setPosition(box.x, box.y, box.z);
        mesh.setMatrixAt(index, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      pieces.add(mesh);
    }
    quarter = viewQuarter(viewDirection(view));
  };

  const buildGround = (): void => {
    emptyGroup(ground, true);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(map.width, map.height).rotateX(-Math.PI / 2),
      floorMaterial,
    );
    floor.position.set(map.width / 2, 0, map.height / 2);
    floor.receiveShadow = true;
    const grid = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(gridPositions(map), 3)),
      gridMaterial,
    );
    ground.add(floor, grid);

    const tints = startingAreaTints(map);
    const matrix = new THREE.Matrix4();
    for (const side of ['agents', 'enemies'] as const) {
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
      const mesh = new THREE.InstancedMesh(unitTile, highlightMaterials.tiles, cover.tiles.length);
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

  /** CSIM2, Combatants on the Map view and Tactical rounds: the Tactical combat, drawn again whenever it changes. */
  const buildOverlay = (overlay: CombatOverlay | null): void => {
    emptyGroup(combat, false);
    emptyGroup(wedge, true);
    if (overlay === null) {
      return;
    }
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const level = new THREE.Quaternion();
    /** One instanced mesh of unit boxes, each placed by its centre, its size, and its angle around the upright axis. */
    const boxes = (
      material: Three.Material,
      items: readonly {
        x: number;
        y: number;
        z: number;
        sizeX: number;
        sizeY: number;
        sizeZ: number;
        turn: number;
      }[],
    ): Three.InstancedMesh | null => {
      if (items.length === 0) {
        return null;
      }
      const mesh = new THREE.InstancedMesh(unitBox, material, items.length);
      items.forEach((item, index) => {
        position.set(item.x, item.y, item.z);
        scale.set(item.sizeX, item.sizeY, item.sizeZ);
        mesh.setMatrixAt(index, matrix.compose(position, quaternion.setFromAxisAngle(up, item.turn), scale));
      });
      mesh.instanceMatrix.needsUpdate = true;
      combat.add(mesh);
      return mesh;
    };

    // Reach: one instanced mesh for each strength of the tint.
    combatMaterials.reach.forEach((material, strength) => {
      const tiles = overlay.reach.filter((tint) => tint.level === strength);
      if (tiles.length === 0) {
        return;
      }
      const mesh = new THREE.InstancedMesh(unitTile, material, tiles.length);
      tiles.forEach((tint, index) => {
        position.set(tint.tile.x + 0.5, REACH_LIFT, tint.tile.y + 0.5);
        mesh.setMatrixAt(index, matrix.compose(position, level, scale.set(1, 1, 1)));
      });
      mesh.instanceMatrix.needsUpdate = true;
      combat.add(mesh);
    });

    // Cone: a fan of triangles from the centre of the Tile to the points of the arc.
    if (overlay.cone !== null && overlay.cone.length >= 3) {
      const positions = new Float32Array(overlay.cone.flatMap((point) => [point.x, CONE_LIFT, point.z]));
      const indices: number[] = [];
      for (let index = 1; index < overlay.cone.length - 1; index += 1) {
        indices.push(0, index, index + 1);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      wedge.add(new THREE.Mesh(geometry, combatMaterials.cone));
    }

    // Combatants: each part of the figures of one side is one instanced mesh, and so are those of its fallen.
    for (const part of ['body', 'head', 'bar'] as const) {
      for (const side of ['agents', 'enemies'] as const) {
        for (const fallen of [false, true]) {
          const material = !fallen
            ? figureMaterials[part][side]
            : part === 'bar'
              ? null
              : fallenMaterials[part][side];
          const mesh =
            material === null
              ? null
              : boxes(
                  material,
                  overlay.figures.filter(
                    (figure) => figure.part === part && figure.side === side && figure.fallen === fallen,
                  ),
                );
          if (mesh !== null) {
            mesh.castShadow = true;
            mesh.receiveShadow = true;
          }
        }
      }
    }

    // What is read over everything, so that no wall hides it: the ring, the bars of cover, and the two kinds of line.
    const over: (Three.Mesh | null)[] = [
      boxes(
        combatMaterials.cover,
        overlay.cover.map((bar) => ({ ...bar, y: bar.sizeY / 2, turn: 0 })),
      ),
      boxes(
        combatMaterials.path,
        overlay.path.map((line) => ({
          x: line.x,
          y: PATH_LIFT,
          z: line.z,
          sizeX: PATH_WIDTH,
          sizeY: PATH_HEIGHT,
          sizeZ: line.length,
          turn: line.turn,
        })),
      ),
      boxes(
        combatMaterials.sight,
        overlay.sight.map((line) => ({
          x: line.x,
          y: SIGHT_HEIGHT,
          z: line.z,
          sizeX: SIGHT_WIDTH,
          sizeY: SIGHT_WIDTH,
          sizeZ: line.length,
          turn: line.turn,
        })),
      ),
    ];
    // Aiming: the line of the last shot, at the height of the shoulders.
    if (overlay.shot !== null) {
      const { shot } = overlay;
      const width = shot.hit ? HIT_WIDTH : MISS_WIDTH;
      over.push(
        boxes(shot.hit ? combatMaterials.hit : combatMaterials.miss, [
          {
            x: shot.x,
            y: shot.height,
            z: shot.z,
            sizeX: width,
            sizeY: width,
            sizeZ: shot.length,
            turn: shot.turn,
          },
        ]),
      );
    }
    if (overlay.ring !== null) {
      const ring = new THREE.Mesh(ringGeometry, combatMaterials.ring);
      ring.position.set(overlay.ring.x, RING_LIFT, overlay.ring.z);
      combat.add(ring);
      over.push(ring);
    }
    for (const mesh of over) {
      if (mesh !== null) {
        mesh.renderOrder = 9;
      }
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
    const position = cameraPosition(view, distance);
    camera.position.set(position.x, position.y, position.z);
    camera.near = 0.1;
    camera.far = distance * 2;
    camera.lookAt(view.targetX, 0, view.targetZ);
    camera.updateProjectionMatrix();
    // CSIM2, Walls cut down: the cut-down Pieces follow the camera as it turns.
    if (viewQuarter(viewDirection(view)) !== quarter) {
      buildPieces();
    }
    requestDraw();
  };

  const setView = (next: CameraState): void => {
    view = next;
    placeCamera();
  };

  const fitHost = (): void => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    // The zoom stays within its limits in the new shape of the Map view.
    setView(zoomed(view, 0, map, aspect()));
  };

  // MAPED, Strokes, and CSIM2, Combatants on the Map view: the pointer is read on the floor.
  let editing = false;
  let acting = false;
  /** Whether what the pointer does is reported. */
  const reporting = (): boolean => editing || acting;
  /** Reports what the pointer does, and gives the listener's answer. */
  const report = (
    kind: MapPointerEvent['kind'],
    event: { clientX: number; clientY: number } | null,
    click: { button: 'primary' | 'secondary'; shift: boolean } | null = null,
  ): boolean => {
    const button = click?.button ?? null;
    const shift = click?.shift ?? false;
    if (event === null) {
      return options.onPointer?.({ kind, point: null, button, shift }) ?? false;
    }
    const box = canvas.getBoundingClientRect();
    const point = floorPointAt(
      view,
      event.clientX - box.left - box.width / 2,
      event.clientY - box.top - box.height / 2,
      Math.max(1, box.height),
    );
    return options.onPointer?.({ kind, point, button, shift }) ?? false;
  };

  // CSIM2, Camera: a drag with the primary mouse button, or with the middle one, pans, and a drag with the secondary
  // one turns the camera. A press released before the pointer was more than a few pixels away is a click instead,
  // which is reported while the Map editor is open or a Tactical combat is acted on.
  // MAPED, Strokes, and CSIM2, Placement, Drag: a press of the primary mouse button that the listener takes is
  // reported to its end, and does nothing to the camera.
  type Press =
    | { readonly kind: 'taken' }
    | {
        readonly kind: 'camera';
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
      kind: 'camera',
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
      return;
    }
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    press.x = event.clientX;
    press.y = event.clientY;
    setView(
      cameraDragOf(press.button) === 'turn'
        ? turned(view, dx * TURN_PER_PIXEL)
        : moved(view, dx, dy, Math.max(1, host.clientHeight), map),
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
    if (ended.kind === 'taken') {
      report(cancelled ? 'cancel' : 'release', event);
    } else if (!reporting()) {
      return;
    } else if (ended.dragging || cancelled || ended.button === 'middle') {
      report('move', event);
    } else {
      report('click', event, { button: ended.button, shift: event.shiftKey });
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
  /** CSIM2, Camera: the Map view never opens the context menu of the browser. */
  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };
  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (event.deltaY !== 0) {
      setView(zoomed(view, event.deltaY < 0 ? 1 : -1, map, aspect()));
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

  // CSIM2, Camera, Turn: frames run only while a key turns the camera, and each turns it by the time that passed, so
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

  const showMap = (): void => {
    buildGround();
    quarter = '';
    renderer.setSize(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight), false);
    setView(openingView(map, aspect()));
  };
  showMap();

  return {
    setMap(next) {
      map = next;
      showMap();
    },
    updateMap(next) {
      const resized = next.width !== map.width || next.height !== map.height;
      map = next;
      buildGround();
      quarter = '';
      // The camera stays where it stands. A Combat map of another size is shown whole, from the side it stands on.
      setView(resized ? { ...openingView(map, aspect()), azimuth: view.azimuth } : view);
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
    setOverlay(overlay) {
      buildOverlay(overlay);
      requestDraw();
    },
    setHighlight(cover) {
      buildHighlight(cover);
      requestDraw();
    },
    setMarks(tiles) {
      buildMarks(tiles);
      requestDraw();
    },
    setCutWalls(on) {
      cutWalls = on;
      buildPieces();
      requestDraw();
    },
    resetView() {
      setView(openingView(map, aspect()));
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
    dispose() {
      disposed = true;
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
      emptyGroup(combat, false);
      emptyGroup(wedge, true);
      emptyGroup(ground, true);
      ringGeometry.dispose();
      unitBox.dispose();
      unitTile.dispose();
      floorMaterial.dispose();
      gridMaterial.dispose();
      for (const material of [
        ...pieceMaterials.values(),
        ...Object.values(tintMaterials),
        ...Object.values(highlightMaterials),
        markMaterial,
        ...Object.values(figureMaterials).flatMap((sides) => Object.values(sides)),
        ...Object.values(fallenMaterials).flatMap((sides) => Object.values(sides)),
        combatMaterials.hit,
        combatMaterials.miss,
        combatMaterials.ring,
        combatMaterials.path,
        combatMaterials.sight,
        combatMaterials.cover,
        combatMaterials.cone,
        ...combatMaterials.reach,
      ]) {
        material.dispose();
      }
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
