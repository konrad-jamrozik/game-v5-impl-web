/** STVIEW, Trading: what the screens say that a purchase costs and a sale brings is what the engine takes and pays. */
import { describe, expect, it } from 'vite-plus/test';
import { exactSaleValue, purchaseCost, saleValue, type TradeEntry } from '../../src/web/trade-values.ts';
import { ok, startEngine } from '../helpers/engine.ts';

describe('EQUIP: Buying Items and Selling Items, as the screens work them out', () => {
  it('agrees with the money that the engine takes and pays, for broken packs of rounds too', async () => {
    const { engine } = await startEngine();
    ok(await engine.session.campaign.create({ seed: 'trade-values' }));
    ok(engine.session.developer.enable());
    ok(await engine.developer.actions.addMoney(100_000));
    const { player } = engine;
    const agency = () => ok(player.queries.getCurrentLiveWorldState()).agency;
    const offered = agency().equipment.items.filter((item) => item.unlocked);
    expect(new Set(offered.map((item) => item.kind))).toEqual(new Set(['weapon', 'explosive', 'ammo']));
    const trade = offered.map((item, at) => ({ id: item.id, count: 7 + 6 * at }));
    const entries = offered.map((item, at): TradeEntry => ({
      price: item.price,
      count: trade[at]?.count ?? 0,
      rounds: item.kind === 'ammo',
    }));
    const before = agency().money;
    ok(await player.actions.buyItems(trade));
    const bought = agency().money;
    expect(before - bought).toBe(purchaseCost(entries, agency().equipment));
    ok(await player.actions.sellItems(trade, false));
    expect(agency().money - bought).toBe(saleValue(entries, agency().equipment));
  });

  it('rounds a purchase up for each entry, and a sale down once', () => {
    const terms = { ammoPackRounds: 10, salePriceFraction: { numerator: 1, denominator: 2 } };
    const rounds: TradeEntry = { price: 3, count: 11, rounds: true };
    expect(purchaseCost([rounds, rounds], terms)).toBe(8);
    expect(exactSaleValue([rounds, rounds], terms)).toBe(3.3);
    expect(saleValue([rounds, rounds], terms)).toBe(3);
  });
});
