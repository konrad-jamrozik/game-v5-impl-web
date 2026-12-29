/**
 * TSIM, Layout, Help: what the part Pointer and keys of the Help dialog of the Tactics simulator says: that of the Combat
 * simulator, and what each tab of the Tactics panel holds. TSUITE: the same of the Test suite screen, on which nobody
 * places a Combatant or gives an order.
 */
import { HELP_PARTS } from '../tactical-combat/combat-model.ts';

const TABS_HELP =
  'Drill: the situation to set up, i.e. a Drill, a Tactical AI test with what must come of it, or the Cut-out of a recorded fight that the screen was opened with, its Combatants, the Combat mode, and the seed; Place puts each Combatant on their Tile. Fight: the parts of the Combat panel. Tactician: for each side, its Search Tile, the Plan of each Fire team with the Job of each of its Combatants, of which pressing one selects its Combatants, and the Tactician log of every Plan and Job that was settled. Values: the values of the Tactical AI, of Detection, and of Strain for the next Place, Restart combat, or Restart with new seed. Combatant archetypes: the level of each kind of Combatant in all their Attributes, and their Terror, for the next Place, Restart combat, or Restart with new seed. What is changed on these two tabs belongs to the Variant that is tried, which holds on every simulator.';

/** The help of the Combat simulator without the Map editor, which no other screen has. */
export const WATCHING_PARTS = HELP_PARTS.map((part) =>
  part.heading === 'View' ? { ...part, text: part.text.replace('M: Map editor. ', '') } : part,
);

export const TACTICS_HELP_PARTS: readonly { readonly heading: string; readonly text: string }[] = [
  ...WATCHING_PARTS,
  { heading: 'Tactics panel', text: TABS_HELP },
];

const SUITE_RUN_HELP =
  'Space: Play or Pause. 1 to 8: the Speeds, from 0.1× to 16×. Backquote: Pause. Period, Right arrow: +1 TU. Left arrow: −1 TU. In a Turn-based fight, Home: back to the start of the Phase, or of the one before it; End: finish the Phase at once; Slash: finish at once what the selected Combatant does next, i.e. all of their way, or one Fire, Blow, or Release. Page Up, Page Down: the fight before this one, and the next. Restart with new seed: the same test on a seed that is drawn at random, on which its fight is judged as any other but counts for no test.';

/** What only whoever places Combatants or gives orders needs. */
const STEERING_PARTS: ReadonlySet<string> = new Set(['Placement', 'Fight', 'Explosives', 'Run']);

export const SUITE_HELP_PARTS: readonly { readonly heading: string; readonly text: string }[] = [
  {
    heading: 'Tactical AI test suite',
    text: 'Each fight is played here by the same code and on the same seed as in a Test run, so it is the same fight, shot for shot. While a Variant is tried, it is that of a Test run with this Variant, and what is judged with it is kept apart.',
  },
  {
    heading: 'Tests',
    text: 'every Tactical AI test by its Test tier, then the Normal maps, each with its fights by their seeds. Pressing a fight plays it, and pressing the name of a test shows what it asks for. ✓: the fight held every Test expectation. !: it held them, with Nonsense in it. ✗: it did not hold one. ·: it is not judged yet. The mark before a name is for the whole test. Make a Test run plays every fight anew, in order, up to the first Test tier that is not passed.',
  },
  {
    heading: 'Kept Test runs',
    text: 'a whole Test run is kept in the folder under a name, e.g. t-k3f9, also one that Claude has made. The list over the tests shows what a kept one found in place of what is judged here, and its fights are played with the Variant that it was made with. Where a fight goes otherwise by now, the Fight tab says how it ended then.',
  },
  {
    heading: 'Fight',
    text: 'what came of the fight, who fell, and each Nonsense. Pressing one of these shows its moment.',
  },
  { heading: 'Tactician', text: 'what the Tactical AI has each side do.' },
  {
    heading: 'Under the Map view',
    text: 'the whole fight by its Combat rounds, with the shots of the Agents’ side above the slider and those of the Enemies’ side below it, ✕ where somebody falls, ! where there is Nonsense, and ⚑ where a Flag was set. Copy link: the address at which the game shows this fight at this moment.',
  },
  { heading: 'Run', text: SUITE_RUN_HELP },
  ...WATCHING_PARTS.filter(({ heading }) => !STEERING_PARTS.has(heading)),
];
