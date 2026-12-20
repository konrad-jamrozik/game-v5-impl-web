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
import { BAR_LOOKS, HELD_BACK_LOOKS, SYMBOL_LOOKS, timeUnitsText, type SideCommand } from './combat-model.ts';
import {
  chanceOpacity,
  shadeOpacity,
  type FloorPoint,
  type LineLook,
  type ShadedTile,
} from './combat-view.ts';
import { MAP_PALETTE } from './palette.ts';
import {
  FADED_SYMBOL,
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
  readonly tints?: readonly {
    readonly tile: TilePosition;
    readonly colour: string;
    readonly strength: number;
  }[];
  /** Tile scores: the frames of the Candidate Tiles. */
  readonly frames?: readonly TilePosition[];
  /** Sight lines, at the height of the shoulders. */
  readonly sightLines?: readonly {
    readonly from: FloorPoint;
    readonly to: FloorPoint;
    readonly look: LineLook;
  }[];
  /**
   * The lines of an Aim, or the Spread cone: from the weapon of the figure at `from`, which is raised, to `to`, and to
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
  /** Whether the Aim circles stand around the circle of the present Spread. */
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
      text: 'where every Combatant Able to fight is, and whose side it is on. The outline is seen through walls, roofs, and trees, and is as wide however far out the camera is.',
      pictures: (['agents', 'enemies'] as const).map((side) => ({
        key: side,
        caption: `${side === 'agents' ? 'Cyan' : 'Magenta'}: ${SIDE_NAMES[side]}.`,
        shows: { wide: 2, deep: 1, figures: [{ at: { x: 1, z: 0.5 }, side, outlined: true }] },
      })),
    },
  ],
};

/** The Tile score of each Tile in reach in the picture of the Tile scores; null for a Tile out of reach. */
const SHOWN_SCORES: readonly (readonly (number | null)[])[] = [
  [null, -0.3, -0.2, 0.3, 0.5, 0.9, null],
  [-0.4, -0.2, 0.2, 0.6, 1, 0.4, null],
  [-0.2, 0.1, 0.3, 0.4, 0.7, 0.3, -0.6],
  [0.1, 0.2, 0.5, 0.2, -0.2, -0.7, null],
  [null, 0.1, 0.1, -0.1, -0.5, null, null],
];
const STANDS_ON = tile(1, 3);
const TAKEN = tile(4, 1);

const tintOf = (score: number): { readonly colour: string; readonly strength: number } => ({
  colour: score > 0 ? combat.tints.positive : combat.tints.danger,
  strength: Math.abs(score),
});

/** One Tile with a tint, and a frame or an outline on it where `more` says so. */
const oneTile = (
  score: number,
  more: Pick<HelpSceneContent, 'frames' | 'outlines'> = {},
): HelpSceneContent => ({
  wide: 1,
  deep: 1,
  tints: score === 0 ? [] : [{ tile: tile(0, 0), ...tintOf(score) }],
  ...more,
});

const TILE_SCORES_ENTRY: HelpEntry = {
  heading: 'Tile scores',
  shownBy: 'tileScoresOn',
  text: 'how good each Tile in its reach is for the selected Combatant to stand on, and which of them it weighs. The Tactical AI compares Tiles by this number. The select of the Tile scores part shows one term of it in its place, e.g. Exposure.',
  pictures: [
    {
      key: 'reach',
      caption: '',
      shows: {
        wide: 7,
        deep: 5,
        figures: [{ at: at(STANDS_ON.x, STANDS_ON.y), side: 'agents' }],
        rings: [{ at: at(STANDS_ON.x, STANDS_ON.y), colour: combat.ring, thick: true }],
        tints: SHOWN_SCORES.flatMap((row, y) =>
          row.flatMap((score, x) => (score === null ? [] : [{ tile: tile(x, y), ...tintOf(score) }])),
        ),
        frames: [STANDS_ON, TAKEN, tile(3, 1), tile(4, 2), tile(2, 3), tile(4, 0)],
        outlines: [{ tile: TAKEN, colour: TEXT }],
      },
    },
  ],
  marks: [
    {
      key: 'candidate',
      shows: oneTile(0.5, { frames: [tile(0, 0)] }),
      text: 'Thin, faint white frame: a Candidate Tile, i.e. one of the few Tiles that the Combatant weighs.',
    },
    {
      key: 'taken',
      shows: oneTile(1, { frames: [tile(0, 0)], outlines: [{ tile: tile(0, 0), colour: TEXT }] }),
      text: 'Thick, bright white outline: the Candidate Tile that the Combatant would take, or keep, if it decided now.',
    },
    {
      key: 'other',
      shows: oneTile(0.9),
      text: 'No frame: the Combatant does not weigh this Tile, however green it is. Its colour is worked out for you alone.',
    },
    {
      key: 'positive',
      shows: oneTile(0.6),
      text: 'Green: the Tile score is above 0. The stronger the green, the better the Tile.',
    },
    {
      key: 'danger',
      shows: oneTile(-0.6),
      text: 'Red: the Tile score is below 0. The stronger the red, the worse the Tile.',
    },
  ],
};

const FLOOR_GROUP: HelpGroup = {
  heading: 'Marks on the floor',
  entries: [
    TILE_SCORES_ENTRY,
    {
      heading: 'Contact',
      shownBy: 'contactsOn',
      text: 'a guess. One side has not Spotted an opponent, but thinks that the opponent is here. The question mark has the colour of the opponent, not of the side that guesses.',
      pictures: [
        contactPicture(
          'enemies',
          "Red: the Agents' side thinks that this Combatant is at the question mark. The dashed line leads to where it really is.",
        ),
        contactPicture(
          'agents',
          "Green: the Enemies' side thinks that this Combatant is at the question mark. The dashed line leads to where it really is.",
        ),
        {
          key: 'known',
          caption:
            'When the Map view shows only what one side knows, a half see-through figure stands where that side thinks the opponent is. Where it really is stays hidden.',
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
      text: 'the Tiles that a Combatant sees, from where it stands and the way it faces.',
      pictures: [
        {
          key: 'one',
          caption:
            'The selected Combatant, or the one under the pointer: the stronger the purple, the likelier it notices an opponent that steps there in the open. On the strongest it always does, and on the palest never.',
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
      text: 'the Tile a Combatant goes to, and a thin line along its Path to that Tile. A Tile outlined on the way is where it waits for the others of its Plan.',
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
          'Orange: the Go to of a Combatant of the Selection, whichever its side.',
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
      text: 'who has whom in sight: a line from the selected Combatant to each Combatant of the other side that it has in sight, or that has it in sight.',
      pictures: [
        sightPicture('each', 'Thick white: each has the other in sight.'),
        sightPicture('selectedOnly', 'Thin green: only the selected Combatant has the other in sight.'),
        sightPicture(
          'otherOnly',
          'Thin dashed red: only the other has the selected Combatant in sight, so it may be shot at from where it does not look.',
        ),
      ],
    },
    {
      heading: 'Aim lines',
      shownBy: 'aimLinesOn',
      text: 'at what each Combatant aims: a line from its weapon to its Aim point, for as long as it aims. The line to either side of it shows the Spread of its weapon, i.e. how far the shot may go astray.',
      pictures: [
        aimPicture('start', 0.95, 'As the Aim starts: the Spread is wide.'),
        aimPicture('end', 0.3, 'As the Aim ends: aiming has narrowed the Spread.'),
      ],
    },
    {
      heading: 'Spread cone',
      shownBy: 'spreadConeOn',
      text: 'where the next shot of the selected Combatant may go. While it aims, that is the shot it aims. Otherwise it is a shot at the Combatant under the pointer, at the target of its Tactical order, or at the nearest one to which it has a Line of fire.',
      pictures: [
        {
          key: 'cone',
          caption:
            'The outer lines stand at the Spread, and the dashed ones at half of it, within which half the shots fall. Beside the figure stand the Spread and the Hit chance.',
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
const taskTexts = (ai: TacticalAiRules): Readonly<Record<Task, string>> => {
  const near = `within ${ai.boundingOverwatchDistance} Tiles`;
  return {
    advancing: `the Combatant goes toward the other side, together with the others of its side. With Plans: while it is on its way to the Tile of its Job. With Tile scores: from the start of the fight, until one of its side comes ${near} of an opponent that the side knows of. From then on the side goes forward in Bounding overwatch, in which its Combatants are Bounding and Overwatching by turns.`,
    bounding: `the Combatant makes one move toward the other side, to cover where it can, and then keeps that Tile until the Bound ends. Only with Tile scores: its side is in Bounding overwatch, and its half of the Fire teams makes the Bound. The odd Fire teams and the even ones take turns, and swap once each of the Bounding Combatants has made its move and raised its weapon, but no sooner than after ${timeUnitsText(ai.boundPause)} Time Units. A Combatant that has nothing to overwatch, e.g. with no opponent ${near} of it, is Bounding in either turn.`,
    overwatching:
      'the Combatant keeps its Tile with its weapon raised, and shoots at whom it can. With Plans: while it is on the Tile of its Job. With Tile scores: while its side is in Bounding overwatch, and the other half of the Fire teams makes the Bound.',
    flanking: `the Combatant goes round the side of an opponent, to where the cover of that opponent does not shelter it. With Plans: while it goes round by its Job, or by the Stance Flank. With Tile scores: another Fire team has that opponent Under fire, i.e. would see it in range, its own Fire team has no opponent Under fire, and there is a way round. At least as many Fire teams stay and shoot as go round. It ends once one of the Fire team stands on the Flank Tile, once they meet another opponent on the way, or after ${timeUnitsText(ai.flankTime)} Time Units. A Combatant that was given the Stance Flank goes round by itself, whatever the Fire teams do.`,
    holding: `the Combatant stays within ${ai.holdRadius} Tiles of the Tile that it was told to hold, or on which it came to have this Task. When: it was given the Stance Hold position. With Plans also: the Plan of its Fire team is Hold, and it is on its Tile.`,
    fallingBack: `the Combatant goes toward the Starting area of its side, or to the Tile that it was told to fall back to. When: it was given the Stance Fall back, or the Agents' side is retreating. With Tile scores also: it was given no Stance and its current health is at most ${ai.fallBackHealthFraction}% of its health, while another of its side is above that share.`,
  };
};

const HELD_BACK_TEXTS: Readonly<Record<HeldBack, string>> = {
  ducking:
    'the fire of its opponents holds the Combatant down: it kneels, keeps its head down, and neither aims nor leans out until its Suppression has fallen. This symbol and the four after it stand in place of the Task symbol.',
  freezing: 'the Combatant lost its nerve: it stays where it is with its head down.',
  fleeing: 'the Combatant lost its nerve: it runs back to the Starting area of its side.',
  firingWildly: 'the Combatant lost its nerve: it shoots at the nearest opponent as fast as it can.',
  unconscious:
    'its Stun reached its current health: the Combatant lies there, out of the fight, until it comes to.',
};

const HELD_BACK_POSES: Readonly<Record<HeldBack, HelpPose>> = {
  ducking: 'down',
  freezing: 'down',
  fleeing: 'standing',
  firingWildly: 'raised',
  unconscious: 'lying',
};

const LOOK_TEXTS: readonly { readonly pose: HelpPose; readonly caption: string }[] = [
  { pose: 'standing', caption: 'White: its weapon is lowered.' },
  { pose: 'raised', caption: 'Yellow: its weapon is raised, and it attacks no one.' },
  {
    pose: 'raised',
    caption: 'Orange: it aims at a target, fires, recovers from the shot, or strikes an opponent beside it.',
  },
];

const symbolGroup = (ai: TacticalAiRules): HelpGroup => ({
  heading: 'Symbols over a Combatant',
  entries: [
    {
      heading: 'Colour of a Task symbol',
      shownBy: 'taskSymbolsOn',
      text: 'what the Combatant does with its weapon, whatever its Task.',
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
        pictures:
          task === 'bounding'
            ? [
                {
                  key: 'toMove',
                  caption: 'Move not made',
                  shows: oneSymbol(TASK_SYMBOLS[task], colour, 1, pose),
                },
                {
                  key: 'moved',
                  caption: 'Move made',
                  shows: oneSymbol(TASK_SYMBOLS[task], colour, FADED_SYMBOL, pose),
                },
              ]
            : [{ key: task, caption: '', shows: oneSymbol(TASK_SYMBOLS[task], colour, 1, pose) }],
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
      text: 'the share of its current health that the Combatant would lose in 20 Time Units on its Tile, on average. It is counted as if every opponent that its side knows of and that has a Line of fire to it shot at it without pause, each shot taking its damage times its Hit chance, so a shot that seldom hits counts for little. An opponent that sees several Combatants of its side counts as dividing its shots among them, and one that is Ducking counts for less. Which way an opponent faces, whether its weapon is raised, and whom it really shoots at are not counted, so the Exposure is what the Combatant has to fear and no forecast. No triangle at an Exposure of 0.',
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
  energy: { share: 0.6, caption: 'Blue: its Energy, while below 90% of its Energy capacity.' },
  winded: { share: 0.12, caption: 'Red: its Energy, while it is Winded.' },
  morale: { share: 0.5, caption: 'White: its Morale, while below its Maximum Morale.' },
  suppression: { share: 0.7, caption: 'Yellow: its Suppression.' },
  stun: {
    share: 0.4,
    caption: 'Orange: its Stun, which knocks it out once the bar is full.',
  },
};

const UNDER_GROUP: HelpGroup = {
  heading: 'Under a Combatant',
  entries: [
    {
      heading: 'Health bar',
      shownBy: 'healthBarsOn',
      text: 'how much of its health the Combatant has left. The thin white bar over it is how much of its armor is left.',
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
      text: 'who each Combatant Able to fight is. While the button is off, only the selected Combatant, the one under the pointer, and those that a pressed line of the Tactical log names have their names.',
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
      text: 'the fight as the selected Combatant sees it over its weapon: how much of its target stands out of cover, and how much of that its Spread covers.',
      pictures: [
        {
          key: 'aiming',
          caption:
            'While it aims: the circle is the Spread of its shot, the dashed circle half of it, within which half the shots fall, and the cross the Aim point.',
          shows: { aiming: true },
        },
        {
          key: 'circles',
          caption:
            'While it aims with Aim circles on: the outer circle is the Spread as the Aim started, and the inner one the Spread that its first Fire will have.',
          shows: { aiming: true, circles: true },
        },
        {
          key: 'turned',
          caption: 'While it does not aim: what lies ahead of it, with no circle.',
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
  more: Partial<Pick<SideCommand, 'ai' | 'fireTeam' | 'plans' | 'retreating'>> = {},
): SideCommand => ({
  side,
  name: SIDE_NAMES[side],
  stance,
  stanceSymbol: stance === null || stance === 'mixed' ? null : STANCE_SYMBOLS[stance],
  stanceText: stance === null ? null : stance === 'mixed' ? 'Mixed Stances' : STANCE_NAMES[stance],
  ai: more.ai ?? false,
  fireTeam: more.fireTeam ?? null,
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
          key: 'bound',
          caption: 'The chevrons name the Fire teams that make the Bound.',
          shows: command('enemies', 'advance', { fireTeam: 'Odd Fire teams' }),
        },
        {
          key: 'plans',
          caption: 'At the end: the Plan of each Fire team, with its Timing.',
          shows: command('agents', 'advance', { ai: true, plans: 'Attack, Together · Search' }),
        },
        { key: 'flank', caption: 'The side is Flanking.', shows: command('enemies', 'flank') },
        {
          key: 'hold',
          caption: 'Each Combatant stays near its Tile.',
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

/** TSIM, Map view marks: a Fire team whose Combatants each have a line to its Team leader. */
const fireTeamPicture = (side: Side, dashed: boolean, caption: string): HelpPicture => ({
  key: `${side}-${dashed ? 'even' : 'odd'}`,
  caption,
  shows: {
    wide: 4,
    deep: 2,
    figures: [
      { at: at(1, 0), side },
      { at: at(3, 0), side },
      { at: at(0, 1), side },
    ],
    lines: [
      { from: at(3, 0), to: at(1, 0), colour: areas[side], dashed },
      { from: at(0, 1), to: at(1, 0), colour: areas[side], dashed },
    ],
  },
});

/** TSIM, Help: the group of the Tactics simulator. */
const tacticsGroup = (ai: TacticalAiRules): HelpGroup => ({
  heading: 'Marks of the Tactics simulator',
  entries: [
    {
      heading: 'Fire teams',
      shownBy: 'fireTeamsOn',
      text: `a line from each Combatant to the Team leader of its Fire team, in the colour of its side. The Tactician divides a side into Fire teams of at most ${ai.fireTeamSize} Combatants, which keep near their Team leader. In Bounding overwatch the odd Fire teams and the even ones make the Bound by turns, and a Fire team that has no opponent Under fire may go round one that another has.`,
      pictures: [
        fireTeamPicture('agents', false, 'Solid: an odd Fire team.'),
        fireTeamPicture('agents', true, 'Dashed: an even Fire team.'),
        fireTeamPicture('enemies', false, "Red: a Fire team of the Enemies' side."),
      ],
    },
    {
      heading: 'Tactician marks',
      shownBy: 'tacticianMarksOn',
      text: 'what the Tactician of each side settled: where the side goes forward to, and to which Tile a Fire team goes round an opponent.',
      pictures: [
        ...(['agents', 'enemies'] as const).map((side) => ({
          key: side,
          caption: `${side === 'agents' ? 'Green' : 'Red'}: the Tile the way left of the ${SIDE_NAMES[side]} leads to.`,
          shows: { wide: 4, deep: 2, outlines: [{ tile: tile(2, 0), colour: areas[side] }] },
        })),
        {
          key: 'flank',
          caption: 'Yellow: a Flank Tile, with a dashed line from the flanked opponent.',
          shows: {
            wide: 4,
            deep: 2,
            figures: [{ at: at(0, 0), side: 'enemies' }],
            lines: [{ from: at(0, 0), to: at(3, 1), colour: combat.warning, dashed: true }],
            goTos: [{ tile: tile(3, 1), colour: combat.warning }],
          },
        },
      ],
    },
    {
      heading: 'Decision marks',
      shownBy: { text: 'Shown while a decision is pressed on the Decisions tab.' },
      text: 'the decision pressed on the Decisions tab: its five Tiles, tinted by their Tile scores, green above 0 and red below.',
      pictures: [
        {
          key: 'decision',
          caption:
            'Orange marks: its present Tile. White outline: the Tile it settled on, with a line from where its Combatant stood.',
          shows: {
            wide: 5,
            deep: 3,
            tints: [
              { tile: tile(3, 0), colour: combat.tints.positive, strength: 1 },
              { tile: tile(2, 0), colour: combat.tints.positive, strength: 0.7 },
              { tile: tile(4, 1), colour: combat.tints.positive, strength: 0.4 },
              { tile: tile(1, 1), colour: combat.tints.positive, strength: 0.2 },
              { tile: tile(2, 2), colour: combat.tints.danger, strength: 0.5 },
            ],
            lines: [{ from: at(0, 2), to: at(3, 0), colour: TEXT, dashed: false }],
            outlines: [{ tile: tile(3, 0), colour: TEXT }],
            goTos: [{ tile: tile(1, 1), colour: ACCENT }],
            figures: [{ at: at(0, 2), side: 'agents' }],
          },
        },
      ],
    },
  ],
});

/**
 * CSIM2 and TSIM, Help dialog: the groups of Symbols and marks, in their order, that of the Tactics simulator first
 * where that is the screen. What they say of the Tactical AI is by the values in force.
 */
export const helpGroups = (ai: TacticalAiRules, tactics: boolean): readonly HelpGroup[] => [
  ...(tactics ? [tacticsGroup(ai)] : []),
  AROUND_GROUP,
  FLOOR_GROUP,
  LINES_GROUP,
  symbolGroup(ai),
  UNDER_GROUP,
  CORNER_GROUP,
  LINE_GROUP,
];
