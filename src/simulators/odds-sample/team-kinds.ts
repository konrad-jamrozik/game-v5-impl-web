/**
 * ODDS, Which teams fight: what a Player could have at some stages of a Campaign, and the kinds of teams that they could put
 * together from it. All of it is assumed from how the Campaign estimator says that a Campaign goes, and here is where it is
 * changed, e.g. after a Balance pass. How many Agents go is not said here, since each team is made as large as it has to be.
 * Nothing here reads a browser.
 */
import type { StageId, TeamKindId } from './odds-sample.ts';

/** Some Agents of a team who are all alike. */
export interface PartOfTeam {
  /** How many of them go; null for all others, whom several such parts share evenly. */
  readonly agents: number | null;
  /** Their level in each Attribute, in levels. */
  readonly level: number;
  readonly weapon: string;
  /** Null for the Fallback Armor. */
  readonly armor: string | null;
  /** How many Frag grenades each of them carries. */
  readonly grenades: number;
}

interface Stage {
  readonly name: string;
  /** How many Agents can be Deployed at once. */
  readonly transportCap: number;
  /** What a Player could have bought or taken by then, but for the knife. */
  readonly weapons: readonly string[];
  readonly armors: readonly (string | null)[];
  /** Between which levels an Agent is of whom everything is drawn. */
  readonly levels: readonly [least: number, most: number];
  /** The kinds of teams, but for those that follow from another one: `oneWeapon`, `tired`, and `drawn`. */
  readonly teams: Readonly<Partial<Record<TeamKindId, readonly PartOfTeam[]>>>;
}

const part = (
  agents: number | null,
  level: number,
  weapon: string,
  armor: string | null,
  grenades = 0,
): PartOfTeam => ({ agents, level, weapon, armor, grenades });

const STAGE: Readonly<Record<StageId, Stage>> = {
  turn20: {
    name: 'Turn 20',
    transportCap: 9,
    weapons: ['basic_pistol', 'combat_pistol'],
    armors: [null, 'padded_jacket'],
    levels: [3, 5],
    teams: {
      alike: [part(null, 4, 'combat_pistol', null)],
      elite: [part(2, 5, 'combat_pistol', null), part(null, 3, 'combat_pistol', null)],
      few: [part(null, 4.5, 'combat_pistol', 'padded_jacket')],
      crowd: [part(null, 3, 'basic_pistol', null)],
      twoWeapons: [part(null, 4, 'basic_pistol', null), part(null, 4, 'combat_pistol', null)],
      armored: [part(null, 4, 'basic_pistol', 'padded_jacket')],
    },
  },
  turn50: {
    name: 'Turn 50',
    transportCap: 16,
    weapons: ['basic_pistol', 'combat_pistol', 'rifle'],
    armors: [null, 'padded_jacket'],
    levels: [3, 6],
    teams: {
      alike: [part(null, 4.5, 'combat_pistol', 'padded_jacket', 1)],
      elite: [part(2, 6, 'rifle', 'padded_jacket', 1), part(null, 3, 'combat_pistol', null, 1)],
      few: [part(null, 5.5, 'rifle', 'padded_jacket', 1)],
      crowd: [part(null, 3, 'combat_pistol', null, 1)],
      twoWeapons: [
        part(null, 4.5, 'combat_pistol', 'padded_jacket', 1),
        part(null, 4.5, 'rifle', 'padded_jacket', 1),
      ],
      armored: [part(null, 4.5, 'basic_pistol', 'padded_jacket', 1)],
      armed: [part(null, 4.5, 'rifle', null, 1)],
      grenades: [part(null, 4.5, 'combat_pistol', 'padded_jacket', 3)],
    },
  },
  turn100: {
    name: 'Turn 100',
    transportCap: 40,
    weapons: ['combat_pistol', 'rifle', 'augmented_rifle'],
    armors: [null, 'padded_jacket', 'ballistic_vest', 'reinforced_ballistic_vest'],
    levels: [3, 7],
    teams: {
      alike: [part(null, 5, 'augmented_rifle', 'ballistic_vest', 1)],
      elite: [part(2, 7, 'augmented_rifle', 'reinforced_ballistic_vest', 1), part(null, 3, 'rifle', null, 1)],
      few: [part(null, 6.5, 'augmented_rifle', 'reinforced_ballistic_vest', 1)],
      crowd: [part(null, 3, 'rifle', null, 1)],
      twoWeapons: [
        part(null, 5, 'combat_pistol', 'ballistic_vest', 1),
        part(null, 5, 'augmented_rifle', 'ballistic_vest', 1),
      ],
      armored: [part(null, 5, 'combat_pistol', 'reinforced_ballistic_vest', 1)],
      armed: [part(null, 5, 'augmented_rifle', null, 1)],
      grenades: [part(null, 5, 'augmented_rifle', 'ballistic_vest', 4)],
    },
  },
  turn150: {
    name: 'Turn 150',
    transportCap: 64,
    weapons: ['augmented_rifle', 'machine_gun', 'laser_pistol'],
    armors: [null, 'ballistic_vest', 'reinforced_ballistic_vest', 'tactical_armor', 'battle_suit'],
    levels: [3.5, 8],
    teams: {
      alike: [part(null, 5.5, 'laser_pistol', 'tactical_armor', 1)],
      elite: [
        part(2, 8, 'laser_pistol', 'battle_suit', 2),
        part(null, 4, 'augmented_rifle', 'ballistic_vest', 1),
      ],
      few: [part(null, 7.5, 'laser_pistol', 'battle_suit', 2)],
      crowd: [part(null, 3.5, 'augmented_rifle', null, 1)],
      twoWeapons: [
        part(null, 5.5, 'machine_gun', 'tactical_armor', 1),
        part(null, 5.5, 'laser_pistol', 'tactical_armor', 1),
      ],
      armored: [part(null, 5.5, 'augmented_rifle', 'battle_suit', 1)],
      armed: [part(null, 5.5, 'laser_pistol', null, 1)],
      grenades: [part(null, 5.5, 'laser_pistol', 'tactical_armor', 4)],
    },
  },
  turn250: {
    name: 'Turn 250',
    transportCap: 80,
    weapons: ['laser_pistol', 'laser_rifle', 'augmented_laser_rifle'],
    armors: ['tactical_armor', 'battle_suit', 'reinforced_battle_suit', 'augmented_battle_suit'],
    levels: [4, 10],
    teams: {
      alike: [part(null, 7.5, 'laser_rifle', 'reinforced_battle_suit', 1)],
      elite: [
        part(4, 10, 'laser_rifle', 'augmented_battle_suit', 2),
        part(null, 5.5, 'laser_pistol', 'ballistic_vest', 1),
      ],
      few: [part(null, 9.5, 'augmented_laser_rifle', 'augmented_battle_suit', 2)],
      crowd: [part(null, 4.5, 'laser_pistol', 'ballistic_vest', 1)],
      twoWeapons: [
        part(null, 7, 'machine_gun', 'battle_suit', 1),
        part(null, 7, 'laser_rifle', 'battle_suit', 1),
      ],
      armored: [part(null, 7, 'machine_gun', 'augmented_battle_suit', 1)],
      armed: [part(null, 7, 'laser_rifle', null, 1)],
      grenades: [part(null, 7, 'laser_rifle', 'battle_suit', 4)],
    },
  },
  beyond: {
    name: 'Better than a Player can have today',
    transportCap: 80,
    weapons: ['laser_pistol', 'laser_rifle', 'augmented_laser_rifle'],
    armors: ['battle_suit', 'reinforced_battle_suit', 'augmented_battle_suit'],
    levels: [7, 12],
    teams: {
      alike: [part(null, 9, 'augmented_laser_rifle', 'augmented_battle_suit', 2)],
      elite: [
        part(6, 12, 'augmented_laser_rifle', 'augmented_battle_suit', 3),
        part(null, 7, 'laser_rifle', 'reinforced_battle_suit', 1),
      ],
      few: [part(null, 11, 'augmented_laser_rifle', 'augmented_battle_suit', 3)],
      crowd: [part(null, 6.5, 'laser_rifle', 'tactical_armor', 1)],
      twoWeapons: [
        part(null, 9, 'laser_pistol', 'reinforced_battle_suit', 1),
        part(null, 9, 'augmented_laser_rifle', 'reinforced_battle_suit', 1),
      ],
      armored: [part(null, 9, 'laser_pistol', 'augmented_battle_suit', 1)],
      armed: [part(null, 9, 'augmented_laser_rifle', null, 1)],
      grenades: [part(null, 9, 'laser_rifle', 'reinforced_battle_suit', 4)],
    },
  },
};

export const stageOf = (id: StageId): Stage => STAGE[id];

/**
 * From which stages the teams come that go to a Mission site of an operation level: mostly from those at which a Player
 * first meets such a site, and some from later on, when they still have to be won.
 */
export function stagesFor(level: number | null): readonly StageId[] {
  return level === null || level <= 2
    ? ['turn20', 'turn20', 'turn50', 'turn50', 'turn100']
    : level === 3
      ? ['turn50', 'turn50', 'turn100', 'turn100', 'turn150']
      : level === 4
        ? ['turn100', 'turn100', 'turn150', 'turn150', 'turn250']
        : ['turn150', 'turn250', 'turn250', 'beyond', 'beyond'];
}
