/**
 * TSIM, Values: the three GDRs whose values the tab shows, and what each property of them means, by its authored name, as
 * the comment beside it in the GDR file of the Game build says, for the tooltip of its field.
 */

const AI_NOTES: Readonly<Record<string, string>> = {
  reaction_delay:
    'the Reaction time of a Soldier, from something happening to the decision it brings; every time is in Ticks, of which a Time Unit has 10',
  unseen_reaction_delay:
    'the reaction_delay of a Combatant when the opponent who brought it stands on a Tile that does not lie in front of the Combatant',
  rethink_time: 'the longest a Combatant goes without deciding again',
  hold_radius: 'how far, in Tiles, a Holding Combatant goes from where they came to have that Task',
  unspotted_weight:
    'how much hitting an opponent counts where they are only thought to be, i.e. are not Spotted',
  ducking_value:
    'what it counts for, as Health, that shots bring somebody all the way to their Ducking threshold, and a part of that for a part of the way',
  stun_weight: 'what each point of Stun that a Blast or a Blow brings counts for, as Health',
  friendly_fire_weight:
    "how much the chance of a shot to hit one of the shooter's own side weighs against its Hit chance",
  expected_burns:
    'how many burns a decision counts for an opponent whom the flames of an Explosive would catch',
  cover_value:
    'what a decision counts, as Health, for an opponent whose cover the Blast of an Explosive would bring down',
  least_explosive_tokens: 'the fewest Explosive tokens a side holds at Begin',
  combatants_per_explosive_token:
    'beyond least_explosive_tokens, a side holds one Explosive token for each 8 of its Combatants: 4 for a side of 30',
  explosive_token_time: 'how long after its Release an Explosive token comes back: 300 Time Units',
};

const DETECTION_NOTES: Readonly<Record<string, string>> = {
  cautious_noticing_distance:
    'from how many Tiles away on somebody in the open is noticed who makes a Cautious step, or none, where their Stealth and the Perception of the other are equal',
  standard_noticing_distance: 'the same for a Standard step, and for a throw',
  sprint_noticing_distance: 'the same for a Sprint step',
  noticing_distance_per_level:
    'by how many Tiles each level of Perception above the Stealth of the other adds to these distances, and each below it takes off',
  certain_angle: 'up to how many degrees to either side somebody is noticed for certain',
  angle_fade: 'over how many degrees past that the chance falls to 0: at 60, where their Line of sight ends',
  close_distance: 'up to how many Tiles away neither the side nor cover hides anyone',
  side_distance: 'from how many Tiles away the side hides in full, and evenly more from close_distance on',
  hiding_distance:
    'from how many Tiles away cover hides in full from somebody with a Perception of 0, and evenly more from close_distance on',
  hiding_distance_per_level: 'how many Tiles each level of Perception adds to that: 13 Tiles for a Soldier',
  fire_noise: 'how far off, in Tiles, a Fire is heard, whoever makes it and whoever listens',
  sprint_noise:
    'how far off, in Tiles, a Sprint step is heard where the Stealth of the one and the Perception of the other are equal',
  standard_noise: 'the same for a Standard step',
  cautious_noise: 'the same for a Cautious step: heard by nobody but a neighbour',
  door_noise: 'the same for a Step that opens a Door, at least',
  blow_noise: 'the same for a Blow',
  noise_per_level:
    'by how many Tiles each level of Stealth above the Perception of the other makes that shorter, and each below it longer',
  contact_time:
    'how long a side keeps a Contact of an opponent whom it neither sees nor hears: 600 Time Units',
};

/** The values by which a side is divided into Fire teams, and by which these keep apart and go on. */
const PLAN_NOTES: Readonly<Record<string, string>> = {
  plan_team_size:
    'about how many Combatants a Fire team has, for which the Tactician makes one Plan: a side of 30 has 4 of them',
  plan_team_distance:
    'how far apart, in Tiles, the Goal Tiles of the Fire teams of a side lie at the most: less where the Combat map has no room for that',
  lost_contact_time:
    'how long after an opponent was last seen or heard a side looks for them rather than fights them',
};

const STRAIN_NOTES: Readonly<Record<string, string>> = {
  carrying_capacity:
    'the Carrying capacity of each level of Strength, in kilograms: an average new Agent 20, and a Soldier 25',
  armor_weight: 'the weight, in kilograms, of each point of effective armor: a Ballistic vest of 20 weighs 6',
  least_pace:
    'the share of their pace that is left to somebody who carries twice their Carrying capacity or more',
  energy_capacity: 'the Energy capacity of each level of Endurance',
  energy_recovery:
    'the Energy that comes back for each level of Endurance in each Time Unit without a Sprint step: a quarter of the Energy capacity in 50',
  sprint_energy: 'the Energy of a straight Sprint step: a rested Soldier has the breath for 50 of them',
  throw_energy: 'the Energy of a throw',
  blow_energy: 'the Energy of a Blow',
  winded_share: 'the share of their Energy capacity at which a Winded Combatant has their breath back',
  exertion_exhaustion: 'the exhaustion that each point of Energy taken adds',
  fight_exhaustion: 'the exhaustion that each Time Unit adds: 4 in a fight of 400',
  exhaustion_free: 'the exhaustion up to which it costs nothing',
  recovery_loss:
    'the share of their Energy recovery that each point of exhaustion above exhaustion_free takes',
  exhaustion_morale_damage:
    'the Morale damage of each point of exhaustion above exhaustion_free, as long as the exhaustion lasts',
  collapse_exhaustion:
    'the exhaustion at which a Combatant is Incapacitated, however much Health they have left',
  shot_composure_damage:
    'the Composure damage of a shot of an opponent that hits, whatever its Weapon; the 8 pellets of a Shotgun do it together',
  composure_damage_radius:
    'the distance, in Tiles, from which on a shot that passes does none, and evenly more the nearer it passes',
  blast_composure_damage: 'the Composure damage of a Blast at its Blast point',
  blast_reach: 'how many times the blast_radius of an Explosive the Composure damage of its Blast reaches',
  ducking_composure_share: 'the share of that which a shot does to a Combatant who is Ducking already',
  ducking_threshold:
    'the Ducking threshold of each level of Composure: somebody of level 3 is Ducking after two close shots at once, and a Soldier after three',
  ducking_end: 'the share of their Ducking threshold at which a Combatant ceases to be Ducking',
  composure_fade:
    'how much of their Composure damage a Combatant loses in each Time Unit of a Simultaneous Tactical combat, in percent of their Ducking threshold',
  ducking_spread: 'how much wider their Firing cone is at the Ducking threshold: at 0.5 half again as wide',
  ducking_slowdown: 'how much longer a Step takes them at the Ducking threshold',
  fall_morale_damage:
    'the Morale damage that the fall of a Combatant does to their side, shared by as many as it had at Begin: 20 each on a side of 8, and 4 each on one of 40',
  fall_morale_damage_most: 'the most of fall_morale_damage that one Combatant takes',
  win_morale_damage:
    'the Morale damage that the fall of an opponent takes off a side, shared by as many as the other side had at Begin',
  win_morale_damage_most: 'the most of win_morale_damage that it takes off one Combatant',
  wound_morale_damage: 'the Morale damage that the loss of all their Health would do to a Combatant',
  nerve_threshold:
    'the Nerve threshold of each level of Willpower, above which new Morale damage brings a Nerve check',
  unnerved_time: 'how long a Combatant is Unnerved, in Ticks: 150 Time Units',
  rally_share:
    'the most Morale damage with which a Combatant has their wits again, as a share of their Nerve threshold',
  freezing_weight: 'how likely Freezing is against Fleeing and Firing wildly',
  fleeing_weight: 'how likely Fleeing is against Freezing and Firing wildly',
  firing_wildly_weight: 'how likely Firing wildly is against Freezing and Fleeing',
  blow_stun: 'the Stun of a Blow that hits',
  stun_fade: 'the Stun that a Combatant loses in each Time Unit',
  waking_share:
    'the share of their current Health down to which their Stun falls before an Unconscious Combatant comes to',
};

/** TSIM, Values: the GDRs that the select of the tab offers. */
export const VALUES_CHOICES: readonly {
  /** The name of the group of its values. */
  readonly group: string;
  readonly label: string;
  /** What each value means, by its name. */
  readonly notes: Readonly<Record<string, string>>;
}[] = [
  { group: 'tactical_ai_parameters', label: 'Tactical AI', notes: { ...AI_NOTES, ...PLAN_NOTES } },
  { group: 'tactical_detection_parameters', label: 'Detection', notes: DETECTION_NOTES },
  { group: 'tactical_strain_parameters', label: 'Strain', notes: STRAIN_NOTES },
];
