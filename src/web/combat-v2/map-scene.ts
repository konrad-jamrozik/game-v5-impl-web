/**
 * CSIM2, Map view: the three.js scene that draws a Combat map, as a plain module that React only mounts, as the globe
 * is. It loads three.js when it is first mounted, draws a frame only when something changed, and holds no rule: what
 * is drawn comes from `map-model.ts` and where the camera stands from `camera.ts`.
 */
import type * as Three from 'three';
import type { CombatMap, PieceKindId, Side } from '../../engine/index.ts';
import {
  KEY_TURN,
  TURN_PER_PIXEL,
  cameraPosition,
  moved,
  openingView,
  turned,
  viewDirection,
  zoomed,
  type CameraState,
} from './camera.ts';
import { mapBoxes, startingAreaTints, viewQuarter, type Box } from './map-model.ts';
import type { MapPalette } from './palette.ts';

export interface MapSceneHandle {
  /** Shows another Combat map, in the opening view. */
  setMap(map: CombatMap): void;
  /** CSIM2, Walls cut down: turns cutting walls down on or off. */
  setCutWalls(on: boolean): void;
  /** CSIM2, Layout, Reset view: brings the camera back to the opening view. */
  resetView(): void;
  /** CSIM2, Camera, Turn: the Q key turns it one step to the left, and the E key one step to the right. */
  turnStep(direction: 'left' | 'right'): void;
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
  options: { map: CombatMap; cutWalls: boolean; palette: MapPalette },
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
  scene.add(ground, pieces);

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

  // CSIM2, Camera: the primary mouse button turns the camera, and the secondary one moves it.
  let drag: { readonly kind: 'turn' | 'move'; x: number; y: number } | null = null;
  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.button !== 2) {
      return;
    }
    drag = { kind: event.button === 0 ? 'turn' : 'move', x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (drag === null) {
      return;
    }
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    setView(
      drag.kind === 'turn'
        ? turned(view, dx * TURN_PER_PIXEL)
        : moved(view, dx, dy, Math.max(1, host.clientHeight), map),
    );
  };
  const onPointerUp = (event: PointerEvent): void => {
    drag = null;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  };
  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };
  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (event.deltaY !== 0) {
      setView(zoomed(view, event.deltaY < 0 ? 1 : -1, map, aspect()));
    }
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  const observer = new ResizeObserver(fitHost);
  observer.observe(host);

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
    setCutWalls(on) {
      cutWalls = on;
      buildPieces();
      requestDraw();
    },
    resetView() {
      setView(openingView(map, aspect()));
    },
    turnStep(direction) {
      setView(turned(view, direction === 'left' ? KEY_TURN : -KEY_TURN));
    },
    dispose() {
      disposed = true;
      if (frame !== 0) {
        cancelAnimationFrame(frame);
      }
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('wheel', onWheel);
      emptyGroup(pieces, false);
      emptyGroup(ground, true);
      unitBox.dispose();
      unitTile.dispose();
      floorMaterial.dispose();
      gridMaterial.dispose();
      for (const material of [...pieceMaterials.values(), ...Object.values(tintMaterials)]) {
        material.dispose();
      }
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
