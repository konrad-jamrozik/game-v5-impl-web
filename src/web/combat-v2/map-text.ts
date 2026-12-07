/**
 * MAPED, Export and import: a Combat map as the text of one CombatMap GDR file, and the Combat map such a text draws.
 * The text written is the file as the Content designer authors it: the identifier, the Type, and the properties of
 * TCOMBAT, CombatMap, each text of a list in single quotes, and each character of `edge_pieces` and each Tile object on
 * a line of its own, e.g. `W: { kind: wall }` and `- { kind: sandbags, x: 19, y: 3 }`. The ground and the roofs follow
 * where the Combat map has them: each character of `ground_materials` and each roof on a line of its own, e.g.
 * `g: grass` and `- { shape: flat, x: 2, y: 3, width: 6, depth: 4, material: roof_gravel }`. The reader takes what such
 * a file holds, i.e. properties with one value each, lists of texts, quoted or not, and these lines, with comments; it
 * is not a reader of all of YAML, which the Game build does not hold. Nothing here reads a browser.
 */
import {
  COMBAT_MAP_FORMAT,
  COMBAT_MAP_MAX_SIZE,
  combatMapShapeProblems,
  emptyCombatMap,
  type CombatMap,
  type CombatMapEdgePiece,
  type CombatMapGroundMaterial,
  type CombatMapObject,
  type CombatMapRoof,
  type PieceKinds,
} from '../../engine/index.ts';

/**
 * MAPED, Export: the identifier in the text: the name in lowercase, with each run of characters other than letters
 * and digits replaced by `_`.
 */
export function exportId(name: string): string {
  return name.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, '_');
}

/** Words that YAML reads as something other than text when they stand unquoted. */
const NOT_TEXT = new Set(['true', 'false', 'null', 'yes', 'no', 'on', 'off', 'y', 'n']);

/** A text as one YAML value: as it is where YAML reads it as that text, and in single quotes otherwise. */
function scalar(text: string): string {
  const plain = /^[A-Za-z_][A-Za-z0-9_]*( [A-Za-z0-9_]+)*$/.test(text) && !NOT_TEXT.has(text.toLowerCase());
  return plain ? text : `'${text.replaceAll("'", "''")}'`;
}

const list = (property: string, texts: readonly string[]): string[] => [
  `${property}:`,
  ...texts.map((text) => `  - '${text}'`),
];

/** The properties of one line in braces, e.g. `{ kind: wall, variant: tan_brick }`. */
const braces = (properties: readonly (readonly [string, string | number])[]): string =>
  `{ ${properties.map(([name, value]) => `${name}: ${value}`).join(', ')} }`;

/** A character of `edge_pieces` as YAML reads it as text: a letter as it is, and a digit in single quotes. */
const letterKey = (letter: string): string => (/^[A-Za-z]$/.test(letter) ? letter : `'${letter}'`);

/** TCOMBAT, CombatMap, `edge_pieces`: what each character that some Edge of the Combat map holds stands for. */
function edgePieceLines(map: CombatMap): string[] {
  const used = new Set([...map.northEdges, ...map.westEdges].flatMap((text) => Array.from(text)));
  const pieces = map.edgePieces.filter((piece) => used.has(piece.letter));
  if (pieces.length === 0) {
    return ['edge_pieces: {}'];
  }
  return [
    'edge_pieces:',
    ...pieces.map(
      ({ letter, kind, variant }) =>
        `  ${letterKey(letter)}: ${braces([['kind', kind], ...(variant === null ? [] : [['variant', variant] as const])])}`,
    ),
  ];
}

/** TCOMBAT, CombatMap, `objects`: the Tile objects, each with its `turns` where it is turned and its `variant` where it has one. */
function objectLines(map: CombatMap): string[] {
  if (map.objects.length === 0) {
    return ['objects: []'];
  }
  return [
    'objects:',
    ...map.objects.map(
      ({ kind, x, y, turns, variant }) =>
        `  - ${braces([
          ['kind', kind],
          ['x', x],
          ['y', y],
          ...(turns === 0 ? [] : [['turns', turns] as const]),
          ...(variant === null ? [] : [['variant', variant] as const]),
        ])}`,
    ),
  ];
}

/**
 * TCOMBAT, CombatMap, `ground_materials` and `ground`: what each character that the ground of some Tile holds stands
 * for, and the ground. A Combat map on which every Tile is bare states neither.
 */
function groundLines(map: CombatMap): string[] {
  const used = new Set(map.ground.flatMap((text) => Array.from(text)));
  const materials = map.groundMaterials.filter((each) => used.has(each.letter));
  if (materials.length === 0) {
    return [];
  }
  return [
    'ground_materials:',
    ...materials.map(({ letter, material }) => `  ${letterKey(letter)}: ${material}`),
    ...list('ground', map.ground),
  ];
}

/** TCOMBAT, CombatMap, `roofs`: the roofs. A Combat map with no roof does not state the property. */
function roofLines(map: CombatMap): string[] {
  if (map.roofs.length === 0) {
    return [];
  }
  return [
    'roofs:',
    ...map.roofs.map(
      ({ shape, x, y, width, depth, material }) =>
        `  - ${braces([
          ['shape', shape],
          ['x', x],
          ['y', y],
          ['width', width],
          ['depth', depth],
          ['material', material],
        ])}`,
    ),
  ];
}

/** MAPED, Export: the Combat map as the text of one CombatMap GDR file. */
export function combatMapText(map: CombatMap): string {
  return [
    `id: ${scalar(exportId(map.name))}`,
    'type: CombatMap',
    `name: ${scalar(map.name)}`,
    `width: ${map.width}`,
    `height: ${map.height}`,
    ...edgePieceLines(map),
    ...list('north_edges', map.northEdges),
    ...list('west_edges', map.westEdges),
    ...list('starting_areas', map.startingAreas),
    ...objectLines(map),
    ...groundLines(map),
    ...roofLines(map),
    '',
  ].join('\n');
}

export type ImportResult =
  | { readonly ok: true; readonly map: CombatMap }
  | { readonly ok: false; readonly message: string };

/** The text a YAML value holds: quoted in single or double quotes, or plain up to a comment. */
function valueText(raw: string): string | null {
  const text = raw.trim();
  if (text.startsWith("'")) {
    const match = /^'((?:[^']|'')*)'\s*(?:#.*)?$/.exec(text);
    return match === null ? null : (match[1] ?? '').replaceAll("''", "'");
  }
  if (text.startsWith('"')) {
    const match = /^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(text);
    return match === null ? null : (match[1] ?? '').replaceAll(/\\(.)/g, '$1');
  }
  return text.replace(/\s+#.*$/, '');
}

/**
 * The properties that one line holds in braces, e.g. `{ kind: wall, variant: tan_brick }`, each with its value as
 * text; null for a line that is not such braces or that states a property twice.
 */
function bracesOf(raw: string): Map<string, string> | null {
  const match = /^\{(.*)\}\s*(?:#.*)?$/.exec(raw.trim());
  if (match === null) {
    return null;
  }
  const properties = new Map<string, string>();
  const inner = (match[1] ?? '').trim();
  for (const part of inner === '' ? [] : inner.split(',')) {
    const property = /^\s*([A-Za-z_]+)\s*:(.*)$/.exec(part);
    const value = property === null ? null : valueText(property[2] ?? '');
    const name = property?.[1] ?? '';
    if (value === null || value === '' || properties.has(name)) {
      return null;
    }
    properties.set(name, value);
  }
  return properties;
}

/**
 * The properties of a CombatMap that hold one value, a list of texts, the characters of the Edges, the Tile objects,
 * the characters of the ground, and the roofs.
 */
const VALUES = ['id', 'type', 'name', 'width', 'height'];
const GROUND = 'ground';
const TEXT_LISTS = ['north_edges', 'west_edges', 'starting_areas', GROUND];
const EDGE_PIECES = 'edge_pieces';
const OBJECTS = 'objects';
const GROUND_MATERIALS = 'ground_materials';
const ROOFS = 'roofs';
const PROPERTIES = [...VALUES, EDGE_PIECES, ...TEXT_LISTS, OBJECTS, GROUND_MATERIALS, ROOFS];
/**
 * TCOMBAT, CombatMap: a Combat map with no Tile object need not state `objects`, one on which every Tile is bare
 * states no `ground` and no `ground_materials`, and one with no roof no `roofs`.
 */
const OPTIONAL = ['id', OBJECTS, GROUND_MATERIALS, GROUND, ROOFS];
const REQUIRED = PROPERTIES.filter((name) => !OPTIONAL.includes(name));

const fails = (message: string): ImportResult => ({ ok: false, message });

function wholeNumber(text: string | undefined): number | null {
  return text !== undefined && /^\d+$/.test(text) ? Number(text) : null;
}

/** The Edge piece a line of `edge_pieces` holds in braces, for its character; a text saying what is wrong otherwise. */
function edgePieceOf(letter: string, raw: string): CombatMapEdgePiece | string {
  const properties = bracesOf(raw);
  if (properties === null) {
    return `"${letter}" of "${EDGE_PIECES}" is written on one line, e.g. ${letter}: { kind: wall }`;
  }
  const unknown = [...properties.keys()].find((name) => name !== 'kind' && name !== 'variant');
  if (unknown !== undefined) {
    return `"${letter}" of "${EDGE_PIECES}" has no property "${unknown}"`;
  }
  const kind = properties.get('kind');
  if (kind === undefined) {
    return `"${letter}" of "${EDGE_PIECES}" states no "kind"`;
  }
  return { letter, kind, variant: properties.get('variant') ?? null };
}

/** The Tile object a line of `objects` holds in braces; a text saying what is wrong otherwise. */
function objectOf(raw: string): CombatMapObject | string {
  const properties = bracesOf(raw);
  if (properties === null) {
    return `a Tile object of "${OBJECTS}" is written on one line, e.g. - { kind: sandbags, x: 2, y: 1 }`;
  }
  const unknown = [...properties.keys()].find(
    (name) => !['kind', 'x', 'y', 'turns', 'variant'].includes(name),
  );
  if (unknown !== undefined) {
    return `a Tile object has no property "${unknown}"`;
  }
  const kind = properties.get('kind');
  const x = wholeNumber(properties.get('x'));
  const y = wholeNumber(properties.get('y'));
  if (kind === undefined || x === null || y === null) {
    return 'a Tile object states its "kind", and its "x" and its "y" as whole numbers';
  }
  // TCOMBAT, CombatMap, `objects`: a Tile object that is not turned states no `turns`.
  const stated = properties.get('turns');
  const turns =
    stated === undefined ? 0 : stated === '1' ? 1 : stated === '2' ? 2 : stated === '3' ? 3 : null;
  if (turns === null) {
    return 'the "turns" of a Tile object are 1, 2, or 3';
  }
  return { kind, x, y, turns, variant: properties.get('variant') ?? null };
}

/** The roof a line of `roofs` holds in braces; a text saying what is wrong otherwise. */
function roofOf(raw: string): CombatMapRoof | string {
  const properties = bracesOf(raw);
  if (properties === null) {
    return `a roof of "${ROOFS}" is written on one line, e.g. - { shape: flat, x: 2, y: 1, width: 4, depth: 3, material: roof_gravel }`;
  }
  const unknown = [...properties.keys()].find(
    (name) => !['shape', 'x', 'y', 'width', 'depth', 'material'].includes(name),
  );
  if (unknown !== undefined) {
    return `a roof has no property "${unknown}"`;
  }
  const shape = properties.get('shape');
  const material = properties.get('material');
  const [x, y, width, depth] = ['x', 'y', 'width', 'depth'].map((name) => wholeNumber(properties.get(name)));
  if (shape !== 'flat' && shape !== 'gable') {
    return 'the "shape" of a roof is flat or gable';
  }
  if (material === undefined || x == null || y == null || width == null || depth == null) {
    return 'a roof states its "material", and its "x", its "y", its "width", and its "depth" as whole numbers';
  }
  return { shape, x, y, width, depth, material };
}

/**
 * MAPED, Import: the Combat map that the text of one CombatMap GDR file draws, with the identifier `id` in place of
 * the file's. A text that is not one CombatMap with the properties of a CombatMap, for the kinds of Piece of the Game
 * build, `kinds`, gives the first thing wrong with it instead. Whether the Combat map is valid is not asked.
 */
export function combatMapOfText(text: string, id: string, kinds: PieceKinds): ImportResult {
  const values = new Map<string, string>();
  const lists = new Map<string, string[]>();
  let edgePieces: CombatMapEdgePiece[] | null = null;
  let objects: CombatMapObject[] | null = null;
  let groundMaterials: CombatMapGroundMaterial[] | null = null;
  let roofs: CombatMapRoof[] | null = null;
  /** The property whose lines are being read: a list of texts, or the lines of one of the four above. */
  let open: string | null = null;
  const lines = text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const where = `Line ${index + 1}`;
    if (line.trim() === '' || line.trim().startsWith('#')) {
      continue;
    }
    if (line.trim() === '---') {
      if (
        values.size > 0 ||
        lists.size > 0 ||
        edgePieces !== null ||
        objects !== null ||
        groundMaterials !== null ||
        roofs !== null
      ) {
        return fails(`${where} starts a second GDR; the text holds one CombatMap.`);
      }
      continue;
    }
    const item = /^\s*-(?:\s+(.*))?$/.exec(line);
    if (item !== null) {
      if (open === OBJECTS && objects !== null) {
        const object = objectOf(item[1] ?? '');
        if (typeof object === 'string') {
          return fails(`${where}: ${object}.`);
        }
        objects.push(object);
        continue;
      }
      if (open === ROOFS && roofs !== null) {
        const roof = roofOf(item[1] ?? '');
        if (typeof roof === 'string') {
          return fails(`${where}: ${roof}.`);
        }
        roofs.push(roof);
        continue;
      }
      const texts = open === null ? undefined : lists.get(open);
      const value = valueText(item[1] ?? '');
      if (texts === undefined || value === null) {
        return fails(`${where} is not read: "${line.trim()}".`);
      }
      texts.push(value);
      continue;
    }
    const indented = /^\s+(\S+?)\s*:(.*)$/.exec(line);
    if (indented !== null) {
      const letter = valueText(indented[1] ?? '');
      if (open === GROUND_MATERIALS && groundMaterials !== null && letter !== null) {
        const material = valueText(indented[2] ?? '');
        if (material === null || material === '') {
          return fails(
            `${where}: "${letter}" of "${GROUND_MATERIALS}" names no PieceMaterial, e.g. ${letter}: grass.`,
          );
        }
        groundMaterials.push({ letter, material });
        continue;
      }
      if (open !== EDGE_PIECES || edgePieces === null || letter === null) {
        return fails(`${where} is not read: "${line.trim()}".`);
      }
      const piece = edgePieceOf(letter, indented[2] ?? '');
      if (typeof piece === 'string') {
        return fails(`${where}: ${piece}.`);
      }
      edgePieces.push(piece);
      continue;
    }
    const property = /^([A-Za-z_]+):(.*)$/.exec(line);
    if (property === null) {
      return fails(`${where} is not read: "${line.trim()}".`);
    }
    const name = property[1] ?? '';
    if (!PROPERTIES.includes(name)) {
      return fails(`${where}: a CombatMap has no property "${name}".`);
    }
    if (
      values.has(name) ||
      lists.has(name) ||
      (name === EDGE_PIECES && edgePieces !== null) ||
      (name === OBJECTS && objects !== null) ||
      (name === GROUND_MATERIALS && groundMaterials !== null) ||
      (name === ROOFS && roofs !== null)
    ) {
      return fails(`${where} states "${name}" a second time.`);
    }
    const value = valueText(property[2] ?? '');
    if (name === EDGE_PIECES) {
      if (value !== '' && value !== '{}') {
        return fails(
          `${where}: "${name}" holds one character on each line after it, e.g. W: { kind: wall }.`,
        );
      }
      open = name;
      edgePieces = [];
    } else if (name === OBJECTS) {
      if (value !== '' && value !== '[]') {
        return fails(`${where}: "${name}" is a list of Tile objects, one on each line after it.`);
      }
      open = name;
      objects = [];
    } else if (name === GROUND_MATERIALS) {
      if (value !== '' && value !== '{}') {
        return fails(`${where}: "${name}" holds one character on each line after it, e.g. g: grass.`);
      }
      open = name;
      groundMaterials = [];
    } else if (name === ROOFS) {
      if (value !== '' && value !== '[]') {
        return fails(`${where}: "${name}" is a list of roofs, one on each line after it.`);
      }
      open = name;
      roofs = [];
    } else if (TEXT_LISTS.includes(name)) {
      if (value !== '' && value !== '[]') {
        return fails(`${where}: "${name}" is a list of texts, one on each line after it.`);
      }
      open = name;
      lists.set(name, []);
    } else {
      if (value === null || value === '') {
        return fails(`${where}: "${name}" has no value.`);
      }
      open = null;
      values.set(name, value);
    }
  }

  const missing = REQUIRED.find(
    (name) => !values.has(name) && !lists.has(name) && !(name === EDGE_PIECES && edgePieces !== null),
  );
  if (missing !== undefined) {
    return fails(`The text states no "${missing}".`);
  }
  if (values.get('type') !== 'CombatMap') {
    return fails(`The text is a ${values.get('type') ?? ''}, not a CombatMap.`);
  }
  const width = wholeNumber(values.get('width'));
  const height = wholeNumber(values.get('height'));
  if (width === null || height === null) {
    return fails('"width" and "height" are whole numbers.');
  }
  const map: CombatMap = {
    format: COMBAT_MAP_FORMAT,
    id,
    name: values.get('name') ?? '',
    width,
    height,
    edgePieces: edgePieces ?? [],
    northEdges: lists.get('north_edges') ?? [],
    westEdges: lists.get('west_edges') ?? [],
    startingAreas: lists.get('starting_areas') ?? [],
    objects: objects ?? [],
    groundMaterials: groundMaterials ?? [],
    // TCOMBAT, CombatMap, `ground`: without it, every Tile is bare. A size no Combat map has is reported below.
    ground:
      lists.get(GROUND) ??
      (width <= COMBAT_MAP_MAX_SIZE && height <= COMBAT_MAP_MAX_SIZE
        ? emptyCombatMap(id, '', width, height).ground
        : []),
    roofs: roofs ?? [],
  };
  const shape = combatMapShapeProblems(map, kinds)[0];
  if (shape !== undefined) {
    const message = shape.message;
    return fails(`${message.charAt(0).toUpperCase()}${message.slice(1)}.`);
  }
  return { ok: true, map };
}
