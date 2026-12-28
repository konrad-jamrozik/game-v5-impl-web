/**
 * STVIEW, the Storage View: the Items and Ammo the agency holds and can buy, grouped into Weapons, Ammo, Explosives, and
 * Armor, with a trade bar that gathers the chosen counts into one sale and one purchase.
 */
import { useState, type KeyboardEvent } from 'react';
import type { CurrentLiveWorldStateView, EquipmentItemView, EquipmentView } from '../../engine/index.ts';
import { countOn } from '../equip-grid.ts';
import { explosiveEffects } from '../explosives.ts';
import { groupDigits } from '../format.ts';
import { countedItem } from '../item-names.ts';
import { usePlace } from '../place.tsx';
import { stepOf } from '../stepper.ts';
import { run, theEngine } from '../store.ts';
import { exactSaleValue, purchaseCost, saleValue, type TradeEntry } from '../trade-values.ts';
import { Button, Grid } from '../ui.tsx';
import { DetailView } from './DetailView.tsx';
import type { ReportTarget } from './TurnReportView.tsx';
import { AmmoWarning, ArmorIcon, SwordIcon } from './equipment-icons.tsx';

const GROUPS: readonly { readonly kind: EquipmentItemView['kind']; readonly name: string }[] = [
  { kind: 'weapon', name: 'Weapons' },
  { kind: 'ammo', name: 'Ammo' },
  { kind: 'explosive', name: 'Explosives' },
  { kind: 'armor', name: 'Armor' },
];

type GroupKind = EquipmentItemView['kind'];

/**
 * VIS, Tables: pressing a group row anywhere folds its group and pressing it again unfolds it. The row starts with ▾
 * while unfolded and ▸ while folded. Every group is unfolded whenever the view opens, so the state lives in the view.
 */
function useFoldedGroups() {
  const [folded, setFolded] = useState<ReadonlySet<GroupKind>>(new Set());
  const toggle = (kind: GroupKind) => {
    const next = new Set(folded);
    if (!next.delete(kind)) {
      next.add(kind);
    }
    setFolded(next);
  };
  return {
    isFolded: (kind: GroupKind) => folded.has(kind),
    mark: (kind: GroupKind) => (folded.has(kind) ? '▸' : '▾'),
    row: (kind: GroupKind, name: string) => ({
      className: 'group-row foldable',
      role: 'button',
      tabIndex: 0,
      'aria-expanded': !folded.has(kind),
      'aria-label': `${folded.has(kind) ? 'Unfold' : 'Fold'} ${name}`,
      'data-testid': `fold-${kind}`,
      'data-sound': 'select',
      onClick: () => toggle(kind),
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggle(kind);
        }
      },
    }),
  };
}

/** So many of each Item, and so many rounds of each AmmoType, at their prices. */
const tradeEntries = (
  items: readonly EquipmentItemView[],
  count: (item: EquipmentItemView) => number,
): TradeEntry[] =>
  items.map((item) => ({ price: item.price, count: count(item), rounds: item.kind === 'ammo' }));

/** STVIEW, Storage table: how many of an Item its Price is for: one, and of an AmmoType the rounds of a pack. */
const packOf = (view: EquipmentView, kind: GroupKind): number => (kind === 'ammo' ? view.ammoPackRounds : 1);

/**
 * A Sale value, whole as it is and otherwise with two decimals, e.g. "0.50", its whole part grouped under GUI, Digit
 * grouping, e.g. "1,250.50".
 */
function valueText(exact: number): string {
  if (Number.isInteger(exact)) {
    return groupDigits(exact);
  }
  const [whole = '0', fraction = '00'] = Math.abs(exact).toFixed(2).split('.');
  return `${exact < 0 ? '-' : ''}${groupDigits(Number(whole))}.${fraction}`;
}

/** GUI, Decimal quantities shown: the Sale value of so many, with two decimals when it is not whole, e.g. "0.50". */
const worthText = (
  view: EquipmentView,
  items: readonly EquipmentItemView[],
  count: (item: EquipmentItemView) => number,
): string => valueText(exactSaleValue(tradeEntries(items, count), view));

/** STVIEW, Storage header: what a value is, the share of the price `sale_price_fraction` gives, e.g. "half the price". */
function valueNote(view: EquipmentView): string {
  const { numerator, denominator } = view.salePriceFraction;
  if (numerator * 2 === denominator) {
    return 'Value is half the price';
  }
  const percent = (numerator * 100) / denominator;
  return `Value is ${Number.isInteger(percent) ? groupDigits(percent) : percent.toFixed(1)}% of the price`;
}

/**
 * STVIEW, Storage table, Stats: a Weapon's damage and AmmoType, an Armor's armor, an Explosive's damage and effects, and
 * an AmmoType's rounds against need. The number sits right-aligned in a fixed width, so the icons and names after it line
 * up from row to row.
 */
function Stats(props: { item: EquipmentItemView; ammoName: (id: string) => string }) {
  const { item } = props;
  if (item.kind === 'weapon') {
    return (
      <span>
        <span className="figure stat-figure">{item.stat === null ? null : groupDigits(item.stat)}</span>
        <SwordIcon />{' '}
        <span className="muted">{item.ammoType === null ? '' : props.ammoName(item.ammoType)}</span>
      </span>
    );
  }
  if (item.kind === 'armor') {
    return (
      <span>
        <span className="figure stat-figure">{item.stat === null ? null : groupDigits(item.stat)}</span>
        <ArmorIcon />
      </span>
    );
  }
  if (item.kind === 'explosive') {
    const damage = item.stat ?? 0;
    return (
      <span>
        <span style={damage === 0 ? { visibility: 'hidden' } : undefined}>
          <span className="figure stat-figure">{groupDigits(damage)}</span>
          <SwordIcon />
        </span>{' '}
        <span className="muted">{item.effects === null ? '' : explosiveEffects(item.effects)}</span>
      </span>
    );
  }
  return (
    <span
      className={item.ammoShort ? 'tone-warn figure' : 'figure'}
      title={`Recommended for ${groupDigits(item.ammoAgents)} Agents`}
    >
      {groupDigits(item.available)} / {groupDigits(item.ammoNeeded)}
      {item.ammoShort ? (
        <AmmoWarning
          title={`${item.name} ${groupDigits(item.available)}, below ${groupDigits(item.ammoNeeded)} for ${groupDigits(item.ammoAgents)} Agents`}
        />
      ) : null}
    </span>
  );
}

/** "2 Rifles", "1 Ballistic vest", "50 Pistol ammo": each chosen entry by count and name, one per line. */
function chosenLines(
  items: readonly EquipmentItemView[],
  count: (item: EquipmentItemView) => number,
): string[] {
  return items
    .filter((item) => count(item) > 0)
    .map((item) =>
      item.kind === 'ammo' ? `${groupDigits(count(item))} ${item.name}` : countedItem(count(item), item.name),
    );
}

/** STVIEW, Trading, item 1: the label, then each chosen entry on a line of its own. */
function Chosen(props: { label: string; lines: readonly string[] }) {
  return (
    <div className="trade-chosen">
      <span className="label">{props.label}</span>
      {props.lines.length === 0 ? (
        <span className="muted">nothing</span>
      ) : (
        props.lines.map((line) => <span key={line}>{line}</span>)
      )}
    </div>
  );
}

/**
 * STVIEW, Trade count: one control for both directions of one Item, a count below 0 selling and above 0 buying,
 * between a left and a right arrow; the column header names the directions, "Sell" over the left and "Buy" over the
 * right. The count shows its sign and its direction's colour, "−5" in Positive and "+10" in Accent text, with "Sell 5"
 * or "Buy 10" as its tooltip. "all" before the left arrow sets the count to the sale limit. The arrows step by what the
 * Price is for, i.e. by a pack of rounds for an AmmoType.
 */
function TradeControl(props: {
  name: string;
  count: number;
  /** How many can be sold at most, i.e. the count can go down to minus this. */
  saleLimit: number;
  canBuy: boolean;
  /** How many a press of an arrow adds or takes away without Shift or Ctrl. */
  step: number;
  testId: string;
  onChange: (count: number) => void;
}) {
  const { count, saleLimit, canBuy, step } = props;
  const steps = (change: string) =>
    `${change} · Shift: ${groupDigits(10 * step)} · Ctrl: ${groupDigits(100 * step)}`;
  const by = step === 1 ? 'one' : groupDigits(step);
  const most = canBuy ? Number.MAX_SAFE_INTEGER : 0;
  const clamp = (value: number) => Math.max(-saleLimit, Math.min(most, Number.isFinite(value) ? value : 0));
  const [draft, setDraft] = useState<string | null>(null);
  const shown = count > 0 ? `+${count}` : count < 0 ? `−${-count}` : '0';
  const tone =
    count < 0 ? 'trade-count tone-good' : count > 0 ? 'trade-count tone-accent' : 'trade-count muted';
  const commit = () => {
    if (draft !== null) {
      const parsed = Number(draft.replace('−', '-').replace('+', '').trim());
      props.onChange(clamp(Number.isNaN(parsed) ? count : Math.trunc(parsed)));
      setDraft(null);
    }
  };
  const move = (direction: 1 | -1, event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    props.onChange(clamp(count + direction * step * stepOf(event)));
  };
  const keepShift = (event: { shiftKey: boolean; preventDefault: () => void }) => {
    if (event.shiftKey) {
      event.preventDefault();
    }
  };
  return (
    <span className="trade-control" data-testid={props.testId}>
      <button
        type="button"
        className="stepper-link"
        disabled={saleLimit === 0 || count === -saleLimit}
        title={`Sell every ${props.name} that can be sold`}
        onClick={() => props.onChange(-saleLimit)}
      >
        all
      </button>
      {/* STVIEW, Trade count: the left arrow moves towards selling, so from a purchase it buys one fewer; it stops
          only at the sale limit. */}
      <button
        type="button"
        className="btn trade-step"
        disabled={count <= -saleLimit}
        title={steps(count > 0 ? `Buy ${by} fewer` : `Sell ${by} more`)}
        aria-label={count > 0 ? `Buy ${by} fewer ${props.name}` : `Sell ${by} more ${props.name}`}
        onMouseDown={keepShift}
        onClick={(event) => move(-1, event)}
      >
        ◀
      </button>
      <input
        type="text"
        inputMode="numeric"
        className={tone}
        aria-label={`${props.name} to trade: below 0 sells, above 0 buys`}
        title={
          count < 0
            ? `Sell ${groupDigits(-count)}`
            : count > 0
              ? `Buy ${groupDigits(count)}`
              : 'Nothing traded'
        }
        value={draft ?? shown}
        onFocus={(event) => {
          setDraft(String(count));
          event.currentTarget.select();
        }}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit();
          }
        }}
      />
      {/* STVIEW, Trade count: the right arrow moves towards buying, so from a sale it sells one fewer; an Item that
          is not Unlocked stops at 0. */}
      <button
        type="button"
        className="btn trade-step"
        disabled={count >= most}
        title={count < 0 ? steps(`Sell ${by} fewer`) : canBuy ? steps(`Buy ${by} more`) : 'Not unlocked'}
        aria-label={count < 0 ? `Sell ${by} fewer ${props.name}` : `Buy ${by} more ${props.name}`}
        onMouseDown={keepShift}
        onClick={(event) => move(1, event)}
      >
        ▶
      </button>
    </span>
  );
}

/** STVIEW: the Storage View, which shows the agency's gear and what it can buy, and sells and buys in one trade. */
export function StorageView(props: {
  state: CurrentLiveWorldStateView;
  locked: string | null;
  /** STVIEW, Equip button: opens the Equip table as a Follow. */
  onShow: (target: ReportTarget) => void;
  onClose: () => void;
}) {
  const { player } = theEngine();
  const place = usePlace();
  const view = props.state.agency.equipment;
  // STVIEW, Trade count: one signed count per row, below 0 selling and above 0 buying.
  const [trades, setTrades] = useState<Record<string, number>>({});
  const folds = useFoldedGroups();
  const [takeEquipped, setTakeEquipped] = useState(false);
  // STVIEW, Storage table: every Item and AmmoType that is Unlocked or owned; nothing says what would unlock the rest.
  const shown = view.items.filter((item) => item.unlocked || item.owned > 0);
  const ammoName = (id: string) => view.items.find((item) => item.id === id)?.name ?? id;
  const limit = (item: EquipmentItemView) =>
    takeEquipped && item.kind !== 'ammo' ? item.owned : item.available;
  const tradeOf = (item: EquipmentItemView) => trades[item.id] ?? 0;
  const sellCount = (item: EquipmentItemView) => Math.min(Math.max(0, -tradeOf(item)), limit(item));
  const buyCount = (item: EquipmentItemView) => (item.unlocked ? Math.max(0, tradeOf(item)) : 0);
  const selling = shown.filter((item) => sellCount(item) > 0);
  const buying = shown.filter((item) => buyCount(item) > 0);
  const earns = saleValue(tradeEntries(selling, sellCount), view);
  const cost = purchaseCost(tradeEntries(buying, buyCount), view);
  const money = props.state.agency.money;
  const missing = cost - money - earns;
  const stripped = takeEquipped ? strippedAgents(props.state, selling, sellCount) : null;
  const nothing = selling.length === 0 && buying.length === 0;
  const clear = () => {
    setTrades({});
  };
  // STVIEW, Trading: the sale first, so that its money pays for the purchase; each is one Player action.
  const trade = () => {
    const sale = selling.map((item) => ({ id: item.id, count: sellCount(item) }));
    const purchase = buying.map((item) => ({ id: item.id, count: buyCount(item) }));
    const equipped = takeEquipped;
    clear();
    void (async () => {
      if (sale.length > 0 && (await run(() => player.actions.sellItems(sale, equipped))) === null) {
        return;
      }
      if (purchase.length > 0) {
        await run(() => player.actions.buyItems(purchase));
      }
    })();
  };
  return (
    <DetailView
      id="storage"
      title="Storage"
      actions={
        // STVIEW, Equip button: at the right end of the title row, before the Back control; not shown while the Back
        // control already returns to the Equip table.
        place.back?.label === '‹ Equip' ? undefined : (
          <Button
            kind="plain"
            className="title-row-link"
            testId="storage-to-equip"
            onClick={() => {
              props.onShow({ kind: 'equip' });
            }}
          >
            Equip
          </Button>
        )
      }
      aside={
        <>
          Money {groupDigits(money)}
          <span className="muted" data-testid="storage-value-note">
            {' '}
            · {valueNote(view)}
          </span>
          {/* STVIEW, Totals: what all the gear is worth, at the end of the header. */}
          <span data-testid="storage-totals">
            {' '}
            · Owned worth {worthText(view, view.items, (item) => item.owned)} · Available worth{' '}
            {worthText(view, view.items, (item) => item.available)}
          </span>
        </>
      }
      onClose={props.onClose}
    >
      <div className="storage-trade">
        <Grid
          // VIS, Tables: Item holds "Reinforced ballistic vest" after its indent (189 px), Stats "20 ⚔ Machine gun ammo"
          // and "28 ⚔ Laser pistol battery" on one line (270 px), the counts "10,000" (74 px), Price the dearest Item's
          // "4,000", and Sell · Buy its "all", arrows, and count, so that the table and the trade panel, at its least
          // width of 300 px, fit the Reference window side by side.
          widths={['192px', '272px', '76px', '60px', '76px', '72px', '72px', '196px']}
          className="equipment-table"
          testId="storage-table"
        >
          <thead>
            <tr>
              <th>Item</th>
              <th>Stats</th>
              <th className="num">Owned</th>
              <th className="num" title="Equipped count">
                Equip.
              </th>
              <th className="num" title="Count in Storage">
                Avail.
              </th>
              <th className="num">Price</th>
              <th className="num" title="Sale value of one">
                Value
              </th>
              {/* STVIEW, Storage table, Sell · Buy: the header names the directions the arrows move the count. */}
              <th className="trade-head" title="Below 0 sells, above 0 buys">
                <span>Sell</span>
                <span>Buy</span>
              </th>
            </tr>
          </thead>
          {GROUPS.map((group) => {
            const items = shown.filter((item) => item.kind === group.kind);
            const all = view.items.filter((item) => item.kind === group.kind);
            const sum = (f: (item: EquipmentItemView) => number) =>
              all.reduce((total, item) => total + f(item), 0);
            const pack = packOf(view, group.kind);
            // STVIEW, Storage table: the row of a group whose Price is for more than one says for how many.
            const per = pack === 1 ? null : `per ${groupDigits(pack)}`;
            return (
              <tbody key={group.kind} data-testid={`storage-group-${group.kind}`}>
                <tr {...folds.row(group.kind, group.name)}>
                  <td colSpan={2}>
                    {folds.mark(group.kind)} {group.name}
                  </td>
                  <td className="num">{groupDigits(sum((item) => item.owned))}</td>
                  <td className="num">
                    {group.kind === 'ammo' ? '–' : groupDigits(sum((item) => item.equipped))}
                  </td>
                  <td className="num">{groupDigits(sum((item) => item.available))}</td>
                  <td className="num muted">{per}</td>
                  <td className="num muted">{per}</td>
                  <td />
                </tr>
                {folds.isFolded(group.kind) ? null : items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="muted">
                      Nothing yet
                    </td>
                  </tr>
                ) : (
                  items.map((item) => (
                    <tr key={item.id} data-testid={`storage-${item.id}`}>
                      <td className="indent">{item.name}</td>
                      <td>
                        <Stats item={item} ammoName={ammoName} />
                      </td>
                      <td className="num">{groupDigits(item.owned)}</td>
                      <td className="num">{item.kind === 'ammo' ? '–' : groupDigits(item.equipped)}</td>
                      <td className="num">{groupDigits(item.available)}</td>
                      <td className="num">{item.unlocked ? groupDigits(item.price) : ''}</td>
                      <td className="num">{worthText(view, [item], () => pack)}</td>
                      <td>
                        <TradeControl
                          name={item.name}
                          count={tradeOf(item)}
                          saleLimit={limit(item)}
                          canBuy={item.unlocked}
                          step={pack}
                          testId={`trade-${item.id}`}
                          onChange={(value) => setTrades({ ...trades, [item.id]: value })}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            );
          })}
        </Grid>
        {/* STVIEW, Trading: a panel on the right of the table, taking the width it leaves, its parts from its top and
            the lists last, so that adding to them never moves the controls. */}
        <aside className="trade-panel" data-testid="trade-bar">
          <div className="trade-line">
            {/* Each part keeps its words together, so the panel wraps only between parts. */}
            <span className="figure trade-sums">
              <span>
                Earns <span className="tone-good">+{groupDigits(earns)}</span> ·
              </span>{' '}
              <span>
                Costs <span className={missing > 0 ? 'tone-bad' : undefined}>{groupDigits(cost)}</span> ·
              </span>{' '}
              <span>Money after {groupDigits(money + earns - cost)}</span>
              {missing > 0 ? (
                <>
                  {' '}
                  <span className="tone-bad">· {groupDigits(missing)} missing</span>
                </>
              ) : null}
            </span>
          </div>
          {/* STVIEW, Trading, item 3: how many Agents the sale takes equipment off, each Agent in the tooltip. */}
          {stripped === null || stripped.agents === 0 ? null : (
            <div
              className="trade-line tone-warn"
              title={stripped.lines.join('\n')}
              data-testid="trade-stripped"
            >
              {groupDigits(stripped.agents)} {stripped.agents === 1 ? 'Agent loses' : 'Agents lose'} equipment
            </div>
          )}
          <div className="trade-line">
            <label className="trade-check">
              <input
                type="checkbox"
                checked={takeEquipped}
                onChange={(event) => setTakeEquipped(event.target.checked)}
                data-testid="allow-selling-equipped"
              />
              Allow selling equipped
            </label>
            <span className="trade-buttons">
              <Button disabledReason={nothing ? 'Nothing is chosen.' : null} onClick={clear}>
                Reset
              </Button>
              <Button
                kind="primary"
                testId="trade"
                disabledReason={
                  props.locked ??
                  (nothing
                    ? 'Nothing is chosen.'
                    : missing > 0
                      ? `${groupDigits(missing)} money missing.`
                      : null)
                }
                onClick={trade}
              >
                Trade
              </Button>
            </span>
          </div>
          <div className="trade-chosen-pair">
            <Chosen label="Selling" lines={chosenLines(selling, sellCount)} />
            <Chosen label="Buying" lines={chosenLines(buying, buyCount)} />
          </div>
        </aside>
      </div>
    </DetailView>
  );
}

/**
 * STVIEW, Trading, item 3: how many Agents a sale takes an Item off, and one line for each such Agent and Item in the
 * order EQUIP, Selling Items, takes them: the lowest Average level first, and among equal the higher Instance ID number.
 */
function strippedAgents(
  state: CurrentLiveWorldStateView,
  chosen: readonly EquipmentItemView[],
  count: (item: EquipmentItemView) => number,
): { agents: number; lines: string[] } {
  const view = state.agency.equipment;
  const agents = new Set<string>();
  const number = (id: string) => Number(id.slice(id.lastIndexOf('-') + 1));
  const lines: string[] = [];
  for (const item of chosen) {
    const { id, kind, name } = item;
    if (kind === 'ammo') {
      continue;
    }
    let rest = count(item) - item.available;
    const holders = state.agents
      .filter((agent) => agent.agentStatus !== 'Killed' && agent.agentStatus !== 'Dismissed')
      .filter((agent) => countOn(agent, { id, kind }) > 0)
      .sort((x, y) => x.averageLevel - y.averageLevel || number(y.id) - number(x.id));
    for (const agent of holders) {
      // Each gives all they have before the next gives any.
      const gives = Math.min(rest, countOn(agent, { id, kind }));
      if (gives <= 0) {
        break;
      }
      rest -= gives;
      agents.add(agent.id);
      lines.push(
        kind === 'explosive'
          ? `${agent.name} loses ${countedItem(gives, name)}`
          : `${agent.name} loses ${name} → ${kind === 'weapon' ? view.fallbackWeaponName : view.fallbackArmorName}`,
      );
    }
  }
  return { agents: agents.size, lines };
}
