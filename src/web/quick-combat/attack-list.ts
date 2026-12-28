/**
 * CRPLAY, Attack list colours and Attack being played: whose attack each row of the Attack list is and whom its outcome
 * favours, and an attack in words. Pure presentation; no gameplay rule.
 */
import type { QuickHarm, QuickState, Side } from '../../engine/index.ts';
import { levelText } from '../attributes.ts';
import { groupDigits, hitChanceText, wholeText } from '../format.ts';
import { KINETIC } from '../shots.ts';
import type { Replay, ReplayAttack } from './replay.ts';

/** What some attacks came to. */
export interface AttacksOutcome {
  /** How many of them harmed anybody. */
  readonly hitting: number;
  /** How many people they harmed: somebody harmed by two of them counts twice. */
  readonly harmed: number;
  readonly damage: number;
  readonly stun: number;
  /** How many they killed, and how many others they left Incapacitated. */
  readonly dead: number;
  readonly incapacitated: number;
}

/** The damage of what an attack did to somebody: what it took from their armor and from their Health. */
const damageOf = ({ armorRemoved, healthRemovedHundredths }: QuickHarm): number =>
  armorRemoved + Math.ceil(healthRemovedHundredths / 100);

/** How somebody is right before the attack at `index` of a replay, and right after it. */
function aroundAttack(
  replay: Replay,
  index: number,
  combatant: number,
): { readonly before: QuickState | undefined; readonly after: QuickState | undefined } {
  const before = replay.frames[index]?.[combatant];
  const changed = replay.attacks[index]?.changed.find((change) => change.combatant === combatant);
  return { before, after: changed?.now ?? before };
}

/** What the attacks from the one at `from` to the one before `to` came to. */
export function outcomeOf(replay: Replay, from: number, to: number): AttacksOutcome {
  const sum = { hitting: 0, harmed: 0, damage: 0, stun: 0, dead: 0, incapacitated: 0 };
  replay.attacks.slice(from, to).forEach((attack, k) => {
    sum.hitting += attack.harmed.length > 0 ? 1 : 0;
    for (const harm of attack.harmed) {
      sum.harmed += 1;
      sum.damage += damageOf(harm);
      sum.stun += harm.stun;
      const { before, after } = aroundAttack(replay, from + k, harm.combatant);
      if (after !== undefined && after.condition !== before?.condition) {
        sum.dead += after.condition === 'dead' ? 1 : 0;
        sum.incapacitated += after.condition === 'incapacitated' ? 1 : 0;
      }
    }
  });
  return sum;
}

export interface AttackRow {
  /** The row's fill: the Agent attack tint or the Enemy attack tint, by the attacker's side. */
  readonly tint: Side;
  /** The outcome's colour: Positive when an Agent hit, Danger when an Enemy hit, Text muted for a miss. */
  readonly tone: 'good' | 'bad' | 'muted';
  /**
   * What the attack took, e.g. "−23", "−97 to 3", "stun 35", or "miss", and whom it put out of the fight, e.g. "−23
   * dead", "−14 out", or "−97 to 3, 2 dead".
   */
  readonly outcome: string;
}

/** CRPLAY, Attack list colours: one row of the Attack list, that of the attack at `index`. */
export function attackRow(replay: Replay, index: number): AttackRow {
  const tint = replay.attacks[index]?.side ?? 'agents';
  const { harmed, damage, stun, dead, incapacitated } = outcomeOf(replay, index, index + 1);
  if (harmed === 0) {
    return { tint, tone: 'muted', outcome: 'miss' };
  }
  const took = damage > 0 ? `−${groupDigits(damage)}` : `stun ${groupDigits(stun)}`;
  return {
    tint,
    tone: tint === 'agents' ? 'good' : 'bad',
    outcome:
      harmed === 1
        ? `${took}${dead > 0 ? ' dead' : incapacitated > 0 ? ' out' : ''}`
        : [
            `${took} to ${groupDigits(harmed)}`,
            ...(dead === 0 ? [] : [`${groupDigits(dead)} dead`]),
            ...(incapacitated === 0 ? [] : [`${groupDigits(incapacitated)} out`]),
          ].join(', '),
  };
}

const counted = (count: number, one: string, more: string): string =>
  `${groupDigits(count)} ${count === 1 ? one : more}`;

/** Whether the target of the attack at `index` stands in the open, has cover, or is Ducking. */
function coverText(replay: Replay, index: number, attack: ReplayAttack): string {
  return aroundAttack(replay, index, attack.target).before?.ducking === true
    ? 'Ducking'
    : attack.covered
      ? 'in cover'
      : 'in the open';
}

/**
 * CRPLAY, Attack being played: what an attack was made with and what its chance follows from, e.g. "Hit chance 23.4%:
 * Shooting accuracy 4.9, 14 Tiles, in cover", "Strike chance 54.0%: Melee skill 9.0 against 4.0", or "Frag grenade from
 * 8 Tiles".
 */
export function attackOddsText(replay: Replay, index: number): string {
  const attack = replay.attacks[index];
  const by = attack === undefined ? undefined : replay.figures[attack.by];
  const target = attack === undefined ? undefined : replay.figures[attack.target];
  if (attack === undefined || by === undefined || target === undefined) {
    return '';
  }
  const tiles = counted(attack.distance, 'Tile', 'Tiles');
  const chance = hitChanceText(Math.round(1000 * attack.chance));
  switch (attack.kind) {
    case 'blast':
      return `${attack.used?.name ?? 'Explosive'} from ${tiles}`;
    case 'blows':
      return `Strike chance ${chance}: Melee skill ${levelText(by.attributes.meleeSkill)} against ${levelText(target.attributes.meleeSkill)}`;
    case 'shots':
      return `Hit chance ${chance}: Shooting accuracy ${levelText(by.attributes.shootingAccuracy)}, ${tiles}, ${coverText(replay, index, attack)}`;
  }
}

/** What an attack tried, and how much of it hit, e.g. "5 Fires, 2 hits" or "2 Fires, 7 pellets hit". */
function triesText({ kind, shot, fires, harmed }: ReplayAttack): string {
  const hits = harmed.reduce((sum, harm) => sum + harm.hits, 0);
  const tries = kind === 'blows' ? counted(fires, 'Blow', 'Blows') : counted(fires, 'Fire', 'Fires');
  if (hits === 0) {
    return `${tries}, no hit`;
  }
  return (KINETIC[shot]?.pellets ?? 1) > 1
    ? `${tries}, ${counted(hits, 'pellet hits', 'pellets hit')}`
    : `${tries}, ${counted(hits, 'hit', 'hits')}`;
}

/**
 * CRPLAY, Attack being played: what an attack did, without the word that names whom it put out of the fight, e.g. "5
 * Fires, 2 hits for 23 damage, 8 absorbed, armor 8 → 0, Health 30 → 15" or "3 people harmed for 97 damage".
 */
export function attackResultText(replay: Replay, index: number): string {
  const attack = replay.attacks[index];
  if (attack === undefined) {
    return '';
  }
  const { harmed, damage, stun } = outcomeOf(replay, index, index + 1);
  const parts: string[] = [];
  const forDamage = `for ${groupDigits(damage)} damage`;
  if (attack.kind === 'blast') {
    parts.push(
      harmed === 1 ? forDamage.replace('for ', '') : `${groupDigits(harmed)} people harmed ${forDamage}`,
    );
  } else {
    parts.push(harmed === 0 ? triesText(attack) : `${triesText(attack)} ${forDamage}`);
  }
  if (stun > 0) {
    parts.push(`stun ${groupDigits(stun)}`);
  }
  const [only] = attack.harmed;
  const { before, after } = aroundAttack(replay, index, only?.combatant ?? attack.target);
  if (harmed === 1 && only !== undefined && before !== undefined && after !== undefined) {
    if (before.armorPoints > 0) {
      parts.push(
        `${groupDigits(only.armorRemoved)} absorbed`,
        `armor ${groupDigits(before.armorPoints)} → ${groupDigits(after.armorPoints)}`,
      );
    }
    if (only.healthRemovedHundredths > 0) {
      parts.push(`Health ${wholeText(before.healthHundredths)} → ${wholeText(after.healthHundredths)}`);
    }
  }
  if (harmed <= 1 && before !== undefined && after !== undefined) {
    if (after.ducking && !before.ducking) {
      parts.push('starts Ducking');
    }
    if (after.unnerved && !before.unnerved) {
      parts.push('Unnerved');
    }
  }
  return parts.join(', ');
}

/** CRPLAY, Attack being played: whom an attack put out of the fight, e.g. "dead", "Unconscious", or "2 dead". */
export function attackFateText(replay: Replay, index: number): string | null {
  const attack = replay.attacks[index];
  const { harmed, dead, incapacitated } = outcomeOf(replay, index, index + 1);
  if (attack === undefined || dead + incapacitated === 0) {
    return null;
  }
  if (harmed > 1) {
    return [
      dead === 0 ? '' : `${groupDigits(dead)} dead`,
      incapacitated === 0 ? '' : `${groupDigits(incapacitated)} Incapacitated`,
    ]
      .filter((word) => word !== '')
      .join(', ');
  }
  const { after } = aroundAttack(replay, index, attack.harmed[0]?.combatant ?? attack.target);
  return dead > 0 ? 'dead' : after?.unconscious === true ? 'Unconscious' : 'Incapacitated';
}
