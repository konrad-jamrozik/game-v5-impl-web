/**
 * TSIM, Tactics panel: what the Tactics simulator puts in the Combat panel: its tabs, the Drill tab of the setup, and
 * the Tactician, Decisions, and Values tabs. They draw what the Tactics simulator hands them and report what the Game
 * designer asks for; what they say is decided in `tactics/lines.ts`.
 */
import { useState } from 'react';
import {
  SIDES,
  SIDE_NAMES,
  STANCE_NAMES,
  type AttributeProfileGdr,
  type CombatSimulatorContent,
  type TacticalCombatState,
  type TacticalParametersKind,
  type TacticianOutlook,
} from '../../engine/index.ts';
import { MAP_PALETTE } from '../combat-v2/palette.ts';
import { DRILLS, drillLines, type Drill } from '../tactics/drills.ts';
import {
  DECISIONS_CHOICES,
  decisionLine,
  decisionReason,
  decisionRows,
  listedDecisions,
  tacticianBlock,
  tacticianEntries,
  tacticianEntryLine,
  type DecisionsOf,
} from '../tactics/lines.ts';
import {
  NO_VALUE_EDITS,
  VALUES_CHOICES,
  editCount,
  tacticsValuesGdrText,
  tacticsValuesOf,
  valueRows,
  withValueEdit,
  withoutValueEdit,
  type TacticsValues,
  type ValueEdits,
} from '../tactics/values.ts';
import { Button } from '../ui.tsx';
import { SeedPart } from './CombatPanel.tsx';

/** A field that takes the keys of the screen once it is used, so it gives them back when its value is chosen. */
const letGo = (event: { readonly currentTarget: HTMLElement }): void => {
  event.currentTarget.blur();
};

/** TSIM, Tactics panel: a row of tabs at its top. */
export function TacticsTabs<Tab extends string>(props: {
  tabs: readonly { readonly tab: Tab; readonly label: string }[];
  current: Tab;
  onTab: (tab: Tab) => void;
}) {
  return (
    <div className="ssim-tabs tsim-tabs" role="tablist" data-testid="tsim-tabs">
      {props.tabs.map(({ tab, label }) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={props.current === tab}
          className={`compendium-tab${props.current === tab ? ' compendium-tab-on' : ''}`}
          data-testid={`tsim-tab-${tab}`}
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

/**
 * TSIM, Tactics panel, Setup, Drill tab: the Drill select with the line of what the Drill shows, the Combatants of each
 * side, the Seed field, the Plain view checkbox, and Place.
 */
export function DrillTab(props: {
  content: CombatSimulatorContent;
  profiles: readonly AttributeProfileGdr[];
  drill: Drill;
  onDrill: (id: string) => void;
  seed: string;
  onSeed: (seed: string) => void;
  plainViewOn: boolean;
  onPlainView: (on: boolean) => void;
  message: string | null;
  mapMissing: boolean;
  onPlace: () => void;
}) {
  const { content, drill } = props;
  return (
    <>
      <section className="combat-panel-part" aria-label="Drill">
        <label className="combat-seed">
          <span className="label">Drill</span>
          <select
            data-testid="tsim-drill"
            value={drill.id}
            onChange={(event) => {
              props.onDrill(event.target.value);
              letGo(event);
            }}
          >
            {DRILLS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <p className="combat-panel-line secondary" data-testid="tsim-drill-shows">
          {drill.shows}
        </p>
      </section>
      <section className="combat-panel-part" aria-label="Combatants">
        {SIDES.map((side) => (
          <div key={side} className="tsim-drill-side" data-testid={`tsim-drill-${side}`}>
            <h2 className="label" style={{ color: MAP_PALETTE.areas[side] }}>
              {SIDE_NAMES[side]}
            </h2>
            {drillLines(content, props.profiles, drill, side).map((line) => (
              <p key={line.name} className="combat-panel-line">
                <strong>{line.name}</strong> · {line.weapon}
                {line.profile === null ? null : ` · ${line.profile}`} · {line.health}
                {line.stance === null ? null : ` · ${STANCE_NAMES[line.stance]}`}
              </p>
            ))}
          </div>
        ))}
      </section>
      <SeedPart
        seed={props.seed}
        onSeed={props.onSeed}
        plainViewOn={props.plainViewOn}
        onPlainView={props.onPlainView}
      />
      <section className="combat-panel-part" aria-label="Place">
        {props.message === null ? null : (
          <p className="combat-panel-line tone-warning" data-testid="combat-setup-message">
            {props.message}
          </p>
        )}
        <div className="combat-panel-buttons">
          <Button
            kind="primary"
            testId="combat-place"
            disabledReason={props.mapMissing ? 'The Game build has no Combat map of this Drill' : null}
            onClick={props.onPlace}
          >
            Place
          </Button>
        </div>
      </section>
    </>
  );
}

/** TSIM, Tactician: one block for each side, the Agents' side first, and the Tactician log of each. */
export function TacticianTab(props: {
  state: TacticalCombatState;
  outlooks: readonly TacticianOutlook[] | null;
  onSelectTeam: (combatants: readonly string[]) => void;
}) {
  const { state } = props;
  return (
    <div className="tsim-tab" data-testid="tsim-tactician">
      {(props.outlooks ?? []).map((outlook) => {
        const block = tacticianBlock(state, outlook);
        const entries = tacticianEntries(state.trace, outlook.side);
        return (
          <section
            key={outlook.side}
            className="combat-panel-part"
            aria-label={SIDE_NAMES[outlook.side]}
            data-testid={`tsim-tactician-${outlook.side}`}
          >
            <h2 className="label" style={{ color: MAP_PALETTE.areas[outlook.side] }}>
              {SIDE_NAMES[outlook.side]}
            </h2>
            <dl className="tsim-facts">
              <dt>Search</dt>
              <dd data-testid={`tsim-search-${outlook.side}`}>{block.search}</dd>
              <dt>Bounding overwatch</dt>
              <dd data-testid={`tsim-bounding-${outlook.side}`}>{block.bounding}</dd>
              <dt>Under fire</dt>
              <dd data-testid={`tsim-under-fire-${outlook.side}`}>{block.underFire}</dd>
              <dt>Flanking</dt>
              <dd data-testid={`tsim-flanking-${outlook.side}`}>{block.flanking}</dd>
              <dt>Pathfinder</dt>
              <dd data-testid={`tsim-pathfinder-${outlook.side}`}>{block.pathfinder}</dd>
            </dl>
            <div className="tsim-teams" aria-label="Fire teams">
              {block.fireTeams.map((team) => (
                <button
                  key={team.number}
                  type="button"
                  className="combat-log-line tsim-team"
                  data-testid={`tsim-team-${outlook.side}-${team.number}`}
                  data-sound="select"
                  title="Select the Combatants of this Fire team"
                  onClick={(event) => {
                    props.onSelectTeam(team.combatants.map((item) => item.id));
                    letGo(event);
                  }}
                >
                  <strong>
                    Fire team {team.number} ({team.half})
                  </strong>
                  {': '}
                  {team.combatants.map((item, place) => (
                    <span key={item.id}>
                      {place === 0 ? '' : ', '}
                      {item.leader ? <strong>★ {item.name}</strong> : item.name}
                      {item.task === '' ? '' : ` ${item.task}`}
                    </span>
                  ))}
                </button>
              ))}
            </div>
            <h3 className="label">Tactician log</h3>
            <div className="tsim-log" data-testid={`tsim-tactician-log-${outlook.side}`}>
              {entries.length === 0 ? (
                <p className="combat-panel-line muted">Nothing yet.</p>
              ) : (
                entries.map((entry, place) => (
                  <p key={place} className="combat-panel-line">
                    {tacticianEntryLine(state, entry)}
                  </p>
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** How many lines of the Decisions list show; the latest are the ones shown. */
const DECISIONS_SHOWN = 300;

/**
 * TSIM, Decisions: the Thinking line of the selected Combatant, the Decisions select, the List, and the Detail of the
 * pressed decision.
 */
export function DecisionsTab(props: {
  state: TacticalCombatState;
  /** TSIM, Decisions, Thinking: the line of the selected Combatant, by the state shown; null while none is selected. */
  thinking: string | null;
  selected: string | null;
  decisionsOf: DecisionsOf;
  onDecisionsOf: (of: DecisionsOf) => void;
  /** The place in the Decision trace of the pressed decision; null while none is pressed. */
  pressed: number | null;
  onPress: (index: number, time: number, combatant: string) => void;
}) {
  const { state } = props;
  const listed = listedDecisions(state.trace, props.decisionsOf, props.selected);
  const pressedEntry = props.pressed === null ? undefined : state.trace?.[props.pressed];
  const decision = pressedEntry?.kind === 'decision' ? pressedEntry : null;
  const { thinking } = props;
  return (
    <div className="tsim-tab" data-testid="tsim-decisions">
      <section className="combat-panel-part" aria-label="Thinking">
        <p className="combat-panel-line" data-testid="tsim-thinking">
          {thinking ?? 'No Combatant is selected.'}
        </p>
        <label className="inline">
          <span>Decisions of</span>
          <select
            data-testid="tsim-decisions-of"
            value={props.decisionsOf}
            onChange={(event) => {
              props.onDecisionsOf(event.target.value as DecisionsOf);
              letGo(event);
            }}
          >
            {DECISIONS_CHOICES.map(({ choice, label }) => (
              <option key={choice} value={choice}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </section>
      {decision === null ? null : (
        <section className="combat-panel-part" aria-label="Detail" data-testid="tsim-decision-detail">
          <p className="combat-panel-line" data-testid="tsim-decision-reason">
            {decisionReason(state, decision)}
          </p>
          <table className="tsim-table">
            <thead>
              <tr>
                <th>Tile</th>
                <th className="num">Tile score</th>
                <th className="num">Offence</th>
                <th className="num">Risk</th>
                <th className="num">Travel</th>
                <th className="num">Pull</th>
                <th className="num">Spacing</th>
                <th className="num">Shelter</th>
                <th className="num">Field of fire</th>
                <th>Body</th>
              </tr>
            </thead>
            <tbody>
              {decisionRows(state, decision).map((row) => (
                <tr key={row.tile} className={row.settled ? 'tsim-settled' : undefined}>
                  <td>
                    {row.tile}
                    {row.present ? <span className="secondary"> present</span> : null}
                  </td>
                  <td className="num">{row.score}</td>
                  <td className="num">{row.offence}</td>
                  <td className="num">{row.risk}</td>
                  <td className="num">{row.travel}</td>
                  <td className="num">{row.pull}</td>
                  <td className="num">{row.spacing}</td>
                  <td className="num">{row.shelter}</td>
                  <td className="num">{row.fieldOfFire}</td>
                  <td>{row.body}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section className="combat-panel-part tsim-list-part" aria-label="Decisions">
        {listed.length === 0 ? (
          <p className="combat-panel-line muted">No decision yet.</p>
        ) : (
          listed.slice(0, DECISIONS_SHOWN).map(({ index, decision: item }) => (
            <button
              key={index}
              type="button"
              className={`combat-log-line tsim-decision${props.pressed === index ? ' tsim-pressed' : ''}${
                item.settledBy === 'kept' ? ' secondary' : ''
              }`}
              data-testid="tsim-decision"
              data-sound="select"
              onClick={(event) => {
                props.onPress(index, item.time, item.combatant);
                letGo(event);
              }}
            >
              {decisionLine(state, item)}
            </button>
          ))
        )}
      </section>
    </div>
  );
}

/** A field of a Tactics value: it hands its text over when it is left or Enter is pressed, not on every keystroke. */
function ValueInput(props: {
  testId: string;
  label: string;
  shown: string;
  onCommit: (text: string) => string | null;
}) {
  const [draft, setDraft] = useState<{ from: string; text: string } | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const text = draft !== null && draft.from === props.shown ? draft.text : props.shown;
  const commit = () => {
    if (draft === null || draft.text === props.shown) {
      setDraft(null);
      setRefused(null);
      return;
    }
    const refusal = props.onCommit(draft.text);
    setRefused(refusal);
    if (refusal === null) {
      setDraft(null);
    }
  };
  return (
    <>
      <input
        type="text"
        inputMode="decimal"
        className={`tsim-value-input${refused === null ? '' : ' tsim-refused'}`}
        aria-label={props.label}
        data-testid={props.testId}
        value={text}
        title={refused ?? undefined}
        onChange={(event) => {
          setDraft({ from: props.shown, text: event.target.value });
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit();
          }
          event.stopPropagation();
        }}
      />
      {refused === null ? null : <span className="tone-warning tsim-refusal">{refused}</span>}
    </>
  );
}

/** TSIM, Values: how many of the Tactics values differ from those of the Game build. */
const countLine = (count: number): string =>
  count === 0
    ? 'The Tactics values are those of the Game build.'
    : `${count} Tactics ${count === 1 ? 'value differs' : 'values differ'} from the Game build.`;

/**
 * TSIM, Values: the select of the GDR, then one row for each of its properties, each with its name, a number field, and
 * a Reset button; Reset all and Copy as GDR text act on all three GDRs.
 */
export function ValuesTab(props: {
  base: TacticsValues;
  edits: ValueEdits;
  onEdits: (edits: ValueEdits) => void;
  kind: TacticalParametersKind;
  onKind: (kind: TacticalParametersKind) => void;
}) {
  const [copied, setCopied] = useState(false);
  const { kind } = props;
  const rows = valueRows(props.base, props.edits, kind);
  const count = VALUES_CHOICES.reduce((sum, choice) => sum + editCount(props.edits, choice.kind), 0);
  return (
    <div className="tsim-tab" data-testid="tsim-values">
      <section className="combat-panel-part">
        <label className="combat-seed">
          <span className="label">Values of</span>
          <select
            data-testid="tsim-values-of"
            value={kind}
            onChange={(event) => {
              props.onKind(event.target.value as TacticalParametersKind);
              letGo(event);
            }}
          >
            {VALUES_CHOICES.map((choice) => {
              const edited = editCount(props.edits, choice.kind);
              return (
                <option key={choice.kind} value={choice.kind}>
                  {edited === 0 ? choice.label : `${choice.label} (${edited})`}
                </option>
              );
            })}
          </select>
        </label>
        <div className="combat-panel-buttons">
          <Button
            testId="tsim-values-reset-all"
            sound="select"
            disabledReason={count > 0 ? null : 'The Tactics values are those of the Game build'}
            onClick={() => {
              props.onEdits(NO_VALUE_EDITS);
            }}
          >
            Reset all
          </Button>
          <Button
            testId="tsim-values-copy-gdr"
            sound="select"
            tooltip="tactical_ai_parameters.yaml, tactical_detection_parameters.yaml, and tactical_strain_parameters.yaml with the Tactics values"
            onClick={() => {
              const text = tacticsValuesGdrText(tacticsValuesOf(props.base, props.edits));
              void navigator.clipboard?.writeText(text).then(() => {
                setCopied(true);
              });
            }}
          >
            Copy as GDR text
          </Button>
          {copied ? <span className="secondary">Copied</span> : null}
        </div>
        <p className="combat-panel-line secondary" data-testid="tsim-values-count">
          {countLine(count)}
        </p>
      </section>
      <section className="combat-panel-part">
        <table className="tsim-table tsim-values-table">
          <tbody>
            {rows.map((row) => (
              <tr
                key={`${kind} ${row.property}`}
                data-testid={`tsim-value-${row.key}`}
                className={row.edited ? 'tsim-edited' : undefined}
              >
                <td className="ssim-key" title={row.note}>
                  {row.key}
                </td>
                <td title={row.note}>
                  <ValueInput
                    testId={`tsim-value-field-${row.key}`}
                    label={row.key}
                    shown={row.shown}
                    onCommit={(text) => {
                      const next = withValueEdit(props.base, props.edits, kind, row.property, text);
                      if ('refused' in next) {
                        return next.refused;
                      }
                      props.onEdits(next.edits);
                      return null;
                    }}
                  />
                </td>
                <td>
                  <Button
                    testId={`tsim-value-reset-${row.key}`}
                    sound="select"
                    disabledReason={row.edited ? null : 'The value is that of the Game build'}
                    onClick={() => {
                      props.onEdits(withoutValueEdit(props.edits, kind, row.property));
                    }}
                  >
                    Reset
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
