/**
 * TSIM, Values: what each property of the three GDRs of the Tactics values means, by its authored name, as the comment
 * beside it in the GDR file of the Game build says, for the tooltip of its field.
 */
import type { TacticalParametersKind } from '../../engine/index.ts';

const AI_NOTES: Readonly<Record<string, string>> = {
  reaction_delay:
    'from something happening to the decision or the Reaction it brings, with reflexes of 100; every time is in Ticks, of which a Time Unit has 10',
  unseen_reaction_delay:
    'the reaction_delay of a Combatant when the opponent that brought it stands on a Tile that does not lie in front of the Combatant',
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
  bound_harm_share:
    'the share of its current health that the way of a move of the Bound may cost a Combatant right after a Step: at 0.05 and a health of 30, 1.5',
  bound_patience:
    'after this long without a Step a Combatant takes a way that costs twice that share, after twice as long three times, and so on',
  firing_position_offence:
    'a Combatant that goes forward keeps its Tile and shoots where it would deal at least this much health in each Time Unit from it',
  bound_detour:
    'how much further from what the Task draws toward a move of the Bound may end, on a Sheltered Tile: 1.5 straight Steps',
  commitment_margin: 'by how much another Candidate Tile must beat the one a Combatant is on or going to',
  fall_back_health_fraction:
    'at or below this share of its health a Combatant whose Stance was not set is Falling back, while another of its side is above it',
  caution: 'how much Exposure weighs against Offence for a Combatant at full health',
  wounded_caution: 'a Combatant at half of its health is 1 + 1.5 × 0.5 = 1.75 times as cautious',
  suppressed_caution: 'a Combatant under a Suppression of 100 is 1 + 1 = 2 times as cautious as under none',
  advance_caution: 'the factor on Caution of Advancing, Bounding, Overwatching, and Flanking',
  hold_position_caution: 'the factor on Caution of Holding',
  fall_back_caution: 'the factor on Caution of Falling back',
  travel_weight: 'what each Time Unit of getting to a Candidate Tile takes from its Tile score',
  route_exposure_weight:
    'what each Time Unit under 1 of Exposure on the way to a Candidate Tile takes, times Caution',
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
  ducking_threat:
    'how much an opponent that is Ducking still counts in an Exposure, since it shoots at nobody for a while',
  unspotted_weight: 'how much hitting an opponent counts where it is only thought to be, i.e. is not Spotted',
  suppression_value: 'what each point of Suppression that a shot brings counts for, as health',
  stun_weight: 'what each point of Stun that a Blast or a Blow brings counts for, as health',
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
  flank_angle:
    'how far round from the rest of its side, in degrees, a Flank Tile lies, as seen from the flanked opponent',
  flank_reach:
    'the longest way round to a Flank Tile that Flanking Fire teams take: 75 straight Steps that no opponent sees, or 25 that one does',
  flank_time:
    'the longest a Flank Tile stands before the Flanking Fire teams give up and the other half bounds: 200 Time Units',
  flank_halt_distance:
    'the Flanking Fire teams give up once one of them sees an opponent other than the flanked one this near, in Tiles, and nearer than the flanked one',
  least_explosive_tokens: 'the fewest Explosive tokens a side holds at Begin',
  combatants_per_explosive_token:
    'beyond least_explosive_tokens, a side holds one Explosive token for each 8 of its Combatants: 4 for a side of 30',
  explosive_token_time: 'how long after its Release an Explosive token comes back: 300 Time Units',
};

const DETECTION_NOTES: Readonly<Record<string, string>> = {
  detection_rate:
    'the Detection that a Combatant which keeps still in the open gains in each Time Unit from one opponent as far off as sight goes: it is Spotted at 100, so after 34 Time Units, and at half that distance after 17',
  cautious_detection: 'what a Cautious step multiplies the Detection gained by',
  standard_detection: 'what a Standard step multiplies the Detection gained by',
  sprint_detection: 'what a Sprint step multiplies the Detection gained by',
  kneeling_detection: 'what Kneeling multiplies the Detection gained by',
  cover_detection: 'what cover multiplies the Detection gained by while Kneeling behind it',
  detection_fade:
    'the Detection that a Combatant which no opponent has in sight loses in each Time Unit: all of it in 50',
  fire_noise: 'how far off, in Tiles, a Fire is heard',
  sprint_noise: 'how far off, in Tiles, a Sprint step is heard',
  standard_noise: 'how far off, in Tiles, a Standard step is heard',
  cautious_noise: 'how far off, in Tiles, a Cautious step is heard: by nobody but a neighbour',
  door_noise: 'how far off, in Tiles, a Step that opens a Door is heard at least',
  blow_noise: 'how far off, in Tiles, a Blow is heard',
  contact_time:
    'how long a side keeps a Contact of an opponent that it neither sees nor hears: 600 Time Units',
};

const STRAIN_NOTES: Readonly<Record<string, string>> = {
  carrying_capacity: 'the weight, in kilograms, that a Combatant with a strength of 100 carries with ease',
  armor_weight: 'the weight, in kilograms, of each point of effective armor: a Ballistic vest of 20 weighs 6',
  energy_capacity: 'the Energy capacity of a Combatant with an endurance of 100',
  energy_recovery: 'the Energy that such a Combatant, rested, regains in each Time Unit',
  cautious_energy: 'the Energy of a straight Cautious step, of 6 Time Units, in which 0.96 comes back',
  standard_energy: 'the Energy of a straight Standard step, of 4 Time Units, in which 0.64 comes back',
  sprint_energy:
    'the Energy of a straight Sprint step, of 2.6 Time Units, in which 0.42 comes back: some 60 Tiles at a run before a rested Combatant is out of breath',
  throw_energy: 'the Energy of a throw',
  blow_energy: 'the Energy of a Blow',
  winded_share: 'the share of its Energy capacity at which a Winded Combatant has its breath back',
  exertion_exhaustion: 'the exhaustion that each point of Energy taken adds',
  fight_exhaustion: 'the exhaustion that each Time Unit adds: 4 in a fight of 400',
  exhaustion_free: 'the exhaustion up to which neither Energy recovery nor Maximum Morale suffers',
  recovery_loss: 'the share of its Energy recovery that each point of exhaustion above exhaustion_free takes',
  morale_loss: 'the Maximum Morale that each point of exhaustion above exhaustion_free takes',
  collapse_exhaustion:
    'the exhaustion at which a Combatant is Incapacitated, however much health it has left',
  shot_suppression:
    'the Suppression that a shot which passes at no distance adds for each point of its damage: 8.4 for a Rifle',
  suppression_radius: 'the distance, in Tiles, beyond which a shot adds no Suppression',
  blast_suppression: 'the Suppression that a Blast adds at its Blast point',
  blast_reach: 'how many times the blast_radius of an Explosive the Suppression of its Blast reaches',
  suppression_fade: 'the Suppression that a Combatant loses in each Time Unit: from 100 to nothing in 125',
  suppression_spread:
    'how much a Suppression of 100 adds to the Spread factor: at 1 the Spread is twice as wide',
  suppression_slowdown:
    'how much a Suppression of 100 adds to the Step factor: at 0.5 a Step takes half as long again',
  ducking_start: 'the Suppression at which a Combatant starts Ducking',
  ducking_end: 'the Suppression at which a Combatant ceases to be Ducking',
  fall_morale:
    'the Morale that a side loses with one of its Combatants, shared by as many as it had at Begin: 20 each on a side of 8, and 4 each on one of 40',
  fall_morale_most: 'the most of fall_morale that one Combatant loses',
  win_morale:
    'the Morale that a side gains with the fall of an opponent, shared by as many as the other side had at Begin',
  win_morale_most: 'the most of win_morale that one Combatant gains',
  wound_morale: 'the Morale that a Combatant would lose with all its health',
  nerve_morale: 'the Morale below which a loss brings a Nerve check',
  unnerved_time: 'how long a Combatant is Unnerved, in Ticks: 150 Time Units',
  rally_morale: 'the least Morale with which a Combatant has its wits again',
  freezing_weight: 'how likely Freezing is against Fleeing and Firing wildly',
  fleeing_weight: 'how likely Fleeing is against Freezing and Firing wildly',
  firing_wildly_weight: 'how likely Firing wildly is against Freezing and Fleeing',
  blow_stun: 'the Stun of a Blow that hits',
  stun_fade: 'the Stun that a Combatant loses in each Time Unit',
  waking_share:
    'the share of its current health down to which its Stun falls before an Unconscious Combatant comes to',
};

export const VALUE_NOTES: Readonly<Record<TacticalParametersKind, Readonly<Record<string, string>>>> = {
  ai: AI_NOTES,
  detection: DETECTION_NOTES,
  strain: STRAIN_NOTES,
};
