/**
 * AVIEW, Buy missing Ammo: the button that buys all Missing Ammo in one buyItems, enabled as Action preview reports it,
 * on its own Control backdrop with the text that names its numbers to its right. The Equip table and the team's Equip
 * table (MVIEW, Equipping the team) both show it in their title rows.
 */
import type { CurrentLiveWorldStateView } from '../../engine/index.ts';
import { missingAmmo, missingAmmoDisabledReason, missingAmmoSummary } from '../missing-ammo.ts';
import { act, theEngine } from '../store.ts';
import { Button } from '../ui.tsx';

export function BuyMissingAmmo(props: { state: CurrentLiveWorldStateView; locked: string | null }) {
  const { player } = theEngine();
  const missing = missingAmmo(props.state.agency.equipment);
  const money = props.state.agency.money;
  const summary = missingAmmoSummary(missing, money);
  const preview =
    missing.entries.length === 0
      ? null
      : player.queries.previewAction({ name: 'buyItems', args: { items: missing.entries } });
  const previewReason =
    preview === null
      ? null
      : !preview.ok
        ? preview.error.message
        : preview.value.available
          ? null
          : (preview.value.message ?? 'Unavailable.');
  const reason = props.locked ?? missingAmmoDisabledReason(missing, money, previewReason);
  return (
    <div className="control-backdrop buy-missing-ammo">
      <Button
        kind="plain"
        testId="buy-missing-ammo"
        disabledReason={reason}
        tooltip={missing.lines.join('\n')}
        onClick={() => {
          act(() => player.actions.buyItems(missing.entries));
        }}
      >
        Buy missing Ammo
      </Button>
      {summary === null ? null : (
        <span className="buy-missing-ammo-summary" data-testid="buy-missing-ammo-summary">
          {summary.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      )}
    </div>
  );
}
