/**
 * MAPED, Export and import: a Combat map as the text of one CombatMap GDR file, and the Combat map such a text draws.
 * The text written is the file as the Content designer authors it: the identifier, the Type, and the properties of
 * TCOMBAT, CombatMap, each text of a list in single quotes. The reader takes what such a file holds, i.e. properties
 * with one value each and lists of texts, quoted or not, with comments; it is not a reader of all of YAML, which the
 * Game build does not hold. Nothing here reads a browser.
 */
import { COMBAT_MAP_FORMAT, combatMapProblems, type CombatMap } from '../../engine/index.ts';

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

/** MAPED, Export: the Combat map as the text of one CombatMap GDR file. */
export function combatMapText(map: CombatMap): string {
  return [
    `id: ${scalar(exportId(map.name))}`,
    'type: CombatMap',
    `name: ${scalar(map.name)}`,
    `width: ${map.width}`,
    `height: ${map.height}`,
    ...list('north_edges', map.northEdges),
    ...list('west_edges', map.westEdges),
    ...list('tiles', map.tiles),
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

const PROPERTIES = ['id', 'type', 'name', 'width', 'height', 'north_edges', 'west_edges', 'tiles'];
const LISTS = new Set(['north_edges', 'west_edges', 'tiles']);

const fails = (message: string): ImportResult => ({ ok: false, message });

function wholeNumber(text: string | undefined): number | null {
  return text !== undefined && /^\d+$/.test(text) ? Number(text) : null;
}

/**
 * MAPED, Import: the Combat map that the text of one CombatMap GDR file draws, with the identifier `id` in place of
 * the file's. A text that is not one CombatMap with the size and the texts of a CombatMap gives the first thing wrong
 * with it instead. Whether the Combat map is valid is not asked.
 */
export function combatMapOfText(text: string, id: string): ImportResult {
  const values = new Map<string, string>();
  const lists = new Map<string, string[]>();
  let open: string[] | null = null;
  const lines = text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const where = `Line ${index + 1}`;
    if (line.trim() === '' || line.trim().startsWith('#')) {
      continue;
    }
    if (line.trim() === '---') {
      if (values.size > 0 || lists.size > 0) {
        return fails(`${where} starts a second GDR; the text holds one CombatMap.`);
      }
      continue;
    }
    const item = /^\s*-(?:\s+(.*))?$/.exec(line);
    if (item !== null) {
      const value = valueText(item[1] ?? '');
      if (open === null || value === null) {
        return fails(`${where} is not read: "${line.trim()}".`);
      }
      open.push(value);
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
    if (values.has(name) || lists.has(name)) {
      return fails(`${where} states "${name}" a second time.`);
    }
    const value = valueText(property[2] ?? '');
    if (LISTS.has(name)) {
      if (value !== '' && value !== '[]') {
        return fails(`${where}: "${name}" is a list of texts, one on each line after it.`);
      }
      open = [];
      lists.set(name, open);
    } else {
      if (value === null || value === '') {
        return fails(`${where}: "${name}" has no value.`);
      }
      open = null;
      values.set(name, value);
    }
  }

  const missing = PROPERTIES.find((name) => name !== 'id' && !values.has(name) && !lists.has(name));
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
    northEdges: lists.get('north_edges') ?? [],
    westEdges: lists.get('west_edges') ?? [],
    tiles: lists.get('tiles') ?? [],
  };
  const shape = combatMapProblems(map).find((problem) => problem.kind === 'shape');
  if (shape !== undefined) {
    const message = shape.message;
    return fails(`${message.charAt(0).toUpperCase()}${message.slice(1)}.`);
  }
  return { ok: true, map };
}
