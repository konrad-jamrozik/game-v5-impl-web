/**
 * CSIM, Layout, TSIM, and TSUITE: the row of controls over the Map view of a simulator on which a Tactical combat is
 * tried or watched, two lines high, whose controls stand in stacks of two; and what a simulator does with a Tactical
 * combat that a Mission does not, i.e. to begin it again and to end it.
 */
import type { ComponentProps, ReactNode } from 'react';
import { askToConfirm } from '../confirm.ts';
import { SCREEN_LIMIT_KEY } from '../screen-limit-key.ts';
import { SCREEN_LIMIT_SETTING, SCREEN_LIMIT_SHORT_LABEL, SCREEN_LIMIT_TOOLTIP } from '../screen-limit.ts';
import { setSetting, settingValue, useSnapshot } from '../store.ts';
import { PHASE_REPLAY_STEPS, REPLAY_STEPS } from '../tactical-combat/combat-model.ts';
import type { MapSceneHandle } from '../tactical-combat/map-scene.ts';
import { Button, CloseControl } from '../ui.tsx';
import {
  GridCheckbox,
  LookButton,
  PanelButton,
  PlayControls,
  ResetViewButton,
  RunTime,
  StepControls,
  type OptionsHeld,
} from './fight/FightControls.tsx';
import { FightHelp, useFightHelp } from './fight/FightHelp.tsx';
import type { FightView } from './fight/use-fight-view.ts';
import type { FightOnScreen } from './fight/use-fight.ts';
import { VariantChoice } from './VariantChoice.tsx';
import { ViewSwitches } from './ViewSwitches.tsx';

/** Run controls, Restart combat and Restart with new seed: the Tactical combat again as it stood right after Begin. */
export function RestartButtons({
  held,
  newSeedTooltip,
  onRestart,
}: {
  held: FightOnScreen;
  newSeedTooltip: string;
  onRestart: (reseeded: boolean) => void;
}) {
  const { tactical, unwatchable, recorded } = held;
  return (
    <>
      <Button
        testId="combat-restart"
        sound="select"
        tooltip={`The same fight from its start, with the same seed, ${tactical?.seed ?? ''}`}
        disabledReason={unwatchable}
        onClick={() => {
          onRestart(false);
        }}
      >
        Restart combat
      </Button>
      <Button
        testId="combat-restart-new-seed"
        sound="select"
        tooltip={newSeedTooltip}
        disabledReason={recorded.watched ? 'A recorded fight is watched on its own seed' : null}
        onClick={() => {
          onRestart(true);
        }}
      >
        Restart with new seed
      </Button>
    </>
  );
}

/** Asks before a Tactical combat that has begun is dropped, so that the setup shows again. */
export function endCombat({ setRun, drop }: FightOnScreen): void {
  setRun(false);
  void askToConfirm({
    title: 'End the Tactical combat?',
    body: 'The Tactical combat is dropped, and the setup shows again.',
    confirm: 'End combat',
    irreversible: true,
  }).then((confirmed) => {
    if (confirmed) {
      drop();
    }
  });
}

export function SimulatorBar({
  title,
  under,
  held,
  view,
  options,
  setOptions,
  scene,
  play,
  ground,
  helpParts,
  isCatalogueOpen = false,
  panelDisabled = null,
  isWatched = true,
  onClose,
}: OptionsHeld & {
  title: string;
  /** What stands under the title until a Tactical combat is set up, whose time stands there from then on. */
  under?: ReactNode;
  held: FightOnScreen;
  view: FightView;
  scene: { readonly current: MapSceneHandle | null };
  /** What stands beside Play, e.g. Restart combat. */
  play: ReactNode;
  /** What says on which Combat map is fought; left out where the fights bring their own. */
  ground?: ReactNode;
  helpParts: ComponentProps<typeof FightHelp>['parts'];
  /** PCAT, Panel, Voxel outlines: whether the Piece catalogue is open, which has its own checkbox for them. */
  isCatalogueOpen?: boolean;
  /** Why another panel stands in the place of the Combat panel. */
  panelDisabled?: string | null;
  /**
   * Whether the fight is there to be watched, step by step and with what the Combatants see and do; not on the
   * Demolition simulator, on which there is none. So that has no Flag, no step, no View switch, and no Panel button.
   */
  isWatched?: boolean;
  onClose: () => void;
}) {
  const { tactical } = held;
  const { voxelsShown } = options;
  const help = useFightHelp(held.setRun);
  /** VIS, Screen limit: the checkbox sets it, as that of the Settings panel does. */
  const screenLimited = settingValue(useSnapshot().configuration, SCREEN_LIMIT_SETTING) === true;
  const viewOptions = { options, setOptions };
  return (
    <div className="sim2-bar">
      <div className="sim2-stack">
        <h1>{title}</h1>
        {/* Run controls, Time line: under the title. */}
        {tactical === null ? under : <RunTime held={held} view={view} />}
      </div>
      <VariantChoice fight={tactical === null ? undefined : (tactical.variant ?? null)} />
      {/* Run controls: shown while the Combat panel shows the fight or its end. */}
      {view.read === null || tactical === null ? null : (
        <div className="sim2-stack sim2-run" data-testid="sim2-run" data-stage={tactical.stage}>
          <PlayControls {...viewOptions} held={held} records={isWatched}>
            {play}
          </PlayControls>
          {isWatched ? (
            <StepControls
              held={held}
              view={view}
              steps={tactical.turn === null ? REPLAY_STEPS : PHASE_REPLAY_STEPS}
            />
          ) : null}
        </div>
      )}
      {ground}
      <div className="sim2-stack">
        <LookButton of="walls" {...viewOptions} />
        <LookButton of="look" {...viewOptions} />
      </div>
      {/* Layout, Roofs and Crowns: each hides and shows what stands over the ground, the one apart from the other. */}
      <div className="sim2-stack">
        <LookButton of="roofs" {...viewOptions} />
        <LookButton of="crowns" {...viewOptions} />
      </div>
      <div className="sim2-stack sim2-stack-right">
        <div className="sim2-stack-row sim2-corner">
          {/* Layout, Reset view: in the first line of the last stack, where the row has room for it. */}
          <ResetViewButton scene={scene} />
          {/* Layout, Voxels: draws the outline of every Voxel of the Pieces and of the bodies. */}
          <label
            className="inline"
            title={
              isCatalogueOpen
                ? 'The Piece catalogue has its own Voxel outlines checkbox'
                : 'Outline every Voxel of each Piece and of the body of each Combatant, in their Side colour'
            }
          >
            <input
              type="checkbox"
              data-testid="sim2-voxels"
              checked={voxelsShown}
              disabled={isCatalogueOpen}
              onChange={(event) => {
                setOptions({ voxelsShown: event.target.checked });
                event.currentTarget.blur();
              }}
            />
            <span>Voxels</span>
          </label>
          <GridCheckbox {...viewOptions} />
          {/* CSIM, Layout, Screen limit: the checkbox that sets the Screen limit. */}
          <label className="inline" title={`${SCREEN_LIMIT_TOOLTIP} · Shortcut: ${SCREEN_LIMIT_KEY}`}>
            <input
              type="checkbox"
              data-testid="sim2-screen-limit"
              checked={screenLimited}
              onChange={(event) => {
                void setSetting(SCREEN_LIMIT_SETTING, event.target.checked);
                event.currentTarget.blur();
              }}
            />
            <span>{SCREEN_LIMIT_SHORT_LABEL}</span>
          </label>
          {/* Layout, Help: at the right end of the row of controls, beside the close control. Both stand in the first
              line of the stack, so that the Panel button below ends where the close control does. */}
          <FightHelp help={help} held={held} parts={helpParts} marks={isWatched} />
          <CloseControl
            testId="combat-simulator-close"
            title="Back to the Main menu"
            escape={false}
            onClose={onClose}
          />
        </div>
        {isWatched ? (
          <div className="sim2-stack-row">
            {view.read === null ? null : (
              <ViewSwitches options={options} onPress={setOptions} onHelp={help.show} />
            )}
            <PanelButton {...viewOptions} disabledReason={panelDisabled} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
