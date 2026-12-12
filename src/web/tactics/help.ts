/**
 * TSIM, Layout, Help: what the note of the Tactics simulator says: that of the Combat simulator V2, with the keys of the
 * Tactics simulator, what each tab of the Tactics panel holds, and what its marks on the Map view show.
 */
import { HELP_PARTS } from '../combat-v2/combat-model.ts';

/** TSIM, Tactics panel, Fight: the keys of the Fire teams and the Tactician marks checkboxes. */
export const FIRE_TEAMS_KEY = 'K';
export const TACTICIAN_MARKS_KEY = 'J';

const TABS_HELP =
  'Drill: the situation to set up, its Combatants, and the seed; Place puts each Combatant on its Tile. Fight: the parts of the Combat panel. Tactician: for each side, its Search Tile, its Bounding overwatch, which half of its Fire teams has the opponents Under fire, its Flanking, its Pathfinder, its Fire teams, of which pressing a row selects its Combatants, and the Tactician log. Decisions: when the selected Combatant decided and decides next, and every decision of the Decision trace; pressing one shows why it settled where it did and the five Candidate Tiles it weighed best. Values: the values of the Tactical AI, of Detection, and of Strain for the next Place or Restart combat. Combatant archetypes: what each kind of Combatant is good at, for the next Place or Restart combat.';

const MARKS_HELP =
  'Fire teams: a line from each Combatant to the Team leader of its Fire team, in its Side colour, solid for the odd Fire teams and dashed for the even ones. Tactician marks: the Tile the way left of each side leads to, outlined in its Side colour, and its Flank Tile in Warning, with a dashed line from the flanked opponent. Decision marks: the five Tiles of the pressed decision tinted by their Tile scores, its present Tile in Accent, the Tile it settled on outlined, and a line to it from where its Combatant stood.';

export const TACTICS_HELP_PARTS: readonly { readonly heading: string; readonly text: string }[] = [
  ...HELP_PARTS.map((part) =>
    part.heading === 'View'
      ? {
          ...part,
          text: part.text
            .replace('M: Map editor. ', '')
            .replace(
              'O: Go to marks.',
              `O: Go to marks. ${FIRE_TEAMS_KEY}: Fire teams. ${TACTICIAN_MARKS_KEY}: Tactician marks.`,
            ),
        }
      : part,
  ),
  { heading: 'Tactics panel', text: TABS_HELP },
  { heading: 'Marks', text: MARKS_HELP },
];
