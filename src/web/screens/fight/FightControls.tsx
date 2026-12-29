/**
 * CSIM, Layout, and MSCR: the controls over the Map view that every screen has on which a Tactical combat shows, each a
 * component of its own, since the Mission screen arranges them otherwise than the simulators do: the Run controls, which
 * show while the fight or its replay does, and the buttons that say how the Map view draws.
 */
import type { ReactNode } from 'react';
import { isWaiting } from '../../../engine/index.ts';
import {
  CROWNS_KEY,
  LOOK_KEY,
  ROOFS_KEY,
  WALLS_KEY,
  crownsButtonLabel,
  lookButtonLabel,
  nextLook,
  roofsButtonLabel,
  roofsDisabledReason,
  wallsButtonLabel,
} from '../../combat-simulator.ts';
import {
  BACK_PHASE_KEY,
  FINISH_ACTION_KEY,
  FINISH_PHASE_KEY,
  PANEL_KEY,
  SPEEDS,
  STEP_KEY,
  finishActionDisabledReason,
  finishDisabledReason,
  nextPanelChoice,
  panelButtonLabel,
  replayStepLabel,
  replayTimeLine,
  speedLabel,
  stepOffer,
  timeLine,
  type ReplayStep,
} from '../../tactical-combat/combat-model.ts';
import type { MapSceneHandle } from '../../tactical-combat/map-scene.ts';
import { phaseBack } from '../../tactical-combat/turn-based/phase-steps.ts';
import type { ViewOptions } from '../../tactical-combat/view-options.ts';
import { FLAG_KEY } from '../../recordings/recording-lines.ts';
import { Button } from '../../ui.tsx';
import type { FightView } from './use-fight-view.ts';
import type { FightOnScreen } from './use-fight.ts';

/** What the controls that say how a fight is looked at read and set. */
export interface OptionsHeld {
  readonly options: ViewOptions;
  readonly setOptions: (change: Partial<ViewOptions>) => void;
}

/** CSIM, Run controls: why those that finish something at once are disabled while one of them does. */
const FINISHING = 'What comes next is being worked out';

/** CSIM, Run controls: a bar and one arrow, as on a tape player: back to the start of a Phase, or on to its end. */
function PhaseSymbol({ to }: { to: 'start' | 'end' }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <rect x={to === 'start' ? 0 : 9.5} y="0" width="2.5" height="12" fill="currentColor" />
      <path d={to === 'start' ? 'M12 0 L3.5 6 L12 12 Z' : 'M0 0 L8.5 6 L0 12 Z'} fill="currentColor" />
    </svg>
  );
}

/** TREC, Coming back to a fight: why no step leads on from as far as a Tactical recording is played out. */
const PLAYED_THIS_FAR = 'The fight is played out only this far yet';

/** Run controls, Time line: how long the fight has gone on, or, in a replay, the moment that shows and the end. */
export function RunTime({ held, view }: { held: FightOnScreen; view: FightView }) {
  const { tactical, ended, rewound, running, recorded } = held;
  const { read: shownState } = view;
  return tactical === null || shownState === null ? null : ended || rewound ? (
    <span className="sim2-time" data-testid="combat-replay-time">
      {replayTimeLine(shownState.time, recorded.goesTo ?? tactical.time)}
    </span>
  ) : (
    <span className="sim2-time" data-testid="combat-time">
      {timeLine(tactical.time, running)}
      {tactical.retreating ? (
        <span className="tone-warning" data-testid="combat-retreating">
          {' '}
          Retreating
        </span>
      ) : null}
    </span>
  );
}

/** Run controls: Play, the Speed, and, where Flags are set, the button that sets one; `children` stand beside them. */
export function PlayControls({
  held,
  options,
  setOptions,
  records,
  children,
}: OptionsHeld & { held: FightOnScreen; records: boolean; children?: ReactNode }) {
  const { running, unwatchable, recorded, togglePlay } = held;
  const { speed } = options;
  return (
    <div className="sim2-stack-row">
      <Button
        kind="primary"
        testId="combat-play"
        keyHint="Space"
        disabledReason={unwatchable}
        onClick={togglePlay}
      >
        {running ? 'Pause' : 'Play'}
      </Button>
      {/* The select stands without a label, so that the row keeps to two lines: its tooltip names it. */}
      <select
        data-testid="combat-speed"
        aria-label="Speed"
        title="Speed"
        value={speed}
        onChange={(event) => {
          setOptions({ speed: Number(event.target.value) });
          event.currentTarget.blur();
        }}
      >
        {SPEEDS.map((item) => (
          <option key={item} value={item}>
            {speedLabel(item)}
          </option>
        ))}
      </select>
      {/* TREC, Flags: beside Play, since it is pressed while the fight goes on. */}
      {records ? (
        <Button
          testId="combat-flag"
          className="flag-button"
          sound="select"
          {...(recorded.flagSet === null ? { shortcut: FLAG_KEY } : { keyHint: FLAG_KEY })}
          tooltip="Mark this moment with a Flag, to come back to it and to write a note on it"
          disabledReason={unwatchable}
          onClick={recorded.flag}
        >
          ⚑ {recorded.flagSet ?? 'Flag'}
        </Button>
      ) : null}
      {children}
    </div>
  );
}

/**
 * Run controls: in the fight and at its end, also while it runs, a button for each of `steps` moves the slider of the
 * replay, and at the latest moment of the fight the two smallest let the fight go on. In a Turn-based Tactical combat
 * the others go by what is done, e.g. to the end of the Phase.
 */
export function StepControls({
  held,
  view,
  steps,
}: {
  held: FightOnScreen;
  view: FightView;
  steps: readonly ReplayStep[];
}) {
  const { tactical, ended, unwatchable, finishing, recorded, backPhase, finish, takeStep } = held;
  const { read: shownState, actor, actorId } = view;
  if (tactical === null || shownState === null) {
    return null;
  }
  return (
    <div className="sim2-steps" data-testid="combat-replay-steps">
      {tactical.turn === null ? null : (
        <Button
          testId="combat-phase-back"
          className="sim2-phase-step"
          sound="select"
          keyHint={BACK_PHASE_KEY}
          tooltip="Back to the start of this Phase, or at its start to that of the Phase before it"
          disabledReason={
            unwatchable ??
            (phaseBack(tactical, shownState.time) === null ? 'This is the start of the fight' : null)
          }
          onClick={backPhase}
        >
          <PhaseSymbol to="start" />
        </Button>
      )}
      {steps.map((step) => {
        const offer = stepOffer(step, shownState.time, tactical.time, ended, isWaiting(tactical));
        return (
          <Button
            key={replayStepLabel(step)}
            testId={`combat-replay-step-${step.by < 0 ? 'back' : 'on'}-${Math.abs(step.by)}${step.unit === 'tick' ? '-tick' : ''}`}
            sound="select"
            {...(step.by === 1 && step.unit === 'timeUnit' ? { keyHint: STEP_KEY } : {})}
            disabledReason={
              unwatchable ??
              (offer.kind !== 'none'
                ? null
                : step.by > 0 && recorded.playedOn
                  ? PLAYED_THIS_FAR
                  : offer.reason)
            }
            onClick={() => {
              takeStep(step);
            }}
          >
            {replayStepLabel(step)}
          </Button>
        );
      })}
      {tactical.turn === null ? null : (
        <>
          <Button
            testId="combat-finish-action"
            sound="select"
            keyHint={FINISH_ACTION_KEY}
            tooltip={`Finish at once what ${actor?.name ?? 'the selected Combatant'} does next: all of their way, or one Fire, Blow, or Release`}
            disabledReason={
              unwatchable ??
              (finishing ? FINISHING : finishActionDisabledReason(tactical, shownState, actor, ended))
            }
            onClick={() => {
              if (actorId !== null) {
                finish({ kind: 'action', combatant: actorId });
              }
            }}
          >
            Finish action
          </Button>
          <Button
            testId="combat-finish-phase"
            className="sim2-phase-step"
            sound="select"
            keyHint={FINISH_PHASE_KEY}
            tooltip="Finish this Phase at once"
            disabledReason={
              unwatchable ?? (finishing ? FINISHING : finishDisabledReason(tactical, shownState, ended))
            }
            onClick={() => {
              finish({ kind: 'phase' });
            }}
          >
            <PhaseSymbol to="end" />
          </Button>
        </>
      )}
    </div>
  );
}

/** Layout: a button that says how the Map view draws the Combat map, and is pressed by a key as well. */
export function LookButton({
  of,
  options,
  setOptions,
}: OptionsHeld & {
  /** Walls cuts the walls down, Look steps through the looks, and the other two hide what stands over the ground. */
  of: 'walls' | 'look' | 'roofs' | 'crowns';
}) {
  const { cutWalls, look, roofsShown, crownsShown } = options;
  const { shortcut, label, change, disabledReason } = {
    walls: {
      shortcut: WALLS_KEY,
      label: wallsButtonLabel(cutWalls),
      change: { cutWalls: !cutWalls },
      disabledReason: null,
    },
    look: {
      shortcut: LOOK_KEY,
      label: lookButtonLabel(look),
      change: { look: nextLook(look) },
      disabledReason: null,
    },
    roofs: {
      shortcut: ROOFS_KEY,
      label: roofsButtonLabel(roofsShown),
      change: { roofsShown: !roofsShown },
      disabledReason: roofsDisabledReason(look, cutWalls),
    },
    crowns: {
      shortcut: CROWNS_KEY,
      label: crownsButtonLabel(crownsShown),
      change: { crownsShown: !crownsShown },
      disabledReason: null,
    },
  }[of];
  return (
    <Button
      testId={`sim2-${of}`}
      sound="select"
      shortcut={shortcut}
      disabledReason={disabledReason}
      onClick={() => {
        setOptions(change);
      }}
    >
      {label}
    </Button>
  );
}

/** Layout, Reset view: puts the camera back into the opening view. */
export function ResetViewButton({ scene }: { scene: { readonly current: MapSceneHandle | null } }) {
  return (
    <Button
      testId="sim2-reset-view"
      sound="select"
      onClick={() => {
        scene.current?.resetView();
      }}
    >
      Reset view
    </Button>
  );
}

/** Layout, Grid: the checkbox that shows and hides the grid of Tiles. */
export function GridCheckbox({ options, setOptions }: OptionsHeld) {
  const { gridShown } = options;
  return (
    <label className="inline" title="Show the grid of Tiles on the floor">
      <input
        type="checkbox"
        data-testid="sim2-grid"
        checked={gridShown}
        onChange={(event) => {
          setOptions({ gridShown: event.target.checked });
          event.currentTarget.blur();
        }}
      />
      <span>Grid</span>
    </label>
  );
}

/** Layout, Panel: steps the Combat panel through wide, narrow, and hidden. */
export function PanelButton({
  options,
  setOptions,
  disabledReason = null,
}: OptionsHeld & {
  /** Why another panel stands in its place, e.g. that of the Map editor. */
  disabledReason?: string | null;
}) {
  return (
    <Button
      testId="sim2-panel"
      sound="select"
      shortcut={PANEL_KEY}
      disabledReason={disabledReason}
      onClick={() => {
        setOptions({ panel: nextPanelChoice(options.panel) });
      }}
    >
      {panelButtonLabel(options.panel)}
    </Button>
  );
}
