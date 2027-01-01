/**
 * CSIM, Drawing of the Pieces, Textured and Mono colours: the part of the three.js scene of the Map view that draws
 * the textured look and the look of mono colours, and what every look shares of it: the ground of the Tiles, the soot
 * of the Blasts, and the chunks that look like their PieceMaterial. It holds no rule and decides nothing of what is
 * drawn: the shapes come from `map-look.ts` and the patterns from `patterns.ts`.
 *
 * The shapes of the Pieces of a Combat map are handed to the graphics hardware once. A Tactical combat changes only
 * a few small pictures that the graphics hardware reads while it draws, and the few faces that a change adds, so that
 * a Blast builds nothing of the Combat map again. The look of mono colours draws the very faces of the textured look,
 * and a number that the graphics hardware reads tells the two apart, so that switching between them builds nothing
 * and has no program of the graphics hardware made anew.
 */
import type * as Three from 'three';
import { edgePieceOn, type EdgePosition, type PieceCatalog } from '../../engine/index.ts';
import { HOLED_ACROSS, HOLED_POINTS, HOLE_BITS_ACROSS, SIDE_NUMBERS, holePictures } from './hole-look.ts';
import {
  SOOT_DARK,
  SOOT_POINTS,
  changedGeometry,
  columnTexels,
  columnTexelsSize,
  lookGeometry,
  lookLayers,
  pieceStates,
  sootTexels,
  WHITE_LAYER,
  type LookGeometry,
  type LookMesh,
} from './map-look.ts';
import {
  STUB_HEIGHT,
  VOXEL,
  viewQuarter,
  type Burst,
  type DrawOptions,
  type MapLook,
  type MapShown,
} from './map-model.ts';
import {
  PATTERNS,
  PATTERN_SIZE,
  colourBytes,
  groundEdgeOf,
  materialTexels,
  patternHash,
} from './patterns.ts';

/** The states of the Pieces are held in a picture this many points wide. */
const STATES_ACROSS = 1024;
/** CSIM, Drawing of the Pieces: the ground is painted with at most this many points along a side of a Tile. */
const GROUND_POINTS_MOST = 48;
/** The picture of the ground is at most this many points along its longer side. */
const GROUND_SIZE_MOST = 3072;
/** A face along which a broken Piece is cut is this bright, beside what stands. */
const CUT_FACE_TONE = 0.45;
/** Rail weapons: the inside of a Piece that a hole lays open is this bright: no soot lies on it. */
const HOLE_TONE = 0.62;
/** A kerb beside a road is this wide, in Tiles, and has this colour. */
const KERB = { width: 0.1, colour: '#b3b0a6', joint: 0.5 } as const;

const glsl = (value: number): string => value.toFixed(8);

const LOOK_VERTEX_PARS = `
attribute vec4 aLook;
uniform sampler2D uStates;
uniform highp isampler2D uHoled;
varying vec3 vLookUv;
varying vec3 vLookAt;
varying vec3 vLookNormal;
flat varying vec3 vLookIs;
flat varying highp ivec4 vHoleOf;
flat varying highp ivec4 vHoleSize;
`;

/** A Piece that is gone is drawn nowhere; the rest tells each point of a face what it is. */
const LOOK_VERTEX_MAIN = `
float lookState = aLook.z < 0.5 ? 0.0 : floor(texelFetch(uStates, ivec2(int(mod(aLook.z, ${glsl(STATES_ACROSS)})), int(floor(aLook.z / ${glsl(STATES_ACROSS)}))), 0).r * 255.0 + 0.5);
vLookIs = vec3(aLook.z < 0.5 ? -1.0 : aLook.y, aLook.w, lookState);
vLookUv = vec3(uv, aLook.x);
vLookAt = position;
vLookNormal = normal;
ivec2 lookPiece = ivec2((int(aLook.z) % ${HOLED_ACROSS}) * ${HOLED_POINTS}, int(aLook.z) / ${HOLED_ACROSS});
vHoleOf = texelFetch(uHoled, lookPiece, 0);
vHoleSize = texelFetch(uHoled, lookPiece + ivec2(1, 0), 0);
if (mod(lookState, 2.0) > 0.5) {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const LOOK_FRAGMENT_PARS = `
uniform sampler2DArray uLayers;
uniform sampler2D uColumns;
uniform sampler2D uSoot;
uniform vec2 uMapSize;
uniform float uMono;
uniform vec3 uMonoPiece;
uniform float uCrowns;
uniform highp usampler2D uHoleBits;
varying vec3 vLookUv;
varying vec3 vLookAt;
varying vec3 vLookNormal;
flat varying vec3 vLookIs;
flat varying highp ivec4 vHoleOf;
flat varying highp ivec4 vHoleSize;
bool lookBit(int word, int y) {
  return (texelFetch(uHoleBits, ivec2(word % ${HOLE_BITS_ACROSS}, word / ${HOLE_BITS_ACROSS}), 0).r & (1u << uint(y & 31))) != 0u;
}
// What became of a Voxel of a Piece with holes: 0 where it never had one, 1 where it is gone, and 2 where it stands.
int lookVoxel(ivec3 at) {
  if (any(lessThan(at, ivec3(0))) || any(greaterThanEqual(at, vHoleSize.xyz))) return 0;
  int word = vHoleOf.x + (at.z * vHoleSize.x + at.x) * vHoleOf.y + (at.y >> 5);
  if (!lookBit(word, at.y)) return 0;
  return lookBit(word + vHoleSize.x * vHoleSize.z * vHoleOf.y, at.y) ? 2 : 1;
}
`;

/**
 * What is drawn no more: a Crown while the Crowns are hidden, a Piece cut down above its stub, a Piece over its broken
 * Voxel columns, glass that a Blast shattered, and a roof that a Blast broke. A point of a side is taken for the Voxel
 * column half a Voxel behind it.
 *
 * Of a Piece into which the rail weapons shot holes, nothing is drawn over a Voxel that is gone. Its shapes are rounder
 * than its Voxels, so where a point lies over no Voxel that the Piece ever had, the one deeper in tells, or else any
 * beside it.
 */
const LOOK_GONE = `
if (uCrowns < 0.5 && mod(floor(vLookIs.y / 16.0), 2.0) > 0.5) discard;
if (vLookIs.z > 1.5 && vLookAt.y > ${glsl(STUB_HEIGHT + 0.0002)}) discard;
bool lookRoof = mod(floor(vLookIs.y / 4.0), 2.0) > 0.5;
vec2 lookOn = vLookAt.xz;
float lookLean = length(vLookNormal.xz);
if (lookLean > 0.3 && !lookRoof) lookOn -= vLookNormal.xz / lookLean * ${glsl(VOXEL / 2)};
ivec2 lookCell = clamp(ivec2(floor(lookOn / ${glsl(VOXEL)})) + 1, ivec2(0), textureSize(uColumns, 0) - 1);
vec2 lookColumn = floor(texelFetch(uColumns, lookCell, 0).rg * 255.0 + 0.5);
if (vLookIs.x > -0.5 && mod(floor(lookColumn.r / exp2(vLookIs.x)), 2.0) > 0.5) discard;
if (mod(floor(vLookIs.y / 2.0), 2.0) > 0.5 && mod(lookColumn.g, 2.0) > 0.5) discard;
if (lookRoof && mod(floor(lookColumn.g / 2.0), 2.0) > 0.5) discard;
if (vHoleSize.x > 0) {
  vec3 holeInto = normalize(vLookNormal);
  vec3 holeOn = vLookAt / ${glsl(VOXEL)} - holeInto * 0.5;
  ivec3 holeFrom = ivec3(vHoleOf.z, 0, vHoleOf.w);
  ivec3 holeAt = ivec3(floor(holeOn)) - holeFrom;
  int hole = lookVoxel(holeAt);
  if (hole == 0) hole = lookVoxel(ivec3(floor(holeOn - holeInto)) - holeFrom);
  if (hole == 0) {
    hole = max(hole, max(lookVoxel(holeAt + ivec3(1, 0, 0)), lookVoxel(holeAt - ivec3(1, 0, 0))));
    hole = max(hole, max(lookVoxel(holeAt + ivec3(0, 1, 0)), lookVoxel(holeAt - ivec3(0, 1, 0))));
    hole = max(hole, max(lookVoxel(holeAt + ivec3(0, 0, 1)), lookVoxel(holeAt - ivec3(0, 0, 1))));
  }
  if (hole == 1) discard;
}
`;

/**
 * The pattern of the PieceMaterial of a face, darkened by the soot the Blasts left there. In the look of mono colours
 * the face is Mono piece, and what is seen through stays as much seen through as its pattern is.
 */
const LOOK_COLOUR = `
vec4 lookTexel = texture(uLayers, vLookUv);
if (uMono > 0.5) lookTexel.rgb = uMonoPiece;
float lookSoot = texture2D(uSoot, vLookAt.xz / uMapSize).r;
lookTexel.rgb *= (1.0 - ${glsl(SOOT_DARK)} * lookSoot) * (mod(floor(vLookIs.y / 8.0), 2.0) > 0.5 ? ${glsl(CUT_FACE_TONE)} : 1.0);
diffuseColor *= lookTexel;
`;

/**
 * Rail weapons: the side of a Voxel beside a hole, a square that `aSide` places and turns, and that shows the inside of
 * its PieceMaterial.
 */
const SIDE_VERTEX_PARS = `
attribute vec4 aSide;
varying vec3 vSideUv;
varying vec3 vSideAt;
flat varying float vSideCrown;
`;
const SIDE_NORMAL = `
int sideOn = int(mod(aSide.w, 6.0));
vec3 objectNormal = vec3(0.0);
objectNormal[sideOn / 2] = sideOn % 2 == 0 ? 1.0 : -1.0;
vec3 sideUp = sideOn / 2 == 1 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
vec3 sideAlong = cross(sideUp, objectNormal);
`;
const SIDE_VERTEX_BEGIN = `
int sideFrom = int(mod(aSide.w, 6.0));
vec3 sideOut = vec3(0.0);
sideOut[sideFrom / 2] = sideFrom % 2 == 0 ? 1.0 : -1.0;
vec3 sideRise = sideFrom / 2 == 1 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
vec3 transformed = (aSide.xyz + 0.5 + sideOut * 0.5 + cross(sideRise, sideOut) * position.x + sideRise * position.y) * ${glsl(VOXEL)};
vSideAt = transformed;
vSideUv = vec3(sideFrom / 2 == 0 ? transformed.zy : (sideFrom / 2 == 1 ? transformed.xz : transformed.xy), floor(aSide.w / 12.0));
vSideCrown = mod(floor(aSide.w / 6.0), 2.0);
`;
const SIDE_FRAGMENT_PARS = `
uniform sampler2DArray uLayers;
uniform sampler2D uSoot;
uniform vec2 uMapSize;
uniform float uMono;
uniform vec3 uMonoPiece;
uniform float uCrowns;
varying vec3 vSideUv;
varying vec3 vSideAt;
flat varying float vSideCrown;
`;
const SIDE_COLOUR = `
if (uCrowns < 0.5 && vSideCrown > 0.5) discard;
diffuseColor.rgb *= (uMono > 0.5 ? uMonoPiece : texture(uLayers, vSideUv).rgb) * ${glsl(HOLE_TONE)} * (1.0 - ${glsl(SOOT_DARK)} * texture2D(uSoot, vSideAt.xz / uMapSize).r);
`;

const SOOT_VERTEX_PARS = `
uniform vec2 uMapSize;
varying vec2 vSootAt;
`;
const SOOT_VERTEX_MAIN = `
vec4 sootAt = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  sootAt = instanceMatrix * sootAt;
#endif
vSootAt = (modelMatrix * sootAt).xz / uMapSize;
`;
const SOOT_FRAGMENT_PARS = `
uniform sampler2D uSoot;
varying vec2 vSootAt;
`;
const SOOT_COLOUR = `
#include <map_fragment>
diffuseColor.rgb *= 1.0 - ${glsl(SOOT_DARK)} * texture2D(uSoot, vSootAt).r;
`;

const CHUNK_VERTEX_PARS = `
attribute vec4 aChunk;
attribute vec4 aChunkLie;
varying vec3 vChunkUv;
`;
/** Each face of a chunk shows the pattern of its PieceMaterial to scale, from a place of its own. */
const CHUNK_VERTEX_MAIN = `
vec3 chunkAt = position * aChunk.yzw;
vec2 chunkOn = abs(normal.x) > 0.5 ? chunkAt.zy : (abs(normal.y) > 0.5 ? chunkAt.xz : chunkAt.xy);
vChunkUv = vec3(chunkOn / aChunkLie.xy + aChunkLie.zw, aChunk.x);
`;
const CHUNK_FRAGMENT_PARS = `
uniform sampler2DArray uLayers;
uniform float uMono;
uniform vec3 uMonoPiece;
varying vec3 vChunkUv;
`;
/** In the look of mono colours a chunk is Mono piece. */
const CHUNK_COLOUR = `
diffuseColor.rgb *= uMono > 0.5 ? uMonoPiece : texture(uLayers, vChunkUv).rgb;
`;

/** CSIM, Blasts on the Map view, Breaking: the chunks and the rubble, each drawn as its PieceMaterial looks. */
interface ChunkPool {
  begin(): void;
  /**
   * One chunk: where it is and how it is turned, how bright it is, the layer of its PieceMaterial, how large it is,
   * how many metres show its pattern once, and a number of its own, by which it shows a place of its pattern.
   */
  put(
    matrix: Three.Matrix4,
    colour: Three.Color,
    layer: number,
    size: readonly [number, number, number],
    repeat: readonly [number, number],
    place: number,
  ): void;
  end(): void;
}

interface LookScene {
  /** What the textured look and the look of mono colours draw of the Pieces and the roofs. */
  readonly group: Three.Group;
  /** The chunks and the rubble of every look. */
  readonly chunks: ChunkPool;
  /** The layer of a PieceMaterial and how its pattern lies, for a chunk of it. */
  layerOf(material: string): { readonly layer: number; readonly repeat: readonly [number, number] };
  /**
   * Shows the Pieces and the roofs of what is shown in the textured look and the look of mono colours. Of the Combat
   * map shown before, only what changed is made again: the states of its Pieces, its broken Voxel columns, and the
   * faces a change adds.
   */
  setPieces(shown: MapShown, options: DrawOptions, bursts: readonly Burst[]): void;
  /** Shows the soot of the Blasts that have burst, in every look. */
  setSoot(map: { readonly width: number; readonly height: number }, bursts: readonly Burst[]): void;
  /**
   * The look drawn: the faces of the Pieces are drawn in the textured look and in the look of mono colours, and the
   * roofs only in the textured look and while `roofs` is true; the Crowns only while `crowns` is true.
   */
  setShown(look: MapLook, roofs: boolean, crowns: boolean): void;
  /** Lets a material of the flat look show the soot of the Blasts. */
  sooted<Material extends Three.Material>(material: Material): Material;
  /**
   * The picture of the ground of the Combat map shown, with its first row in the north: in the textured look each
   * Tile shows its PieceMaterial, which blends into the ground beside it, and bare ground is the plain floor; in the
   * flat look each Tile shows its plain `color`, and bare ground the plain floor; and in the look of mono colours
   * every Tile is Mono ground.
   */
  groundPicture(shown: MapShown, look: MapLook): Three.Texture;
  dispose(): void;
}

/**
 * Mounts what draws the textured look and the look of mono colours. `chunksInto` is the group that holds what a
 * Tactical combat draws; `mono` holds the colours Mono piece and Mono ground.
 */
export function mountLook(
  THREE: typeof Three,
  options: {
    readonly floor: string;
    readonly mono: { readonly piece: string; readonly ground: string };
    readonly textureSizeMost: number;
    readonly chunksInto: Three.Group;
  },
): LookScene {
  const group = new THREE.Group();

  const dataTexture = (
    data: Uint8Array<ArrayBuffer>,
    width: number,
    height: number,
    format: Three.PixelFormat,
    smooth: boolean,
  ): Three.DataTexture => {
    const texture = new THREE.DataTexture(data, width, height, format, THREE.UnsignedByteType);
    texture.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
    texture.minFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;
    return texture;
  };
  /** Writes other numbers into a picture, which is made anew where its size changed. */
  const written = (
    texture: Three.DataTexture,
    data: Uint8Array<ArrayBuffer>,
    width: number,
    height: number,
    format: Three.PixelFormat,
    smooth: boolean,
  ): Three.DataTexture => {
    const image = texture.image as unknown as { data: Uint8Array; width: number; height: number };
    if (image.width === width && image.height === height) {
      image.data.set(data);
      texture.needsUpdate = true;
      return texture;
    }
    texture.dispose();
    return dataTexture(data, width, height, format, smooth);
  };

  /** A picture of whole numbers, which the graphics hardware reads as they are. */
  const numbersTexture = (
    data: Uint32Array<ArrayBuffer> | Int32Array<ArrayBuffer>,
    width: number,
  ): Three.DataTexture => {
    const signed = data instanceof Int32Array;
    const texture = new THREE.DataTexture(
      data,
      width,
      data.length / width / (signed ? 4 : 1),
      signed ? THREE.RGBAIntegerFormat : THREE.RedIntegerFormat,
      signed ? THREE.IntType : THREE.UnsignedIntType,
    );
    texture.internalFormat = signed ? 'RGBA32I' : 'R32UI';
    texture.needsUpdate = true;
    return texture;
  };
  /** Writes other whole numbers into such a picture. */
  const numbersWritten = (
    texture: Three.DataTexture,
    data: Uint32Array<ArrayBuffer> | Int32Array<ArrayBuffer>,
    width: number,
  ): Three.DataTexture => {
    const image = texture.image as unknown as { data: Uint32Array | Int32Array };
    if (image.data.length === data.length) {
      image.data = data;
      texture.needsUpdate = true;
      return texture;
    }
    texture.dispose();
    return numbersTexture(data, width);
  };

  const uniforms = {
    uLayers: { value: null as Three.DataArrayTexture | null },
    uColumns: { value: dataTexture(new Uint8Array(2), 1, 1, THREE.RGFormat, false) },
    uStates: { value: dataTexture(new Uint8Array(STATES_ACROSS), STATES_ACROSS, 1, THREE.RedFormat, false) },
    uSoot: { value: dataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat, true) },
    uMapSize: { value: new THREE.Vector2(1, 1) },
    /** 1 in the look of mono colours, and 0 in the textured look. */
    uMono: { value: 0 },
    uMonoPiece: { value: new THREE.Color(options.mono.piece) },
    /** 1 while the Crowns are shown, and 0 while they are hidden. */
    uCrowns: { value: 1 },
    /** Rail weapons: the Voxels of the Pieces with holes, and where those of each Piece are (`holePictures`). */
    uHoleBits: { value: numbersTexture(new Uint32Array(HOLE_BITS_ACROSS), HOLE_BITS_ACROSS) },
    uHoled: {
      value: numbersTexture(new Int32Array(HOLED_ACROSS * HOLED_POINTS * 4), HOLED_ACROSS * HOLED_POINTS),
    },
  };

  type Patch = 'look' | 'depth' | 'soot' | 'chunk' | 'side';
  const patched = <Material extends Three.Material>(material: Material, patch: Patch): Material => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      const [vertexPars, vertexMain, fragmentPars, fragmentMain] =
        patch === 'soot'
          ? [SOOT_VERTEX_PARS, SOOT_VERTEX_MAIN, SOOT_FRAGMENT_PARS, SOOT_COLOUR]
          : patch === 'chunk'
            ? [CHUNK_VERTEX_PARS, CHUNK_VERTEX_MAIN, CHUNK_FRAGMENT_PARS, CHUNK_COLOUR]
            : patch === 'side'
              ? [SIDE_VERTEX_PARS, '', SIDE_FRAGMENT_PARS, SIDE_COLOUR]
              : [
                  LOOK_VERTEX_PARS,
                  LOOK_VERTEX_MAIN,
                  LOOK_FRAGMENT_PARS,
                  patch === 'depth' ? LOOK_GONE : `${LOOK_GONE}${LOOK_COLOUR}`,
                ];
      if (patch === 'side') {
        shader.vertexShader = shader.vertexShader
          .replace('#include <beginnormal_vertex>', SIDE_NORMAL)
          .replace('#include <begin_vertex>', SIDE_VERTEX_BEGIN);
      }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${vertexPars}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\n${vertexMain}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${fragmentPars}`)
        .replace('#include <map_fragment>', fragmentMain);
    };
    material.customProgramCacheKey = () => `combat-map-look:${patch}`;
    return material;
  };

  const materials = {
    solid: patched(new THREE.MeshLambertMaterial({ color: '#ffffff' }), 'look'),
    /** What is seen through casts no shadow, and is drawn after what stands behind it. */
    seen: patched(
      new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, depthWrite: false }),
      'look',
    ),
    /** A roof is seen from below as well, where a Blast broke it open. */
    roof: patched(new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide }), 'look'),
    /** What casts the shadows: nothing where nothing is drawn. */
    depth: patched(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), 'depth'),
    roofDepth: patched(
      new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }),
      'depth',
    ),
    chunk: patched(new THREE.MeshLambertMaterial({ color: '#ffffff' }), 'chunk'),
    side: patched(new THREE.MeshLambertMaterial({ color: '#ffffff' }), 'side'),
  };

  const meshOf = (
    material: Three.Material,
    depth: Three.Material | null,
    order: number,
  ): Three.Mesh<Three.BufferGeometry, Three.Material> => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.castShadow = depth !== null;
    mesh.receiveShadow = depth !== null;
    if (depth !== null) {
      mesh.customDepthMaterial = depth;
    }
    mesh.renderOrder = order;
    // A Piece that is gone is drawn nowhere, so the bounds of its faces say nothing.
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  };
  const meshes = {
    solid: meshOf(materials.solid, materials.depth, 0),
    changed: meshOf(materials.solid, materials.depth, 0),
    roofs: meshOf(materials.roof, materials.roofDepth, 0),
    seen: meshOf(materials.seen, null, 1),
  };
  const fill = (mesh: Three.Mesh<Three.BufferGeometry, Three.Material>, faces: LookMesh): void => {
    mesh.geometry.dispose();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(faces.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(faces.normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(faces.uvs, 2));
    geometry.setAttribute('aLook', new THREE.BufferAttribute(faces.looks, 4));
    geometry.setIndex(new THREE.BufferAttribute(faces.indices, 1));
    mesh.geometry = geometry;
    mesh.userData['faces'] = faces.indices.length;
  };
  /** Rail weapons: the sides of the Voxels around the holes, each one square, so that a shot sends 4 numbers for each. */
  const sidesMesh = ((): Three.Mesh<Three.InstancedBufferGeometry, Three.Material> => {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
        3,
      ),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry, materials.side);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  })();
  const fillSides = (sides: Float32Array, count: number): void => {
    const { geometry } = sidesMesh;
    const had = geometry.getAttribute('aSide') as Three.InstancedBufferAttribute | undefined;
    if (had !== undefined && had.array.length >= count * SIDE_NUMBERS) {
      had.array.set(sides.subarray(0, count * SIDE_NUMBERS));
      had.clearUpdateRanges();
      had.addUpdateRange(0, count * SIDE_NUMBERS);
      had.needsUpdate = count > 0;
    } else {
      // Twice as much room as is needed, so that it is made anew only now and then.
      const room = new Float32Array(Math.max(4096, count * 2) * SIDE_NUMBERS);
      room.set(sides.subarray(0, count * SIDE_NUMBERS));
      geometry.dispose();
      geometry.setAttribute(
        'aSide',
        new THREE.InstancedBufferAttribute(room, SIDE_NUMBERS).setUsage(THREE.DynamicDrawUsage),
      );
    }
    geometry.instanceCount = count;
  };
  const hasFaces = (mesh: Three.Mesh): boolean => ((mesh.userData['faces'] as number | undefined) ?? 0) > 0;

  // The layers of the PieceMaterials: one picture for the Game build.
  let layersOf: PieceCatalog | null = null;
  const showLayers = (pieces: PieceCatalog): void => {
    if (layersOf === pieces) {
      return;
    }
    layersOf = pieces;
    const layers = lookLayers(pieces);
    uniforms.uLayers.value?.dispose();
    const texture = new THREE.DataArrayTexture(layers.texels(), PATTERN_SIZE, PATTERN_SIZE, layers.count);
    texture.format = THREE.RGBAFormat;
    texture.type = THREE.UnsignedByteType;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    uniforms.uLayers.value = texture;
  };

  let look: MapLook = 'textured';
  let roofsShown = true;
  const showMeshes = (): void => {
    const faces = look !== 'flat';
    meshes.solid.visible = faces && hasFaces(meshes.solid);
    meshes.changed.visible = faces && hasFaces(meshes.changed);
    meshes.seen.visible = faces && hasFaces(meshes.seen);
    sidesMesh.visible = faces && sidesMesh.geometry.instanceCount > 0;
    meshes.roofs.visible = look === 'textured' && roofsShown && hasFaces(meshes.roofs);
    uniforms.uMono.value = look === 'mono' ? 1 : 0;
  };

  /** What is drawn, by which a change is told from none. */
  let drawn: {
    geometry: LookGeometry;
    shown: MapShown | null;
    cut: string;
    broken: unknown;
    bursts: unknown;
    holed: number;
  } | null = null;
  let sootOf: { width: number; height: number; bursts: unknown } | null = null;

  // ------------------------------------------------------------------------------------------------------------
  // Chunks

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  let chunkCapacity = 256;
  let chunksPut = 0;
  const chunkMeshOf = (): Three.InstancedMesh<Three.BufferGeometry, Three.Material> => {
    const geometry = unitBox.clone();
    geometry.setAttribute(
      'aChunk',
      new THREE.InstancedBufferAttribute(new Float32Array(chunkCapacity * 4), 4),
    );
    geometry.setAttribute(
      'aChunkLie',
      new THREE.InstancedBufferAttribute(new Float32Array(chunkCapacity * 4), 4),
    );
    const mesh = new THREE.InstancedMesh(geometry, materials.chunk, chunkCapacity);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    options.chunksInto.add(mesh);
    return mesh;
  };
  let chunkMesh = chunkMeshOf();
  const chunkNumbers = (name: 'aChunk' | 'aChunkLie'): Three.InstancedBufferAttribute =>
    chunkMesh.geometry.getAttribute(name) as Three.InstancedBufferAttribute;
  const chunks: ChunkPool = {
    begin() {
      chunksPut = 0;
    },
    put(matrix, colour, layer, size, repeat, place) {
      if (chunksPut === chunkCapacity) {
        const small = chunkMesh;
        const smallIs = chunkNumbers('aChunk').array;
        const smallLies = chunkNumbers('aChunkLie').array;
        chunkCapacity *= 2;
        chunkMesh = chunkMeshOf();
        chunkMesh.instanceMatrix.array.set(small.instanceMatrix.array);
        if (small.instanceColor !== null) {
          chunkMesh.instanceColor?.array.set(small.instanceColor.array);
        }
        chunkNumbers('aChunk').array.set(smallIs);
        chunkNumbers('aChunkLie').array.set(smallLies);
        options.chunksInto.remove(small);
        small.geometry.dispose();
        small.dispose();
      }
      chunkMesh.setMatrixAt(chunksPut, matrix);
      chunkMesh.setColorAt(chunksPut, colour);
      chunkNumbers('aChunk').setXYZW(chunksPut, layer, size[0], size[1], size[2]);
      chunkNumbers('aChunkLie').setXYZW(
        chunksPut,
        repeat[0],
        repeat[1],
        patternHash(place, 1, 7),
        patternHash(place, 2, 7),
      );
      chunksPut += 1;
    },
    end() {
      chunkMesh.count = chunksPut;
      chunkMesh.visible = chunksPut > 0;
      chunkMesh.instanceMatrix.needsUpdate = true;
      if (chunkMesh.instanceColor !== null) {
        chunkMesh.instanceColor.needsUpdate = true;
      }
      chunkNumbers('aChunk').needsUpdate = true;
      chunkNumbers('aChunkLie').needsUpdate = true;
    },
  };

  // ------------------------------------------------------------------------------------------------------------
  // The ground

  /** The pictures of the ground kept, with what they were painted from. */
  let ground: {
    key: string;
    textured: Three.Texture | null;
    flat: Three.DataTexture;
  } | null = null;

  /** The ground of the look of mono colours: one point of Mono ground, which every Tile shows. */
  const monoGround = ((): Three.DataTexture => {
    const [red, green, blue] = colourBytes(options.mono.ground);
    const texture = dataTexture(new Uint8Array([red, green, blue, 255]), 1, 1, THREE.RGBAFormat, false);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  })();

  /** The PieceMaterial of the ground of each Tile, row by row from the north; null for bare ground. */
  const groundOf = (shown: MapShown): (string | null)[] => {
    const letters = new Map(shown.map.groundMaterials.map((each) => [each.letter, each.material]));
    const ids: (string | null)[] = [];
    for (let y = 0; y < shown.layout.height; y += 1) {
      const row = shown.map.ground[y] ?? '';
      for (let x = 0; x < shown.layout.width; x += 1) {
        ids.push(letters.get(row[x] ?? '') ?? null);
      }
    }
    return ids;
  };

  /**
   * Paints the ground: each Tile in the pattern of its PieceMaterial, bare ground as the plain floor. Ground that
   * grows, e.g. grass, lies in patches over the ground beside it; a kerb lies along a road; and nothing crosses an
   * Edge on which an Edge piece stands, e.g. the Wall between a floor and a yard.
   */
  const paintGround = (shown: MapShown, ids: readonly (string | null)[]): HTMLCanvasElement => {
    const { width, height } = shown.layout;
    const points = Math.max(
      8,
      Math.min(
        GROUND_POINTS_MOST,
        Math.floor(Math.min(GROUND_SIZE_MOST, options.textureSizeMost) / Math.max(width, height)),
      ),
    );
    const picture = document.createElement('canvas');
    picture.width = width * points;
    picture.height = height * points;
    const pen = picture.getContext('2d');
    if (pen === null) {
      return picture;
    }
    pen.fillStyle = options.floor;
    pen.fillRect(0, 0, picture.width, picture.height);
    const fills = new Map<string, CanvasPattern | string>();
    const fillOf = (id: string): CanvasPattern | string => {
      let made = fills.get(id);
      if (made === undefined) {
        const material = shown.pieces.material(id);
        made = '#ff00ff';
        if (material !== null) {
          const once = document.createElement('canvas');
          once.width = PATTERN_SIZE;
          once.height = PATTERN_SIZE;
          const texels = new ImageData(PATTERN_SIZE, PATTERN_SIZE);
          texels.data.set(materialTexels(material, true));
          once.getContext('2d')?.putImageData(texels, 0, 0);
          const [along, up] = PATTERNS[material.pattern].repeat;
          const sized = document.createElement('canvas');
          sized.width = Math.max(1, Math.round(along * points));
          sized.height = Math.max(1, Math.round(up * points));
          const sizedPen = sized.getContext('2d');
          if (sizedPen !== null) {
            sizedPen.imageSmoothingQuality = 'high';
            sizedPen.drawImage(once, 0, 0, sized.width, sized.height);
            made = pen.createPattern(sized, 'repeat') ?? material.color;
          }
        }
        fills.set(id, made);
      }
      return made;
    };
    const at = (x: number, y: number): string | null => ids[y * width + x] ?? null;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const id = at(x, y);
        if (id !== null) {
          pen.fillStyle = fillOf(id);
          pen.fillRect(x * points, y * points, points, points);
        }
      }
    }
    const edgeOfGround = (id: string | null) => {
      const material = id === null ? null : shown.pieces.material(id);
      return material === null ? { grows: 0, patches: 0, kerb: false } : groundEdgeOf(material.pattern);
    };
    /**
     * What crosses the Edge between two Tiles beside each other: `toward` is 1 where the second lies east of the
     * first, and 0 where it lies south of it.
     */
    const meet = (x: number, y: number, toward: 0 | 1): void => {
      const otherX = x + toward;
      const otherY = y + 1 - toward;
      const here = at(x, y);
      const there = at(otherX, otherY);
      const edge: EdgePosition = { line: toward === 1 ? 'west' : 'north', x: otherX, y: otherY };
      if (here === there || edgePieceOn(shown.layout, edge) !== null) {
        return;
      }
      const hereEdge = edgeOfGround(here);
      const thereEdge = edgeOfGround(there);
      // Along the Edge, and from it into a Tile: `side` is -1 for the first Tile and 1 for the second.
      const spot = (along: number, into: number, side: number): readonly [number, number] =>
        toward === 1
          ? [(otherX + side * into) * points, (y + along) * points]
          : [(x + along) * points, (otherY + side * into) * points];
      if (hereEdge.kerb === true || thereEdge.kerb === true) {
        if (hereEdge.kerb === true && thereEdge.kerb === true) {
          return;
        }
        // The kerb lies on the ground beside the road.
        const side = hereEdge.kerb === true ? 1 : -1;
        const [fromX, fromY] = spot(0, 0, side);
        const [toX, toY] = spot(1, KERB.width, side);
        pen.fillStyle = KERB.colour;
        pen.fillRect(
          Math.min(fromX, toX),
          Math.min(fromY, toY),
          Math.abs(toX - fromX),
          Math.abs(toY - fromY),
        );
        pen.strokeStyle = 'rgba(0, 0, 0, 0.3)';
        pen.lineWidth = 1;
        pen.beginPath();
        for (const into of [0, KERB.width]) {
          const [ax, ay] = spot(0, into, side);
          const [bx, by] = spot(1, into, side);
          pen.moveTo(ax, ay);
          pen.lineTo(bx, by);
        }
        for (let joint = 0; joint < 1; joint += KERB.joint) {
          const [ax, ay] = spot(joint, 0, side);
          const [bx, by] = spot(joint, KERB.width, side);
          pen.moveTo(ax, ay);
          pen.lineTo(bx, by);
        }
        pen.stroke();
        return;
      }
      const grows = Math.max(hereEdge.grows, thereEdge.grows);
      if (grows <= 0) {
        return;
      }
      // The ground that grows further lies in patches over the other.
      const hereOver = hereEdge.grows >= thereEdge.grows;
      const over = hereOver ? here : there;
      const top = hereOver ? hereEdge : thereEdge;
      const side = hereOver ? 1 : -1;
      if (over === null) {
        return;
      }
      pen.save();
      pen.beginPath();
      pen.rect((hereOver ? otherX : x) * points, (hereOver ? otherY : y) * points, points, points);
      pen.clip();
      pen.fillStyle = fillOf(over);
      pen.beginPath();
      const seed = (y * width + x) * 2 + toward;
      for (let patch = 0; patch < top.patches; patch += 1) {
        const reach = top.grows * (0.35 + 0.65 * patternHash(seed, patch, 1));
        const radius = Math.max(0.03, reach * (0.5 + 0.5 * patternHash(seed, patch, 2)));
        const along = (patch + patternHash(seed, patch, 3)) / top.patches;
        const [px, py] = spot(along, reach - radius, side);
        pen.moveTo(px + radius * points, py);
        pen.arc(px, py, radius * points, 0, Math.PI * 2);
      }
      pen.fill();
      pen.restore();
    };
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (x + 1 < width) {
          meet(x, y, 1);
        }
        if (y + 1 < height) {
          meet(x, y, 0);
        }
      }
    }
    return picture;
  };

  const groundPictures = (
    shown: MapShown,
  ): { readonly textured: Three.Texture | null; readonly flat: Three.DataTexture } => {
    const ids = groundOf(shown);
    const { width, height } = shown.layout;
    // What the picture is painted from: the ground of each Tile, and the Edges on which an Edge piece stands.
    const walls = [...shown.layout.northEdges, ...shown.layout.westEdges]
      .map((piece) => (piece === null ? '.' : '#'))
      .join('');
    const key = `${String(width)}x${String(height)}|${ids.map((id) => id ?? '').join(',')}|${walls}`;
    if (ground !== null && ground.key === key) {
      return ground;
    }
    ground?.textured?.dispose();
    ground?.flat.dispose();
    const floor = colourBytes(options.floor);
    const colours = new Uint8Array(width * height * 4);
    ids.forEach((id, index) => {
      const material = id === null ? null : shown.pieces.material(id);
      const [red, green, blue] = id === null ? floor : colourBytes(material?.color ?? '#ff00ff');
      colours.set([red, green, blue, 255], index * 4);
    });
    const flat = dataTexture(colours, width, height, THREE.RGBAFormat, false);
    flat.colorSpace = THREE.SRGBColorSpace;
    let painted: Three.Texture | null = null;
    if (ids.some((id) => id !== null)) {
      painted = new THREE.CanvasTexture(paintGround(shown, ids));
      painted.flipY = false;
      painted.colorSpace = THREE.SRGBColorSpace;
      painted.anisotropy = 4;
    }
    ground = { key, textured: painted, flat };
    return ground;
  };

  return {
    group,
    chunks,
    layerOf(material) {
      if (layersOf === null) {
        return { layer: WHITE_LAYER, repeat: [1, 1] };
      }
      const of = layersOf.material(material);
      return {
        layer: lookLayers(layersOf).layerOf(material, false),
        repeat: of === null ? [1, 1] : PATTERNS[of.pattern].repeat,
      };
    },
    setPieces(shown, drawOptions, bursts) {
      showLayers(shown.pieces);
      const geometry = lookGeometry(shown);
      const fresh = drawn === null || drawn.geometry !== geometry;
      if (fresh) {
        fill(meshes.solid, geometry.solid);
        fill(meshes.seen, geometry.seen);
        fill(meshes.roofs, geometry.roofMesh);
        uniforms.uMapSize.value.set(shown.layout.width, shown.layout.height);
        drawn = { geometry, shown: null, cut: '', broken: null, bursts: null, holed: -1 };
      }
      const now = drawn as NonNullable<typeof drawn>;
      const cut = drawOptions.cutWalls ? viewQuarter(drawOptions.view) : 'whole';
      const holed = shown.holes?.pieces.size ?? 0;
      // A shot of a rail weapon that only makes another hole into a Piece changes none of the faces that stand.
      const isOnlyHoled =
        now.shown !== null &&
        cut === 'whole' &&
        now.cut === cut &&
        now.holed === holed &&
        now.shown.broken === shown.broken &&
        now.shown.openDoors === shown.openDoors;
      let topOf: ((piece: number) => number) | null = null;
      if (now.shown !== shown || now.cut !== cut) {
        const states = pieceStates(shown, geometry, drawOptions);
        const rows = Math.max(1, Math.ceil(states.length / STATES_ACROSS));
        const numbers = new Uint8Array(STATES_ACROSS * rows);
        numbers.set(states);
        uniforms.uStates.value = written(
          uniforms.uStates.value,
          numbers,
          STATES_ACROSS,
          rows,
          THREE.RedFormat,
          false,
        );
        topOf = (piece) => (((states[piece] as number) & 2) === 0 ? Infinity : STUB_HEIGHT / VOXEL);
        if (!isOnlyHoled) {
          fill(meshes.changed, changedGeometry(shown, geometry, drawOptions));
        }
        now.shown = shown;
        now.cut = cut;
      }
      if (topOf !== null && (fresh || now.holed > 0 || holed > 0)) {
        const pictures = holePictures(shown, geometry, topOf);
        uniforms.uHoleBits.value = numbersWritten(uniforms.uHoleBits.value, pictures.bits, HOLE_BITS_ACROSS);
        uniforms.uHoled.value = numbersWritten(
          uniforms.uHoled.value,
          pictures.pieces,
          HOLED_ACROSS * HOLED_POINTS,
        );
        fillSides(pictures.sides, pictures.count);
      }
      now.holed = holed;
      if (now.broken !== shown.broken || now.bursts !== bursts) {
        const size = columnTexelsSize(shown.layout);
        uniforms.uColumns.value = written(
          uniforms.uColumns.value,
          columnTexels(shown, bursts),
          size.width,
          size.height,
          THREE.RGFormat,
          false,
        );
        now.broken = shown.broken;
        now.bursts = bursts;
      }
      showMeshes();
    },
    setSoot(map, bursts) {
      if (
        sootOf !== null &&
        sootOf.width === map.width &&
        sootOf.height === map.height &&
        sootOf.bursts === bursts
      ) {
        return;
      }
      sootOf = { width: map.width, height: map.height, bursts };
      uniforms.uMapSize.value.set(map.width, map.height);
      uniforms.uSoot.value = written(
        uniforms.uSoot.value,
        sootTexels(map, bursts),
        map.width * SOOT_POINTS,
        map.height * SOOT_POINTS,
        THREE.RedFormat,
        true,
      );
    },
    setShown(nextLook, nextRoofs, nextCrowns) {
      look = nextLook;
      roofsShown = nextRoofs;
      uniforms.uCrowns.value = nextCrowns ? 1 : 0;
      showMeshes();
    },
    sooted: (material) => patched(material, 'soot'),
    groundPicture(shown, wanted) {
      if (wanted === 'mono') {
        return monoGround;
      }
      const pictures = groundPictures(shown);
      return wanted === 'textured' ? (pictures.textured ?? pictures.flat) : pictures.flat;
    },
    dispose() {
      for (const mesh of Object.values(meshes)) {
        group.remove(mesh);
        mesh.geometry.dispose();
      }
      group.remove(sidesMesh);
      sidesMesh.geometry.dispose();
      options.chunksInto.remove(chunkMesh);
      chunkMesh.geometry.dispose();
      chunkMesh.dispose();
      unitBox.dispose();
      for (const material of Object.values(materials)) {
        material.dispose();
      }
      uniforms.uLayers.value?.dispose();
      uniforms.uColumns.value.dispose();
      uniforms.uStates.value.dispose();
      uniforms.uSoot.value.dispose();
      uniforms.uHoleBits.value.dispose();
      uniforms.uHoled.value.dispose();
      ground?.textured?.dispose();
      ground?.flat.dispose();
      monoGround.dispose();
    },
  };
}
