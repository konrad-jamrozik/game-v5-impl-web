/**
 * TSIM, AI values: what each property of TacticalAiParameters means, as the comment beside it in the GDR file of the
 * Game build says, for the tooltip of its field; null where that file says nothing beside it. A property that the file
 * explains only together with the one before it reads that one's note.
 */
export const AI_VALUE_NOTES: Readonly<Record<string, string | null>> = {
  reaction_delay:
    'from something happening to the decision it brings; every time is in Ticks, of which a Time Unit has 10',
  unseen_reaction_delay:
    'and when the opponent that brought it stands on a Tile that does not lie in front of the Combatant',
  rethink_time: 'the longest a Combatant goes without deciding again',
  decision_interval:
    'the least time from one decision of a side to its next, so that a side thinks for one Combatant at a time',
  tiles_per_tick:
    'how many Candidate Tiles a decision weighs in each Tick, nearest first, so that it thinks over several Ticks',
  combatants_per_tiles_per_tick:
    'a decision weighs tiles_per_tick Candidate Tiles in each Tick for each 25 Combatants of its side Able to fight, or part of them: 16 for a side of 99',
  reach_time: 'how long a Path to a Candidate Tile may take',
  fine_reach_time:
    'beyond this time of the Path, only one Tile in four is weighed, besides Sheltered Tiles and the Tile of its Go to: 6 straight Steps',
  fire_team_size:
    'the most Combatants of a Fire team: a side of 8 has 2 Fire teams of 4, and one of 99 has 25',
  team_radius:
    'how far, in Tiles, from the Tile of its Team leader the others of a Fire team weigh Tiles: at most 45 Tiles',
  hold_radius: 'how far, in Tiles, a Holding Combatant goes from where it came to have that Task',
  bounding_overwatch_distance:
    'a side starts Bounding overwatch once one of its Combatants is this near an opponent, in Tiles, and cover counts against the nearest opponent only this near',
  bound_reach: 'how far one move of a Bound may go, as the way from where the move started: 8 straight Steps',
  bound_pause: 'the least time of a Bound',
  bound_detour:
    'how much further from what the Task draws toward a move of the Bound may end, on a Sheltered Tile: 1.5 straight Steps',
  commitment_margin: 'by how much another Candidate Tile must beat the one a Combatant is on or going to',
  fall_back_health_fraction:
    'at or below this share of its effective max health a Combatant whose Stance was not set is Falling back, while another of its side is above it',
  caution: 'how much Exposure weighs against Offence for a Combatant at full health',
  wounded_caution:
    'a Combatant at half of its effective max health is 1 + 1.5 × 0.5 = 1.75 times as cautious',
  advance_caution: 'the factor of each Task on Caution',
  hold_position_caution: null,
  fall_back_caution: null,
  travel_weight: 'what each Time Unit of getting to a Candidate Tile takes from its Tile score',
  route_exposure_weight: 'and what each Time Unit under 1 of Exposure on the way takes, times Caution',
  pull_weight: 'what each Time Unit nearer to what the Task draws toward adds: 0.08 for a straight Step',
  seen_step_weight:
    'how much more each Step of the way forward counts for each opponent that would see the Tile it goes to, so that a side goes round where it is seen',
  spacing_penalty: 'for another Combatant of its side beside a Candidate Tile: 5 straight Steps of Pull',
  spacing_distance: 'beyond this distance, in Tiles, another Combatant of its side takes nothing',
  shelter_bonus:
    'what a Sheltered Tile gains: far more than the commitment_margin and the Travel of a few Steps',
  shelter_reach: 'how long a Path to cover a Combatant that keeps its Tile may take: 5 straight Steps',
  shelter_field_of_fire:
    'a Tile is a Sheltered Tile, and has a Shelter, only where a Combatant on it sees at least this share of its Approach Tiles',
  approach_distance: 'how far, in Tiles, the Approach Tiles of a Tile lie from it at most',
  field_of_fire_weight: 'what seeing every Approach Tile of a Candidate Tile adds to its Tile score',
  foresight_distance:
    'how many Tiles nearer an opponent may come before the Exposure counts what it would deal from there',
  foresight_weight:
    'how much what an opponent would deal from a few Tiles on weighs against what it deals from where it stands',
  focus_bonus: 'percent by which a target that another Combatant of its side has a Shoot at counts for more',
  friendly_fire_weight:
    'how much the chance of a shot to hit one of its own side weighs against its Hit chance',
  cautious_reach: 'a Path of at most this many Steps is made in Cautious steps, with the weapon raised',
  body_offence_share:
    'a Combatant stays Kneeling, and without a Lean, while that deals at least this share of the most it could deal on the Tile',
  expected_burns:
    'how many burns a decision counts for an opponent that the flames of an Explosive would catch',
  cover_value:
    'what a decision counts, as health, for an opponent whose cover the Blast of an Explosive would bring down',
  pinned_bounds: 'a side is Pinned when its last 4 Bounds brought it no nearer to the opponents',
  pinned_gain:
    'by how many Tiles those Bounds must have brought it nearer, on the mean, for it not to be Pinned',
  flank_angle:
    'how far round from the rest of its side, in degrees, a Flank Tile lies, as seen from the flanked opponent',
  flank_time:
    'the longest a Flank Tile stands before the Flanking Fire teams give up and the other half bounds: 200 Time Units',
  least_explosive_tokens: 'the fewest Explosive tokens a side holds at Begin',
  combatants_per_explosive_token:
    'beyond those, a side holds one Explosive token for each 8 of its Combatants: 4 for a side of 30',
  explosive_token_time: 'how long after its Release an Explosive token comes back: 300 Time Units',
};
