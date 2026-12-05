/**
 * LVIEW, Lead list, Archived: the latest completed Lead first, i.e. by the Turn its last Investigation became
 * Completed, latest first; an Archived Lead with no Completed Investigation follows them. Leads of equal standing keep
 * the order they came in. Pure presentation over the Player API views and the History.
 */

/** The Investigations completed in one Turn, as a History entry records them. */
interface CompletionEntry {
  readonly turn: number;
  readonly report: { readonly investigationsCompleted: readonly { readonly investigation: string }[] };
}

export function latestCompletedFirst<L extends { readonly id: string }>(
  leads: readonly L[],
  investigations: readonly { readonly id: string; readonly lead: string }[],
  entries: readonly CompletionEntry[],
): L[] {
  const leadOf = new Map(investigations.map((investigation) => [investigation.id, investigation.lead]));
  const completedIn = new Map<string, number>();
  for (const entry of entries) {
    for (const record of entry.report.investigationsCompleted) {
      const lead = leadOf.get(record.investigation);
      if (lead !== undefined) {
        completedIn.set(lead, Math.max(completedIn.get(lead) ?? entry.turn, entry.turn));
      }
    }
  }
  return leads
    .map((lead, at) => ({ lead, at, turn: completedIn.get(lead.id) ?? null }))
    .sort((a, b) => {
      if (a.turn === null || b.turn === null) {
        return (a.turn === null ? 1 : 0) - (b.turn === null ? 1 : 0) || a.at - b.at;
      }
      return b.turn - a.turn || a.at - b.at;
    })
    .map((item) => item.lead);
}
