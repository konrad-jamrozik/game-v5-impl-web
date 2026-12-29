/**
 * A number that looks like chance and is always the same for the same two numbers: where nothing may be left to chance, e.g.
 * where the Combatants of a Tactical AI test start on a seed, and wherever the same shot has to look the same again.
 */

/** A value from 0 up to 1 that follows from two numbers alone, e.g. an attack's place and the number of a spark. */
export function hash(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
