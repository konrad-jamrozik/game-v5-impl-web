/**
 * CSIM2, Help of one View switch: what the Help dialog of one View switch says in words, under the entries that the
 * View switch shows: whatever of Pointer and keys tells of the same, and, for the Task symbols, why a
 * Combatant does what it does.
 */
import { KNOWLEDGE_HELP_LINE, POV_HELP_LINE, SIGHT_HELP_LINE, STRAIN_HELP_LINE } from './combat-model.ts';
import type { SwitchId } from './view-switches.ts';

export interface HelpSection {
  readonly title: string;
  /** Paragraphs, each after its heading in bold where it has one. */
  readonly parts?: readonly { readonly heading: string | null; readonly text: string }[];
}

const words = (title: string, text: string): readonly HelpSection[] => [
  { title, parts: [{ heading: null, text }] },
];

const TASK_SYMBOLS_HELP = words(
  'Which Task a Combatant has',
  'Its Task tells how far a Combatant is with its Job: Advancing or Flanking on its way, and Overwatching or Holding on its Tile. The Job itself is shown by the button Jobs.',
);

const JOBS_HELP = words(
  'Who decides what',
  'The Tactician of a side says what each Fire team does: Search, Move up, Hold, Attack, Flank, or Fall back. Then each Combatant of the Fire team has a Job, e.g. to pin an opponent or to go round it: in a Turn-based fight the Team leader gives it, and in a Simultaneous one the Tactician does. How it does its Job, each Combatant decides by itself, e.g. from which Tile it shoots, whether it looks past a Doorway before it goes through, and when it steps back behind its cover.',
);

/** CSIM2, Help of one View switch: the sections of words of one View switch, in their order; none for most. */
export function switchHelp(id: SwitchId): readonly HelpSection[] {
  switch (id) {
    case 'taskSymbolsOn':
      return TASK_SYMBOLS_HELP;
    case 'jobsOn':
      return JOBS_HELP;
    case 'contactsOn':
      return words('What each side knows', KNOWLEDGE_HELP_LINE);
    case 'sightOf':
      return words('What the select shades', SIGHT_HELP_LINE);
    case 'povOn':
      return words('How to use it', POV_HELP_LINE);
    case 'strainBarsOn':
      return words('What a fight does to a Combatant', STRAIN_HELP_LINE);
    default:
      return [];
  }
}
