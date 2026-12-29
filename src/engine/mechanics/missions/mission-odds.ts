/**
 * ODDS, How the Odds model works: how likely a team of Agents is to win at a Mission site of one kind, from what each of
 * them is and has, and from numbers that Tactical combats have told. It is the one implementation that the Player, an
 * Autopilot AI, the settling of a Mission, and the commands that find and check those numbers read, so that all of them get
 * the same odds.
 */
import { exp2, log2, must } from '../../../kernel/index.ts';
import type { GdrCatalog, OddsNumbers } from '../../../gdr/index.ts';
import type { AgentState } from '../../state/types.ts';
import { isPersonAbleToFight, personOfAgent, type PersonGdrs } from '../agents/agents.ts';
import type { RatedPerson } from '../combat/combat-rating.ts';
import { averageLevel } from '../tactical-combat/attributes.ts';

/**
 * ODDS, What the Odds model reads: one of its numbers, by its name in the OddsModel, and how many times it makes an Agent
 * stronger. So `['level', 2]` is an Agent two levels above the Standard Agent.
 */
type OddsPart = readonly [number: string, times: number];

/** What the numbers of the Odds model are measured against. */
export type OddsBase = Pick<OddsNumbers, 'baseLevel' | 'baseHealth' | 'exhaustionFreePoints'>;

/** ODDS, What the Odds model reads: all that it reads of one Agent. */
export function oddsPartsOf(
  { attributes, healthHundredths, armorPoints, exactExhaustionHundredths, weapon, explosives }: RatedPerson,
  { baseLevel, baseHealth, exhaustionFreePoints }: OddsBase,
): readonly OddsPart[] {
  return [
    ['level', averageLevel(attributes) / 100 - baseLevel],
    ['health', log2((healthHundredths / 100 + armorPoints) / baseHealth)],
    ['exhaustion', Math.max(0, exactExhaustionHundredths / 100 - exhaustionFreePoints) / 10],
    [`weapons.${weapon}`, 1],
    ...Object.entries(explosives).flatMap(([id, count]): readonly OddsPart[] => [
      [`explosives.${id}.first`, Math.min(1, count)],
      [`explosives.${id}.further`, Math.max(0, count - 1)],
    ]),
  ];
}

/** The numbers of the Odds model as they are worked with: each by its name, as a power of two. */
export interface OddsRules {
  readonly base: OddsBase;
  readonly ofPart: Pick<ReadonlyMap<string, number>, 'get'>;
  readonly ofSite: ReadonlyMap<string, { readonly even: number; readonly slope: number }>;
}

export function oddsRulesFrom(model: OddsNumbers): OddsRules {
  const { baseLevel, baseHealth, exhaustionFreePoints, level, health, exhaustion } = model;
  const factors: readonly OddsPart[] = [
    ['level', level],
    ['health', health],
    ['exhaustion', exhaustion],
    ...Object.entries(model.weapons).map(([id, times]): OddsPart => [`weapons.${id}`, times]),
    ...Object.entries(model.explosives).flatMap(([id, { first, further }]): readonly OddsPart[] => [
      [`explosives.${id}.first`, first],
      [`explosives.${id}.further`, further],
    ]),
  ];
  return {
    base: { baseLevel, baseHealth, exhaustionFreePoints },
    ofPart: new Map(factors.map(([name, times]) => [name, log2(times)])),
    ofSite: new Map(
      Object.entries(model.missionSites).map(([id, { even, slope }]) => [id, { even: log2(even), slope }]),
    ),
  };
}

const known = new WeakMap<object, OddsRules>();

/** The numbers of the Odds model of some GDRs, worked out once for each of them. */
export function oddsRulesOf({ oddsModel }: Pick<GdrCatalog, 'oddsModel'>): OddsRules {
  const held = known.get(oddsModel) ?? oddsRulesFrom(oddsModel);
  known.set(oddsModel, held);
  return held;
}

/** ODDS, Odds strength: for how many Standard Agents one Agent counts. */
export const oddsStrengthOf = (person: RatedPerson, { base, ofPart }: OddsRules): number =>
  exp2(
    oddsPartsOf(person, base).reduce(
      (power, [name, times]) =>
        times === 0 ? power : power + times * must(ofPart.get(name), `The Odds model on ${name}`),
      0,
    ),
  );

/** ODDS, Odds of a Mission: those of a team of so much Odds strength at a Mission site of one kind, from 0 to 1. */
export function oddsOfStrength(site: string, strength: number, { ofSite }: OddsRules): number {
  const { even, slope } = must(ofSite.get(site), `The Odds model on ${site}`);
  return strength <= 0 ? 0 : 1 / (1 + exp2(slope * (even - log2(strength))));
}

/** ODDS, Odds strength: how much of it a team needs for some odds at a Mission site of one kind. */
export function strengthForOdds(site: string, odds: number, { ofSite }: OddsRules): number {
  const { even, slope } = must(ofSite.get(site), `The Odds model on ${site}`);
  if (odds <= 0 || odds >= 1) {
    return odds <= 0 ? 0 : Infinity;
  }
  return exp2(even + log2(odds / (1 - odds)) / slope);
}

/** ODDS, Odds of a Mission: those of a team at a Mission site of one kind, from 0 to 1. */
export const oddsOfTeam = (site: string, team: readonly RatedPerson[], rules: OddsRules): number =>
  oddsOfStrength(
    site,
    team.reduce((sum, person) => sum + oddsStrengthOf(person, rules), 0),
    rules,
  );

/** An Agent who sets out on a Mission, and with how many rounds; null where their Weapon uses no AmmoType. */
interface SettingOut {
  readonly agent: AgentState;
  readonly rounds: number | null;
}

/**
 * ODDS, Odds of a Mission: those of some Agents, as they are now, at a Mission site of one kind. Whoever sets out without a
 * single round counts as if they had only the Fallback Weapon, because that is all that they can fight with.
 */
export function missionOdds(
  site: string,
  team: readonly SettingOut[],
  gdrs: PersonGdrs & Pick<GdrCatalog, 'armors' | 'combatParameters' | 'oddsModel'>,
): number {
  const persons = team
    .map(({ agent, rounds }) => {
      const person = personOfAgent(agent, gdrs);
      return {
        ...person,
        weapon: rounds === 0 ? gdrs.combatParameters.fallbackWeapon : person.weapon,
        armorPoints: must(gdrs.armors.get(person.armor), `Armor ${person.armor}`).armor,
      };
    })
    .filter((person) => isPersonAbleToFight(person, gdrs));
  return oddsOfTeam(site, persons, oddsRulesOf(gdrs));
}
