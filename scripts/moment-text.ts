/**
 * TREC: tells a moment of a Tactical combat in text, for whoever has no Map view: the ground round it as a small map in
 * characters, what each Combatant on it does and knows, and what happened there shortly before and after. The words are
 * those of the screens, by the functions that write them there, so a Tile is named by its column and its row from 1 on.
 */
import {
  FACING_NAMES,
  SHOT_TYPE_NAMES,
  SIDES,
  SIDE_NAMES,
  layoutOf,
  type EdgePosition,
  type Engine,
  type PieceCatalog,
  type Side,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalFireRecord,
} from '../src/engine/index.ts';
import {
  ableToFight,
  armorLine,
  bodyLines,
  conditionLine,
  healthLine,
  logLines,
  nameOf,
  orderLine,
  sameTile,
  stanceLine,
  thousandthsText,
  tileName,
  timeUnitsText,
  weaponStateLine,
  type LogLine,
} from '../src/web/tactical-combat/combat-model.ts';
import {
  PROGRESS_MARKS,
  carriedLines,
  doingNotes,
  effectsOn,
  phaseNotes,
} from '../src/web/tactical-combat/combatant-notes.ts';
import { knownLine } from '../src/web/tactical-combat/strain-lines.ts';
import type { SetupContent } from '../src/web/tactical-combat/team-rows.ts';
import { eventsFound } from '../src/web/recordings/recording-lines.ts';
import { isIn, type GroundAbout } from '../src/web/tactics/cut-out.ts';
import { tacticianBlock, tacticianEntryLine } from '../src/web/tactics/lines.ts';
import type { ToldMoment } from './recorded-moment.ts';

/** The letters that stand for the Combatants of each side on the map; whoever has none left is a sign of their side. */
const LETTERS: Readonly<Record<Side, string>> = {
  agents: 'ABCDEFGHJKLMNPQRSTUVWYZ',
  enemies: 'abcdefghjkmnpqrstuvwyz',
};
const MORE: Readonly<Record<Side, string>> = { agents: '@', enemies: '&' };
const FALLEN = 'x';
const CONTACT = '?';
const BURNS = '*';

/** The signs for the kinds of Edge piece, each for one from west to east and one from north to south, and of Tile object. */
const WALLS = ['─│', '═║', '━┃'];
const DOORS = ['++', '‡‡'];
const OPENINGS = ["''", '``', '°°'];
const LOW = ['==', '::', '~~', '%%', ';;', '!!', '""', '^^'];
const OBJECTS = '1234567890§¶¤$£€';

/** A map in characters, what its signs stand for, and the sign of each Combatant on it. */
interface DrawnGround {
  readonly lines: readonly string[];
  readonly signs: ReadonlyMap<string, string>;
}

/** Those of a side on the ground of a moment, in their order; the fallen only where they are asked for. */
const onGround = (
  { combatants }: TacticalCombatState,
  { box }: GroundAbout,
  side: Side,
  able: boolean,
): readonly TacticalCombatant[] =>
  combatants.filter(
    (combatant) => combatant.side === side && ableToFight(combatant) === able && isIn(box, combatant.tile),
  );

/** Draws the ground of a moment: each Tile with the Edge on its west, and the Edges to its north over it where any is. */
export function drawnGround(
  state: TacticalCombatState,
  ground: GroundAbout,
  pieces: PieceCatalog,
): DrawnGround {
  const { box } = ground;
  const layout = layoutOf(ground.map, pieces);
  const used = new Map<string, { readonly sign: string; readonly text: string }>();
  const taken = new Map<readonly string[] | string, number>();
  /** The sign of a kind of Piece, by the first of its class that no other kind has yet. */
  const signOf = (piece: { readonly kind: (typeof layout.objects)[number]['kind'] }): string => {
    const { id, name, movement, sight, shelters, opensAs, standsOn } = piece.kind;
    const known = used.get(id);
    if (known !== undefined) {
      return known.sign;
    }
    const signs =
      standsOn === 'tiles'
        ? OBJECTS
        : opensAs !== null
          ? DOORS
          : movement === 'open'
            ? OPENINGS
            : sight === 'blocked'
              ? WALLS
              : LOW;
    const place = taken.get(signs) ?? 0;
    taken.set(signs, place + 1);
    const sign = signs[place] ?? '#';
    const shown = [...new Set(sign)].join(' ');
    const does = [...(sight === 'blocked' ? ['hides'] : []), ...(shelters ? ['shelters'] : [])];
    used.set(id, {
      sign,
      text: `${shown} ${name}${signs === WALLS || opensAs !== null || does.length === 0 ? '' : ` (${does.join(', ')})`}`,
    });
    return sign;
  };
  const edgeSign = ({ line, x, y }: EdgePosition): string => {
    const piece =
      line === 'north'
        ? layout.northEdges[y * layout.width + x]
        : layout.westEdges[y * (layout.width + 1) + x];
    const sign = piece === null || piece === undefined ? ' ' : signOf(piece);
    return (line === 'north' ? sign[0] : sign.at(-1)) ?? ' ';
  };

  const signs = new Map<string, string>();
  const onTile = new Map<string, string>();
  const keyOf = ({ x, y }: { readonly x: number; readonly y: number }): string => `${x} ${y}`;
  let hasContact = false;
  for (const { tile, contact } of state.combatants) {
    const known = contact === null || sameTile(contact.tile, tile) ? null : contact.tile;
    if (known !== null && isIn(box, known)) {
      hasContact = true;
      onTile.set(keyOf(known), CONTACT);
    }
  }
  for (const { tile } of state.burning) {
    onTile.set(keyOf(tile), BURNS);
  }
  for (const side of SIDES) {
    for (const { tile } of onGround(state, ground, side, false)) {
      onTile.set(keyOf(tile), FALLEN);
    }
  }
  for (const side of SIDES) {
    onGround(state, ground, side, true).forEach(({ id, tile }, place) => {
      const sign = LETTERS[side][place] ?? MORE[side];
      signs.set(id, sign);
      onTile.set(keyOf(tile), sign);
    });
  }

  const columns = Array.from({ length: box.east - box.west + 1 }, (_, place) => box.west + place);
  const lines: string[] = [];
  const digits = String(box.east + 1).length;
  for (let digit = 0; digit < digits; digit += 1) {
    lines.push(
      `     ${columns.map((x) => ` ${String(x + 1).padStart(digits)[digit] ?? ' '}`).join('')}`.trimEnd(),
    );
  }
  for (let y = box.north; y <= box.south + 1; y += 1) {
    const edges = columns.map((x) => edgeSign({ line: 'north', x, y }));
    if (edges.some((sign) => sign !== ' ')) {
      const over = edges.map((sign, place) => {
        const joined = sign !== ' ' && sign === edges[place - 1];
        return `${joined ? sign : ' '}${sign}`;
      });
      lines.push(`     ${over.join('')}`.trimEnd());
    }
    if (y <= box.south) {
      const row = columns.map((x) => {
        const object = layout.objects[layout.objectOn[y * layout.width + x] ?? -1];
        const stands = onTile.get(keyOf({ x, y })) ?? (object === undefined ? '.' : signOf(object));
        return `${edgeSign({ line: 'west', x, y })}${stands}`;
      });
      const last = edgeSign({ line: 'west', x: box.east + 1, y });
      lines.push(`${String(y + 1).padStart(4)} ${row.join('')}${last}`.trimEnd());
    }
  }
  const drawn = [...onTile.values()];
  const legend = [
    ...[...used.values()].map(({ text }) => text),
    ...(drawn.includes(FALLEN) ? [`${FALLEN} somebody who fell`] : []),
    ...(hasContact ? [`${CONTACT} where a side takes an opponent to be whom it does not see`] : []),
    ...(drawn.includes(BURNS) ? [`${BURNS} a Burning Tile`] : []),
  ];
  return { lines: [...lines, ...(legend.length === 0 ? [] : [`     ${legend.join(' · ')}`])], signs };
}

/** What the text of a moment is written from beside its state. */
interface TextTools {
  readonly tools: Engine['session']['combatSimulator'];
  readonly content: SetupContent;
  readonly pieces: PieceCatalog;
}

/** The Combatants on the ground of a moment, side by side: those in `inFull` with all that is known of them. */
export function combatantLines(
  state: TacticalCombatState,
  ground: GroundAbout,
  { signs }: DrawnGround,
  {
    selected,
    inFull,
    asSeen,
  }: { readonly selected: readonly string[]; readonly inFull: ReadonlySet<string>; readonly asSeen: boolean },
  { tools, content }: TextTools,
): string[] {
  const strained = tools.getTacticalStrain(state);
  const strain = strained.ok ? strained.value : [];
  const names = {
    weapon: (id: string) => content.weapons.find((weapon) => weapon.id === id)?.name ?? id,
    armor: (id: string) => content.armors.find((armor) => armor.id === id)?.name ?? id,
  };
  return SIDES.flatMap((side) => {
    const does = new Map(
      tacticianBlock(state, side).fireTeams.flatMap(({ heading, combatants }) =>
        combatants.map((each) => [each.id, `${heading} · ${each.does}`] as const),
      ),
    );
    const own = onGround(state, ground, side, true).flatMap((combatant) => {
      const { id, name, tile, facing } = combatant;
      const armor = armorLine(combatant);
      const head = [
        `${name} (${id})${selected.includes(id) ? ', selected' : ''} at ${tileName(tile)}, facing ${FACING_NAMES[facing]}`,
        ...bodyLines(combatant),
        `Health ${healthLine(combatant)}${armor === null ? '' : ` ${armor}`}`,
      ].join(' · ');
      const job = does.get(id) ?? 'nothing';
      const known = knownLine(state, combatant);
      if (!inFull.has(id)) {
        return [`  ${signs.get(id) ?? ' '}  ${head}`, `     ${[job, known ?? ''].join(' · ')}`];
      }
      const doing = doingNotes(state, combatant);
      const phase = asSeen ? null : phaseNotes(state, combatant);
      const effects = effectsOn(
        state,
        combatant,
        strain.find((each) => each.combatant === id),
      );
      const carried = carriedLines(state, combatant, names).filter(
        ({ key, value }) =>
          key === 'weapon' || key === 'magazine' || (key === 'explosives' && value !== 'None'),
      );
      const parts = [
        [
          job,
          `Stance ${stanceLine(combatant)}`,
          ...(state.aiOn[side] ? [] : ['played by hand', orderLine(state, combatant)]),
        ],
        [
          ...(doing === null ? [] : [`${doing.text}${doing.passed === null ? '' : `, ${doing.passed}`}`]),
          weaponStateLine(combatant),
          ...carried.map(({ key, name: what, value }) => (key === 'weapon' ? value : `${what} ${value}`)),
          ...(phase?.timeLeft === undefined || phase.timeLeft === null ? [] : [phase.timeLeft]),
        ],
        effects.map((effect) => `${effect.name}: ${effect.does}`),
        phase === null || phase.lines.length === 0
          ? []
          : [
              `${phase.heading}: ${phase.lines.map((line) => `${PROGRESS_MARKS[line.progress].mark} ${line.text}, ${line.cost}`).join(' · ')}`,
            ],
        known === null ? [] : [known],
      ];
      return [
        `  ${signs.get(id) ?? ' '}  ${head}`,
        ...parts.filter((part) => part.length > 0).map((part) => `     ${part.join(' · ')}`),
      ];
    });
    const fallen = onGround(state, ground, side, false).map(
      (combatant) =>
        `  ${FALLEN}  ${combatant.name} (${combatant.id}) at ${tileName(combatant.tile)} · ${conditionLine(combatant) ?? ''}`,
    );
    const elsewhere = state.combatants.filter(
      (combatant) => combatant.side === side && ableToFight(combatant) && !isIn(ground.box, combatant.tile),
    ).length;
    return [
      `${SIDE_NAMES[side]}${elsewhere === 0 ? '' : `, ${elsewhere} more Able to fight elsewhere`}`,
      ...own,
      ...fallen,
    ];
  });
}

/** What happened at a time, in a line. */
interface Happened {
  readonly time: number;
  readonly text: string;
}

/** The Steps that a Combatant made one after the other. */
interface Way {
  readonly from: number;
  until: number;
  readonly tiles: string[];
}

/** The ways that some Combatants went in a course: a way lasts until its Combatant does something else than Steps. */
function waysIn(course: readonly TacticalCombatState[], isShown: (id: string) => boolean): Happened[] {
  const happened: Happened[] = [];
  const [first] = course;
  first?.combatants.forEach(({ id, name }, place) => {
    if (!isShown(id)) {
      return;
    }
    let way: Way | null = null;
    let before = first.combatants[place] as TacticalCombatant;
    const tell = () => {
      if (way !== null && way.tiles.length > 1) {
        const { from, until, tiles } = way;
        const between = tiles.length <= 4 ? tiles : [tiles[0], tiles[tiles.length >> 1], tiles.at(-1)];
        happened.push({
          time: from,
          text: `${name} goes ${between.join(' → ')}, ${tiles.length - 1} ${tiles.length === 2 ? 'Step' : 'Steps'} by ${timeUnitsText(until)} TU`,
        });
      }
      way = null;
    };
    for (const { time, combatants } of course) {
      const now = combatants[place] as TacticalCombatant;
      const moved = !sameTile(now.tile, before.tile);
      const steps = now.action?.kind === 'step';
      if (moved || steps) {
        way ??= { from: time, until: time, tiles: [tileName(before.tile)] };
        if (moved) {
          way.tiles.push(tileName(now.tile));
          way.until = time;
        }
      } else if (now.action?.kind !== 'rotation') {
        tell();
      }
      before = now;
    }
    tell();
  });
  return happened;
}

/** So long after the Fire before it a Fire is still one of the same Volley, in Ticks. */
const SAME_VOLLEY = 20;

/** A line of the Tactical log, with the index of its entry there. */
interface Logged extends Happened {
  readonly index: number;
}

/** The lines of the Tactical log over a time, in which the Fires of a Volley that hit nobody share one line. */
function logged(
  state: TacticalCombatState,
  pieces: PieceCatalog,
  isMeant: (line: LogLine) => boolean,
): Logged[] {
  const happened: Logged[] = [];
  /** The last Fire told that hit nobody, and those told with it: how many, and the last Hit chance. */
  let missed: {
    readonly fire: TacticalFireRecord;
    readonly place: number;
    count: number;
    until: number;
  } | null = null;
  for (const line of logLines(state, pieces).filter(isMeant)) {
    const { index, time, tone, text } = line;
    const entry = state.log[index];
    const told = text.slice(text.indexOf('·') + 2);
    if (entry?.kind !== 'fire' || tone !== 'muted') {
      happened.push({ index, time, text: told });
      continue;
    }
    const { shooter, target, shotType, hitChance, reaction } = entry;
    const isMore =
      missed !== null &&
      missed.fire.shooter === shooter &&
      missed.fire.target === target &&
      missed.fire.shotType === shotType &&
      time - missed.until <= SAME_VOLLEY;
    if (missed === null || !isMore) {
      missed = { fire: entry, place: happened.length, count: 1, until: time };
      happened.push({ index, time, text: told });
      continue;
    }
    missed.count += 1;
    missed.until = time;
    const chance = (thousandths: number | null): string =>
      thousandths === null ? 'none' : thousandthsText(thousandths);
    happened[missed.place] = {
      ...(happened[missed.place] ?? { index, time }),
      text: `${nameOf(state, shooter)} → ${nameOf(state, target)}: ${reaction === true ? 'Reaction shot, ' : ''}${SHOT_TYPE_NAMES[shotType]}, ${missed.count} Fires by ${timeUnitsText(time)} TU that hit nobody, Hit chance ${chance(missed.fire.hitChance)} at first and ${chance(hitChance)} at last`,
    };
  }
  return happened;
}

/**
 * What happened from a time on over a course to those whom `isShown` names, in the order of its time: the entries of
 * the Tactical log, those of the Decision trace for their Fire teams, the ways they went, and the Nonsense that the game
 * found.
 */
export function happenedIn(
  { from, course, findings }: Pick<ToldMoment, 'from' | 'course' | 'findings'>,
  isShown: (id: string) => boolean,
  pieces: PieceCatalog,
): readonly Happened[] {
  const last = course.at(-1);
  if (last === undefined) {
    return [];
  }
  const isMeant = (time: number): boolean => time >= from && time <= last.time;
  const teamsShown = new Set(
    last.combatants.filter(({ id }) => isShown(id)).map(({ side, fireTeam }) => `${side} ${fireTeam}`),
  );
  const log = logged(
    last,
    pieces,
    ({ time, combatants }) => isMeant(time) && (combatants.length === 0 || combatants.some(isShown)),
  );
  const trace: Happened[] = [];
  /** What was told last of each Fire team: another order of the same Jobs is an entry of its own, but reads the same. */
  const toldOf = new Map<string, string>();
  for (const entry of last.trace ?? []) {
    const { time, side, fireTeam } = entry;
    const team = `${side} ${fireTeam}`;
    if (!isMeant(time) || !teamsShown.has(team)) {
      continue;
    }
    const line = tacticianEntryLine(last, entry);
    const at = `${timeUnitsText(time)} TU · `;
    const text = `${SIDE_NAMES[side]}, ${line.slice(line.indexOf(at) + at.length)}`;
    if (toldOf.get(team) !== text) {
      trace.push({ time, text });
    }
    toldOf.set(team, text);
  }
  const nonsense = (findings === null ? [] : eventsFound(findings))
    .filter(
      ({ kind, time, combatant }) =>
        kind === 'nonsense' && isMeant(time) && (combatant === null || isShown(combatant)),
    )
    .map(({ time, text }) => ({ time, text }));
  /** Where in the Tactical log each Phase starts, by its time; what stands there before it ended the Phase before. */
  const phases = new Map(
    last.log.flatMap(({ kind, time }, index) => (kind === 'phase' ? [[time, index] as const] : [])),
  );
  const endedPhase = ({ time, index }: Logged): boolean => index <= (phases.get(time) ?? -1);
  // Of what happened at the same time, what was decided stands before what was done, but after the start of its Phase.
  return [
    ...log.filter(endedPhase),
    ...trace,
    ...waysIn(course, isShown),
    ...log.filter((line) => !endedPhase(line)),
    ...nonsense,
  ]
    .sort((a, b) => a.time - b.time)
    .map(({ time, text }) => ({ time, text }));
}
