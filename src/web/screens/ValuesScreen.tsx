/**
 * VALUES: the Values screen. The values of the game stand on tabs, each beside what follows from it, and whatever is changed
 * there becomes part of the Variant that is tried. Beside every tab stands all that is otherwise than in the game.
 *
 * It is a tool of the Game designer for a wide screen, so it is not laid out for the Reference window: in a smaller window
 * it scrolls.
 */
import { useEffect, useMemo, type ComponentType } from 'react';
import { gdrsOfVariant, type GdrCatalog, type RulesVariant } from '../../engine/index.ts';
import { pairingAt } from '../../simulators/values/site-fights.ts';
import { setSetting, settingValue, useSnapshot } from '../store.ts';
import { CloseControl } from '../ui.tsx';
import { VALUES_OPTIONS_SETTING, VALUES_TABS, valuesOptionsOf, type ValuesTab } from '../values/options.ts';
import { tacticalFights } from '../odds/tactical-fights.ts';
import { useTried } from '../variants/tried.ts';
import { useValueEditing } from '../variants/value-editing.ts';
import { PanelTabs } from './PanelTabs.tsx';
import { ChangedValues, ValuesHead } from './ValueFields.tsx';
import { ValuesAgents, ValuesLeads, ValuesMoney } from './ValuesAgency.tsx';
import { ValuesAll } from './ValuesAll.tsx';
import { ValuesAttributePoints } from './ValuesAttributePoints.tsx';
import { ValuesCampaign } from './ValuesCampaign.tsx';
import { ValuesCombat, useSiteFights } from './ValuesCombat.tsx';
import { ValuesFactions } from './ValuesFactions.tsx';
import { ValuesMatchUps } from './ValuesMatchUps.tsx';
import type { ValuesTabProps } from './ValuesParts.tsx';
import { ValuesRating } from './ValuesRating.tsx';
import { ValuesStealth } from './ValuesStealth.tsx';
import { VariantChoice } from './VariantChoice.tsx';

const TABS: Readonly<Record<ValuesTab, ComponentType<ValuesTabProps>>> = {
  combat: ValuesCombat,
  stealth: ValuesStealth,
  rating: ValuesRating,
  matchUps: ValuesMatchUps,
  agents: ValuesAgents,
  attributePoints: ValuesAttributePoints,
  money: ValuesMoney,
  leads: ValuesLeads,
  factions: ValuesFactions,
  campaign: ValuesCampaign,
  all: ValuesAll,
};

/** The GDRs with a Variant. The one that is tried was found to be right before, so there is always such a catalog. */
function gdrsWith(variant: RulesVariant | null): GdrCatalog {
  const gdrs = gdrsOfVariant(variant);
  if (!gdrs.ok) {
    throw new Error(gdrs.error.message);
  }
  return gdrs.value;
}

export function ValuesScreen({ onClose }: { onClose: () => void }) {
  const { configuration } = useSnapshot();
  const { chosen, rules } = useTried();
  const editing = useValueEditing();
  const gdrs = useMemo(() => gdrsWith(rules), [rules]);
  const stored = settingValue(configuration, VALUES_OPTIONS_SETTING);
  const options = useMemo(() => valuesOptionsOf(stored, gdrs), [stored, gdrs]);
  // The Tactical combats go on in the background whichever tab shows, and those with values that are changed meanwhile stop.
  const fights = useSiteFights(gdrs, options.team);
  useEffect(() => {
    const changes = chosen ?? { values: {} };
    tacticalFights.want(fights.map((fight) => pairingAt(fight, changes, rules)));
  }, [fights, chosen, rules]);
  useEffect(
    () => () => {
      tacticalFights.close();
    },
    [],
  );
  const onOptions: ValuesTabProps['onOptions'] = (change) => {
    void setSetting(VALUES_OPTIONS_SETTING, JSON.stringify({ ...options, ...change }));
  };
  const Tab = TABS[options.tab];
  return (
    <main className="simulator values-screen" data-testid="values-screen">
      <CloseControl testId="values-close" onClose={onClose} escape={false} />
      <header className="simulator-head">
        <h1>Values</h1>
        <VariantChoice />
      </header>
      <PanelTabs
        testId="values"
        tabs={VALUES_TABS}
        current={options.tab}
        onTab={(tab) => {
          onOptions({ tab });
        }}
      />
      <div className="values-columns">
        <div className="values-tab" data-testid="values-tab">
          <Tab editing={editing} gdrs={gdrs} options={options} onOptions={onOptions} />
        </div>
        <aside
          className="pane values-pane values-changed"
          aria-label="Changed values"
          data-testid="values-changed"
        >
          <h2>Changed values</h2>
          <ValuesHead editing={editing} places={editing.changed} />
          <ChangedValues editing={editing} places={editing.changed} />
        </aside>
      </div>
    </main>
  );
}
