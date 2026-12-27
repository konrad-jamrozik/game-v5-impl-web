/**
 * CSIM2, Help dialog: what its part Symbols and marks shows: the entries under their groups, each with pictures of the
 * mark as the Map view draws it. Nothing here draws: `HelpScene.tsx` draws a scene, by the sizes of `symbols.ts` and the
 * shapes of `combat-view.ts`, from which the Map view draws too.
 */
import {
  SIDE_NAMES,
  STANCE_NAMES,
  TASK_NAMES,
  type Side,
  type TacticalAiRules,
  type Task,
  type TilePosition,
} from '../../engine/index.ts';
import { HELD_BACK_NAMES } from './held-back.ts';
import { BAR_LOOKS, HELD_BACK_LOOKS, SYMBOL_LOOKS, TIME_LEFT_LOOK } from './combat-model.ts';
import type { SideCommand } from './commands.ts';
import {
  chanceOpacity,
  shadeOpacity,
  type FloorPoint,
  type LineLook,
  type ShadedTile,
} from './combat-view.ts';
import { MAP_PALETTE } from './palette.ts';
import {
  STANCE_SYMBOLS,
  SYMBOL_HEIGHT,
  CONTACT_HEIGHT,
  TASK_SYMBOLS,
  dangerScaleHex,
  exposureOpacity,
  healthBarHex,
  type HeldBack,
  type SymbolId,
} from './symbols.ts';
import type { SwitchId } from './view-switches.ts';

/** How the figure of a Combatant holds itself in a picture. */
export type HelpPose = 'standing' | 'raised' | 'down' | 'lying';

/** One strip under the feet of a Combatant: how full it is, its colour, and whether it is the thicker one of health. */
export interface HelpStrip {
  readonly share: number;
  readonly colour: string;
  readonly thick: boolean;
}

/** A piece of the Map view: some Tiles of floor, and what stands and lies on them, in Tiles from its back left corner. */
export interface HelpSceneContent {
  readonly wide: number;
  readonly deep: number;
  readonly figures?: readonly {
    readonly at: FloorPoint;
    readonly side: Side;
    readonly pose?: HelpPose;
    /** The figure of a Contact is half see-through. */
    readonly ghost?: boolean;
    /** Combatant outlines: whether the outline of its side runs around it. */
    readonly outlined?: boolean;
    /** Whether it is turned the other way, to the left of the picture. */
    readonly turned?: boolean;
    readonly name?: string;
    /** Plans and Jobs: the lines of text under its name, in the colour of its side. */
    readonly texts?: readonly string[];
    readonly strips?: readonly HelpStrip[];
  }[];
  readonly symbols?: readonly {
    readonly symbol: SymbolId;
    readonly at: FloorPoint;
    readonly colour: string;
    readonly opacity?: number;
    readonly height?: number;
  }[];
  readonly rings?: readonly {
    readonly at: FloorPoint;
    readonly colour: string;
    readonly thick: boolean;
  }[];
  readonly lines?: readonly {
    readonly from: FloorPoint;
    readonly to: FloorPoint;
    readonly colour: string;
    readonly dashed: boolean;
  }[];
  readonly goTos?: readonly { readonly tile: TilePosition; readonly colour: string }[];
  readonly outlines?: readonly { readonly tile: TilePosition; readonly colour: string }[];
  /** Sight lines, at the height of the shoulders. */
  readonly sightLines?: readonly {
    readonly from: FloorPoint;
    readonly to: FloorPoint;
    readonly look: LineLook;
  }[];
  /**
   * The lines of an Aim, or the Firing cone: from the weapon of the figure at `from`, which is raised, to `to`, and to
   * either side of it as far as `spread` there, in metres.
   */
  readonly aims?: readonly {
    readonly from: FloorPoint;
    readonly to: FloorPoint;
    readonly spread: number;
    readonly cone: boolean;
    /** What stands beside the figure. */
    readonly label?: string;
  }[];
  /** The shade of the Line of sight. */
  readonly shade?: readonly ShadedTile[];
}

/** The PoV view: what it shows while its Combatant aims, or while it does not. */
export interface HelpPovContent {
  readonly aiming: boolean;
  /** Whether the Aim circles stand around the circle of the present Firing cone. */
  readonly circles?: boolean;
}

export interface HelpPicture {
  readonly key: string;
  readonly caption: string;
  /** A piece of the Map view, the PoV view, or what the line above the Map view reads of one side. */
  readonly shows: HelpSceneContent | HelpPovContent | SideCommand;
}

export interface HelpEntry {
  readonly heading: string;
  /** What shows the mark: a View switch, or, for a mark that has none, a sentence that says what does. */
  readonly shownBy: SwitchId | { readonly text: string };
  readonly text: string;
  readonly pictures: readonly HelpPicture[];
  /** What each mark in the one picture is, beside it: the mark on a Tile of its own, with what it tells. */
  readonly marks?: readonly {
    readonly key: string;
    readonly shows: HelpSceneContent;
    readonly text: string;
  }[];
}

export interface HelpGroup {
  readonly heading: string;
  readonly entries: readonly HelpEntry[];
}

/** CSIM2, Help dialog: the heading of the part at the right. */
export const HELP_MARKS_TITLE = 'Symbols and marks';

const { areas, combat } = MAP_PALETTE;
const ACCENT = combat.destination;
const TEXT = MAP_PALETTE.highlight;

/** The middle of a Tile. */
const at = (x: number, y: number): FloorPoint => ({ x: x + 0.5, z: y + 0.5 });
const tile = (x: number, y: number): TilePosition => ({ x, y });

/** A picture of one Combatant of the Agents' side on a Tile, with one symbol over its head. */
const oneSymbol = (symbol: SymbolId, colour: string, opacity: number, pose: HelpPose): HelpSceneContent => ({
  wide: 2,
  deep: 1,
  figures: [{ at: { x: 1, z: 0.5 }, side: 'agents', pose }],
  symbols: [{ symbol, at: { x: 1, z: 0.5 }, colour, opacity }],
});

/** A picture of one Combatant of the Agents' side on a Tile, with strips under its feet. */
const oneBar = (strips: readonly HelpStrip[], side: Side = 'agents'): HelpSceneContent => ({
  wide: 2,
  deep: 1,
  figures: [{ at: { x: 1, z: 0.5 }, side, strips }],
});

/** CSIM2, Help dialog, Every value: a symbol or a bar that changes its colour with a value is shown at 5 values. */
const HELP_VALUES = [0, 25, 50, 75, 100] as const;

const contactPicture = (side: Side, caption: string): HelpPicture => ({
  key: side,
  caption,
  shows: {
    wide: 4,
    deep: 2,
    figures: [{ at: at(3, 1), side }],
    symbols: [{ symbol: 'question', at: at(0, 0), colour: areas[side], height: CONTACT_HEIGHT }],
    rings: [{ at: at(0, 0), colour: areas[side], thick: false }],
    lines: [{ from: at(0, 0), to: at(3, 1), colour: areas[side], dashed: true }],
  },
});

/** The Detection chance on each Tile of the picture of the Line of sight of one Combatant; null where it sees none. */
const SHOWN_CHANCES: readonly (readonly (number | null)[])[] = [
  [null, null, 100, 50, 10, 0],
  [100, 100, 100, 100, 60, 20],
  [null, null, 100, 50, 10, 0],
];

/** How many Combatants have each Tile of the picture of the Line of sight of a side in sight. */
const SHOWN_COUNTS: readonly (readonly number[])[] = [
  [1, 1, 1, 1, 1, 1],
  [0, 1, 2, 2, 2, 2],
  [1, 1, 1, 1, 1, 1],
];

const goToPicture = (
  key: string,
  side: Side,
  markColour: string,
  selected: boolean,
  caption: string,
): HelpPicture => ({
  key,
  caption,
  shows: {
    wide: 4,
    deep: 2,
    figures: [{ at: at(0, 0), side }],
    rings: selected ? [{ at: at(0, 0), colour: combat.ring, thick: true }] : [],
    lines: [
      { from: at(0, 0), to: at(1, 1), colour: areas[side], dashed: false },
      { from: at(1, 1), to: at(3, 1), colour: areas[side], dashed: false },
    ],
    goTos: [{ tile: tile(3, 1), colour: markColour }],
  },
});

const AROUND_GROUP: HelpGroup = {
  heading: 'Around a Combatant',
  entries: [
    {
      heading: 'Combatant outlines',
      shownBy: 'outlinesOn',
      text: 'where every Combatant Able to fight is, and whose side they are on. The outline is seen through walls, roofs, and trees, and is as wide however far out the camera is.',
      pictures: (['agents', 'enemies'] as const).map((side) => ({
        key: side,
        caption: `${side === 'agents' ? 'Cyan' : 'Magenta'}: ${SIDE_NAMES[side]}.`,
        shows: { wide: 2, deep: 1, figures: [{ at: { x: 1, z: 0.5 }, side, outlined: true }] },
      })),
    },
  ],
};

const FLOOR_GROUP: HelpGroup = {
  heading: 'Marks on the floor',
  entries: [
    {
      heading: 'Contact',
      shownBy: 'contactsOn',
      text: 'a guess. One side has not Spotted an opponent, but thinks that the opponent is here. The question mark has the colour of the opponent, not of the side that guesses.',
      pictures: [
        contactPicture(
          'enemies',
          "Red: the Agents' side thinks that this Combatant is at the question mark. The dashed line leads to where they really are.",
        ),
        contactPicture(
          'agents',
          "Green: the Enemies' side thinks that this Combatant is at the question mark. The dashed line leads to where they really are.",
        ),
        {
          key: 'known',
          caption:
            'When the Map view shows only what one side knows, a half see-through figure stands where that side thinks the opponent is. Where they really are stays hidden.',
          shows: {
            wide: 4,
            deep: 2,
            figures: [{ at: { x: 2, z: 1 }, side: 'enemies', ghost: true }],
            symbols: [
              { symbol: 'question', at: { x: 2, z: 1 }, colour: areas.enemies, height: SYMBOL_HEIGHT },
            ],
          },
        },
      ],
    },
    {
      heading: 'Line of sight',
      shownBy: 'sightOf',
      text: 'the Tiles that a Combatant sees, from where they stand and the way they face.',
      pictures: [
        {
          key: 'one',
          caption:
            'The selected Combatant, or the one under the pointer: the stronger the purple, the likelier they notice an opponent who steps there in the open. On the strongest they always do, and on the palest never.',
          shows: {
            wide: 6,
            deep: 3,
            figures: [{ at: at(0, 1), side: 'agents' }],
            shade: SHOWN_CHANCES.flatMap((row, y) =>
              row.flatMap((chance, x) =>
                chance === null ? [] : [{ tile: tile(x, y), opacity: chanceOpacity(chance) }],
              ),
            ),
          },
        },
        {
          key: 'side',
          caption: 'A whole side: the stronger the purple, the more of its Combatants see the Tile.',
          shows: {
            wide: 6,
            deep: 3,
            figures: [
              { at: at(0, 0), side: 'agents' },
              { at: at(0, 2), side: 'agents' },
            ],
            shade: SHOWN_COUNTS.flatMap((row, y) =>
              row.flatMap((count, x) =>
                count === 0 ? [] : [{ tile: tile(x, y), opacity: shadeOpacity(count) }],
              ),
            ),
          },
        },
      ],
    },
    {
      heading: 'Go to marks',
      shownBy: 'goToMarksOn',
      text: 'the Tile a Combatant goes to, and a thin line along their Path to that Tile.',
      pictures: [
        goToPicture(
          'agents',
          'agents',
          areas.agents,
          false,
          "Green: the Go to of a Combatant of the Agents' side.",
        ),
        goToPicture(
          'enemies',
          'enemies',
          areas.enemies,
          false,
          "Red: the Go to of a Combatant of the Enemies' side.",
        ),
        goToPicture(
          'selection',
          'agents',
          ACCENT,
          true,
          'Orange: the Go to of a Combatant of the Selection, whichever their side.',
        ),
      ],
    },
    {
      heading: 'Selection',
      shownBy: { text: 'Always shown.' },
      text: 'a ring on the floor under each Combatant of the Selection, which an order by pointer goes to.',
      pictures: [
        {
          key: 'selected',
          caption: 'The selected Combatant',
          shows: {
            ...oneBar([]),
            rings: [{ at: { x: 1, z: 0.5 }, colour: combat.ring, thick: true }],
          },
        },
        {
          key: 'other',
          caption: 'Another Combatant of the Selection',
          shows: {
            ...oneBar([]),
            rings: [{ at: { x: 1, z: 0.5 }, colour: combat.ring, thick: false }],
          },
        },
        { key: 'none', caption: 'Not in the Selection', shows: oneBar([]) },
      ],
    },
  ],
};

/** A picture of the selected Combatant and one of the other side, with the Sight line between them. */
const sightPicture = (look: LineLook, caption: string): HelpPicture => ({
  key: look,
  caption,
  shows: {
    wide: 4,
    deep: 1,
    figures: [
      { at: at(0, 0), side: 'agents', pose: 'raised', turned: look === 'otherOnly' },
      { at: at(3, 0), side: 'enemies', pose: 'raised', turned: look !== 'selectedOnly' },
    ],
    rings: [{ at: at(0, 0), colour: combat.ring, thick: true }],
    sightLines: [{ from: at(0, 0), to: at(3, 0), look }],
  },
});

const aimPicture = (key: string, spread: number, caption: string): HelpPicture => ({
  key,
  caption,
  shows: {
    wide: 5,
    deep: 2,
    figures: [
      { at: { x: 0.5, z: 1 }, side: 'agents', pose: 'raised' },
      { at: { x: 4.4, z: 1 }, side: 'enemies', pose: 'raised', turned: true },
    ],
    aims: [{ from: { x: 0.5, z: 1 }, to: { x: 4.4, z: 1 }, spread, cone: false }],
  },
});

const LINES_GROUP: HelpGroup = {
  heading: 'Lines from a Combatant',
  entries: [
    {
      heading: 'Sight lines',
      shownBy: 'sightLinesOn',
      text: 'who has whom in sight: a line from the selected Combatant to each Combatant of the other side whom they have in sight, or who has them in sight.',
      pictures: [
        sightPicture('each', 'Thick white: each has the other in sight.'),
        sightPicture('selectedOnly', 'Thin green: only the selected Combatant has the other in sight.'),
        sightPicture(
          'otherOnly',
          'Thin dashed red: only the other has the selected Combatant in sight, so the selected Combatant may be shot at from where they do not look.',
        ),
      ],
    },
    {
      heading: 'Aim lines',
      shownBy: 'aimLinesOn',
      text: 'at what each Combatant aims: a line from their weapon to their Aim point, for as long as they aim. The line to either side of it shows their Firing cone, i.e. how far the shot may go astray.',
      pictures: [
        aimPicture('start', 0.95, 'As the Aim starts: the Firing cone is wide.'),
        aimPicture('end', 0.3, 'As the Aim ends: aiming has narrowed the Firing cone.'),
      ],
    },
    {
      heading: 'Firing cone',
      shownBy: 'spreadConeOn',
      text: 'where the next shot of the selected Combatant may go. While they aim, that is the shot they aim. Otherwise it is a shot at the Combatant under the pointer, at the target of their Tactical order, or at the nearest one to whom they have a Line of fire.',
      pictures: [
        {
          key: 'cone',
          caption:
            'The outer lines stand at its edges, and the dashed ones at half of it, within which half the shots fall. Beside the figure stand its angle and the Hit chance.',
          shows: {
            wide: 5,
            deep: 2,
            figures: [
              { at: { x: 0.5, z: 1 }, side: 'agents', pose: 'raised' },
              { at: { x: 4.4, z: 1 }, side: 'enemies', pose: 'raised', turned: true },
            ],
            rings: [{ at: { x: 0.5, z: 1 }, colour: combat.ring, thick: true }],
            aims: [
              {
                from: { x: 0.5, z: 1 },
                to: { x: 4.4, z: 1 },
                spread: 0.6,
                cone: true,
                label: '7.8° · 26.6%',
              },
            ],
          },
        },
      ],
    },
  ],
};

/** What each Task is and when a Combatant has it, by the values of the Tactical AI in force. */
const taskTexts = (ai: TacticalAiRules): Readonly<Record<Task, string>> => ({
  advancing:
    'the Combatant goes toward the other side, together with the others of their Fire team. When: they are on their way to the Tile of their Job.',
  overwatching:
    'the Combatant keeps their Tile with their weapon raised, and shoots at whom they can. When: they are on the Tile of their Job.',
  flanking:
    'the Combatant goes round the side of an opponent, to where the cover of that opponent does not shelter them. When: the Combatant goes round by their Job, or by the Stance Flank.',
  holding: `the Combatant stays within ${ai.holdRadius} Tiles of the Tile that they were told to hold, or on which they came to have this Task. When: they were given the Stance Hold position, or the Plan of their Fire team is Hold and they are on their Tile.`,
  fallingBack:
    "the Combatant goes toward the Starting area of their side, or to the Tile that they were told to fall back to. When: they were given the Stance Fall back, or the Agents' side is retreating.",
});

const HELD_BACK_TEXTS: Readonly<Record<HeldBack, string>> = {
  ducking:
    'the fire of their opponents holds the Combatant down: they kneel, keep their head down, and neither aim nor lean out until enough of their Composure damage has faded. In a Turn-based Tactical combat they stay down until they do something in a Phase of their side: their Time left is gone, so they make no Reaction shot, and that Phase gives them less time. This symbol and the five after it stand in place of the Task symbol.',
  reloading:
    'the Combatant fills the Magazine of their weapon again, and shoots at nobody until that is done. How long it takes depends on the weapon.',
  freezing: 'the Combatant lost their nerve: they stay where they are with their head down.',
  fleeing: 'the Combatant lost their nerve: they run back to the Starting area of their side.',
  firingWildly: 'the Combatant lost their nerve: they shoot at the nearest opponent as fast as they can.',
  unconscious:
    'their Stun reached their current Health: the Combatant lies there, out of the fight, until they come to.',
};

const HELD_BACK_POSES: Readonly<Record<HeldBack, HelpPose>> = {
  ducking: 'down',
  reloading: 'standing',
  freezing: 'down',
  fleeing: 'standing',
  firingWildly: 'raised',
  unconscious: 'lying',
};

const LOOK_TEXTS: readonly { readonly pose: HelpPose; readonly caption: string }[] = [
  { pose: 'standing', caption: 'White: their weapon is lowered.' },
  { pose: 'raised', caption: 'Yellow: their weapon is raised or at the hip, and they attack no one.' },
  {
    pose: 'raised',
    caption: 'Orange: they aim at a target, fire, recover from the shot, or strike an opponent beside them.',
  },
];

const symbolGroup = (ai: TacticalAiRules): HelpGroup => ({
  heading: 'Symbols over a Combatant',
  entries: [
    {
      heading: 'Colour of a Task symbol',
      shownBy: 'taskSymbolsOn',
      text: 'what the Combatant does with their weapon, whatever their Task.',
      pictures: SYMBOL_LOOKS.slice(0, LOOK_TEXTS.length).map((look, index) => ({
        key: look.key,
        caption: LOOK_TEXTS[index]?.caption ?? look.name,
        shows: oneSymbol(look.symbol, look.colour, look.opacity, LOOK_TEXTS[index]?.pose ?? 'standing'),
      })),
    },
    ...Object.entries(taskTexts(ai)).map(([name, text]): HelpEntry => {
      const task = name as Task;
      const pose = task === 'overwatching' ? 'raised' : 'standing';
      const colour = task === 'overwatching' ? combat.warning : TEXT;
      return {
        heading: TASK_NAMES[task],
        shownBy: 'taskSymbolsOn',
        text,
        pictures: [{ key: task, caption: '', shows: oneSymbol(TASK_SYMBOLS[task], colour, 1, pose) }],
      };
    }),
    ...HELD_BACK_LOOKS.map((look): HelpEntry => {
      const held = look.key as HeldBack;
      return {
        heading: HELD_BACK_NAMES[held],
        shownBy: 'taskSymbolsOn',
        text: HELD_BACK_TEXTS[held],
        pictures: [
          { key: held, caption: '', shows: oneSymbol(look.symbol, look.colour, 1, HELD_BACK_POSES[held]) },
        ],
      };
    }),
    {
      heading: 'Exposure',
      shownBy: 'exposureSymbolsOn',
      text: 'the share of their current Health that the Combatant would lose in 20 Time Units on their Tile, on average. It is counted as if every opponent whom their side knows of and who has a Line of fire to them shot at them without pause, each shot taking its damage times its Hit chance, so a shot that seldom hits counts for little. An opponent who sees several Combatants of that side counts as dividing their shots among them, and one who is Ducking does not count, since they shoot at nobody for a while. Which way an opponent faces, whether their weapon is raised, and whom they really shoot at are not counted, so the Exposure is what the Combatant has to fear and no forecast. No triangle at an Exposure of 0.',
      pictures: HELP_VALUES.map((severity) => ({
        key: String(severity),
        caption: `${severity}%`,
        shows: oneSymbol('triangle', dangerScaleHex(severity), exposureOpacity(severity), 'standing'),
      })),
    },
  ],
});

/** What each Strain bar is the share of, by the key of its look, and how full its picture shows it. */
const STRAIN_TEXTS: Readonly<Record<string, { readonly share: number; readonly caption: string }>> = {
  energy: { share: 0.6, caption: 'Blue: their Energy, while below 90% of their Energy capacity.' },
  winded: { share: 0.12, caption: 'Red: their Energy, while they are Winded.' },
  morale: {
    share: 0.5,
    caption: 'White: their Morale damage, which may cost them their nerve once the bar is full.',
  },
  composure: {
    share: 0.7,
    caption: 'Yellow: their Composure damage, which has them Ducking once the bar is full.',
  },
  stun: {
    share: 0.4,
    caption: 'Orange: their Stun, which knocks them out once the bar is full.',
  },
};

const UNDER_GROUP: HelpGroup = {
  heading: 'Under a Combatant',
  entries: [
    {
      heading: 'Health bar',
      shownBy: 'healthBarsOn',
      text: 'how much of their Health the Combatant has left. The thin white bar over it is how much of their armor is left.',
      pictures: HELP_VALUES.map((health) => ({
        key: String(health),
        caption: `${health}%`,
        shows: oneBar([
          { share: health / 100, colour: combat.flash.armor, thick: false },
          { share: health / 100, colour: healthBarHex(health / 100), thick: true },
        ]),
      })),
    },
    {
      heading: TIME_LEFT_LOOK.name,
      shownBy: 'healthBarsOn',
      text: 'in a Turn-based Tactical combat, a thin green bar below the Health bar: how much of a Phase the Combatant has left, to act with in their own Phase, and for Reaction shots in that of the other side.',
      pictures: HELP_VALUES.map((left) => ({
        key: String(left),
        caption: `${left}%`,
        shows: oneBar([
          { share: 1, colour: healthBarHex(1), thick: true },
          { share: left / 100, colour: TIME_LEFT_LOOK.colour, thick: false },
        ]),
      })),
    },
    {
      heading: 'Strain bars',
      shownBy: 'strainBarsOn',
      text: 'thin bars below the Health bar, each only while it tells something.',
      pictures: BAR_LOOKS.map((bar) => ({
        key: bar.key,
        caption: STRAIN_TEXTS[bar.key]?.caption ?? bar.name,
        shows: oneBar([
          { share: 1, colour: healthBarHex(1), thick: true },
          { share: STRAIN_TEXTS[bar.key]?.share ?? 0.5, colour: bar.colour, thick: false },
        ]),
      })),
    },
    {
      heading: 'Names',
      shownBy: 'namesOn',
      text: 'who each Combatant Able to fight is. While the button is off, only the selected Combatant, the one under the pointer, and those whom a pressed line of the Tactical log names have their names.',
      pictures: [
        {
          key: 'name',
          caption: '',
          shows: {
            wide: 2,
            deep: 1,
            figures: [
              {
                at: { x: 1, z: 0.5 },
                side: 'agents',
                strips: [{ share: 0.8, colour: healthBarHex(0.8), thick: true }],
                name: 'Agent 3',
              },
            ],
          },
        },
      ],
    },
  ],
};

const CORNER_GROUP: HelpGroup = {
  heading: 'Over a corner of the Map view',
  entries: [
    {
      heading: 'PoV view',
      shownBy: 'povOn',
      text: 'the fight as the selected Combatant sees it over their weapon: how much of their target stands out of cover, and how much of that their Firing cone covers.',
      pictures: [
        {
          key: 'aiming',
          caption:
            'While they aim: the circle is the Firing cone of their shot, the dashed circle half of it, within which half the shots fall, and the cross the Aim point.',
          shows: { aiming: true },
        },
        {
          key: 'circles',
          caption:
            'While they aim with Aim circles on: the outer circle is the Firing cone as the Aim started, and the inner one the Firing cone that its first Fire will have.',
          shows: { aiming: true, circles: true },
        },
        {
          key: 'turned',
          caption: 'While they do not aim: what lies ahead of them, with no circle.',
          shows: { aiming: false },
        },
      ],
    },
  ],
};

/** What the line above the Map view reads of a side in a picture. */
const command = (
  side: Side,
  stance: SideCommand['stance'],
  more: Partial<Pick<SideCommand, 'ai' | 'plans' | 'retreating'>> = {},
): SideCommand => ({
  side,
  name: SIDE_NAMES[side],
  stance,
  stanceSymbol: stance === null || stance === 'mixed' ? null : STANCE_SYMBOLS[stance],
  stanceText: stance === null ? null : stance === 'mixed' ? 'Mixed Stances' : STANCE_NAMES[stance],
  ai: more.ai ?? false,
  plans: more.plans ?? null,
  retreating: more.retreating ?? false,
});

const LINE_GROUP: HelpGroup = {
  heading: 'Above the Map view',
  entries: [
    {
      heading: 'Line above the Map view',
      shownBy: { text: 'Always shown in the fight and at its end.' },
      text: 'what each side as a whole is commanded to do: the name of the side in its colour, and the Stance of its Combatants.',
      pictures: [
        {
          key: 'advance',
          caption: 'AI: the Tactical AI chooses the Stance.',
          shows: command('agents', 'advance', { ai: true }),
        },
        {
          key: 'plans',
          caption: 'At the end: the Plan of each Fire team.',
          shows: command('agents', 'advance', {
            ai: true,
            plans: 'Fire team 1: Attack · Fire teams 2, 3: Flank left',
          }),
        },
        { key: 'flank', caption: 'The side is Flanking.', shows: command('enemies', 'flank') },
        {
          key: 'hold',
          caption: 'Each Combatant stays near their Tile.',
          shows: command('enemies', 'holdPosition'),
        },
        {
          key: 'fallBack',
          caption: "The Agents' side is retreating.",
          shows: command('agents', 'fallBack', { retreating: true }),
        },
        {
          key: 'mixed',
          caption: 'Its Combatants have different Stances.',
          shows: command('agents', 'mixed'),
        },
      ],
    },
  ],
};

/** Plans and Jobs: what the Tactical AI has the Combatants do. */
const COMMANDS_GROUP: HelpGroup = {
  heading: 'Plans and Jobs',
  entries: [
    {
      heading: 'Jobs',
      shownBy: 'jobsOn',
      text: 'what each Combatant is there for, under them, and under the Team leader of a Fire team, after a star, what the whole Fire team does. A dashed line leads from one who pins an opponent to that opponent, and a line from one who goes round an opponent along their way to the Tile outlined at its end.',
      pictures: [
        {
          key: 'pins',
          caption: 'The Team leader of Fire team 1 pins an opponent, so that others can go round them.',
          shows: {
            wide: 4,
            deep: 3,
            figures: [
              {
                at: at(1, 2),
                side: 'agents',
                pose: 'raised',
                name: 'Agent 1',
                texts: ['pins', '★ Fire team 1: Attack'],
              },
              { at: at(3, 0), side: 'enemies', turned: true },
            ],
            lines: [{ from: at(1, 2), to: at(3, 0), colour: areas.agents, dashed: true }],
          },
        },
        {
          key: 'goesRound',
          caption: 'One who goes round an opponent, with the way they still have before them.',
          shows: {
            wide: 4,
            deep: 3,
            figures: [
              { at: at(0, 2), side: 'agents', name: 'Agent 2', texts: ['goes round'] },
              { at: at(2, 0), side: 'enemies', turned: true },
            ],
            lines: [
              { from: at(0, 2), to: at(3, 2), colour: areas.agents, dashed: false },
              { from: at(3, 2), to: at(3, 0), colour: areas.agents, dashed: false },
            ],
            outlines: [{ tile: tile(3, 0), colour: areas.agents }],
          },
        },
      ],
    },
    {
      heading: 'Fire teams',
      shownBy: 'fireTeamsOn',
      text: 'a line from each Combatant to the Team leader of their Fire team, in the colour of their side. The Tactician divides a side into Fire teams, and makes a Plan for each.',
      pictures: (['agents', 'enemies'] as const).map((side) => ({
        key: side,
        caption: `${side === 'agents' ? 'Green' : 'Red'}: a Fire team of the ${SIDE_NAMES[side]}.`,
        shows: {
          wide: 4,
          deep: 2,
          figures: [
            { at: at(1, 0), side },
            { at: at(3, 0), side },
            { at: at(0, 1), side },
          ],
          lines: [
            { from: at(3, 0), to: at(1, 0), colour: areas[side], dashed: false },
            { from: at(0, 1), to: at(1, 0), colour: areas[side], dashed: false },
          ],
        },
      })),
    },
    {
      heading: 'Tactician marks',
      shownBy: 'tacticianMarksOn',
      text: 'where the Tactician of each side sends its Fire teams while they have nobody to fight: the Goal Tile of each of them, and the Search Tile of a side that searches.',
      pictures: (['agents', 'enemies'] as const).map((side) => ({
        key: side,
        caption: `${side === 'agents' ? 'Green' : 'Red'}: a Goal Tile or the Search Tile of the ${SIDE_NAMES[side]}.`,
        shows: { wide: 4, deep: 2, outlines: [{ tile: tile(2, 0), colour: areas[side] }] },
      })),
    },
  ],
};

/**
 * CSIM2 and TSIM, Help dialog: the groups of Symbols and marks, in their order. What they say of the Tactical AI is by
 * the values in force.
 */
export const helpGroups = (ai: TacticalAiRules): readonly HelpGroup[] => [
  AROUND_GROUP,
  FLOOR_GROUP,
  LINES_GROUP,
  symbolGroup(ai),
  UNDER_GROUP,
  COMMANDS_GROUP,
  CORNER_GROUP,
  LINE_GROUP,
];
