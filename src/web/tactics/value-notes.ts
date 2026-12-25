/**
 * TSIM, Values: what each property of the three GDRs of the Tactics values means, by its authored name, as the comment
 * beside it in the GDR file of the Game build says, for the tooltip of its field.
 */
import type { TacticalParametersKind } from '../../engine/index.ts';

const AI_NOTES: Readonly<Record<string, string>> = {
  reaction_delay:
    'from something happening to the decision it brings, with reflexes of 100; every time is in Ticks, of which a Time Unit has 10',
  unseen_reaction_delay:
    'the reaction_delay of a Combatant when the opponent who brought it stands on a Tile that does not lie in front of the Combatant',
  rethink_time: 'the longest a Combatant goes without deciding again',
  hold_radius: 'how far, in Tiles, a Holding Combatant goes from where they came to have that Task',
  open_shot_offence:
    'a Combatant who goes forward keeps their Tile and shoots where they would deal at least this much health in each Time Unit from it',
  unspotted_weight:
    'how much hitting an opponent counts where they are only thought to be, i.e. are not Spotted',
  suppression_value: 'what each point of Suppression that a shot brings counts for, as health',
  stun_weight: 'what each point of Stun that a Blast or a Blow brings counts for, as health',
  focus_bonus:
    "percent by which a target whom another Combatant of the shooter's side has a Shoot at counts for more",
  friendly_fire_weight:
    "how much the chance of a shot to hit one of the shooter's own side weighs against its Hit chance",
  expected_burns:
    'how many burns a decision counts for an opponent whom the flames of an Explosive would catch',
  cover_value:
    'what a decision counts, as health, for an opponent whose cover the Blast of an Explosive would bring down',
  open_shot_distance: 'nobody leaves for cover while an opponent this near is Open to them',
  least_explosive_tokens: 'the fewest Explosive tokens a side holds at Begin',
  combatants_per_explosive_token:
    'beyond least_explosive_tokens, a side holds one Explosive token for each 8 of its Combatants: 4 for a side of 30',
  explosive_token_time: 'how long after its Release an Explosive token comes back: 300 Time Units',
};

const DETECTION_NOTES: Readonly<Record<string, string>> = {
  certain_distance:
    'up to how many Tiles straight ahead a Combatant notices for certain an opponent of their own measure who makes a Standard step in the open',
  distance_fade: 'over how many Tiles past that the chance falls to 0: 10% less with each Tile, so 0 at 30',
  certain_angle: 'up to how many degrees to either side they notice that opponent for certain',
  angle_fade: 'over how many degrees past that the chance falls to 0: at 60, where their Line of sight ends',
  cautious_detection:
    'what a Cautious step, or none, multiplies both certain_distance and certain_angle by: 16 Tiles and 36 degrees',
  standard_detection: 'what a Standard step, or a throw, multiplies them by',
  sprint_detection: 'what a Sprint step multiplies them by: 25 Tiles and 56 degrees',
  close_distance: 'up to how many Tiles away neither the side nor cover hides anyone',
  far_distance: 'from how many Tiles away both hide in full, and evenly more from close_distance on',
  close_distance_per_perception:
    'by how many Tiles each point of perception above 100 takes close_distance farther out for cover: at a perception of 180, to 7.8',
  far_distance_per_perception: 'the same for far_distance: at a perception of 180, to 33',
  fire_noise: 'how far off, in Tiles, a Fire is heard',
  sprint_noise: 'how far off, in Tiles, a Sprint step is heard',
  standard_noise: 'how far off, in Tiles, a Standard step is heard',
  cautious_noise: 'how far off, in Tiles, a Cautious step is heard: by nobody but a neighbour',
  door_noise: 'how far off, in Tiles, a Step that opens a Door is heard at least',
  blow_noise: 'how far off, in Tiles, a Blow is heard',
  contact_time:
    'how long a side keeps a Contact of an opponent whom it neither sees nor hears: 600 Time Units',
};

/** The values by which the Tactician makes Plans. */
const PLAN_NOTES: Readonly<Record<string, string>> = {
  plan_team_size:
    'about how many Combatants a Fire team has, for which the Tactician makes one Plan: a side of 30 has 4 of them',
  plan_team_distance:
    'how far apart, in Tiles, the Goal Tiles of the Fire teams of a side lie at the most: less where the Combat map has no room for that',
  plan_spacing:
    'beyond this distance, in Tiles, another Combatant of the same side takes nothing from a place',
  plan_opponents: 'the most opponents a Plan is made against, i.e. the nearest',
  plan_places: 'how many places to shoot from are weighed for each Combatant',
  plan_caution: 'what the fall of one of its own counts against that of an opponent',
  plan_bold_caution:
    'what that comes to after plan_patience without a fight, so that a side comes on in the end',
  plan_patience: 'how long a Fire team that does not fight grows bolder: 100 Time Units',
  plan_margin:
    'how much better another Plan must be than the present one, as a share of one Combatant who falls',
  plan_wait_time: 'how long those of a Fire team wait for one another at most: 60 Time Units',
  watched_ground_weight:
    'how many Ticks longer a Step counts for each point of health that the opponents would take from the Combatant, so that a way goes round where it is watched',
  search_reach: 'how far ahead of those who cover them a Combatant goes in a search: 8 straight Steps',
  search_listen_time: 'how long a Fire team looks and listens in a search until the others go on',
  lost_contact_time:
    'how long after it was last known of an opponent a side looks for them rather than fights them',
  blind_fire_time: 'how long after it was last known of an opponent out of sight is still shot at',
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
  winded_share: 'the share of their Energy capacity at which a Winded Combatant has their breath back',
  exertion_exhaustion: 'the exhaustion that each point of Energy taken adds',
  fight_exhaustion: 'the exhaustion that each Time Unit adds: 4 in a fight of 400',
  exhaustion_free: 'the exhaustion up to which neither Energy recovery nor Maximum Morale suffers',
  recovery_loss:
    'the share of their Energy recovery that each point of exhaustion above exhaustion_free takes',
  morale_loss: 'the Maximum Morale that each point of exhaustion above exhaustion_free takes',
  collapse_exhaustion:
    'the exhaustion at which a Combatant is Incapacitated, however much health they have left',
  shot_suppression:
    'the Suppression that a shot which passes at no distance adds for each point of its damage: 28 for a Rifle',
  suppression_radius: 'the distance, in Tiles, beyond which a shot adds no Suppression',
  blast_suppression: 'the Suppression that a Blast adds at its Blast point',
  blast_reach: 'how many times the blast_radius of an Explosive the Suppression of its Blast reaches',
  suppression_fade:
    'the Suppression that a Combatant loses in each Time Unit of a Simultaneous Tactical combat: from 100 to nothing in 50',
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
  wound_morale: 'the Morale that a Combatant would lose with all their health',
  nerve_morale: 'the Morale below which a loss brings a Nerve check',
  unnerved_time: 'how long a Combatant is Unnerved, in Ticks: 150 Time Units',
  rally_morale: 'the least Morale with which a Combatant has their wits again',
  freezing_weight: 'how likely Freezing is against Fleeing and Firing wildly',
  fleeing_weight: 'how likely Fleeing is against Freezing and Firing wildly',
  firing_wildly_weight: 'how likely Firing wildly is against Freezing and Fleeing',
  blow_stun: 'the Stun of a Blow that hits',
  stun_fade: 'the Stun that a Combatant loses in each Time Unit',
  waking_share:
    'the share of their current health down to which their Stun falls before an Unconscious Combatant comes to',
};

export const VALUE_NOTES: Readonly<Record<TacticalParametersKind, Readonly<Record<string, string>>>> = {
  ai: { ...AI_NOTES, ...PLAN_NOTES },
  detection: DETECTION_NOTES,
  strain: STRAIN_NOTES,
};
