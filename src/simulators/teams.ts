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
  personsCombatRating,
  type Attributes,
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

/** The Tactical setup seed of a Tactical combat that is set up and auto-resolved as that of a Mission is. */
export const setupSeedOf = (
  sides: {
    readonly map: string;
    readonly agents: readonly TacticalCombatantSetup[];
    readonly enemies: readonly TacticalCombatantSetup[];
    readonly seed: string;
    /** The Simultaneous mode, in which every Mission is fought, when absent. */
    readonly mode?: CombatMode;
  },
  variant: RulesVariant | null,
): string =>
  encodeTacticalSetupSeed({
    gameBuild: GAME_BUILD,
    mode: 'simultaneous',
    ...sides,
    plainView: false,
    ...(variant === null ? {} : { variant }),
    values: {},
    inputs: [{ time: 0, input: { kind: 'begin' } }],
  });
