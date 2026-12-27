/**
 * TREC, Cut-outs: writes a Cut-out as code, in the form of the Drills in `src/web/tactics/drills.ts`, as the draft of a
 * Tactical AI test in the form of those in `src/web/tactics/tactical-ai-tests.ts`. What is written is made of the same
 * values as the test that `draftedTest` gives, so that `npm run ai:flag` can fight the draft before anybody has put it into
 * a file.
 */
import {
  EMPTY_LETTER,
  deepEqual,
  emptyCombatMap,
  layoutOf,
  type CombatMap,
  type CombatMode,
  type Direction,
  type FightRecord,
  type PieceCatalog,
  type Side,
  type TilePosition,
} from '../src/engine/index.ts';
import type { SetupContent } from '../src/web/combat-v2/team-rows.ts';
import type { CutOut } from '../src/web/tactics/cut-out.ts';
import * as named from '../src/web/tactics/drill-ground.ts';
import { Ground, at, type DrillCombatant } from '../src/web/tactics/drill-ground.ts';
import { drillName, drillSetup } from '../src/web/tactics/drills.ts';
import type { TacticalAiTest, TestExpectation } from '../src/web/tactics/tactical-ai-tests.ts';
import type { TacticsValues } from '../src/web/tactics/values.ts';

/** One call of a method of `Ground`. */
export type GroundCall =
  | {
      readonly call: 'edges';
      readonly kind: string;
      readonly from: TilePosition;
      readonly to: TilePosition;
      readonly direction: Direction;
    }
  | {
      readonly call: 'objects';
      readonly kind: string;
      readonly from: TilePosition;
      readonly to: TilePosition;
      readonly turns: 0 | 1 | 2 | 3;
    };

/** One line of Edges, from its first to its last: the kind of Edge piece on each, or null. */
interface EdgeLine {
  readonly kinds: readonly (string | null)[];
  readonly tile: (place: number) => TilePosition;
  readonly direction: Direction;
}

/** The calls that put the Edge pieces of one line: each row of Pieces of its most frequent kind, then the others in it. */
function callsOfLine({ kinds, tile, direction }: EdgeLine): GroundCall[] {
  const calls: GroundCall[] = [];
  const put = (kind: string, from: number, to: number) => {
    calls.push({ call: 'edges', kind, from: tile(from), to: tile(to), direction });
  };
  for (let from = 0; from < kinds.length; from += 1) {
    if (kinds[from] === null) {
      continue;
    }
    let to = from;
    while (to + 1 < kinds.length && kinds[to + 1] !== null) {
      to += 1;
    }
    const row = kinds.slice(from, to + 1) as readonly string[];
    const counts = new Map<string, number>();
    for (const kind of row) {
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    const most = [...counts].sort(([, a], [, b]) => b - a)[0]?.[0] ?? '';
    put(most, from, to);
    for (let place = 0; place < row.length; place += 1) {
      const kind = row[place] as string;
      let last = place;
      while (row[last + 1] === kind) {
        last += 1;
      }
      if (kind !== most) {
        put(kind, from + place, from + last);
      }
      place = last;
    }
    from = to;
  }
  return calls;
}

/** The calls of the methods of `Ground` that put the Pieces of a Combat map on bare floor. */
export function groundCalls(map: CombatMap, pieces: PieceCatalog): GroundCall[] {
  const { width, height, northEdges, westEdges, objects } = layoutOf(map, pieces);
  const lines: EdgeLine[] = [];
  for (let y = 0; y <= height; y += 1) {
    const south = y === height;
    lines.push({
      kinds: Array.from({ length: width }, (_, x) => northEdges[y * width + x]?.kind.id ?? null),
      tile: (x) => at(x, south ? y - 1 : y),
      direction: south ? 'south' : 'north',
    });
  }
  for (let x = 0; x <= width; x += 1) {
    const east = x === width;
    lines.push({
      kinds: Array.from({ length: height }, (_, y) => westEdges[y * (width + 1) + x]?.kind.id ?? null),
      tile: (y) => at(east ? x - 1 : x, y),
      direction: east ? 'east' : 'west',
    });
  }
  const calls = lines.flatMap(callsOfLine);
  // Tile objects of one Tile that stand in a row or a column are put by one call.
  const left = [...objects].sort((a, b) => a.y - b.y || a.x - b.x);
  while (left[0] !== undefined) {
    const first = left[0];
    const { x, y, turns, kind } = first;
    const isSmall = first.width === 1 && first.depth === 1;
    const next = (dx: number, dy: number): typeof left => {
      const row = [first];
      for (;;) {
        const like = left.find(
          (each) =>
            each.kind.id === kind.id &&
            each.turns === turns &&
            each.x === x + dx * row.length &&
            each.y === y + dy * row.length,
        );
        if (!isSmall || like === undefined) {
          return row;
        }
        row.push(like);
      }
    };
    const [across, down] = [next(1, 0), next(0, 1)];
    const row = across.length >= down.length ? across : down;
    const last = row.at(-1) ?? first;
    calls.push({ call: 'objects', kind: kind.id, from: at(x, y), to: at(last.x, last.y), turns });
    for (const each of row) {
      left.splice(left.indexOf(each), 1);
    }
  }
  return calls;
}

const called = (ground: Ground, calls: readonly GroundCall[]): Ground =>
  calls.reduce(
    (made, one) =>
      one.call === 'edges'
        ? made.edges(one.kind, one.from, one.to, one.direction)
        : made.objects(one.kind, one.from, one.to, one.turns),
    ground,
  );

/** Whether the same Pieces stand on two Combat maps of one size, whatever they look like, and the same Starting areas. */
function isSameGround(a: CombatMap, b: CombatMap, pieces: PieceCatalog): boolean {
  const told = (map: CombatMap) => {
    const { width, height, northEdges, westEdges, objects, areas } = layoutOf(map, pieces);
    return {
      size: [width, height],
      edges: [...northEdges, ...westEdges].map((piece) => piece?.kind.id ?? EMPTY_LETTER),
      objects: objects.map(({ kind, x, y, turns }) => `${kind.id} ${x} ${y} ${turns}`).sort(),
      areas: [...areas],
    };
  };
  return deepEqual(told(a), told(b));
}

/** What the draft of a Tactical AI test says beside its two sides and its ground. */
export interface DraftAbout {
  readonly id: string;
  readonly name: string;
  readonly shows: string;
  readonly mode: CombatMode;
  /** The lines of the comment that stands before it. */
  readonly comment: readonly string[];
  /** What stands before each Combatant, by their side and their place in it. */
  readonly who: (side: Side, place: number) => string;
  readonly expects: readonly DraftExpectation[];
}

/** One drafted Test expectation: what judges a fight by it, and the code of that. */
export interface DraftExpectation extends Pick<TestExpectation, 'text' | 'share' | 'holds'> {
  readonly code: string;
}

export interface Draft {
  /** The draft as a test that can be fought. */
  readonly test: TacticalAiTest;
  readonly code: string;
  /** What of `drill-ground.ts` the code names. */
  readonly names: readonly string[];
}

/**
 * The most calls that build the ground of a draft. A test shows one thing on ground that somebody can still take in, and
 * from some 2,000 calls on JavaScript itself no longer reads them as one expression.
 */
const MOST_CALLS = 1000;

/** After so many Combat rounds the fight of a draft is stopped. */
export const DRAFT_ROUNDS = 4;

/** The Test tier of a draft by how many fight in it; whoever finishes it puts it where it belongs. */
const tierOf = (count: number): number => (count <= 3 ? 2 : count <= 6 ? 3 : count <= 14 ? 4 : 5);

/** What a Combatant of a Drill is without all that a Drill gives them by itself, and without the name they had. */
function plainCombatant(
  combatant: DrillCombatant,
  setupOf: (combatant: DrillCombatant) => object,
): DrillCombatant {
  const { name: _name, explosives = {}, ...rest } = combatant.own ?? {};
  const carried = Object.fromEntries(Object.entries(explosives).filter(([, count]) => count > 0));
  const whole: DrillCombatant = { ...combatant, own: { ...rest, explosives: carried } };
  const same = (one: DrillCombatant): boolean => deepEqual(setupOf(one), setupOf(whole));
  let own: Record<string, unknown> = { ...whole.own };
  for (const key of Object.keys(own)) {
    const { [key]: _left, ...without } = own;
    if (same({ ...whole, own: without })) {
      own = without;
    }
  }
  const { weapon, archetype, level, own: _own, ...plain } = whole;
  const more = { ...plain, ...(Object.keys(own).length === 0 ? {} : { own }) };
  const kind = archetype === undefined ? {} : { archetype };
  const trained = level === undefined ? {} : { level };
  const told = [{}, trained, kind].map((parts): DrillCombatant => ({ weapon, ...parts, ...more }));
  return told.find(same) ?? { weapon, ...kind, ...trained, ...more };
}

const INDENT = '  ';
const WIDTH = 110;

/** The names by which `drill-ground.ts` exports the Weapons and the kinds of Piece that the Drills use most. */
const NAMES = new Map<string, string>(
  Object.entries(named).flatMap(([name, value]) =>
    typeof value === 'string' ? [[value, name] as const] : [],
  ),
);

/** Writes values as code, as the formatter of the repository does, and notes which names it used. */
class CodeWriter {
  readonly names = new Set<string>();

  named(value: string): string {
    const name = NAMES.get(value);
    if (name === undefined) {
      return this.text(value);
    }
    this.names.add(name);
    return name;
  }

  text(value: string): string {
    const quoted = JSON.stringify(value).slice(1, -1).replaceAll('\\"', '"');
    return quoted.includes("'") && !quoted.includes('"')
      ? `"${quoted}"`
      : `'${quoted.replaceAll("'", "\\'")}'`;
  }

  tile({ x, y }: TilePosition): string {
    this.names.add('at');
    return `at(${x}, ${y})`;
  }

  /** A value, over several lines where one is too long for it; `indent` is that of the line it starts on. */
  value(key: string, value: unknown, indent: string): string {
    if (typeof value === 'string') {
      return key === 'weapon' ? this.named(value) : this.text(value);
    }
    if (key === 'tile' || key === 'stanceTile') {
      return this.tile(value as TilePosition);
    }
    if (typeof value !== 'object' || value === null) {
      return String(value);
    }
    const inner = `${indent}${INDENT}`;
    const parts = Object.entries(value).map(
      ([name, held]) => `${/^\w+$/.test(name) ? name : this.text(name)}: ${this.value(name, held, inner)}`,
    );
    const line = `{ ${parts.join(', ')} }`;
    return line.includes('\n') || indent.length + key.length + line.length + 3 > WIDTH
      ? `{\n${parts.map((part) => `${inner}${part},\n`).join('')}${indent}}`
      : line;
  }

  call(one: GroundCall): string {
    const { kind, from, to } = one;
    const single = from.x === to.x && from.y === to.y;
    const tiles = [this.tile(from), this.tile(to)];
    if (one.call === 'edges') {
      return single
        ? `.edge(${this.named(kind)}, ${tiles[0]}, '${one.direction}')`
        : `.edges(${this.named(kind)}, ${tiles.join(', ')}, '${one.direction}')`;
    }
    const { turns } = one;
    const more = turns > 0 ? [tiles[1], String(turns)] : single ? [] : [tiles[1]];
    return `.objects(${[this.named(kind), tiles[0], ...more].join(', ')})`;
  }
}

/** Lines of a comment, each no longer than the code may be. */
function commentLines(texts: readonly string[], indent: string): string[] {
  return texts.flatMap((text) => {
    const lines: string[] = [];
    let line = `${indent}//`;
    for (const word of text.split(/\s+/)) {
      if (line.length + word.length + 1 > WIDTH + 10) {
        lines.push(line);
        line = `${indent}//`;
      }
      line += ` ${word}`;
    }
    return [...lines, line];
  });
}

/** Drafts a Tactical AI test from a Cut-out: what can be fought, and its code, which builds the very same ground. */
export function draftedTest(
  { drill, map }: Pick<CutOut, 'drill' | 'map'>,
  about: DraftAbout,
  {
    content,
    pieces,
    values,
  }: { readonly content: SetupContent; readonly pieces: PieceCatalog; readonly values: TacticsValues },
): Draft {
  const { id, name, shows, mode, expects } = about;
  const fight = { seed: '1', plainView: true, mode, values };
  const plainSide = (side: Side): DrillCombatant[] =>
    drill[side].map((combatant) =>
      plainCombatant(combatant, (one) => {
        const [set] = drillSetup(content, { ...drill, agents: [], enemies: [], [side]: [one] }, map, fight)[
          side
        ];
        return { terror: 0, exhaustion: 0, ...set, name: '' };
      }),
    );
  const sides = { agents: plainSide('agents'), enemies: plainSide('enemies') };
  const calls = groundCalls(map, pieces);
  const { width, height } = map;
  if (calls.length > MOST_CALLS) {
    throw new Error(
      `A Cut-out with ${sides.agents.length} Agents and ${sides.enemies.length} Enemies on ${width} × ${height} Tiles is too large for a test. Name whom it is about with --who, or fewer Tiles round them with --tiles.`,
    );
  }
  const test: TacticalAiTest = {
    id,
    name,
    shows,
    tier: tierOf(sides.agents.length + sides.enemies.length),
    rounds: DRAFT_ROUNDS,
    plainView: drill.plainView === true,
    ...(drill.ai === undefined ? {} : { ai: drill.ai }),
    ...(drill.byHand === undefined ? {} : { byHand: drill.byHand }),
    ...sides,
    expects: expects.map(({ text, share, holds }) => ({ text, share, holds })),
    toTheEnd: true,
    strays: true,
    map: (kinds) =>
      called(new Ground(emptyCombatMap(`drill_${id}`, name, width, height), kinds), calls).done(sides),
  };
  if (typeof test.map !== 'function' || !isSameGround(test.map(pieces), map, pieces)) {
    throw new Error(
      'The code does not build the ground of the Cut-out, which is a mistake in cut-out-code.ts.',
    );
  }
  const writer = new CodeWriter();
  const inner = INDENT.repeat(3);
  const deep = INDENT.repeat(4);
  const property = (key: string, value: unknown): string => {
    const written = writer.value(key, value, inner);
    const isLong = typeof value === 'string' && inner.length + key.length + written.length + 3 > WIDTH;
    return `${inner}${key}:${isLong ? `\n${deep}` : ' '}${written},`;
  };
  const sideCode = (side: Side): string[] => [
    `${inner}${side}: [`,
    ...sides[side].flatMap((combatant, place) => [
      ...commentLines([`${drillName(side, place)}: ${about.who(side, place)}`], deep),
      `${deep}${writer.value('', combatant, deep)},`,
    ]),
    `${inner}],`,
  ];
  const code = [
    ...commentLines(about.comment, INDENT),
    `${INDENT}test(`,
    `${INDENT.repeat(2)}{`,
    property('id', id),
    property('name', name),
    property('shows', shows),
    property('tier', test.tier),
    property('rounds', test.rounds),
    ...(test.plainView === true ? [] : [property('plainView', false)]),
    ...(test.ai === undefined ? [] : [property('ai', test.ai)]),
    ...(test.byHand === undefined
      ? []
      : [`${inner}byHand: [${test.byHand.map((side) => writer.text(side)).join(', ')}],`]),
    ...sideCode('agents'),
    ...sideCode('enemies'),
    `${inner}expects: [`,
    ...expects.flatMap(({ text, share, code: holds }) => [
      `${deep}{`,
      `${deep}${INDENT}text: ${writer.text(text)},`,
      `${deep}${INDENT}share: ${share},`,
      `${deep}${INDENT}holds: ${holds},`,
      `${deep}},`,
    ]),
    `${inner}],`,
    `${INDENT.repeat(2)}},`,
    `${INDENT.repeat(2)}{ width: ${width}, height: ${height} },`,
    ...(calls.length === 0
      ? [`${INDENT.repeat(2)}(ground) => ground,`]
      : [
          `${INDENT.repeat(2)}(ground) =>`,
          `${inner}ground`,
          ...calls.map((one, place) => `${deep}${writer.call(one)}${place === calls.length - 1 ? ',' : ''}`),
        ]),
    `${INDENT}),`,
  ].join('\n');
  return { test, code, names: [...writer.names].sort() };
}

/** What has come of a fight for a Combatant of a draft, by their `id` in it. */
const combatantIn = (fight: FightRecord, id: string) => fight.combatants.find((each) => each.id === id);

/** Of a Combatant who fell soon after the moment: that they do not. */
export const staysInTheFight = (side: Side, place: number, rounds: number): DraftExpectation => {
  const id = `${side}-${place + 1}`;
  return {
    text: `${drillName(side, place)} is still in the fight after ${rounds} Combat rounds`,
    share: 0.8,
    holds: (fight) => {
      const out = combatantIn(fight, id)?.out ?? null;
      return out === null || out.round > rounds;
    },
    code: `({ combatants }) => combatants.every(({ id, out }) => id !== '${id}' || out === null || out.round > ${rounds})`,
  };
};

/** Of a Combatant who did not shoot for long after the moment: that they do. */
export const shootsSoon = (side: Side, place: number, rounds: number): DraftExpectation => {
  const id = `${side}-${place + 1}`;
  return {
    text: `${drillName(side, place)} shoots at an opponent within ${rounds} Combat rounds`,
    share: 0.8,
    holds: ({ shots }) => shots.some(({ by, round }) => by === id && round <= rounds),
    code: `({ shots }) => shots.some(({ by, round }) => by === '${id}' && round <= ${rounds})`,
  };
};

/** What stands where nothing that the game can tell went wrong: whoever finishes the draft says what must come of it. */
export const TO_BE_SAID: DraftExpectation = {
  text: 'TODO: what must come of it instead',
  share: 0.8,
  holds: () => false,
  code: '() => false',
};
