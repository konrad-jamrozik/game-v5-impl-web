/**
 * MSCR: what its Help dialog says in words: what that of the Combat simulator says, without the Map
 * editor and the Turn-based Combat mode, which no Mission has, and with what the Player knows of the Enemies.
 */
import {
  DETECTION_HELP_LINE,
  MENU_HELP,
  RUN_HELP,
  type HELP_PARTS,
} from '../tactical-combat/combat-model.ts';
import { switchHelp, type HelpSection } from '../tactical-combat/switch-help.ts';
import type { SwitchId } from '../tactical-combat/view-switches.ts';
import { WATCHING_PARTS } from '../tactics/help.ts';

type HelpPart = (typeof HELP_PARTS)[number];

const KNOWN_HELP = `While you play a Mission, the Map view, the Combat panel, and the Tactical log show only what the Agents' side knows. An Enemy stands on the Map view while they are Spotted, stands half see-through where a Contact shows them, and is not drawn while the Agents' side knows nothing of them. Once the Tactical combat has ended, everything shows. With Contacts on, a question mark stands over the Tile of each Contact. ${DETECTION_HELP_LINE}`;

/** The parts with a text of their own, by their heading. */
const OWN_TEXTS: ReadonlyMap<string, string> = new Map([
  ['What each side knows', KNOWN_HELP],
  ['Combatant menu', `${MENU_HELP} While you play a Mission, an Enemy has no menu.`],
  ['Run', RUN_HELP],
]);

/** `recordsOn`: whether Flags can be set. */
export function missionHelpParts(recordsOn: boolean): readonly HelpPart[] {
  return WATCHING_PARTS.flatMap((part): HelpPart[] =>
    part.heading === 'Phases' || (part.heading === 'Flags' && !recordsOn)
      ? []
      : [{ ...part, text: OWN_TEXTS.get(part.heading) ?? part.text }],
  );
}

/** The sections of words of one View switch. */
export function missionSwitchHelp(id: SwitchId): readonly HelpSection[] {
  return switchHelp(id, KNOWN_HELP);
}
