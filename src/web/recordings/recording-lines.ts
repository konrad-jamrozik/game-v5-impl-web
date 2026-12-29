/**
 * TREC: what the screens and `npm run ai:flag` say of a Tactical recording: what was fought, how it ended, its Flags, and
 * what the game found in it. Nothing here reads a browser.
 */
import { COMBAT_MODE_NAMES, TIME_UNIT, type NonsenseKind } from '../../engine/index.ts';
import { localDay } from '../campaign-name.ts';
import { timeUnitsText, wholeTimeUnits } from '../tactical-combat/combat-model.ts';
import type { FightEvent } from '../tactics/suite-lines.ts';
import type { Findings, NamedKind, TacticalRecording } from '../../simulators/recordings/recording.ts';
import { namedByText, shortNameOf } from '../../simulators/runs/addresses.ts';

/** TREC, Flags: the key that sets a Flag. */
export const FLAG_KEY = 'F9';

/** When a Tactical combat was begun, by the clock of the computer, e.g. "2026-12-27 07:42". */
export function whenText(begun: string): string {
  const time = new Date(begun);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${localDay(time)} ${two(time.getHours())}:${two(time.getMinutes())}`;
}

/** What was fought and how, e.g. "Compound · Turn-based", or "k3f9-7/12 · Compound · Turn-based" of an Autopilot run. */
export const foughtText = ({
  combat,
  ground,
  mode,
}: Pick<TacticalRecording, 'combat' | 'ground' | 'mode'>): string =>
  [...(combat === undefined ? [] : [shortNameOf(namedByText(combat))]), ground, COMBAT_MODE_NAMES[mode]].join(
    ' · ',
  );

const countOf = (kinds: readonly NamedKind[]): number => kinds.reduce((sum, { count }) => sum + count, 0);

const several = (count: number, one: string, more: string): string => `${count} ${count === 1 ? one : more}`;

/** Who fought whom, e.g. "8 Agents against 7 Enemies". */
export const sidesText = ({ sides }: Pick<TacticalRecording, 'sides'>): string =>
  `${several(countOf(sides.agents), 'Agent', 'Agents')} against ${several(countOf(sides.enemies), 'Enemy', 'Enemies')}`;

/** The Combatants of a side by their kinds, e.g. "4 × Initiate, 1 × Handler". */
export const kindsText = (kinds: readonly NamedKind[]): string =>
  kinds.map(({ name, count }) => `${count} × ${name}`).join(', ');

/** Who fought whom by their kinds, a line for each side. */
export const sidesTooltip = ({ sides }: Pick<TacticalRecording, 'sides'>): string =>
  `${kindsText(sides.agents)}\nagainst ${kindsText(sides.enemies)}`;

/** How a Tactical combat ended, or that it was left before, e.g. "Won in Combat round 6" or "Left after 123 TU". */
export function endText({
  outcome,
  time,
  findings,
}: Pick<TacticalRecording, 'outcome' | 'time' | 'findings'>): string {
  const how = outcome ?? 'Left';
  return findings === null
    ? `${how} after ${wholeTimeUnits(time)} TU`
    : `${how} in Combat round ${findings.rounds}`;
}

/** The kinds of Nonsense in a word or two, as a list counts them. */
const NONSENSE_NAMES: Readonly<Record<NonsenseKind, string>> = {
  fidget: 'fidgets',
  toAndFro: 'goes to and fro',
  wanders: 'wanders about',
  walksIntoFire: 'walks into fire',
  inTheOpen: 'stops in plain sight',
  backTurned: 'turns their back',
  bunched: 'stands too close',
  idle: 'side does nothing',
  leftOut: 'does nothing',
  bystander: 'takes no part',
  friendlyFire: 'hits their own side',
  atTheFallen: 'shoots at the fallen',
};

/** The Nonsense found, by its kinds, the most frequent first, e.g. "2 × goes to and fro, 1 × walks into fire". */
export function nonsenseText({ nonsense }: Pick<Findings, 'nonsense'>): string {
  const counts = new Map<NonsenseKind, number>();
  for (const { kind } of nonsense) {
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts]
    .sort(([, a], [, b]) => b - a)
    .map(([kind, count]) => `${count} × ${NONSENSE_NAMES[kind]}`)
    .join(', ');
}

/** Who fell and what Nonsense was done, in the order of their time, as the timeline and the Combat panel show them. */
export function eventsFound({ fell, nonsense }: Findings): readonly FightEvent[] {
  return [
    ...fell.map(({ id, name, side, round, time, by }): FightEvent => ({
      kind: 'falls',
      round,
      time,
      side,
      combatant: id,
      text: by === null ? `${name} falls` : `${name} falls to ${by}`,
    })),
    ...nonsense.map(({ side, round, time, by, who, what }): FightEvent => ({
      kind: 'nonsense',
      round,
      time,
      side,
      combatant: by,
      text: `Nonsense: ${who === null ? `${what.charAt(0).toUpperCase()}${what.slice(1)}` : `${who} ${what}`}`,
    })),
  ].sort((a, b) => a.time - b.time);
}

/** The moment of a Flag, e.g. "232 TU" or "232.4 TU". */
export const momentText = (time: number): string =>
  `${time % TIME_UNIT === 0 ? wholeTimeUnits(time) : timeUnitsText(time)} TU`;
