/**
 * GUI, Ranks: the Rank of an Agent, taken from their Average level, so that it does not change as the Agent is worn
 * down. Pure presentation: the Ranks are Display content, read by no rule.
 */

/** GUI, Ranks: the Rank insignia, the mark of a Rank. */
export interface RankInsignia {
  readonly kind: 'chevron' | 'bar' | 'star';
  readonly count: 1 | 2 | 3;
}

/** GUI, Ranks: a Rank GDR, as the game data reports it. */
export interface RankThreshold {
  readonly name: string;
  readonly abbreviation: string;
  /** The least Average level of an Agent of this Rank, in hundredths. */
  readonly minLevel: number;
  readonly mark: RankInsignia['kind'] | null;
  readonly count: RankInsignia['count'] | null;
}

/** GUI, Ranks: a Rank as the GUI shows it, its `name` and its Rank insignia, or null for a Rank without one. */
export interface Rank {
  readonly name: string;
  readonly abbreviation: string;
  readonly insignia: RankInsignia | null;
}

/**
 * GUI, Ranks: the Rank of an Agent of this Average level, in hundredths: the one with the highest `min_level` they
 * reach, or null when they reach none, and the GUI then shows nothing in its place.
 */
export function rankOf(averageLevel: number, ranks: readonly RankThreshold[]): Rank | null {
  const reached = ranks
    .filter((rank) => averageLevel >= rank.minLevel)
    .sort((a, b) => b.minLevel - a.minLevel)[0];
  if (reached === undefined) {
    return null;
  }
  const insignia =
    reached.mark === null || reached.count === null ? null : { kind: reached.mark, count: reached.count };
  return { name: reached.name, abbreviation: reached.abbreviation, insignia };
}

/** CRPLAY, Rank on the Battlefield: the Rank insignia of the Rank this Average level earns, or null for none. */
export function rankInsignia(averageLevel: number, ranks: readonly RankThreshold[]): RankInsignia | null {
  return rankOf(averageLevel, ranks)?.insignia ?? null;
}
