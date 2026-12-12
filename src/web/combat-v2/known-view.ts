/**
 * CSIM2, What each side knows: the Map view shows a Tactical combat as it is, or as one side knows it. Then an opponent
 * of that side that is not Spotted is shown where its Contact shows it, or not at all. Which Combatant is shown how is
 * decided here, for the figures, for what stands over and under them, and for the pointer. What a side knows comes from
 * the state, and nothing here decides it.
 */
import {
  SIDE_NAMES,
  type Side,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalContact,
} from '../../engine/index.ts';
import type { FloorPoint } from './combat-view.ts';
import type { ContactMark, FigureStrip } from './symbols.ts';

/** CSIM2, What each side knows: everything, or what one side knows. */
export type KnowledgeChoice = 'everything' | Side;

export const KNOWLEDGE_CHOICES: readonly { readonly choice: KnowledgeChoice; readonly label: string }[] = [
  { choice: 'everything', label: 'Everything' },
  { choice: 'agents', label: `What the ${SIDE_NAMES.agents} knows` },
  { choice: 'enemies', label: `What the ${SIDE_NAMES.enemies} knows` },
];

/** CSIM2, Sight: the select opens at Everything. */
export const OPENING_KNOWLEDGE_CHOICE: KnowledgeChoice = 'everything';

/** CSIM2, Sight: the I key steps through the options of the select, and the U key presses the Contacts checkbox. */
export const KNOWLEDGE_KEY = 'I';
export const CONTACTS_KEY = 'U';

export function nextKnowledgeChoice(choice: KnowledgeChoice): KnowledgeChoice {
  const at = KNOWLEDGE_CHOICES.findIndex((item) => item.choice === choice);
  return KNOWLEDGE_CHOICES[(at + 1) % KNOWLEDGE_CHOICES.length]?.choice ?? OPENING_KNOWLEDGE_CHOICE;
}

/**
 * CSIM2, What each side knows: how the Map view shows a Combatant: as it is, as the Contact shows it that the side
 * whose knowledge is shown has of it, or not at all.
 */
export type ShownAs =
  | { readonly kind: 'asItIs' }
  | { readonly kind: 'contact'; readonly contact: TacticalContact }
  | { readonly kind: 'hidden' };

const AS_IT_IS: ShownAs = { kind: 'asItIs' };
const HIDDEN: ShownAs = { kind: 'hidden' };

/**
 * CSIM2, What each side knows: how a Combatant is shown. Before Begin no side has a Contact, and both sides are placed
 * on one Map view, so every Combatant is shown as it is. One that is not Able to fight and of which the side has no
 * Contact lies where it fell.
 */
export function shownAs(
  state: Pick<TacticalCombatState, 'stage'>,
  combatant: TacticalCombatant,
  choice: KnowledgeChoice,
): ShownAs {
  if (choice === 'everything' || combatant.side === choice || state.stage === 'placement') {
    return AS_IT_IS;
  }
  if (combatant.contact !== null) {
    return { kind: 'contact', contact: combatant.contact };
  }
  return combatant.spotted || combatant.condition !== 'ableToFight' ? AS_IT_IS : HIDDEN;
}

/** Whether the Map view tells only what a side knows of a Combatant, and so not what it is about to do. */
export function isOpponentShown(
  state: Pick<TacticalCombatState, 'stage'>,
  combatant: Pick<TacticalCombatant, 'side'>,
  choice: KnowledgeChoice,
): boolean {
  return choice !== 'everything' && combatant.side !== choice && state.stage !== 'placement';
}

/**
 * CSIM2, What each side knows: the state as the pointer finds the Combatants in it: each where it is shown, one shown
 * by a Contact as Able to fight, and none that is not shown.
 */
export function stateShown(state: TacticalCombatState, choice: KnowledgeChoice): TacticalCombatState {
  if (choice === 'everything' || state.stage === 'placement') {
    return state;
  }
  return {
    ...state,
    combatants: state.combatants.flatMap((combatant): TacticalCombatant[] => {
      const shown = shownAs(state, combatant, choice);
      if (shown.kind === 'hidden') {
        return [];
      }
      return shown.kind === 'asItIs'
        ? [combatant]
        : [
            {
              ...combatant,
              tile: shown.contact.tile,
              facing: shown.contact.facing,
              kneeling: shown.contact.kneeling,
              lean: shown.contact.lean,
              healthHundredths: shown.contact.healthHundredths,
              currentArmor: shown.contact.currentArmor,
              condition: 'ableToFight',
              action: null,
            },
          ];
    }),
  };
}

/**
 * CSIM2, What each side knows: the mark of each Contact: while everything is shown, of each Contact of either side of a
 * Combatant that is not Spotted, with a line from its Tile to where that Combatant is; and while what a side knows is
 * shown, of each of its Contacts, whose figure stands under the mark. `placeOf` gives where the figure of a Combatant
 * stands.
 */
export function contactMarks(
  state: TacticalCombatState,
  choice: KnowledgeChoice,
  placeOf: (combatant: string) => FloorPoint | null,
): ContactMark[] {
  return state.combatants.flatMap((combatant): ContactMark[] => {
    const { contact, side, id } = combatant;
    if (contact === null || (choice !== 'everything' && side === choice)) {
      return [];
    }
    const figure = choice !== 'everything';
    return [
      {
        side,
        at: { x: contact.tile.x + 0.5, z: contact.tile.y + 0.5 },
        figure,
        really: figure ? null : placeOf(id),
      },
    ];
  });
}

/**
 * CSIM2, What each side knows: the bar of the Detection of a Combatant that the other side has not Spotted, which only
 * the Map view that shows everything has.
 */
export function detectionStrip(
  state: Pick<TacticalCombatState, 'stage'>,
  combatant: TacticalCombatant,
  choice: KnowledgeChoice,
): FigureStrip | null {
  return choice === 'everything' &&
    state.stage === 'fight' &&
    combatant.condition === 'ableToFight' &&
    !combatant.spotted &&
    combatant.detectionHundredths > 0
    ? { share: Math.min(1, combatant.detectionHundredths / 10_000), colour: 'sight' }
    : null;
}
