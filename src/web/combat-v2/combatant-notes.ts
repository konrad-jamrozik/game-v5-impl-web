/**
 * CSIM2, Combatant menu: what the menu of a Combatant tells of them besides opening their PoV view: what they do at the
 * moment, what they carry, what holds them back or wears them down, and, in a Turn-based Tactical combat, all that they do with the Time left that the
 * last Phase of their side gave them.
 */
import {
  FACING_NAMES,
  SHOT_TYPE_NAMES,
  STEP_TYPE_NAMES,
  isDucking,
  type PhaseAction,
  type TacticalAction,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalStrain,
} from '../../engine/index.ts';
import {
  ableToFight,
  conditionLine,
  doingLine,
  explosiveText,
  hundredthsText,
  magazineText,
  nameOf,
  phaseText,
  tileName,
  timeLeftOfWholeLine,
  timeUnitsText,
} from './combat-model.ts';
import { jobLine, jobOf, jobText } from './commands.ts';
import { HELD_BACK_NAMES, stunShare } from './held-back.ts';

/** What the fight does to a Combatant at the moment: its name with its value, what that changes, and what it is. */
export interface CombatantEffect {
  readonly key: string;
  readonly name: string;
  readonly tone: 'bad' | 'warning' | 'plain';
  /** What it changes for the Combatant, in a few words. */
  readonly does: string;
  /** The tooltip. */
  readonly explain: string;
}

/** What a Combatant does at the moment, and how far they are with it. */
export interface DoingNotes {
  /** E.g. "Aims at Enemy 2, Snap shot" or "Refills their Magazine". */
  readonly text: string;
  /** How much of the Tactical action has passed, e.g. "17 / 30 Ticks"; null for one who waits. */
  readonly passed: string | null;
}

/** One line of the menu that names a thing and what it is, e.g. "Weapon" and "Rifle". */
export interface NamedLine {
  readonly key: string;
  readonly name: string;
  readonly value: string;
  readonly warns: boolean;
  /** The tooltip; none where the line says it all. */
  readonly explain: string | undefined;
}

/** How far a line of the Phase has come. */
export type Progress = 'done' | 'underWay' | 'toCome';

export const PROGRESS_MARKS: Readonly<Record<Progress, { readonly mark: string; readonly name: string }>> = {
  done: { mark: '✓', name: 'Done' },
  underWay: { mark: '▸', name: 'Under way' },
  toCome: { mark: '○', name: 'Still to come' },
};

/** One line of what a Combatant does in a Phase: a Tactical action, a whole Volley, or several Steps in a row. */
export interface PhaseLine {
  readonly key: string;
  readonly progress: Progress;
  readonly text: string;
  /** What it takes of the Time left, e.g. "25 TU". */
  readonly cost: string;
}

export interface PhaseNotes {
  /** The last Phase of the side of the Combatant, e.g. "Combat round 3 · Agents' phase". */
  readonly heading: string;
  /** How much of what they do in it is done, e.g. "20 of 32.5 TU done"; null while there is nothing. */
  readonly spent: string | null;
  readonly lines: readonly PhaseLine[];
  /** What stands in place of the lines while there are none. */
  readonly none: string | null;
  /** E.g. "Time left 12.6 / 50 TU"; null for one that is not Able to fight. */
  readonly timeLeft: string | null;
}

/** A Magazine is worth a warning once it holds no more than one part in so many of what it can hold. */
const LOW_MAGAZINE = 4;

const percent = (part: number, whole: number): number => (whole <= 0 ? 0 : Math.floor((100 * part) / whole));

const UNNERVED_NOTES = {
  freezing: 'Unnerved, stays with their head down',
  fleeing: 'Unnerved, runs back to where their side came from',
  firingWildly: 'Unnerved, shoots at the nearest opponent',
} as const;

const NERVE =
  'They lost their nerve, so for a while nobody gives them a Tactical order, and they make no Reaction shot.';

/** What a Combatant Able to fight does at the moment, with the Shot type of a shot; null for any other. */
export function doingNotes(state: TacticalCombatState, combatant: TacticalCombatant): DoingNotes | null {
  if (!ableToFight(combatant)) {
    return null;
  }
  const { action } = combatant;
  const doing = doingLine(state, combatant);
  if (action === null) {
    return { text: doing, passed: null };
  }
  const whole = action.ends - action.started;
  const passed = Math.max(0, Math.min(whole, state.time - action.started));
  const shot = action.kind === 'aim' || action.kind === 'fire' ? `, ${SHOT_TYPE_NAMES[action.shotType]}` : '';
  const fires = action.kind === 'fire' ? state.rules.shotTypes[action.shotType].fires : 1;
  const fire = action.kind === 'fire' && fires > 1 ? `, Fire ${action.fire + 1} of ${fires}` : '';
  return { text: `${doing}${shot}${fire}`, passed: `${passed} / ${whole} Ticks` };
}

/**
 * The Job of a Combatant, for one who has one, and what they carry. Whoever is told no number of rounds never runs out of
 * them, so the line of their Spare rounds says that nothing limits them. A Weapon with which nobody shoots has neither.
 */
export function carriedLines(
  state: TacticalCombatState,
  combatant: TacticalCombatant,
  names: { readonly weapon: (id: string) => string; readonly armor: (id: string) => string },
): NamedLine[] {
  const { magazine, spareRounds, handling, currentArmor, effectiveArmor } = combatant;
  const found = jobOf(state, combatant);
  const explosives = state.explosives.flatMap(({ id, name }) => {
    const count = combatant.explosives[id] ?? 0;
    return count > 0 ? [`${name} ×${count}`] : [];
  });
  const line = (key: string, name: string, value: string, explain?: string, warns = false): NamedLine => ({
    key,
    name,
    value,
    warns,
    explain,
  });
  return [
    ...(found === null
      ? []
      : [line('job', 'Job', jobText(state, found.job), jobLine(state, combatant) ?? undefined)]),
    line('weapon', 'Weapon', names.weapon(combatant.weapon)),
    ...(handling.magazine === 0
      ? []
      : [
          line(
            'magazine',
            'Magazine',
            magazineText(combatant),
            'How many Fires the Magazine of their weapon still holds. A Reload fills it again.',
            magazine * LOW_MAGAZINE <= handling.magazine,
          ),
          line(
            'spare-rounds',
            'Spare rounds',
            spareRounds === null ? 'No limit' : String(spareRounds),
            spareRounds === null
              ? 'They may Reload as often as they need to.'
              : 'The rounds they have beside those in their Magazine. Once both are used up they can only Strike or use Explosives.',
            spareRounds !== null && spareRounds < handling.magazine,
          ),
        ]),
    line(
      'armor',
      'Armor',
      `${names.armor(combatant.armor)}${effectiveArmor > 0 ? ` · ${currentArmor} / ${effectiveArmor}` : ''}`,
      effectiveArmor > 0 ? 'Their current armor beside what they started the fight with.' : undefined,
    ),
    line('explosives', 'Explosives', explosives.length === 0 ? 'None' : explosives.join(', ')),
  ];
}

/** The effects on a Combatant, the worst first; none for one whom nothing holds back or wears down. */
export function effectsOn(
  state: TacticalCombatState,
  combatant: TacticalCombatant,
  strain: TacticalStrain | undefined,
): CombatantEffect[] {
  const effects: CombatantEffect[] = [];
  const add = (
    key: string,
    name: string,
    tone: CombatantEffect['tone'],
    does: string,
    explain: string,
  ): void => {
    effects.push({ key, name, tone, does, explain });
  };
  const condition = conditionLine(combatant);
  if (condition !== null) {
    add('condition', condition, 'bad', 'Out of the fight', 'They are not Able to fight.');
    return effects;
  }
  const turnBased = state.turn !== null;
  const { tile, unnerved, energyHundredths, composureDamageHundredths } = combatant;
  if (state.burning.some((each) => each.tile.x === tile.x && each.tile.y === tile.y)) {
    add(
      'burning',
      'On a Burning Tile',
      'bad',
      'Harmed until they leave it',
      'The flames harm them again and again until they leave the Tile.',
    );
  }
  if (unnerved !== null) {
    add('unnerved', HELD_BACK_NAMES[unnerved.kind], 'bad', UNNERVED_NOTES[unnerved.kind], NERVE);
  } else if (isDucking(combatant)) {
    add(
      'ducking',
      HELD_BACK_NAMES.ducking,
      'warning',
      !turnBased
        ? 'Keeps their head down and does not aim'
        : combatant.timeLeft === 0
          ? 'Lost their Time left'
          : 'Keeps their head down until they act',
      turnBased
        ? 'The fire of their opponents has them down. They lost the Time left that they had then, make no Reaction shot, and have less time in the next Phase of their side.'
        : 'The fire of their opponents holds them down until enough of their Composure damage has faded.',
    );
  }
  const pointsOf = (hundredths: number): number => Math.floor(hundredths / 100);
  if (composureDamageHundredths > 0 && strain !== undefined) {
    // In a Turn-based Tactical combat it spoils nothing little by little: it has them Ducking or not.
    const factors =
      strain.spreadFactor === 1 && strain.stepFactor === 1
        ? 'Has them Ducking at their Ducking threshold'
        : `Firing cone ×${strain.spreadFactor.toFixed(2)}, time of a Step ×${strain.stepFactor.toFixed(2)}`;
    add(
      'composure',
      `Composure damage ${pointsOf(composureDamageHundredths)} / ${pointsOf(strain.duckingThresholdHundredths)}`,
      'warning',
      factors,
      'How much fire comes close to them, beside their Ducking threshold.',
    );
  }
  const capacity = strain?.energyCapacityHundredths ?? 0;
  const isLow = capacity > 0 && energyHundredths * 100 < state.strain.windedShare * capacity;
  if (combatant.winded || isLow) {
    const energy = `Energy ${percent(energyHundredths, capacity)}%`;
    add(
      'energy',
      combatant.winded ? 'Winded' : energy,
      combatant.winded ? 'bad' : 'warning',
      combatant.winded ? `${energy}, makes no Sprint step` : 'Soon Winded',
      `Hard exertion took their Energy. Once Winded they make no Sprint step until they have ${state.strain.windedShare}% of it again.`,
    );
  }
  if (strain !== undefined && strain.moraleDamageHundredths > 0) {
    const over = strain.moraleDamageHundredths > strain.nerveThresholdHundredths;
    add(
      'morale',
      `Morale damage ${pointsOf(strain.moraleDamageHundredths)} / ${pointsOf(strain.nerveThresholdHundredths)}`,
      over ? 'warning' : 'plain',
      over ? 'May lose their nerve at the next loss' : 'Bears it so far',
      'What they have seen and suffered, beside their Nerve threshold. Above that each further Morale damage may have them lose their nerve, the likelier the more it is.',
    );
  }
  if (strain !== undefined && strain.paceLeft < 1) {
    add(
      'load',
      'Too heavy a load',
      'plain',
      `Goes at ${Math.round(100 * strain.paceLeft)}% of their pace`,
      `They carry ${hundredthsText(strain.weightHundredths)} kg, more than their Carrying capacity of ${hundredthsText(strain.carryingCapacityHundredths)} kg.`,
    );
  }
  if (combatant.stunHundredths > 0) {
    add(
      'stun',
      `Stun ${Math.floor(100 * stunShare(combatant))}%`,
      'warning',
      'Unconscious at 100%',
      'Their Stun beside their current Health. They fall Unconscious once it is as much.',
    );
  }
  if (strain !== undefined && pointsOf(combatant.exhaustionHundredths) > state.strain.exhaustionFree) {
    add(
      'exhaustion',
      `Exhaustion ${pointsOf(combatant.exhaustionHundredths)}`,
      'plain',
      `Does Morale damage, Energy recovery ${hundredthsText(strain.energyRecoveryHundredths)}`,
      'What the whole fight has taken out of them, which no rest in the fight brings back.',
    );
  }
  return effects;
}

/** What a Tactical action is, as a line names it; `steps` is how many of it in a row it stands for, e.g. Steps. */
function actionText(state: TacticalCombatState, action: TacticalAction, steps: number): string {
  switch (action.kind) {
    case 'step': {
      const name = STEP_TYPE_NAMES[action.stepType];
      return `${steps === 1 ? name : `${steps} ${name}s`} to ${tileName(action.to)}`;
    }
    case 'rotation':
      return `Rotation to ${FACING_NAMES[action.to]}`;
    case 'kneel':
      return 'Kneel';
    case 'standUp':
      return 'Stand up';
    case 'leanOut':
      return `Lean out to the ${action.to}`;
    case 'leanBack':
      return 'Lean back';
    case 'raise':
      return 'Raise';
    case 'lower':
      return 'Lower';
    case 'refill':
      return steps === 1 ? 'Refill of the Magazine' : `${steps} Refills of the Magazine`;
    case 'recover':
      return 'Recover';
    case 'aim':
    case 'fire':
      return `${SHOT_TYPE_NAMES[action.shotType]} at ${nameOf(state, action.target)}`;
    case 'blow':
      return `Blow at ${nameOf(state, action.target)}`;
    case 'release':
      return `Release of ${explosiveText(state, action.explosive)} to ${tileName(action.tile)}`;
  }
}

/**
 * Whether a Tactical action goes on what the one before it did, so that both make one line: Steps, Rotations, or
 * Refills.
 */
const goesOn = ({ action: was }: PhaseAction, { action: now }: PhaseAction): boolean =>
  (was.kind === 'step' && now.kind === 'step' && was.stepType === now.stepType) ||
  (was.kind === 'rotation' && now.kind === 'rotation') ||
  (was.kind === 'refill' && now.kind === 'refill');

const costOf = (actions: readonly PhaseAction[]): number => actions.reduce((sum, { cost }) => sum + cost, 0);

/**
 * What a Combatant does with the Time left that the last Phase of their side gave them, at the time of the state: what is
 * done, what is under way, and what the rules have made already and is still to be shown. Null in a Simultaneous
 * Tactical combat, which has no Phases, and for one who fell without having done anything.
 */
export function phaseNotes(state: TacticalCombatState, combatant: TacticalCombatant): PhaseNotes | null {
  const { turn, time } = state;
  if (turn === null) {
    return null;
  }
  const { id, side } = combatant;
  const acts = turn.side === side;
  const number = acts ? turn.number : turn.number - 1;
  const made = state.made.filter((each) => each.combatant === id);
  if (made.length === 0 && !ableToFight(combatant)) {
    return null;
  }
  const groups: PhaseAction[][] = [];
  for (const each of made) {
    const last = groups.at(-1);
    if (last !== undefined && goesOn(last.at(-1) as PhaseAction, each)) {
      last.push(each);
    } else {
      groups.push([each]);
    }
  }
  const isDone = ({ action }: PhaseAction): boolean => action.ends <= time;
  const lines = groups.map((group, place): PhaseLine => {
    const last = group.at(-1) as PhaseAction;
    const done = group.filter(isDone).length;
    const progress =
      done === group.length
        ? 'done'
        : done === 0 && (group[0] as PhaseAction).action.started > time
          ? 'toCome'
          : 'underWay';
    // A Rotation is made in parts of 45°, of which nobody asks how many there are.
    const parts =
      progress === 'underWay' && group.length > 1 && last.action.kind === 'step'
        ? `, ${done} of ${group.length} done`
        : '';
    return {
      key: String(place),
      progress,
      text: `${last.reaction ? 'Reaction shot: ' : ''}${actionText(state, last.action, group.length)}${parts}`,
      cost: `${timeUnitsText(costOf(group))} TU`,
    };
  });
  const whole = costOf(made);
  const spent = costOf(made.filter(isDone));
  const isSettled = !acts || !state.aiOn[side] || turn.ended || turn.done.includes(id);
  return {
    heading: number === 0 ? 'Before their first Phase' : phaseText({ side, number }),
    spent:
      lines.length === 0
        ? null
        : `${spent === whole ? '' : `${timeUnitsText(spent)} of `}${timeUnitsText(whole)} TU done`,
    lines,
    none: lines.length > 0 ? null : !isSettled ? 'Not settled yet' : 'No Tactical action',
    timeLeft: timeLeftOfWholeLine(state, combatant),
  };
}
