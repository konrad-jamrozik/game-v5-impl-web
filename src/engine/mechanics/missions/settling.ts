/**
 * MISSION, Settling a Mission quickly: what a Mission comes to whose Tactical combat nobody fights. One draw against its odds
 * tells whether it is Won, and further ones tell what the fight leaves behind (ODDS, Aftermath). All of it follows from the
 * Tactical setup seed of the Mission, so whoever has that text comes to the same Result.
 */
import { log2, must } from '../../../kernel/index.ts';
import type { GdrCatalog, MissionSiteArchetypeGdr } from '../../../gdr/index.ts';
import { isRejection, reject, type Rejection } from '../../result.ts';
import type { CombatOutcome } from '../../state/types.ts';
import { ratingOfSide } from '../combat/combat-rating.ts';
import type { TacticalCombatResult } from '../tactical-combat/combat-result.ts';
import type { TacticalSetupSeed } from '../tactical-combat/setup-seed.ts';
import {
  ratedOf,
  suppliedSidesOf,
  type SuppliedPerson,
  type SuppliedSides,
} from '../tactical-combat/supplied-sides.ts';
import { tacticalContentOf } from '../tactical-combat/tactical-combat.ts';
import { aftermathOf, drawsOf, wipedOf } from './aftermath.ts';
import { oddsOfStrength, oddsRulesOf, oddsStrengthOf } from './mission-odds.ts';
import { archetypeEnemiesCombatRating } from './missions.ts';

/** Who meets where, as a Tactical setup seed says it. */
type Meeting = Pick<TacticalSetupSeed, 'map' | 'agents' | 'enemies'>;

/** Both sides of a fight at a Mission site. */
interface AtSite {
  readonly sides: SuppliedSides;
  readonly site: MissionSiteArchetypeGdr;
  /** Whether the Enemies are as many and as strong as Mission site creation has them there. */
  readonly isAsCreated: boolean;
  /** ODDS, Odds strength: that of the team. */
  readonly strength: number;
}

/** ODDS, Odds strength: that of a team; whoever has not a single round counts as with only the Fallback Weapon. */
export const strengthOfTeam = (team: readonly SuppliedPerson[], gdrs: GdrCatalog): number =>
  team.reduce(
    (sum, agent) =>
      sum +
      oddsStrengthOf(
        {
          ...ratedOf(agent),
          weapon: agent.rounds === 0 ? gdrs.combatParameters.fallbackWeapon : agent.weapon,
        },
        oddsRulesOf(gdrs),
      ),
    0,
  );

/** At which Mission site a fight is, by its Combat map; null for the Combat map of none. */
function atSite({ map, agents, enemies }: Meeting, gdrs: GdrCatalog): AtSite | null | Rejection {
  const content = tacticalContentOf(gdrs);
  const sides = suppliedSidesOf(content, { agents, enemies });
  if (isRejection(sides)) {
    return sides;
  }
  const mapId = typeof map === 'string' ? map : map.id;
  const site = gdrs.missionSiteArchetypes.find(({ combatMap }) => combatMap === mapId);
  return site === undefined
    ? null
    : {
        sides,
        site,
        isAsCreated:
          sides.enemies.length === site.enemies.reduce((sum, [, count]) => sum + count, 0) &&
          ratingOfSide(sides.enemies.map(ratedOf), content.rating) ===
            archetypeEnemiesCombatRating(site, gdrs),
        strength: strengthOfTeam(sides.agents, gdrs),
      };
}

/**
 * ODDS, Odds of a Mission: those of the Agents of a fight at the Mission site on whose Combat map it is; null where that is of
 * no Mission site, or where other Enemies wait there, i.e. not as many or not as strong.
 */
export function oddsOfMeeting(meeting: Meeting, gdrs: GdrCatalog): number | null | Rejection {
  const found = atSite(meeting, gdrs);
  return found === null || isRejection(found)
    ? found
    : found.isAsCreated
      ? oddsOfStrength(found.site.id, found.strength, oddsRulesOf(gdrs))
      : null;
}

/**
 * Settles the fight of a Tactical setup seed at a Mission site. `given`, where it says how the fight ends, or only that the
 * Agents lose it, has the rest of it drawn.
 */
export function settledFight(
  held: Meeting & Pick<TacticalSetupSeed, 'seed'>,
  gdrs: GdrCatalog,
  given?: CombatOutcome | 'Lost',
): TacticalCombatResult | Rejection {
  const found = atSite(held, gdrs);
  if (isRejection(found)) {
    return found;
  }
  if (found === null) {
    return reject(
      'no_mission_site',
      'Only a fight on the Combat map of a Mission site can be settled quickly.',
    );
  }
  const { sides, site, strength } = found;
  const rules = oddsRulesOf(gdrs);
  const draw = drawsOf(`${held.seed}\u0000settled`);
  const isWon = draw() < oddsOfStrength(site.id, strength, rules);
  const lost = draw() < wipedOf(gdrs.aftermathModel.wiped, sides.agents.length) ? 'Wiped' : 'Retreated';
  return aftermathOf(
    {
      sides,
      site: site.id,
      above: log2(strength) - must(rules.ofSite.get(site.id), site.id).even,
      outcome: given === 'Lost' ? lost : (given ?? (isWon ? 'Won' : lost)),
      seed: held.seed,
    },
    gdrs,
    tacticalContentOf(gdrs),
  );
}
