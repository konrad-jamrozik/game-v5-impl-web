/**
 * TSIM, Layout, Help: what the part Pointer and keys of the Help dialog of the Tactics simulator says: that of the Combat simulator
 * V2, with the keys of the Tactics simulator, and what each tab of the Tactics panel holds.
 */
import { HELP_PARTS } from '../combat-v2/combat-model.ts';

/** TSIM, Tactics panel, Fight: the keys of the Fire teams and the Tactician marks checkboxes. */
export const FIRE_TEAMS_KEY = 'K';
export const TACTICIAN_MARKS_KEY = 'J';

const TABS_HELP =
  'Drill: the situation to set up, its Combatants, and the seed; Place puts each Combatant on its Tile. Fight: the parts of the Combat panel. Tactician: for each side, its Search Tile, its Plans with the Job of each Combatant on its way, or with Tile scores its Bounding overwatch, which Fire teams have which opponents Under fire, its Flanking, and its Pathfinder; its Fire teams, of which pressing a row selects its Combatants, and the Tactician log. Decisions: when the selected Combatant decided and decides next, and every decision of the Decision trace; pressing one shows why it settled where it did and the five Candidate Tiles it weighed best. Values: the values of the Tactical AI, of Detection, and of Strain for the next Place, Restart combat, or Restart with new seed. Combatant archetypes: what each kind of Combatant is good at, for the next Place, Restart combat, or Restart with new seed.';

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
];
