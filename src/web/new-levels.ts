/**
 * TRVIEW, New levels: the whole levels that Agents reached in the Turn that a Turn report covers. Pure presentation; no
 * gameplay rule.
 */
import { ATTRIBUTES, ATTRIBUTE_ABBREVIATIONS, type GrowthRecord, type TurnReport } from '../engine/index.ts';

type Reached = GrowthRecord['reached'];

/**
 * TRVIEW, New levels: the whole levels somebody reached, e.g. "Level 4" where all twelve Attributes came to the same
 * one, else each of them, e.g. "SHT 5, STR 4"; null where they reached none.
 */
export function reachedText(reached: Reached): string | null {
  const levels = ATTRIBUTES.flatMap((attribute) => {
    const level = reached[attribute];
    return level === undefined ? [] : [{ attribute, level }];
  });
  const [first] = levels;
  if (first === undefined) {
    return null;
  }
  return levels.length === ATTRIBUTES.length && levels.every(({ level }) => level === first.level)
    ? `Level ${first.level}`
    : levels.map(({ attribute, level }) => `${ATTRIBUTE_ABBREVIATIONS[attribute]} ${level}`).join(', ');
}

/** The Agents who reached the same levels. */
export interface NewLevels {
  /** What they reached, e.g. "Level 4". */
  readonly text: string;
  readonly agents: readonly string[];
}

/** The highest of the levels reached, by which the groups are ordered. */
const highest = (reached: Reached): number => Math.max(...Object.values(reached));

/**
 * TRVIEW, New levels: whoever reached a level by a Mission or by a Turn of Training, those who reached the same levels
 * together, the highest level first.
 */
export function newLevels(
  report: Pick<TurnReport, 'training'> & {
    readonly missions: readonly { readonly growth: readonly GrowthRecord[] }[];
  },
): readonly NewLevels[] {
  const groups = new Map<string, { readonly level: number; readonly agents: string[] }>();
  for (const { agent, reached } of [...report.missions.flatMap(({ growth }) => growth), ...report.training]) {
    const text = reachedText(reached);
    if (text !== null) {
      const group = groups.get(text) ?? { level: highest(reached), agents: [] };
      group.agents.push(agent);
      groups.set(text, group);
    }
  }
  return [...groups]
    .sort(([, a], [, b]) => b.level - a.level)
    .map(([text, { agents }]) => ({ text, agents }));
}
