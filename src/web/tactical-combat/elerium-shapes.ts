/**
 * CSIM, Demolition simulator: the bodies of the Elerium grenade and of the Elerium bomb, which the Game build does not
 * have: a crystal of Elerium that glows, held in a cage of dark metal. Both are of one kind, so that they are known for
 * Elerium at a glance: the grenade lies in a hand, and the bomb stands on the floor on a foot, with a box that sets it
 * off at its side. Nothing here reads a browser.
 */
import type { BlastShape, ExplosiveBody } from './blast-effects.ts';
import type { ScenePoint } from './combat-view.ts';

/** A body of its own, by the identifier of its Explosive in `demolition.ts`. */
export type EleriumBody = 'elerium_grenade' | 'elerium_bomb';

/** The glow around a body: how high its middle is over what the body rests on, how wide it is, and how far it lights, in metres. */
interface EleriumGlow {
  readonly high: number;
  readonly wide: number;
  readonly reach: number;
  readonly strength: number;
}

export const ELERIUM_GLOWS: Readonly<Record<EleriumBody, EleriumGlow>> = {
  elerium_grenade: { high: 0.1, wide: 0.55, reach: 2, strength: 0.9 },
  elerium_bomb: { high: 0.3, wide: 1.15, reach: 3.5, strength: 2 },
};

export const isEleriumBody = (body: string): body is EleriumBody => Object.hasOwn(ELERIUM_GLOWS, body);

/** The body of an Explosive: one of its own, or else the one that goes by its `blast`. */
export const bodyOf = (explosive: { readonly id: string; readonly blast: ExplosiveBody }): ExplosiveBody =>
  isEleriumBody(explosive.id) ? explosive.id : explosive.blast;

/** The cage of each, in metres: its crystal, its two caps, and the bars between them, as many as `bars`. */
const GRENADE = { long: 0.3, wide: 0.17, cap: 0.05, bars: 4, bar: 0.026, crystal: 0.115 } as const;
const BOMB = { high: 0.52, wide: 0.42, cap: 0.07, bars: 6, bar: 0.045, crystal: 0.25, lid: 0.3 } as const;

/** Places around a body: `along` its axis from its middle, and `out` from that axis at a part of a whole turn. */
type PlaceOf = (along: number, out?: number, turn?: number) => ScenePoint;

/** The places around `middle` of a body whose axis is `axis`, and for which `across` stands square to that axis. */
function placesOf(middle: ScenePoint, axis: ScenePoint, across: ScenePoint): PlaceOf {
  const third = {
    x: axis.y * across.z - axis.z * across.y,
    y: axis.z * across.x - axis.x * across.z,
    z: axis.x * across.y - axis.y * across.x,
  };
  return (along, out = 0, turn = 0) => {
    const first = Math.cos(turn * 2 * Math.PI) * out;
    const second = Math.sin(turn * 2 * Math.PI) * out;
    return {
      x: middle.x + axis.x * along + across.x * first + third.x * second,
      y: middle.y + axis.y * along + across.y * first + third.y * second,
      z: middle.z + axis.z * along + across.z * first + third.z * second,
    };
  };
}

/** The bars of a cage from one end of it to the other, evenly around its axis. */
const barsOf = (
  place: PlaceOf,
  cage: { readonly bars: number; readonly bar: number },
  [low, lowOut]: readonly [number, number],
  [high, highOut]: readonly [number, number],
): BlastShape[] =>
  Array.from({ length: cage.bars }, (_, index): BlastShape => {
    const turn = (index + 0.5) / cage.bars;
    return {
      shape: 'cylinder',
      from: place(low, lowOut, turn),
      to: place(high, highOut, turn),
      width: cage.bar,
      colour: 'brace',
    };
  });

/** The Elerium grenade: it turns end over end by `spin` as it flies, and lies on its side after. */
function grenade(at: ScenePoint, toward: ScenePoint, spin: number): BlastShape[] {
  const { long, wide, cap, crystal } = GRENADE;
  const axis = { x: toward.x * Math.cos(spin), y: Math.sin(spin), z: toward.z * Math.cos(spin) };
  const rests = (wide + (long - wide) * Math.abs(Math.sin(spin))) / 2;
  const place = placesOf({ x: at.x, y: at.y + rests, z: at.z }, axis, { x: -toward.z, y: 0, z: toward.x });
  const end = long / 2;
  return [
    {
      shape: 'crystal',
      from: place(-end + cap * 0.7),
      to: place(end - cap * 0.7),
      width: crystal,
      colour: 'elerium',
    },
    { shape: 'cylinder', from: place(-end), to: place(-end + cap), width: wide, colour: 'shell' },
    { shape: 'cylinder', from: place(end - cap), to: place(end), width: wide, colour: 'shell' },
    // The button on its end, by which it is known which way it is held.
    { shape: 'cylinder', from: place(end), to: place(end + 0.03), width: wide * 0.42, colour: 'nose' },
    ...barsOf(place, GRENADE, [-end + cap / 2, wide * 0.42], [end - cap / 2, wide * 0.42]),
  ];
}

/** The Elerium bomb, which stays upright as it flies and stands where it lands. */
function bomb(at: ScenePoint, toward: ScenePoint): BlastShape[] {
  const { high, wide, cap, crystal, lid } = BOMB;
  const place = placesOf(at, { x: 0, y: 1, z: 0 }, { x: toward.x, y: 0, z: toward.z });
  const foot = 0.04;
  const box = { low: foot + cap, high: foot + cap + 0.17, out: wide * 0.5 };
  return [
    { shape: 'cylinder', from: place(0), to: place(foot), width: wide * 1.18, colour: 'brace' },
    { shape: 'cylinder', from: place(foot), to: place(foot + cap), width: wide, colour: 'shell' },
    {
      shape: 'crystal',
      from: place(foot + cap * 0.6),
      to: place(high - cap * 0.5),
      width: crystal,
      colour: 'elerium',
    },
    { shape: 'cylinder', from: place(high - cap), to: place(high), width: lid, colour: 'shell' },
    { shape: 'cylinder', from: place(high), to: place(high + 0.035), width: lid * 0.5, colour: 'brace' },
    ...barsOf(place, BOMB, [foot + cap, wide * 0.43], [high - cap, lid * 0.42]),
    // The box that sets it off, with its light.
    {
      shape: 'box',
      from: place(box.low - 0.03, box.out),
      to: place(box.high, box.out),
      width: 0.13,
      colour: 'shell',
    },
    {
      shape: 'cylinder',
      from: place(box.high, box.out),
      to: place(box.high + 0.02, box.out),
      width: 0.06,
      colour: 'nose',
    },
  ];
}

/** The solids of a body, which rests on `at`, as `explosiveShapes` of `blast-effects.ts` has those of the game. */
export const eleriumShapes = (
  body: EleriumBody,
  at: ScenePoint,
  toward: ScenePoint,
  spin: number,
): BlastShape[] => (body === 'elerium_grenade' ? grenade(at, toward, spin) : bomb(at, toward));
