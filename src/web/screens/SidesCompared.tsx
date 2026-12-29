/**
 * CSIM, Setup: how the two sides of a Tactical combat measure up before the Game designer has them fight: the Combat rating
 * of each, the one as a share of the other, the odds, and the Quick win rate, all of which follow every change of the teams;
 * and how they fare in many Tactical combats, once these are asked for.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  RATE_SEED,
  type CombatMap,
  type CombatMode,
  type CombatTools,
  type RulesVariant,
} from '../../engine/index.ts';
import { combatantsOfTeams, type SetupContent, type TeamsSetup } from '../../simulators/team-rows.ts';
import { pairingSetUp, type Pairing } from '../../simulators/teams.ts';
import { groupDigits } from '../format.ts';
import { OddsTold } from '../odds/OddsTold.tsx';
import { tacticalFights, type TacticalStanding } from '../odds/tactical-fights.ts';
import { ratingsRatioText } from '../quick-combat/replay.ts';
import { QUICK_RATE_TOOLTIP, QuickWinRate } from '../quick-rate/QuickWinRate.tsx';
import { useQuickRate } from '../quick-rate/rate-fights.ts';
import { Button, letGo } from '../ui.tsx';

/** CSIM and QSIM: why two teams have no odds. */
export const NO_ODDS = 'There are odds only against the Enemies of a Mission site, on its Combat map';

/** Each press has them fight so many Tactical combats more. */
const MORE = 10;

const NONE_FOUGHT: TacticalStanding = { fought: 0, won: 0, dead: 0, open: 0, combats: [] };

const deadText = (dead: number): string => `${groupDigits(dead)} ${dead === 1 ? 'Agent' : 'Agents'} dead`;

/** CSIM, Many Tactical combats: how many of them the Agents win, what has more of them fought, and the seed of each. */
function ManyCombats(props: {
  pairing: Pairing;
  /** Why they cannot be fought; null where they can. */
  refused: string | null;
  onSeed: (seed: string) => void;
}) {
  const { pairing } = props;
  const { standings, failure } = useSyncExternalStore(tacticalFights.subscribe, tacticalFights.now);
  useEffect(() => {
    tacticalFights.want([pairing]);
  }, [pairing]);
  useEffect(
    () => () => {
      tacticalFights.close();
    },
    [],
  );
  const { fought, won, dead, open, combats } = standings.get(pairing.id) ?? NONE_FOUGHT;
  return (
    <span className="sides-compared-many" data-testid="many-combats" data-open={open}>
      <span
        className="label"
        title="How many the Agents win of the Tactical combats that these teams fight here in the background, each on a seed of its own, with the Tactical AI on both sides"
      >
        Tactical combats
      </span>
      <span
        className="sides-compared-fought"
        data-testid="many-combats-won"
        title={fought === 0 ? undefined : `${(dead / fought).toFixed(1)} Agents dead in each, on average`}
      >
        {fought === 0 ? '–' : `${groupDigits(won)} of ${groupDigits(fought)} Won`}
        {open === 0 ? '' : `, ${groupDigits(open)} to go`}
      </span>
      <Button
        testId="many-combats-more"
        disabledReason={props.refused}
        onClick={() => {
          tacticalFights.fight(fought + open + MORE, pairing.id);
        }}
      >
        {fought + open === 0 ? `Fight ${MORE}` : `${MORE} more`}
      </Button>
      {open === 0 ? null : (
        <Button
          testId="many-combats-stop"
          tooltip="What has been fought stays"
          onClick={() => {
            tacticalFights.stop();
          }}
        >
          Stop
        </Button>
      )}
      {combats.length === 0 ? null : (
        <select
          data-testid="many-combats-seeds"
          aria-label="Their seeds"
          title="Puts the seed of one of them into the Seed field, so that Place and Begin fight the same Tactical combat here"
          value=""
          onChange={(event) => {
            props.onSeed(event.target.value);
            letGo(event);
          }}
        >
          <option value="" disabled>
            Seeds
          </option>
          {combats.map((each) => (
            <option key={each.n} value={each.n}>
              {`${each.n}: ${each.outcome}, ${deadText(each.dead)}`}
            </option>
          ))}
        </select>
      )}
      {failure === null ? null : <span className="tone-bad">{failure}</span>}
    </span>
  );
}

export function SidesCompared(props: {
  tools: CombatTools;
  /** VARIANT: what is tried, whose the tools and the content are; null for the game as it is. */
  rules: RulesVariant | null;
  content: SetupContent;
  teams: TeamsSetup;
  map: CombatMap;
  /** Whether the Game build has the Combat map, so that its identifier says all of it. */
  isBuiltIn: boolean;
  mode: CombatMode;
  plainView: boolean;
  /** Why no Tactical combat can be fought here; null where one can. */
  refused: string | null;
  onSeed: (seed: string) => void;
}) {
  const { tools, rules, content, teams, map, isBuiltIn, mode, plainView } = props;
  const { id } = map;
  const sides = useMemo(() => combatantsOfTeams(content, teams), [content, teams]);
  const setup = useMemo(() => ({ ...sides, map: id }), [sides, id]);
  const pairing = useMemo(
    () => pairingSetUp({ ...sides, map: isBuiltIn ? id : map, mode, plainView }, rules),
    [sides, isBuiltIn, id, map, mode, plainView, rules],
  );
  const ratings = useMemo(() => {
    const rated = tools.rateSides({ ...setup, seed: RATE_SEED });
    return rated.ok ? rated.value : null;
  }, [tools, setup]);
  const odds = useMemo(() => {
    const told = tools.getOdds({ ...setup, seed: RATE_SEED });
    return told.ok ? told.value : null;
  }, [tools, setup]);
  const rate = useQuickRate(setup, rules);
  return (
    <div className="sides-compared" data-testid="combat-compared">
      <span
        className="sides-compared-ratings"
        title="The Combat rating of the Agents' side, that of the Enemies' side, and the first as a share of the second"
      >
        <span className="label">Combat ratings</span>
        <span className="figure tone-good" data-testid="combat-rating-agents">
          {ratings === null ? '–' : groupDigits(ratings.agents)}
        </span>
        /
        <span className="figure tone-bad" data-testid="combat-rating-enemies">
          {ratings === null ? '–' : groupDigits(ratings.enemies)}
        </span>
        <span className="figure" data-testid="combat-rating-ratio">
          {ratings === null ? '–' : ratingsRatioText(ratings)}
        </span>
      </span>
      <span>
        <span className="label">Odds of a Mission</span>
        <OddsTold odds={odds} unknown={NO_ODDS} />
      </span>
      <span>
        <span className="label" title={QUICK_RATE_TOOLTIP}>
          Quick win rate
        </span>
        <QuickWinRate known={rate} />
      </span>
      <ManyCombats pairing={pairing} refused={props.refused} onSeed={props.onSeed} />
    </div>
  );
}
