/**
 * TSIM, Layout, Help: what the part Pointer and keys of the Help dialog of the Tactics simulator says: that of the Combat
 * simulator V2, and what each tab of the Tactics panel holds.
 */
import { HELP_PARTS } from '../combat-v2/combat-model.ts';

const TABS_HELP =
  'Drill: the situation to set up, i.e. a Drill or a Tactical AI benchmark with what must come of it, its Combatants, the Combat mode, and the seed; Place puts each Combatant on its Tile. Fight: the parts of the Combat panel. Tactician: for each side, its Search Tile, the Plan of each Fire team with the Job of each of its Combatants, of which pressing one selects its Combatants, and the Tactician log of every Plan and Job that was settled. Values: the values of the Tactical AI, of Detection, and of Strain for the next Place, Restart combat, or Restart with new seed. Combatant archetypes: what each kind of Combatant is good at, for the next Place, Restart combat, or Restart with new seed.';

export const TACTICS_HELP_PARTS: readonly { readonly heading: string; readonly text: string }[] = [
  ...HELP_PARTS.map((part) =>
    part.heading === 'View' ? { ...part, text: part.text.replace('M: Map editor. ', '') } : part,
  ),
  { heading: 'Tactics panel', text: TABS_HELP },
];
