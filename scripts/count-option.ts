/** A whole number from `least` on that an option of a command gives; it fails with what the option takes. */
export function countOption(option: string, given: string, least = 1): number {
  const count = Number(given);
  if (!Number.isInteger(count) || count < least) {
    throw new Error(`--${option} takes a whole number from ${least} on, not ${given}.`);
  }
  return count;
}
