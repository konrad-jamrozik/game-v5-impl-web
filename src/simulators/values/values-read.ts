/**
 * VALUES, The Test team and How well the winner is foretold: which changed values the Tactical combats of some people depend on, so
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

/** The kinds of values that no Tactical combat reads, or only through who fights and where, which its setup tells anyway. */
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
  'quick_combat_grounds',
  'quick_combat_model',
  'ranks',
  'recovery_parameters',
  'scheduled_mission_sites',
  'special_events',
  'tactical_combat_teams',
  'tutorial_bubbles',
  'upgrades',
]);
/** The kinds whose values count only where the thing is, e.g. a Weapon with whoever has it. */
const OF_THINGS: ReadonlySet<string> = new Set(['weapons', 'armors', 'explosives', 'weapon_handlings']);
/** What a thing costs and when it can be bought changes no Combat. */
const NOT_READ_OF_THINGS: ReadonlySet<string> = new Set(['price', 'ammo_type', 'unlocked_by']);

const kindOf = (group: string): string => group.split('.')[0] ?? group;

/** Which thing a group is about, by its identifier: a Weapon handling is about its Weapon. */
function thingOf({ group }: ValuePlace): string {
  const weapon = valueAt(groupsInGame(), { group, path: ['weapon'] });
  return typeof weapon === 'string' ? weapon : group.slice(group.indexOf('.') + 1);
}

/** Whether a value is one of the formula of the Combat rating, by which a side only decides when it retreats. */
export const isOfRating = ({ group, path }: ValuePlace): boolean =>
  kindOf(group) === 'combat_rating_parameters' || path[0] === 'combat_rating';

/**
 * Tells of the Tactical combats of some people, as one text, all of the changed values and of the Cheats that they can read: as
 * long as it stays the same, each of them goes the same way. With `butRating`, the formula of the Combat rating is left
 * out.
 */
export function valuesReadWith(
  { values, cheats }: Changes,
  butRating = false,
): (fighters: Fighters) => string {
  const alwaysHit = cheats?.always_hit ?? null;
  const changes = changesIn(values).filter((change) => {
    const of = kindOf(change.group);
    return !NOT_READ.has(of) && !(butRating && isOfRating(change));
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
