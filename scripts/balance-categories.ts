/**
 * BALANCE, Balance categories: to which of them each value belongs that a Variant can change, so that `balance-pass.ts` can
 * refuse whatever the Game designer has not opened. Every value of the game is sorted in here, also one that belongs to
 * none of them. A new one that is not, is refused like one that belongs to none.
 */
import type { GroupValue } from '../src/engine/index.ts';
import type { ValuePlace } from '../src/simulators/variants/values.ts';

export const CATEGORIES = {
  prices: 'Prices',
  money: 'Money',
  attribute_points: 'Attribute points',
  faction_clock: 'The clock of the Factions',
  panic: 'Panic',
  recovery_and_research: 'Recovery and research',
  number_of_enemies: 'The number of Enemies',
  enemies: 'The Enemies themselves',
  equipment: 'What equipment does',
  maps_and_team_limits: 'Combat maps and Team limits',
  combat: 'How a Combat works',
  combat_rating: 'The formula of the Combat rating',
  odds_of_a_mission: 'The Odds of a Mission',
  quick_combat: 'The logic of Quick combat',
  tactical_ai: 'The Tactical AI',
  autopilot_ai: 'The Basic Autopilot AI',
  upgrades_and_start: 'Upgrades and the start of a Campaign',
} as const;
export type Category = keyof typeof CATEGORIES;

/**
 * The groups whose numbers `npm run odds:fit` finds in Tactical combats. Nobody chooses them. So whatever the level of their
 * Balance category is, a Variant may have those that were found in Combats that were fought with it, and no others.
 */
export const LEARNED: readonly string[] = ['odds_model', 'aftermath_model'];

/** The Balance category of a value; null for one that belongs to none, e.g. a name. */
type Sorted = Category | null;

/** What a Mission brings, by the name of each part of the list that holds it. */
const CONSEQUENCES: Readonly<Record<string, Sorted>> = {
  money: 'money',
  funding: 'money',
  panic: 'panic',
  defeat: 'panic',
};

/** The Balance category of each kind of group, or that of each of its values by the first name that leads to it. */
const BY_KIND: Readonly<Record<string, Sorted | Readonly<Record<string, Sorted | typeof CONSEQUENCES>>>> = {
  agency_archetypes: null,
  agent_archetypes: {
    name: null,
    description: null,
    level: null,
    level_spread: null,
    weapon: 'upgrades_and_start',
    armor: 'upgrades_and_start',
  },
  agent_parameters: {
    initial_roster_size: 'upgrades_and_start',
    female_name_percent: null,
    exhaustion_free_points: 'combat',
    exhaustion_penalty_pct: 'combat',
    exhaustion_per_mission: 'recovery_and_research',
    exhaustion_per_pct_killed: 'recovery_and_research',
    exhaustion_per_contracting_turn: 'recovery_and_research',
    exhaustion_per_training_turn: 'recovery_and_research',
    exhaustion_per_investigation_turn: 'recovery_and_research',
    exhaustion_work_start_max: 'recovery_and_research',
    exhaustion_work_limit: 'recovery_and_research',
    training_points_per_turn: 'attribute_points',
  },
  aftermath_model: 'odds_of_a_mission',
  ammo_types: { name: null, price: 'prices' },
  armors: { name: null, price: 'prices', unlocked_by: 'recovery_and_research', base_armor: 'equipment' },
  attribute_parameters: 'attribute_points',
  background_artworks: null,
  basic_autopilot_ai: 'autopilot_ai',
  biomes: 'maps_and_team_limits',
  campaign_configurations: {
    name: null,
    prologue: null,
    starting_money: 'money',
    starting_funding: 'money',
  },
  combat_maps: 'maps_and_team_limits',
  combat_parameters: {
    weapon_damage_range: 'combat',
    retreat_below_health_share: 'combat',
    retreat_enemy_loss_margin: 'combat',
    fallback_weapon: 'equipment',
  },
  combat_rating_parameters: 'combat_rating',
  compendium_articles: null,
  configuration_parameters: null,
  economy_parameters: {
    hire_cost: 'money',
    upkeep_per_agent: 'money',
    contracting_income_per_agent: 'money',
    contracting_income_per_level: 'money',
    base_contracting_cap: 'money',
    contracting_cap_per_initiative_level: 'money',
    base_agent_cap: 'upgrades_and_start',
    base_transport_cap: 'maps_and_team_limits',
    base_training_cap: 'attribute_points',
  },
  ending_parameters: 'panic',
  enemy_archetypes: {
    name: null,
    abbreviation: null,
    description: null,
    level: 'enemies',
    weapon: 'enemies',
    armor: 'enemies',
    explosives: 'enemies',
    terror: 'enemies',
  },
  equipment_parameters: {
    fallback_armor: 'equipment',
    magazines_carried: 'equipment',
    explosives_per_agent: 'equipment',
    ammo_pack_rounds: 'prices',
    starting_ammo: 'money',
    sale_price_fraction: 'money',
    spoils_ammo_max: 'money',
    ammo_short_magazines_per_agent: null,
  },
  explosives: {
    name: null,
    price: 'prices',
    unlocked_by: 'recovery_and_research',
    combat_rating: 'combat_rating',
    delivery: 'equipment',
    range: 'equipment',
    release_time: 'equipment',
    flight_time: 'equipment',
    fuse: 'equipment',
    breach_radius: 'equipment',
    blast_radius: 'equipment',
    damage: 'equipment',
    stun: 'equipment',
    weight: 'equipment',
    blast: 'equipment',
    burn_radius: 'equipment',
    burn_time: 'equipment',
  },
  faction_activity_levels: {
    name: null,
    next: 'faction_clock',
    lasts_turns: 'faction_clock',
    operation_every_turns: 'faction_clock',
    operation_level_weights: 'faction_clock',
  },
  faction_archetypes: { name: null, initial_lasts_turns: 'faction_clock' },
  faction_operation_levels: {
    level: null,
    name: null,
    min_turns_between: 'faction_clock',
    on_win: CONSEQUENCES,
    on_ignored_or_lost: CONSEQUENCES,
  },
  investigation_archetypes: null,
  investigation_parameters: 'recovery_and_research',
  leads: {
    name: null,
    description: null,
    faction: null,
    required_progress: 'recovery_and_research',
    investigate_again: 'recovery_and_research',
    discovered_when: 'recovery_and_research',
    on_completion: 'recovery_and_research',
  },
  mission_archetypes: null,
  mission_site_archetypes: {
    kind: null,
    name: null,
    first_win_phrase: null,
    operation_level: 'faction_clock',
    expires_in_turns: 'faction_clock',
    combat_map: 'maps_and_team_limits',
    team_limit: 'maps_and_team_limits',
    enemies: 'number_of_enemies',
    on_win: CONSEQUENCES,
  },
  name_lists: null,
  odds_model: 'odds_of_a_mission',
  piece_kinds: 'maps_and_team_limits',
  piece_materials: 'maps_and_team_limits',
  quick_combat_grounds: 'quick_combat',
  quick_combat_model: 'quick_combat',
  ranks: null,
  recovery_parameters: 'recovery_and_research',
  scheduled_mission_sites: 'faction_clock',
  special_events: null,
  tactical_ai: 'tactical_ai',
  tactical_ai_parameters: 'tactical_ai',
  tactical_combat_parameters: 'combat',
  tactical_combat_teams: null,
  tactical_detection_parameters: 'combat',
  tactical_strain_parameters: 'combat',
  tutorial_bubbles: null,
  upgrades: {
    name: null,
    price: 'prices',
    effect: 'upgrades_and_start',
    increment: 'upgrades_and_start',
    max_acquisitions: 'upgrades_and_start',
  },
  weapon_handlings: 'equipment',
  weapons: {
    name: null,
    price: 'prices',
    unlocked_by: 'recovery_and_research',
    combat_rating: 'combat_rating',
    base_weapon_damage: 'equipment',
    shot: 'equipment',
    ammo_type: 'equipment',
  },
};

/** What a list of consequences holds by the names of its parts, e.g. `{ money: 50 }` of `[{ money: 50 }]`. */
const partsOf = (list: GroupValue | undefined): Readonly<Record<string, unknown>> =>
  Array.isArray(list) ? Object.assign({}, ...(list as readonly object[])) : {};

/**
 * To which Balance categories a change belongs: a single one, but for a list of consequences that changes the money and the
 * Panic at once. Null stands for none of them, and undefined for a value that nobody has sorted in yet.
 */
export function categoriesOf({
  group,
  path: [name = ''],
  value,
  was,
}: ValuePlace & {
  readonly value?: GroupValue | undefined;
  readonly was?: GroupValue | undefined;
}): readonly (Sorted | undefined)[] {
  const [kind = ''] = group.split('.');
  const ofKind = BY_KIND[kind];
  const own = typeof ofKind === 'object' && ofKind !== null ? ofKind[name] : ofKind;
  if (typeof own !== 'object' || own === null) {
    return [own];
  }
  const [now, before] = [partsOf(value), partsOf(was)];
  const changed = Object.keys({ ...now, ...before }).filter(
    (part) => JSON.stringify(now[part]) !== JSON.stringify(before[part]),
  );
  return [...new Set(changed.map((part) => own[part]))];
}
