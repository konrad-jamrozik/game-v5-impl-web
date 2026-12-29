/**
 * ASIM, What is kept: what of the Turns of a Campaign its Agency charts read, which is all that is kept of a Turn. The
 * charts themselves are drawn by `src/web/agency-charts.ts`, for a run and for the Current Campaign alike.
 */
import type { HistoryEntry, MissionSiteView, OpenHistoryEntry, StateSummary } from '../../engine/index.ts';

/** The part of a History entry that the Agency charts read. A HistoryEntry is one; `chartEntryOf` reduces one to it. */
export interface ChartEntry {
  readonly turn: number;
  readonly turnStart: StateSummary;
  readonly turnEnd: StateSummary;
  readonly actions: readonly {
    readonly operation: string;
    readonly args: unknown;
    readonly moneyChange: number;
  }[];
  readonly report: {
    readonly fundingUsed: number;
    readonly income: number;
    readonly upkeep: number;
    readonly missions: readonly {
      readonly consequence: { readonly money: number };
      readonly killed: readonly string[];
    }[];
    readonly expiredConsequences: readonly { readonly consequence: { readonly money: number } }[];
  };
}

/** The part of the Open History entry that the Agency charts read. */
export type ChartOpenEntry = Pick<OpenHistoryEntry, 'turn' | 'turnStart' | 'turnEnd'>;

/** The part of a Mission site that the chart of Combat ratings reads. */
export type ChartSite = Pick<MissionSiteView, 'id' | 'turnCreated' | 'creationCombatRating'>;

/** GUI, Ranks: the part of a Rank GDR that the Rank bands read. */
export interface BandRank {
  readonly name: string;
  /** The least Average level of an Agent of the Rank, in hundredths. */
  readonly minLevel: number;
}

/** A History entry reduced to what the Agency charts read. */
export function chartEntryOf(entry: HistoryEntry): ChartEntry {
  return {
    turn: entry.turn,
    turnStart: entry.turnStart,
    turnEnd: entry.turnEnd,
    actions: entry.actions
      .filter((item) => item.moneyChange !== 0)
      .map((item) => ({ operation: item.operation, args: item.args, moneyChange: item.moneyChange })),
    report: {
      fundingUsed: entry.report.fundingUsed,
      income: entry.report.income,
      upkeep: entry.report.upkeep,
      missions: entry.report.missions.map((mission) => ({
        consequence: { money: mission.consequence.money },
        killed: mission.killed,
      })),
      expiredConsequences: entry.report.expiredConsequences.map((expired) => ({
        consequence: { money: expired.consequence.money },
      })),
    },
  };
}
