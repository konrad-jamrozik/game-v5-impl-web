/**
 * CSIM2, Combat panel: the panel at the right side of the Map view on which a Tactical combat is set up, placed,
 * played by hand, and read back. It shows one of four parts, after how far the Tactical combat has come: the setup,
 * Placement, the Tactical rounds, or its end. It draws what the Combat simulator V2 hands it and reports what the
 * Game designer asks for; what it reads is decided in `combat-v2/combat-model.ts`, and the rules are those of
 * `session.combatSimulator`.
 */
import { useEffect, useRef } from 'react';
import {
  FACING_NAMES,
  SIDES,
  SIDE_NAMES,
  type ShotType,
  type Side,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalOptions,
  type TacticalWeapon,
} from '../../engine/index.ts';
import {
  AIMING_HELP_LINE,
  END_PHASE_KEY,
  INVALID_MAP_LINE,
  PLACEMENT_HELP_LINE,
  REPLAY_STEPS,
  SETUP_FIELDS,
  SHOT_KEYS,
  ableToFight,
  armorLine,
  combatantsBySide,
  conditionLine,
  facingToThe,
  healthLine,
  logLines,
  outcomeLine,
  phaseLine,
  replayMoved,
  replayPositionLine,
  rotateLabel,
  rowAdded,
  rowChanged,
  rowRemoved,
  shotLabel,
  shotRows,
  sideShotsLine,
  timeUnitsLine,
  type LogLine,
  type RotateSide,
  type SetupRows,
} from '../combat-v2/combat-model.ts';
import { Button } from '../ui.tsx';

/** CSIM2, Setup: who fights: the Agents' side above the Enemies' side, each as one row per Combatant, and the seed. */
function Setup(props: {
  rows: SetupRows;
  weapons: readonly TacticalWeapon[];
  seed: string;
  mapValid: boolean;
  message: string | null;
  onRows: (rows: SetupRows) => void;
  onSeed: (seed: string) => void;
  onPlace: () => void;
}) {
  const { rows, weapons } = props;
  // While the Combat map shown is not valid, its line stands above Place; otherwise the message of a rejection does.
  const line = props.mapValid ? props.message : INVALID_MAP_LINE;
  return (
    <>
      {SIDES.map((side) => (
        <section key={side} className="combat-panel-part" aria-label={SIDE_NAMES[side]}>
          <h2 className="label">{SIDE_NAMES[side]}</h2>
          <div className="combat-setup-row combat-setup-heads">
            <span>Name</span>
            {SETUP_FIELDS.map((field) => (
              // The tooltip of a short head gives its term in full.
              <span key={field.key} title={field.head === field.term ? undefined : field.term}>
                {field.head}
              </span>
            ))}
            <span>Tactical weapon</span>
            <span />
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
                {SETUP_FIELDS.map((field) => (
                  <input
                    key={field.key}
                    type="number"
                    aria-label={`${field.term} of ${who}`}
                    data-testid={`combat-${field.key}-${side}-${place}`}
                    min={field.min}
                    max={field.max}
                    value={row[field.key]}
                    onChange={(event) => {
                      props.onRows(rowChanged(rows, side, index, { [field.key]: event.target.value }));
                    }}
                  />
                ))}
                <select
                  aria-label={`Tactical weapon of ${who}`}
                  data-testid={`combat-weapon-${side}-${place}`}
                  value={row.weapon}
                  onChange={(event) => {
                    props.onRows(rowChanged(rows, side, index, { weapon: event.target.value }));
                  }}
                >
                  {weapons.map((weapon) => (
                    <option key={weapon.id} value={weapon.id}>
                      {weapon.name}
                    </option>
                  ))}
                </select>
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
                props.onRows(rowAdded(rows, side, weapons));
              }}
            >
              Add
            </Button>
          </div>
        </section>
      ))}
      <section className="combat-panel-part" aria-label="Seed">
        <label className="combat-seed">
          <span className="label">Seed</span>
          <input
            type="text"
            data-testid="combat-seed"
            value={props.seed}
            onChange={(event) => {
              props.onSeed(event.target.value);
            }}
          />
        </label>
      </section>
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

/**
 * CSIM2, Tactical rounds, Combatants: every Combatant, the Agents' side first, with its current health over its
 * effective max health, its current armor while it has any, and its Time Units, or what it is when it is not Able to
 * fight.
 */
function Combatants(props: {
  state: TacticalCombatState;
  selected: string | null;
  /** Why pressing the row of a Combatant does not select it, or null when it does. */
  blocked: (combatant: TacticalCombatant) => string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <section className="combat-panel-part" aria-label="Combatants">
      {combatantsBySide(props.state).map(({ side, combatants }) => (
        <div key={side} className="combat-side" data-testid={`combat-side-${side}`}>
          <h2 className="label">{SIDE_NAMES[side]}</h2>
          {combatants.map((combatant) => {
            const blocked = props.blocked(combatant);
            const chosen = props.selected === combatant.id;
            const armor = armorLine(combatant);
            const condition = conditionLine(combatant);
            return (
              <button
                key={combatant.id}
                type="button"
                className={`combat-row combat-row-${side}${chosen ? ' selected' : ''}${condition === null ? '' : ' fallen'}`}
                data-testid={`combat-row-${combatant.id}`}
                data-sound="select"
                aria-pressed={chosen}
                disabled={blocked !== null}
                title={blocked ?? undefined}
                onClick={() => {
                  props.onSelect(combatant.id);
                }}
              >
                <span className="combat-row-name">{combatant.name}</span>
                <span className="combat-row-health num" data-testid={`combat-health-${combatant.id}`}>
                  {healthLine(combatant)}
                  {armor === null ? null : <span className="combat-row-armor"> {armor}</span>}
                </span>
                <span className="combat-row-units num" data-testid={`combat-units-${combatant.id}`}>
                  {condition ?? timeUnitsLine(combatant)}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </section>
  );
}

/**
 * The selected Combatant: its name, its Facing, its Tactical weapon, and the two buttons that give it the Facing 45°
 * to either side.
 */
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
          <span data-testid="combat-selected-weapon"> · {combatant.weapon.name}</span>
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

/** CSIM2, Shot rows: each target of the selected Combatant, with one button for each Shot type it can be shot by. */
function Shots(props: {
  state: TacticalCombatState;
  combatant: TacticalCombatant | null;
  options: TacticalOptions | null;
  /** The target that is picked, which the S key and the A key shoot at. */
  picked: string | null;
  onShoot: (target: string, shotType: ShotType) => void;
}) {
  const rows = props.options === null ? [] : shotRows(props.state, props.options.shots);
  return (
    <section className="combat-panel-part" aria-label="Shots" data-testid="combat-shots">
      {props.combatant === null ? (
        <p className="combat-panel-line muted">Select a Combatant to see its shots.</p>
      ) : rows.length === 0 ? (
        <p className="combat-panel-line muted" data-testid="combat-no-target">
          No Combatant of the other side in Line of sight.
        </p>
      ) : (
        rows.map((row) => {
          const picked = props.picked === row.target;
          return (
            <div
              key={row.target}
              className={`combat-shot-row${picked ? ' picked' : ''}`}
              data-testid={`combat-shot-row-${row.target}`}
              data-picked={picked}
            >
              <p className="combat-panel-line" data-testid={`combat-shot-target-${row.target}`}>
                {row.line}
              </p>
              <div className="combat-panel-buttons">
                {row.shots.map((shot) => (
                  <Button
                    key={shot.shotType}
                    testId={`combat-shot-${row.target}-${shot.shotType}`}
                    disabledReason={shot.affordable ? null : 'Not enough Time Units'}
                    {...(picked ? { keyHint: SHOT_KEYS[shot.shotType] } : {})}
                    onClick={() => {
                      props.onShoot(row.target, shot.shotType);
                    }}
                  >
                    {shotLabel(shot)}
                  </Button>
                ))}
              </div>
            </div>
          );
        })
      )}
    </section>
  );
}

/**
 * CSIM2, Log lines: the lines of the Tactical log, the latest last. In the Tactical rounds the latest is kept in view;
 * at the end the line of the Tactical action shown is marked and kept in view, and pressing a line shows the Tactical
 * combat as its Tactical action left it.
 */
function TacticalLog(props: {
  lines: readonly LogLine[];
  /** The number of the Tactical action shown, at the end; null in the Tactical rounds. */
  marked: number | null;
  onShow: ((number: number) => void) | null;
}) {
  const { lines, marked, onShow } = props;
  const list = useRef<HTMLOListElement>(null);
  const inView = marked ?? lines.at(-1)?.number ?? null;
  useEffect(() => {
    const element = list.current;
    if (element === null || inView === null) {
      return;
    }
    const line = element.querySelector<HTMLElement>(`[data-number="${inView}"]`);
    if (line === null) {
      return;
    }
    // Only the list scrolls, so that the panel stays where it is. The list is the offset parent of its lines.
    const top = line.offsetTop;
    const bottom = top + line.offsetHeight;
    if (bottom > element.scrollTop + element.clientHeight) {
      element.scrollTop = bottom - element.clientHeight;
    } else if (top < element.scrollTop) {
      element.scrollTop = top;
    }
  }, [inView, lines.length]);
  return (
    <section className="combat-panel-part" aria-label="Tactical log">
      <h2 className="label">Tactical log</h2>
      <ol className="combat-log" ref={list} data-testid="combat-log">
        {lines.map((line) => {
          const shown = marked === line.number;
          return (
            <li key={line.number} data-number={line.number} className={shown ? 'marked' : undefined}>
              {onShow === null ? (
                line.text
              ) : (
                <button
                  type="button"
                  className="combat-log-line"
                  data-testid={`combat-log-line-${line.number}`}
                  data-sound="select"
                  aria-current={shown}
                  onClick={() => {
                    onShow(line.number);
                  }}
                >
                  {line.text}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const otherSide = (side: Side): Side => (side === 'agents' ? 'enemies' : 'agents');

export function CombatPanel(props: {
  rows: SetupRows;
  /** CSIM2, Setup: every Tactical weapon, in the order the select lists them. */
  weapons: readonly TacticalWeapon[];
  seed: string;
  /** The Tactical combat under way or ended, or null while the setup shows. */
  state: TacticalCombatState | null;
  /** CSIM2, End and replay: the state the replay shows, once the Tactical combat has ended. */
  replayed: TacticalCombatState | null;
  selected: string | null;
  /** What the selected Combatant can do, in the Tactical rounds. */
  options: TacticalOptions | null;
  /** CSIM2, Shot rows: the target that is picked. */
  picked: string | null;
  /** Whether the rules allow the Retreat action now. */
  retreatAllowed: boolean;
  mapValid: boolean;
  message: string | null;
  /** CSIM2, Aiming by click: the message of the rejection of a Tactical action, which stands among the readouts. */
  rejection: string | null;
  /** CSIM2, Tactical rounds, Readouts: the line of the Path, and the lines of the outlook. */
  moveReadout: string | null;
  outlookReadout: readonly string[] | null;
  onRows: (rows: SetupRows) => void;
  onSeed: (seed: string) => void;
  onPlace: () => void;
  onSelect: (id: string) => void;
  onRotate: (side: RotateSide) => void;
  onBegin: () => void;
  onBackToSetup: () => void;
  onShoot: (target: string, shotType: ShotType) => void;
  onEndPhase: () => void;
  onRetreat: () => void;
  onEndCombat: () => void;
  /** CSIM2, End and replay: shows the Tactical combat as that many of its Tactical actions left it. */
  onReplay: (position: number) => void;
  onNewCombat: () => void;
}) {
  const { state } = props;
  const combatant = state?.combatants.find((item) => item.id === props.selected) ?? null;
  const total = state?.log.length ?? 0;
  const position = props.replayed?.log.length ?? total;
  return (
    <aside
      className={`combat-panel${state === null ? ' combat-panel-setup' : ''}`}
      data-testid="combat-panel"
      aria-label="Combat panel"
    >
      {state === null ? (
        <div data-testid="combat-setup">
          <Setup
            rows={props.rows}
            weapons={props.weapons}
            seed={props.seed}
            mapValid={props.mapValid}
            message={props.message}
            onRows={props.onRows}
            onSeed={props.onSeed}
            onPlace={props.onPlace}
          />
        </div>
      ) : state.stage === 'placement' ? (
        <div data-testid="combat-placement">
          <section className="combat-panel-part" aria-label="Placement">
            <p className="combat-panel-phase" data-testid="combat-phase">
              {phaseLine(state)}
            </p>
            <p className="combat-panel-line secondary">{PLACEMENT_HELP_LINE}</p>
          </section>
          <Combatants
            state={state}
            selected={props.selected}
            blocked={() => null}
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
      ) : state.stage === 'rounds' ? (
        <div data-testid="combat-rounds">
          <section className="combat-panel-part" aria-label="Tactical phase">
            <p className="combat-panel-phase" data-testid="combat-phase">
              {phaseLine(state)}
            </p>
          </section>
          <Combatants
            state={state}
            selected={props.selected}
            blocked={(item) =>
              !ableToFight(item)
                ? `${item.name} is not Able to fight`
                : item.side === state.phase
                  ? null
                  : `It is not the Tactical phase of the ${SIDE_NAMES[item.side]}`
            }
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
          <Shots
            state={state}
            combatant={combatant}
            options={props.options}
            picked={props.picked}
            onShoot={props.onShoot}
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
                {props.rejection === null ? (
                  <p className="combat-panel-line muted">{AIMING_HELP_LINE}</p>
                ) : (
                  <p className="combat-panel-line tone-warning" data-testid="combat-rejection">
                    {props.rejection}
                  </p>
                )}
              </>
            )}
          </section>
          <TacticalLog lines={logLines(state, 'begin')} marked={null} onShow={null} />
          <section className="combat-panel-part combat-panel-end" aria-label="End">
            <div className="combat-panel-buttons">
              <Button
                kind="primary"
                testId="combat-end-phase"
                shortcut={END_PHASE_KEY}
                onClick={props.onEndPhase}
              >
                End phase
              </Button>
              <Button
                testId="combat-retreat"
                disabledReason={
                  props.retreatAllowed
                    ? null
                    : `The Agents retreat in the Tactical phase of the ${SIDE_NAMES.agents}, while each Agent Able to fight stands in its Starting area`
                }
                onClick={props.onRetreat}
              >
                Retreat
              </Button>
              <Button testId="combat-end" onClick={props.onEndCombat}>
                End combat
              </Button>
            </div>
          </section>
        </div>
      ) : (
        <div className="combat-ended" data-testid="combat-ended">
          <section className="combat-panel-part" aria-label="Combat outcome">
            <p className="combat-panel-phase" data-testid="combat-outcome">
              {outcomeLine(state)}
            </p>
            {SIDES.map((side) => (
              <p key={side} className="combat-panel-line" data-testid={`combat-shots-of-${side}`}>
                {sideShotsLine(state, side)}
              </p>
            ))}
          </section>
          <Combatants
            state={props.replayed ?? state}
            selected={null}
            blocked={() => 'The Tactical combat has ended'}
            onSelect={props.onSelect}
          />
          <section className="combat-panel-part" aria-label="Replay" data-testid="combat-replay">
            <p className="combat-panel-line" data-testid="combat-replay-position">
              {replayPositionLine(position, total)}
            </p>
            <div className="combat-panel-buttons">
              {REPLAY_STEPS.map(({ step, label }) => {
                const to = replayMoved(position, total, step);
                return (
                  <Button
                    key={step}
                    testId={`combat-replay-${step}`}
                    sound="select"
                    disabledReason={
                      to !== position
                        ? null
                        : position === 0
                          ? 'The replay shows the start'
                          : 'The replay shows the last Tactical action'
                    }
                    {...(step === 'back'
                      ? { keyHint: 'Left arrow' }
                      : step === 'forward'
                        ? { keyHint: 'Right arrow' }
                        : {})}
                    onClick={() => {
                      props.onReplay(to);
                    }}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>
          </section>
          <TacticalLog
            lines={logLines(state, 'start')}
            marked={position === 0 ? null : position}
            onShow={props.onReplay}
          />
          <section className="combat-panel-part" aria-label="New combat">
            <div className="combat-panel-buttons">
              <Button kind="primary" testId="combat-new" onClick={props.onNewCombat}>
                New combat
              </Button>
            </div>
          </section>
        </div>
      )}
    </aside>
  );
}
