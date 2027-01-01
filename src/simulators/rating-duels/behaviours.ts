/**
 * CREVAL, Fixed behaviours: what a Combatant of a Rating duel does next, in place of the Tactical AI. Each is a short list
 * of rules over what their side knows, so a better Tactical AI changes nothing of a Rating duel. Nothing here reads a
 * browser.
 */
import {
  facingNearest,
  type StepType,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalOrderRequest,
  type TacticalShotOption,
  type TilePosition,
} from '../../engine/index.ts';
import type { DuelPart } from './grounds.ts';

/** What a Combatant remembers of what they have done so far. */
export interface Remembered {
  /** To which place of their way they go. */
  going: number;
  /** Whether they go no further: they have noticed the other, unless they creep up on them, or were shot at. */
  engaged: boolean;
  /** The Tile on which their side last knew the other to be. */
  lastKnown: TilePosition;
  /** The Explosives that they could not send, so that they do not try for ever. */
  readonly cannotSend: Set<string>;
  /** How many entries of the Tactical log they have read. */
  read: number;
}

export const remembers = (own: DuelPart, other: DuelPart): Remembered => ({
  going: 0,
  engaged: false,
  lastKnown: own.expects ?? other.tile,
  cannotSend: new Set(),
  read: 0,
});

/** What a Combatant goes by, as their side knows it. */
export interface Situation {
  readonly state: TacticalCombatState;
  readonly me: TacticalCombatant;
  readonly other: TacticalCombatant;
  readonly part: DuelPart;
  readonly memory: Remembered;
  /** The shots that they have from where they are, as the rules work them out. */
  readonly shots: () => readonly TacticalShotOption[];
}

const isOn = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

/** How many Tiles apart two Tiles are, where a diagonal one counts as one. */
const apart = (a: TilePosition, b: TilePosition): number =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** Where their side knows the other to be; null where it does not know. */
const knownTile = ({ other }: Situation): TilePosition | null =>
  other.spotted ? other.tile : (other.contact?.tile ?? null);

/** Brings what they remember up to the state. */
export function takeNote(situation: Situation): void {
  const { state, me, other, part, memory, shots } = situation;
  const shotAt = state.log
    .slice(memory.read)
    .some((entry) => entry.kind === 'fire' && entry.shooter === other.id && entry.target === me.id);
  memory.read = state.log.length;
  // In Plain view whoever comes round a corner notices the other once nothing stands between them any more.
  const notices =
    other.spotted &&
    part.does !== 'creepUp' &&
    (part.does !== 'comeRoundTheCorner' || memory.engaged || shots().length > 0);
  memory.engaged ||= shotAt || notices;
  memory.lastKnown = knownTile(situation) ?? memory.lastKnown;
}

/**
 * CREVAL, Fixed behaviours, Which Shot type: the one that does the most damage in a Phase, by its Hit chance, its damage
 * outcomes, and how often it can be made in the time. In a Turn-based Tactical combat the time is what is left of the Phase.
 */
function bestShot(
  shots: readonly TacticalShotOption[],
  target: string,
  time: number,
  isWhole: boolean,
): TacticalShotOption | null {
  const damageOf = (shot: TacticalShotOption): number => {
    const hits = shot.fires.reduce((sum, { hitChance }) => sum + hitChance, 0);
    const times = isWhole ? Math.floor(time / shot.time) : time / shot.time;
    return (hits * (shot.leastDamage + shot.greatestDamage) * times) / 2;
  };
  let best: { readonly shot: TacticalShotOption; readonly damage: number } | null = null;
  for (const shot of shots) {
    const damage = shot.target === target ? damageOf(shot) : 0;
    if (damage > (best?.damage ?? 0)) {
      best = { shot, damage };
    }
  }
  return best?.shot ?? null;
}

/** Looks toward a Tile with the weapon raised; null for whoever does so already. */
function lookToward({ me }: Situation, tile: TilePosition, kneeling: boolean): TacticalOrderRequest | null {
  const facing = isOn(tile, me.tile) ? me.facing : facingNearest(tile.x - me.tile.x, tile.y - me.tile.y);
  return me.facing === facing && me.kneeling === kneeling && me.carry === 'raised' && me.lean === null
    ? null
    : { kind: 'face', facing, kneeling, lean: null };
}

/** Shoots at the other while their side knows where they are, and else looks toward where they last were and waits. */
function shoot(situation: Situation, kneeling: boolean): TacticalOrderRequest | null {
  const { state, me, other, memory, shots } = situation;
  if (knownTile(situation) !== null) {
    if (me.magazine === 0) {
      return { kind: 'reload' };
    }
    const isWhole = state.mode === 'turnBased';
    const time = isWhole ? (me.timeLeft ?? 0) : state.rules.phaseTime;
    const shot = bestShot(shots(), other.id, time, isWhole);
    if (shot !== null) {
      return { kind: 'shoot', target: other.id, shotType: shot.shotType };
    }
  }
  return lookToward(situation, memory.lastKnown, kneeling);
}

/** Goes on along their way; null once they are at its end. */
function goOn({ me, part, memory }: Situation, stepType: StepType): TacticalOrderRequest | null {
  const way = part.way ?? [];
  while (memory.going < way.length && isOn(me.tile, way[memory.going] as TilePosition)) {
    memory.going += 1;
  }
  const tile = way[memory.going];
  return tile === undefined ? null : { kind: 'goTo', tile, stepType };
}

/** Sends the next Explosive to the other; null for whoever has none left that they can send. */
function send(situation: Situation): TacticalOrderRequest | null {
  const { me, memory } = situation;
  const tile = knownTile(situation);
  const explosive = Object.keys(me.explosives).find(
    (id) => (me.explosives[id] ?? 0) > 0 && !memory.cannotSend.has(id),
  );
  return tile === null || explosive === undefined ? null : { kind: 'bomb', explosive, tile };
}

/** Strikes the other, or goes to the Tile beside them that is the nearest. */
function strike(situation: Situation): TacticalOrderRequest | null {
  const { me, other, memory } = situation;
  const there = memory.lastKnown;
  if (knownTile(situation) !== null && apart(me.tile, there) <= 1) {
    return { kind: 'strike', target: other.id };
  }
  return {
    kind: 'goTo',
    tile: { x: there.x - Math.sign(there.x - me.tile.x), y: there.y - Math.sign(there.y - me.tile.y) },
    stepType: 'standard',
  };
}

/** What a Combatant does next; null where they wait. */
export function nextOrder(situation: Situation): TacticalOrderRequest | null {
  const { me, part, memory } = situation;
  const kneeling = part.kneeling === true;
  switch (part.does) {
    case 'standAndShoot':
    case 'kneelAndShoot':
    case 'keepWatch':
      return shoot(situation, kneeling);
    case 'throwThenShoot':
      return send(situation) ?? shoot(situation, kneeling);
    case 'walkAndLook':
      return (memory.engaged ? null : goOn(situation, 'cautious')) ?? shoot(situation, kneeling);
    case 'comeRoundTheCorner':
      return (memory.engaged ? null : goOn(situation, 'standard')) ?? shoot(situation, kneeling);
    case 'creepUp': {
      const step = goOn(situation, 'cautious');
      return step === null ? takeCover(situation) : memory.engaged ? shoot(situation, me.kneeling) : step;
    }
    case 'runToCover':
      return goOn(situation, 'sprint') ?? takeCover(situation);
    case 'strike':
      return strike(situation);
  }
}

/** Kneels behind the cover at the end of a way, turned to the other, and then shoots. */
const takeCover = (situation: Situation): TacticalOrderRequest | null =>
  situation.me.kneeling ? shoot(situation, true) : lookToward(situation, situation.memory.lastKnown, true);

/** Whether what has happened takes a Combatant off the way on which they are. */
export const breaksOff = ({ me, part, memory }: Situation): boolean =>
  memory.engaged && me.order?.kind === 'goTo' && !['runToCover', 'strike'].includes(part.does);
