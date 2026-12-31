/**
 * VALUES, Match-up: who meets whom where the same Combats are fought many times over: a team of Agents, those who are
 * alike together, and the Enemies of a Mission site as the game creates them. The Values screen, the Match-ups, and the
 * commands that fight Missions all say it in this one way, so that the same team fights the same Combats wherever it is
 * asked about. Everybody is rated by the functions that rate them in a Campaign. Nothing here reads a browser.
 */
import {
  ATTRIBUTES,
  GAME_BUILD,
  combatantOfArchetype,
  encodeTacticalSetupSeed,
  mostHealthOf,
  oddsOfStrength,
  oddsRulesOf,
  oddsStrengthOf,
  personsCombatRating,
  type Attributes,
  type CombatMap,
  type CombatMode,
  type GdrCatalog,
  type MissionSiteArchetypeGdr,
  type RulesVariant,
  type TacticalCombatantSetup,
} from '../engine/index.ts';

/** Some Agents of a team who are all alike. */
export interface AlikeAgents {
  readonly agents: number;
  /** Their level in each of the twelve Attributes, in hundredths. */
  readonly level: number;
  /** By how much single Attributes of theirs lie above or below that level, in hundredths. */
  readonly offsets?: Partial<Attributes>;
  /** Their exhaustion when the Combat starts, in points; 0 when absent. */
  readonly exhaustion?: number;
  readonly weapon: string;
  readonly armor: string;
  /** How many of which Explosives each of them carries. */
  readonly explosives: Readonly<Record<string, number>>;
}

/** One of some Agents who are alike. */
export type AlikeAgent = Omit<AlikeAgents, 'agents'>;

export const sizeOf = (team: readonly Pick<AlikeAgents, 'agents'>[]): number =>
  team.reduce((sum, { agents }) => sum + agents, 0);

const attributesOf = ({ level, offsets = {} }: AlikeAgent): Attributes =>
  Object.fromEntries(
    ATTRIBUTES.map((attribute) => [attribute, level + (offsets[attribute] ?? 0)]),
  ) as Attributes;

/** One of them as they are rated, unhurt. */
export function personOf(alike: AlikeAgent, gdrs: Pick<GdrCatalog, 'tacticalCombatParameters'>) {
  const attributes = attributesOf(alike);
  const health = mostHealthOf(gdrs.tacticalCombatParameters, attributes.toughness);
  return {
    attributes,
    mostHealthHundredths: health,
    healthHundredths: health,
    exactExhaustionHundredths: 100 * (alike.exhaustion ?? 0),
    weapon: alike.weapon,
    armor: alike.armor,
    explosives: alike.explosives,
  };
}

/** COMBAT, Combat rating: that of a team taken as one side. */
export const ratingOfTeam = (team: readonly AlikeAgents[], gdrs: GdrCatalog): number =>
  personsCombatRating(
    team.flatMap((alike) => {
      const person = personOf(alike, gdrs);
      return Array.from({ length: alike.agents }, () => person);
    }),
    gdrs,
  );

/** One of them as the Odds model reads them. */
export function suppliedPersonOf(alike: AlikeAgent, gdrs: GdrCatalog) {
  const armor = gdrs.armors.get(alike.armor);
  if (armor === undefined) {
    throw new Error(`There is no Armor ${alike.armor}.`);
  }
  return { ...personOf(alike, gdrs), armorPoints: armor.armor };
}

/** ODDS: whether the Odds model has a number for all that a team has. It has none for what only the simulators have. */
export const doOddsKnow = (
  team: readonly AlikeAgents[],
  { oddsModel }: Pick<GdrCatalog, 'oddsModel'>,
): boolean =>
  team.every(
    ({ weapon, explosives }) =>
      Object.hasOwn(oddsModel.weapons, weapon) &&
      Object.entries(explosives).every(
        ([id, count]) => count === 0 || Object.hasOwn(oddsModel.explosives, id),
      ),
  );

/** ODDS, Odds of a Mission: those of a team at a kind of Mission site, given by its identifier, from 0 to 1. */
export function oddsOfAlike(team: readonly AlikeAgents[], site: string, gdrs: GdrCatalog): number {
  const rules = oddsRulesOf(gdrs);
  const strength = team.reduce(
    (sum, alike) => sum + alike.agents * oddsStrengthOf(suppliedPersonOf(alike, gdrs), rules),
    0,
  );
  return oddsOfStrength(site, strength, rules);
}

/**
 * The fewest Agents whose odds are at least as good as asked, given the odds of so many; null where even the most are too
 * few. One more Agent never makes the odds worse.
 */
export function fewestFor(
  odds: number,
  { least, most }: { readonly least: number; readonly most: number },
  oddsWith: (agents: number) => number,
): number | null {
  for (let agents = least; agents <= most; agents += 1) {
    if (oddsWith(agents) >= odds) {
      return agents;
    }
  }
  return null;
}

/** The Agents of a team as a Combat takes them, in the order in which the team names them. */
export const agentsOf = (team: readonly AlikeAgents[]): readonly TacticalCombatantSetup[] =>
  team
    .flatMap((alike) => {
      const { agents, weapon, armor, explosives, exhaustion = 0 } = alike;
      const agent = {
        attributes: attributesOf(alike),
        weapon,
        armor,
        explosives,
        ...(exhaustion === 0 ? {} : { exhaustion }),
      };
      return Array.from({ length: agents }, () => agent);
    })
    .map((agent, at) => ({ name: `Agent ${at + 1}`, ...agent }));

/** The Enemies of a Mission site as a Combat takes them, in the order in which the game creates them. */
export const enemiesAt = (
  { enemies }: Pick<MissionSiteArchetypeGdr, 'enemies'>,
  { combatantArchetypes }: Pick<GdrCatalog, 'combatantArchetypes'>,
): readonly TacticalCombatantSetup[] =>
  enemies.flatMap(([id, count]) => {
    const archetype = combatantArchetypes.find((each) => each.id === id);
    return archetype === undefined
      ? []
      : Array.from({ length: count }, (_, at) =>
          combatantOfArchetype(archetype, `${archetype.name} ${at + 1}`),
        );
  });

/** Two sides as a Tactical combat takes them. */
interface SidesSetUp {
  /** The identifier of the Combat map, or the whole of one that the Game build does not have. */
  readonly map: string | CombatMap;
  readonly agents: readonly TacticalCombatantSetup[];
  readonly enemies: readonly TacticalCombatantSetup[];
  readonly seed: string;
  /** The Simultaneous mode, in which every Mission is fought, when absent. */
  readonly mode?: CombatMode;
  /** Off, as in every Mission, when absent. */
  readonly plainView?: boolean;
}

/** The Tactical setup seed of a Tactical combat that is set up and auto-resolved as that of a Mission is. */
export const setupSeedOf = (sides: SidesSetUp, variant: RulesVariant | null): string =>
  encodeTacticalSetupSeed({
    gameBuild: GAME_BUILD,
    mode: 'simultaneous',
    plainView: false,
    ...sides,
    ...(variant === null ? {} : { variant }),
    values: {},
    inputs: [{ time: 0, input: { kind: 'begin' } }],
  });

/** Two sides who are to meet in Tactical combats as often as somebody asks for, each time with other luck. */
export interface Pairing {
  /** By which whoever asks knows them, e.g. the identifier of a Mission site. */
  readonly id: string;
  /** All on which their Combats depend, as one text: as long as it stays the same, each of them goes the same way. */
  readonly key: string;
  readonly people: number;
  /** The Tactical setup seed of the Combat that has a number, counted from 1. */
  readonly setupSeedOf: (n: number) => string;
}

/** CSIM, Many Tactical combats: two teams that are set up. The Combat that has a number has the same number as its seed. */
export const pairingSetUp = (sides: Omit<SidesSetUp, 'seed'>, variant: RulesVariant | null): Pairing => ({
  id: 'set up',
  key: JSON.stringify([sides, variant]),
  people: sides.agents.length + sides.enemies.length,
  setupSeedOf: (n) => setupSeedOf({ ...sides, seed: String(n) }, variant),
});
