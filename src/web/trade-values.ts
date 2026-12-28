/**
 * EQUIP, Buying Items and Selling Items: what a purchase costs and what a sale brings, worked out as the engine does, so
 * that a screen tells both before the Player acts.
 */
import type { EquipmentView } from '../engine/index.ts';

/** How many rounds the `price` of an AmmoType is for, and the share of the price that a sale brings. */
export type TradeTerms = Pick<EquipmentView, 'ammoPackRounds' | 'salePriceFraction'>;

/** So many of one Item at its `price`, or so many rounds of one AmmoType. */
export interface TradeEntry {
  readonly price: number;
  readonly count: number;
  readonly rounds: boolean;
}

/** EQUIP, Buying Items: the cost, the sum of what each entry costs, each rounded up. */
export function purchaseCost(entries: readonly TradeEntry[], terms: TradeTerms): number {
  return entries.reduce(
    (sum, { price, count, rounds }) => sum + Math.ceil((price * count) / (rounds ? terms.ammoPackRounds : 1)),
    0,
  );
}

/** EQUIP, Selling Items: the Sale value before it is rounded down. */
export function exactSaleValue(entries: readonly TradeEntry[], terms: TradeTerms): number {
  const { numerator, denominator } = terms.salePriceFraction;
  const worth = entries.reduce(
    (sum, { price, count, rounds }) => sum + price * count * (rounds ? 1 : terms.ammoPackRounds),
    0,
  );
  // One division of whole numbers, which is exact wherever the value is a whole number.
  return (worth * numerator) / (denominator * terms.ammoPackRounds);
}

/** EQUIP, Selling Items: the Sale value, rounded down once for the whole sale. */
export const saleValue = (entries: readonly TradeEntry[], terms: TradeTerms): number =>
  Math.floor(exactSaleValue(entries, terms));
