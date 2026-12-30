/**
 * VALUES, The Test team and How well the winner is foretold: which changed values the Combats of some people depend on, so
 * that only those are fought again, or no longer count, of which something can come out otherwise. Nothing here reads a
 * browser.
 */
import { changesIn, groupsInGame, valueAt, type ValuePlace } from '../variants/values.ts';
import type { Changes } from '../variants/variant.ts';

/** Who meets on which Combat map, by what they have. */
interface Fighters {
  readonly map: string;
  readonly people: readonly {
    readonly weapon: string;
    readonly armor: string;
    readonly explosives?: Readonly<Record<string, number>>;
  }[];
}

/** The kinds of values that no Combat reads, or only through who fights and where, which its setup tells anyway. */
const NOT_READ: ReadonlySet<string> = new Set([
  'aftermath_model',
  'agency_archetypes',
  'agent_archetypes',
  'agent_parameters',
  'attribute_parameters',
  'background_artworks',
  'basic_autopilot_ai',
  'campaign_configurations',
  'compendium_articles',
  'configuration_parameters',
  'economy_parameters',
  'ending_parameters',
  'enemy_archetypes',
  'equipment_parameters',
  'faction_activity_levels',
  'faction_archetypes',
  'faction_operation_levels',
  'investigation_archetypes',
  'investigation_parameters',
  'leads',
  'mission_archetypes',
  'mission_site_archetypes',
  'name_lists',
  'odds_model',
  'ranks',
  'recovery_parameters',
  'scheduled_mission_sites',
  'special_events',
  'tactical_combat_teams',
  'tutorial_bubbles',
  'upgrades',
]);
/**
 * The kinds that only one of the two kinds of Combat reads. A Quick combat knows nothing of the Tactical AI, of what
 * somebody notices, or of the Combat map but its ground. In turn no Tactical combat needs that, or what a Quick combat
 * reckons with.
 */
const NOT_READ_BY: Readonly<Record<'quick' | 'tactical', ReadonlySet<string>>> = {
  quick: new Set([
    'biomes',
    'combat_maps',
    'piece_kinds',
    'piece_materials',
    'tactical_ai',
    'tactical_detection_parameters',
  ]),
  tactical: new Set(['quick_combat_grounds', 'quick_combat_model']),
};
/** The kinds whose values count only where the thing is: a Weapon with whoever has it, a ground on its Combat map. */
const OF_THINGS: ReadonlySet<string> = new Set([
  'weapons',
  'armors',
  'explosives',
  'weapon_handlings',
  'quick_combat_grounds',
]);
/** What a thing costs and when it can be bought changes no Combat. */
const NOT_READ_OF_THINGS: ReadonlySet<string> = new Set(['price', 'ammo_type', 'unlocked_by']);

const kindOf = (group: string): string => group.split('.')[0] ?? group;

/** Which thing a group is about, by its identifier: a Weapon handling is about its Weapon, a ground about its Combat map. */
function thingOf({ group }: ValuePlace): string {
  const named = ['weapon', 'combat_map']
    .map((name) => valueAt(groupsInGame(), { group, path: [name] }))
    .find((id) => typeof id === 'string');
  return named ?? group.slice(group.indexOf('.') + 1);
}

/** Whether a value is one of the formula of the Combat rating, by which a side only decides when it retreats. */
const isOfRating = ({ group, path }: ValuePlace): boolean =>
  kindOf(group) === 'combat_rating_parameters' || path[0] === 'combat_rating';

/**
 * Tells of the Combats of some people, as one text, all of the changed values and of the Cheats that they can read: as
 * long as it stays the same, each of them goes the same way. With `butRating`, the formula of the Combat rating is left
 * out.
 */
export function valuesReadWith(
  { values, cheats }: Changes,
  kind: 'quick' | 'tactical',
  butRating = false,
): (fighters: Fighters) => string {
  const alwaysHit = cheats?.always_hit ?? null;
  const changes = changesIn(values).filter((change) => {
    const of = kindOf(change.group);
    return !NOT_READ.has(of) && !NOT_READ_BY[kind].has(of) && !(butRating && isOfRating(change));
  });
  return ({ map, people }) => {
    const there = new Set([
      map,
      ...people.flatMap(({ weapon, armor, explosives = {} }) => [weapon, armor, ...Object.keys(explosives)]),
    ]);
    const read = changes.filter(
      (change) =>
        !OF_THINGS.has(kindOf(change.group)) ||
        (there.has(thingOf(change)) && !NOT_READ_OF_THINGS.has(change.path[0] ?? '')),
    );
    return JSON.stringify([alwaysHit, read.map(({ group, path, value }) => [group, path, value])]);
  };
}
