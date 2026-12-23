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
  'The Tactician makes a Plan for each Fire team, and gives each of its Combatants a Job in it: the Tile that it takes, the way there, and where it waits for the others. Its Task tells how far it is: Advancing or Flanking on its way, and Overwatching or Holding on its Tile.',
);

/** CSIM2, Help of one View switch: the sections of words of one View switch, in their order; none for most. */
export function switchHelp(id: SwitchId): readonly HelpSection[] {
  switch (id) {
    case 'taskSymbolsOn':
      return TASK_SYMBOLS_HELP;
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
