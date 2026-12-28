/** AVIEW, Explosives: the short and the long text of the Explosives that an Agent carries, and what an Explosive does. */
import type { AgentView, ExplosiveEffectsView } from '../engine/index.ts';
import { groupDigits } from './format.ts';
import { countedItem } from './item-names.ts';

type Carrier = Pick<AgentView, 'explosives'>;

/** AVIEW, Explosives: how many Explosives an Agent carries, of all kinds together. */
export const explosivesCarried = (agent: Carrier): number =>
  Object.values(agent.explosives).reduce((sum, count) => sum + count, 0);

/**
 * AVIEW, Explosives: each kind that an Agent carries, in the order the engine tells them: `short` with the first letter
 * of its `name`, e.g. "2F", and `long`, e.g. "2 Frag grenades".
 */
export const carriedKinds = (
  agent: Carrier,
  nameOf: (id: string) => string,
): readonly { readonly id: string; readonly short: string; readonly long: string }[] =>
  Object.entries(agent.explosives).map(([id, count]) => ({
    id,
    short: `${groupDigits(count)}${nameOf(id).slice(0, 1).toUpperCase()}`,
    long: countedItem(count, nameOf(id)),
  }));

/** A length held in hundredths of a Tile, with one decimal where it is not whole, e.g. "3.5". */
export const tilesText = (hundredths: number): string => groupDigits(Math.round(hundredths / 10) / 10);

/**
 * STVIEW, Storage table, Stats, and AVIEW, Equip grid: what an Explosive does beside its damage, e.g. "Stun 17, radius
 * 3.5", and "radius 1.5, flames 2.4" for one that leaves flames.
 */
export const explosiveEffects = ({
  stun,
  blastRadiusHundredths,
  burnRadiusHundredths,
}: ExplosiveEffectsView): string =>
  [
    ...(stun > 0 ? [`Stun ${groupDigits(stun)}`] : []),
    `radius ${tilesText(blastRadiusHundredths)}`,
    ...(burnRadiusHundredths === null ? [] : [`flames ${tilesText(burnRadiusHundredths)}`]),
  ].join(', ');
