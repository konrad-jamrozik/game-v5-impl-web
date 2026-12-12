/** CSIM2, Setup, and TSIM, Tactics panel: a row of tabs at the top of the Combat panel. */
import { letGo } from '../ui.tsx';

export function PanelTabs<Tab extends string>(props: {
  /** What the test ids of the row and of its tabs start with, e.g. `tsim` for `tsim-tabs` and `tsim-tab-drill`. */
  testId: string;
  tabs: readonly { readonly tab: Tab; readonly label: string }[];
  current: Tab;
  onTab: (tab: Tab) => void;
}) {
  return (
    <div className="ssim-tabs combat-panel-tabs" role="tablist" data-testid={`${props.testId}-tabs`}>
      {props.tabs.map(({ tab, label }) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={props.current === tab}
          className={`compendium-tab${props.current === tab ? ' compendium-tab-on' : ''}`}
          data-testid={`${props.testId}-tab-${tab}`}
          data-sound="select"
          onClick={(event) => {
            props.onTab(tab);
            letGo(event);
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
