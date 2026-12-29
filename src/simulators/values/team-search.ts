/**
 * VALUES, The Test team, The team that is needed: which teams to try next while the smallest one is looked for that wins as
 * often as asked. A larger team wins more often. So one that wins often enough shows that every larger one does too, and one
 * that does not that no smaller one does.
 *
 * What is tried next follows from what came of all that was tried before, and from nothing else, e.g. not from which of two
 * teams was done first. So the same values always lead to the same answer.
 */

/** What came of the Quick combats of a team. */
export interface TeamTried {
  readonly agents: number;
  readonly fought: number;
  readonly won: number;
  /** Whether it wins as often as asked, which may be certain before the team has fought all of its Quick combats. */
  readonly passes: boolean;
}

/** What a team is looked for with. */
export interface TeamSought {
  /** The Team limit. */
  readonly most: number;
  /** How many Quick combats each team fights, and how many of them it has to win. */
  readonly combats: number;
  readonly needed: number;
  /** How many Agents have together the Combat rating of the Enemies. It need not be whole. */
  readonly even: number;
}

/** The number of Agents that is needed, null where even the Team limit is too few, or the teams to try next. */
type SearchStep = { readonly need: number | null } | { readonly tries: readonly number[] };

/** How the chance to win grows with a team until two teams have shown it: the odds, with the fourth power of its size. */
const GROWTH = 4;
/** The growths that two teams may show; anything else comes from chance. */
const GROWTH_LEAST = 2;
const GROWTH_MOST = 12;
/** How far around the size that is most likely another one is tried on each side, as a share of it. */
const SPREAD = 0.04;
/** So few sizes are tried all at once. */
const FEW = 3;

/** The logarithm of the odds to win; half a Quick combat is added on each side, so that it is never without end. */
const oddsOf = ({ won, fought }: Pick<TeamTried, 'won' | 'fought'>): number =>
  Math.log((won + 0.5) / (fought - won + 0.5));

/** The step after some teams have been tried. */
export function nextStep(
  { most, combats, needed, even }: TeamSought,
  tried: readonly TeamTried[],
): SearchStep {
  const failed = Math.max(0, ...tried.filter(({ passes }) => !passes).map(({ agents }) => agents));
  const passed = Math.min(...tried.filter(({ passes }) => passes).map(({ agents }) => agents));
  const isBounded = Number.isFinite(passed);
  // The smallest team that is known to win often enough counts, also where chance let a larger one fail.
  if (isBounded && failed + 1 >= passed) {
    return { need: passed };
  }
  if (!isBounded && failed >= most) {
    return { need: null };
  }
  const least = failed + 1;
  const last = isBounded ? passed - 1 : most;
  const open = (sizes: readonly number[]): readonly number[] =>
    [...new Set(sizes.map((size) => Math.min(last, Math.max(least, Math.round(size)))))].sort(
      (a, b) => a - b,
    );
  if (last - least < FEW) {
    return { tries: Array.from({ length: last - least + 1 }, (_, at) => least + at) };
  }

  const wanted = Math.log((needed - 0.5) / (combats - needed + 0.5));
  /** The size at which the odds are the wanted ones, seen from a team that was tried. */
  const from = (team: TeamTried, growth: number): number =>
    team.agents * Math.exp((wanted - oddsOf(team)) / growth);
  const byRating = even * Math.exp(wanted / GROWTH);
  const of = (agents: number): TeamTried | undefined => tried.find((team) => team.agents === agents);
  const below = of(failed);
  const above = of(passed);
  if (below !== undefined && above !== undefined) {
    // Between a team that fails and one that wins often enough: where the line between their odds meets the wanted ones.
    const part = (wanted - oddsOf(below)) / (oddsOf(above) - oddsOf(below));
    const isTold = Number.isFinite(part) && part > 0 && part < 1;
    const size = failed * (passed / failed) ** (isTold ? part : 0.5);
    const spread = Math.max(1, Math.min(size * SPREAD, (last - least) / 4));
    return { tries: open([size - spread, size, size + spread]) };
  }
  // Only teams on one side are known so far: the two that are nearest to the others tell how the odds grow.
  const isUp = above === undefined;
  const near = (isUp ? below : above) as TeamTried;
  const [far] = tried
    .filter((team) => team !== near)
    .sort((a, b) => Math.abs(a.agents - near.agents) - Math.abs(b.agents - near.agents));
  const shown =
    far === undefined ? Number.NaN : (oddsOf(near) - oddsOf(far)) / Math.log(near.agents / far.agents);
  const growth = shown >= GROWTH_LEAST && shown <= GROWTH_MOST ? shown : GROWTH;
  // A team that wins every time, or never, tells little of how far it is off; the Combat ratings may tell more.
  const isTelling = near.won > 0 && near.won < near.fought;
  const size =
    isTelling || (isUp ? byRating <= near.agents : byRating >= near.agents) ? from(near, growth) : byRating;
  const spread = Math.max(1, size * SPREAD);
  return { tries: open([size - spread, size, size + spread]) };
}
