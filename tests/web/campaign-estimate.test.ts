/**
 * Tests of ESTIM, the Campaign estimator: that its first Turn brings the money of a Campaign, that a changed value moves
 * it the way it moves a Campaign, that it ends where a Campaign ends, and that nothing that can be assumed of the Player
 * breaks it. What it takes from the rules of a Campaign is tested there, and the tab that shows it in
 * `e2e/values-screen.spec.ts`.
 */
import { describe, expect, it } from 'vite-plus/test';
import { gdrsOfVariant, type ValueGroups } from '../../src/engine/index.ts';
import {
  USUAL_CAMPAIGN,
  campaignEstimate,
  campaignEstimates,
  initiativeSites,
  type CampaignAssumptions,
  type EstimatedTurn,
} from '../../src/simulators/values/campaign-estimate.ts';
import { economyAnswers } from '../../src/simulators/values/economy.ts';
import { campaignAnswers, campaignColumns, turnsTold } from '../../src/web/values/campaign-lines.ts';
import { CAMPAIGN_LIMITS } from '../../src/web/values/options.ts';
import { ok } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';

const withValues = (values: ValueGroups) => ok(gdrsOfVariant({ name: 'x', values }));
const ASSUMED = Object.keys(CAMPAIGN_LIMITS) as (keyof CampaignAssumptions)[];
const allAt = (limit: 'least' | 'most'): CampaignAssumptions =>
  ASSUMED.reduce((all, key) => ({ ...all, [key]: CAMPAIGN_LIMITS[key][limit] }), USUAL_CAMPAIGN);

/** The last Turn of an estimate. */
const lastOf = (turns: readonly EstimatedTurn[]): EstimatedTurn => turns.at(-1)!;

describe('ESTIM: How a Campaign goes on average', () => {
  it('a Turn in which nobody works or goes brings the money of a new Campaign', () => {
    const idle = { ...USUAL_CAMPAIGN, team: 0, contracting: 0, training: 0, hiring: 0 };
    expect(lastOf(campaignEstimate(gdrs, idle, 1)).income).toBe(economyAnswers(gdrs).startIdle);
  });

  it.each<readonly [string, ValueGroups, (each: EstimatedTurn) => number, 'more' | 'less']>([
    ['dearer Agents', { economy_parameters: { hire_cost: 5_000 } }, ({ agents }) => agents, 'less'],
    [
      'more Attribute points',
      { attribute_parameters: { mission_points: Array.from({ length: 6 }, () => 5_000) } },
      ({ level }) => level,
      'more',
    ],
    [
      'a dearer Transport cap',
      { 'upgrades.transport_cap': { price: 1_000_000 } },
      ({ transportCap }) => transportCap,
      'less',
    ],
    [
      'a better Combat pistol',
      { 'weapons.combat_pistol': { combat_rating: 1_000 } },
      ({ rating }) => rating,
      'more',
    ],
    [
      'more rounds in the Spoils of war',
      { equipment_parameters: { spoils_ammo_max: 10_000 } },
      ({ income }) => income,
      'more',
    ],
  ])('%s change what there is', (_, values, of, way) => {
    const at = (catalog: typeof gdrs) => of(lastOf(campaignEstimate(catalog, USUAL_CAMPAIGN, 40)));
    const [changed, own] = [at(withValues(values)), at(gdrs)];
    expect(way === 'more' ? changed - own : own - changed).toBeGreaterThan(0);
  });

  it('ends with the Turn in which Panic reaches its limit, or in which the Campaign is won', () => {
    const lost = withValues({ ending_parameters: { defeat_at_panic_pct: 1 } });
    const inLoss = campaignEstimate(lost, { ...USUAL_CAMPAIGN, won: 0 }, 200);
    expect(lastOf(inLoss)).toMatchObject({ ending: 'panic' });
    expect(inLoss.filter(({ panic }) => panic >= 1)).toHaveLength(1);

    const boldly = { ...USUAL_CAMPAIGN, won: 100, margin: 0, initiativeEvery: 1 };
    const inVictory = campaignEstimate(gdrs, boldly, 1_500);
    expect(lastOf(inVictory)).toMatchObject({ ending: 'victory', next: null });
    for (const won of lastOf(inVictory).initiativeWon) {
      expect(won).toBeGreaterThanOrEqual(gdrs.factionArchetypes.length);
    }
    expect(lastOf(inVictory).initiativeWon).toHaveLength(initiativeSites(gdrs).length);
  });

  it.each<readonly [string, CampaignAssumptions]>([
    ['the least', allAt('least')],
    ['the most', allAt('most')],
    ...ASSUMED.flatMap((key) =>
      (['least', 'most'] as const).map(
        (limit) =>
          [`the ${limit} of ${key}`, { ...USUAL_CAMPAIGN, [key]: CAMPAIGN_LIMITS[key][limit] }] as const,
      ),
    ),
  ])('tells of every Turn with %s that can be assumed', (_, assumed) => {
    const estimates = campaignEstimates(gdrs, assumed, 120);
    // Only the money of a Turn can be below zero.
    const told = turnsTold(estimates.usual).flatMap((each) =>
      campaignColumns(gdrs).map(({ head, of }) =>
        head === 'Money in a Turn' ? of(each).replace(/^-(?=\d)/, '') : of(each),
      ),
    );
    const answers = campaignAnswers(estimates, gdrs).map(({ answer }) => answer);
    expect([...told, ...answers].filter((text) => /NaN|Infinity|undefined|^-/.test(text))).toEqual([]);
  });
});
