/**
 * CSIM2, Combat panel: the panel at the right side of the Map view on which a Tactical combat is set up, placed, and
 * played by hand. It shows one of three parts, after how far the Tactical combat has come: the setup, Placement, or
 * the Tactical rounds. It draws what the Combat simulator V2 hands it and reports what the Game designer asks for;
 * what it reads is decided in `combat-v2/combat-model.ts`, and the rules are those of `session.combatSimulator`.
 */
import {
  FACING_NAMES,
  SIDES,
  SIDE_NAMES,
  TACTICAL_SPEED_MAX,
  type Side,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalOptions,
} from '../../engine/index.ts';
import {
  END_PHASE_KEY,
  INVALID_MAP_LINE,
  combatantsBySide,
  facingToThe,
  phaseLine,
  rotateLabel,
  rowAdded,
  rowChanged,
  rowRemoved,
  timeUnitsLine,
  type RotateSide,
  type SetupRows,
} from '../combat-v2/combat-model.ts';
import { Button } from '../ui.tsx';

/** CSIM2, Setup: who fights: the Agents' side above the Enemies' side, each as one row per Combatant. */
function Setup(props: {
  rows: SetupRows;
  mapValid: boolean;
  message: string | null;
  onRows: (rows: SetupRows) => void;
  onPlace: () => void;
}) {
  const { rows } = props;
  // While the Combat map shown is not valid, its line stands above Place; otherwise the message of a rejection does.
  const line = props.mapValid ? props.message : INVALID_MAP_LINE;
  return (
    <>
      {SIDES.map((side) => (
        <section key={side} className="combat-panel-part" aria-label={SIDE_NAMES[side]}>
          <h2 className="label">{SIDE_NAMES[side]}</h2>
          <div className="combat-setup-row combat-setup-heads" aria-hidden="true">
            <span>Name</span>
            <span>Tactical speed</span>
          </div>
          {rows[side].map((row, index) => {
            const place = index + 1;
            const who = `Combatant ${place} of the ${SIDE_NAMES[side]}`;
            return (
              <div key={place} className="combat-setup-row" data-testid={`combat-setup-row-${side}-${place}`}>
                <input
                  type="text"
                  aria-label={`Name of ${who}`}
                  data-testid={`combat-name-${side}-${place}`}
                  value={row.name}
                  onChange={(event) => {
                    props.onRows(rowChanged(rows, side, index, { name: event.target.value }));
                  }}
                />
                <input
                  type="number"
                  aria-label={`Tactical speed of ${who}`}
                  data-testid={`combat-speed-${side}-${place}`}
                  min={0}
                  max={TACTICAL_SPEED_MAX}
                  value={row.speed}
                  onChange={(event) => {
                    props.onRows(rowChanged(rows, side, index, { speed: event.target.value }));
                  }}
                />
                <Button
                  testId={`combat-remove-${side}-${place}`}
                  sound="select"
                  disabledReason={rows[side].length === 1 ? 'A side has at least 1 Combatant' : null}
                  onClick={() => {
                    props.onRows(rowRemoved(rows, side, index));
                  }}
                >
                  Remove
                </Button>
              </div>
            );
          })}
          <div className="combat-panel-buttons">
            <Button
              testId={`combat-add-${side}`}
              sound="select"
              onClick={() => {
                props.onRows(rowAdded(rows, side));
              }}
            >
              Add
            </Button>
          </div>
        </section>
      ))}
      <section className="combat-panel-part" aria-label="Place">
        {line === null ? null : (
          <p className="combat-panel-line tone-warning" data-testid="combat-setup-message">
            {line}
          </p>
        )}
        <div className="combat-panel-buttons">
          <Button
            kind="primary"
            testId="combat-place"
            disabledReason={props.mapValid ? null : 'This Combat map is not valid'}
            onClick={props.onPlace}
          >
            Place
          </Button>
        </div>
      </section>
    </>
  );
}

/** CSIM2, Tactical rounds, Combatants: every Combatant, the Agents' side first, with its Time Units. */
function Combatants(props: {
  state: TacticalCombatState;
  selected: string | null;
  /** Whether pressing the row of a Combatant selects it. */
  selectable: (combatant: TacticalCombatant) => boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <section className="combat-panel-part" aria-label="Combatants">
      {combatantsBySide(props.state).map(({ side, combatants }) => (
        <div key={side} className="combat-side" data-testid={`combat-side-${side}`}>
          <h2 className="label">{SIDE_NAMES[side]}</h2>
          {combatants.map((combatant) => {
            const selectable = props.selectable(combatant);
            const chosen = props.selected === combatant.id;
            return (
              <button
                key={combatant.id}
                type="button"
                className={`combat-row combat-row-${side}${chosen ? ' selected' : ''}`}
                data-testid={`combat-row-${combatant.id}`}
                data-sound="select"
                aria-pressed={chosen}
                disabled={!selectable}
                title={selectable ? undefined : `It is not the Tactical phase of the ${SIDE_NAMES[side]}`}
                onClick={() => {
                  props.onSelect(combatant.id);
                }}
              >
                <span className="combat-row-name">{combatant.name}</span>
                <span className="combat-row-units num">{timeUnitsLine(combatant)}</span>
              </button>
            );
          })}
        </div>
      ))}
    </section>
  );
}

/** The selected Combatant: its name, its Facing, and the two buttons that give it the Facing 45° to either side. */
function Selected(props: {
  combatant: TacticalCombatant | null;
  /** What a Rotation by 45° costs, in hundredths of a Time Unit; null in Placement, where it costs nothing. */
  cost: number | null;
  /** Why the Combatant cannot be given the Facing to that side, or null when it can. */
  blocked: (side: RotateSide) => string | null;
  onRotate: (side: RotateSide) => void;
}) {
  const { combatant } = props;
  return (
    <section className="combat-panel-part" aria-label="Selected Combatant" data-testid="combat-selected">
      {combatant === null ? (
        <p className="combat-panel-line muted">No Combatant is selected.</p>
      ) : (
        <p className="combat-panel-line">
          <strong data-testid="combat-selected-name">{combatant.name}</strong>
          <span data-testid="combat-selected-facing"> · Facing {FACING_NAMES[combatant.facing]}</span>
        </p>
      )}
      <div className="combat-panel-buttons">
        {(['left', 'right'] as const).map((side) => (
          <Button
            key={side}
            testId={`combat-rotate-${side}`}
            sound="select"
            keyHint={side === 'left' ? 'Left arrow' : 'Right arrow'}
            disabledReason={combatant === null ? 'No Combatant is selected' : props.blocked(side)}
            onClick={() => {
              props.onRotate(side);
            }}
          >
            {rotateLabel(side, props.cost)}
          </Button>
        ))}
      </div>
    </section>
  );
}

const otherSide = (side: Side): Side => (side === 'agents' ? 'enemies' : 'agents');

export function CombatPanel(props: {
  rows: SetupRows;
  /** The Tactical combat under way, or null while the setup shows. */
  state: TacticalCombatState | null;
  selected: string | null;
  /** What the selected Combatant can do, in the Tactical rounds. */
  options: TacticalOptions | null;
  mapValid: boolean;
  message: string | null;
  /** CSIM2, Tactical rounds, Readouts: the line of the Path, and the lines of the outlook. */
  moveReadout: string | null;
  outlookReadout: readonly string[] | null;
  onRows: (rows: SetupRows) => void;
  onPlace: () => void;
  onSelect: (id: string) => void;
  onRotate: (side: RotateSide) => void;
  onBegin: () => void;
  onBackToSetup: () => void;
  onEndPhase: () => void;
  onEndCombat: () => void;
}) {
  const { state } = props;
  const combatant = state?.combatants.find((item) => item.id === props.selected) ?? null;
  return (
    <aside className="combat-panel" data-testid="combat-panel" aria-label="Combat panel">
      {state === null ? (
        <div data-testid="combat-setup">
          <Setup
            rows={props.rows}
            mapValid={props.mapValid}
            message={props.message}
            onRows={props.onRows}
            onPlace={props.onPlace}
          />
        </div>
      ) : state.stage === 'placement' ? (
        <div data-testid="combat-placement">
          <section className="combat-panel-part" aria-label="Placement">
            <p className="combat-panel-phase" data-testid="combat-phase">
              {phaseLine(state)}
            </p>
            <p className="combat-panel-line secondary">
              Drag a Combatant to a Tile of the Starting area of its side.
            </p>
          </section>
          <Combatants
            state={state}
            selected={props.selected}
            selectable={() => true}
            onSelect={props.onSelect}
          />
          <Selected combatant={combatant} cost={null} blocked={() => null} onRotate={props.onRotate} />
          <section className="combat-panel-part" aria-label="Begin">
            <div className="combat-panel-buttons">
              <Button kind="primary" testId="combat-begin" onClick={props.onBegin}>
                Begin
              </Button>
              <Button testId="combat-back-to-setup" sound="back" onClick={props.onBackToSetup}>
                Back to setup
              </Button>
            </div>
          </section>
        </div>
      ) : (
        <div data-testid="combat-rounds">
          <section className="combat-panel-part" aria-label="Tactical phase">
            <p className="combat-panel-phase" data-testid="combat-phase">
              {phaseLine(state)}
            </p>
          </section>
          <Combatants
            state={state}
            selected={props.selected}
            selectable={(item) => item.side === state.phase}
            onSelect={props.onSelect}
          />
          <Selected
            combatant={combatant}
            cost={state.rules.rotationCost}
            blocked={(side) =>
              combatant !== null &&
              props.options?.rotations.some(
                (rotation) => rotation.facing === facingToThe(side, combatant.facing),
              ) === true
                ? null
                : 'Not enough Time Units'
            }
            onRotate={props.onRotate}
          />
          <section className="combat-panel-part" aria-label="Readouts" data-testid="combat-readouts">
            {combatant === null ? (
              <p className="combat-panel-line muted">Select a Combatant to see what it can do.</p>
            ) : (
              <>
                <p className="combat-panel-line" data-testid="combat-move-readout">
                  {props.moveReadout ?? 'Point at a tinted Tile to see the Move to it.'}
                </p>
                <ul className="combat-outlook" data-testid="combat-outlook-readout">
                  {props.outlookReadout === null || props.outlookReadout.length === 0 ? (
                    <li className="muted">
                      No Combatant of the {SIDE_NAMES[otherSide(combatant.side)]} in Line of sight.
                    </li>
                  ) : (
                    // Two Combatants may bear one name, so a line is told from the next by its place.
                    props.outlookReadout.map((line, index) => <li key={`${index} ${line}`}>{line}</li>)
                  )}
                </ul>
              </>
            )}
          </section>
          <section className="combat-panel-part" aria-label="End">
            <div className="combat-panel-buttons">
              <Button
                kind="primary"
                testId="combat-end-phase"
                shortcut={END_PHASE_KEY}
                onClick={props.onEndPhase}
              >
                End phase
              </Button>
              <Button testId="combat-end" onClick={props.onEndCombat}>
                End combat
              </Button>
            </div>
          </section>
        </div>
      )}
    </aside>
  );
}
