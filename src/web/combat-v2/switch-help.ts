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
  'Their Task tells how far a Combatant is with their Job: Advancing or Flanking on their way, and Overwatching or Holding on their Tile. The Job itself is shown by the button Jobs.',
);

const JOBS_HELP = words(
  'Who decides what',
  'The Tactician of a side says what each Fire team does: Search, Move up, Hold, Attack, Flank, or Fall back. Then the Team leader gives each Combatant of the Fire team a Job, e.g. to pin an opponent or to go round them. How they do their Job, each Combatant decides by themselves, e.g. from which Tile they shoot, whether they look past a Doorway before they go through, and when they step back behind their cover.',
);

/**
 * CSIM2, Help of one View switch: the sections of words of one View switch, in their order; none for most. `known` says
 * what the screen shows of what each side knows.
 */
export function switchHelp(id: SwitchId, known: string = KNOWLEDGE_HELP_LINE): readonly HelpSection[] {
  switch (id) {
    case 'taskSymbolsOn':
      return TASK_SYMBOLS_HELP;
    case 'jobsOn':
      return JOBS_HELP;
    case 'contactsOn':
      return words('What each side knows', known);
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
