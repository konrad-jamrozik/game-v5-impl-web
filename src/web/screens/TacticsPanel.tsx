/**
 * TSIM, Tactics panel: what the Tactics simulator puts in the Combat panel: the Drill tab of the setup, and the
 * Tactician and Values tabs. They draw what the Tactics simulator hands them and report what the Game
 * designer asks for; what they say is decided in `tactics/lines.ts`. Its Combatant archetypes tab is that of
 * `CombatSetup.tsx`.
 */
import { useState } from 'react';
import {
  SIDES,
  SIDE_NAMES,
  STANCE_NAMES,
  type CombatMode,
  type TacticalCombatState,
  type TacticalParametersKind,
} from '../../engine/index.ts';
import { MAP_PALETTE } from '../tactical-combat/palette.ts';
import type { SetupContent } from '../tactical-combat/team-rows.ts';
import { TEST_TIERS, TACTICAL_AI_TESTS, expectationText } from '../tactics/tactical-ai-tests.ts';
import type { Drill } from '../tactics/drill-ground.ts';
import { DRILLS, drillLines } from '../tactics/drills.ts';
import { tacticianBlock, tacticianEntries, tacticianEntryLine } from '../tactics/lines.ts';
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
import { Button, letGo } from '../ui.tsx';
import { SetupFoot } from './CombatSetup.tsx';

/** TSIM, Drills: the Drills as the select lists them: those that show a behaviour, and the tests of each tier. */
const DRILL_GROUPS: readonly { readonly label: string; readonly drills: readonly Drill[] }[] = [
  { label: 'Drills', drills: DRILLS },
  ...TEST_TIERS.map((tier, place) => ({
    label: `Test tier ${place + 1}: ${tier}`,
    drills: TACTICAL_AI_TESTS.filter((test) => test.tier === place + 1),
  })),
];

/** TAITEST: what must come of a test in a Combat mode, under its name; nothing for another Drill. */
function Expected({ drill, mode }: { drill: Drill; mode: CombatMode }) {
  const test = TACTICAL_AI_TESTS.find((item) => item.id === drill.id);
  return test === undefined ? null : (
    <>
      <h3 className="label">Passes when all of these hold</h3>
      <ul className="tsim-expected" data-testid="tsim-expected">
        {test.expects
          .filter((expectation) => expectation.mode === undefined || expectation.mode === mode)
          .map((expectation) => (
            <li key={expectation.text}>{expectationText(expectation)}</li>
          ))}
        <li>In all fights together: no more Nonsense than is allowed</li>
      </ul>
    </>
  );
}

/**
 * TSIM, Tactics panel, Setup, Drill tab: the Drill select with the line of what the Drill shows, the Combatants of each
 * side, the Combat mode select, the Seed field, the Plain view checkbox, and Place.
 */
export function DrillTab(props: {
  /** What the Combatants are filled from, with the Combatant archetypes of the Tactics values. */
  content: SetupContent;
  drill: Drill;
  /** TREC, Cut-outs: the Cut-out that the screen was opened with, which the select then offers too; null without one. */
  cutOut: Drill | null;
  onDrill: (id: string) => void;
  mode: CombatMode;
  onMode: (mode: CombatMode) => void;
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
            {props.cutOut === null ? null : (
              <optgroup label="Cut-out">
                <option value={props.cutOut.id}>{props.cutOut.name}</option>
              </optgroup>
            )}
            {DRILL_GROUPS.map(({ label, drills }) => (
              <optgroup key={label} label={label}>
                {drills.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <p className="combat-panel-line secondary" data-testid="tsim-drill-shows">
          {drill.shows}
        </p>
        <Expected drill={drill} mode={props.mode} />
      </section>
      <section className="combat-panel-part" aria-label="Combatants">
        {SIDES.map((side) => (
          <div key={side} className="tsim-drill-side" data-testid={`tsim-drill-${side}`}>
            <h2 className="label" style={{ color: MAP_PALETTE.areas[side] }}>
              {SIDE_NAMES[side]}
            </h2>
            {drillLines(content, drill, side).map((line) => (
              <p key={line.name} className="combat-panel-line">
                <strong>{line.name}</strong> · <span title={line.description}>{line.archetype}</span> ·{' '}
                {line.level} · {line.weapon} · {line.health}
                {line.stance === null ? null : ` · ${STANCE_NAMES[line.stance]}`}
              </p>
            ))}
          </div>
        ))}
      </section>
      <SetupFoot
        mode={{ value: props.mode, onChoose: props.onMode }}
        seed={props.seed}
        onSeed={props.onSeed}
        plainViewOn={props.plainViewOn}
        onPlainView={props.onPlainView}
        line={props.message}
        disabledReason={props.mapMissing ? 'The Game build has no Combat map of this Drill' : null}
        onPlace={props.onPlace}
      />
    </>
  );
}

/** TSIM, Tactician: one block for each side, the Agents' side first, and the Tactician log of each. */
export function TacticianTab(props: {
  state: TacticalCombatState;
  onSelectTeam: (combatants: readonly string[]) => void;
}) {
  const { state } = props;
  return (
    <div className="tsim-tab" data-testid="tsim-tactician">
      {SIDES.map((side) => {
        const block = tacticianBlock(state, side);
        const entries = tacticianEntries(state.trace, side);
        return (
          <section
            key={side}
            className="combat-panel-part"
            aria-label={SIDE_NAMES[side]}
            data-testid={`tsim-tactician-${side}`}
          >
            <h2 className="label" style={{ color: MAP_PALETTE.areas[side] }}>
              {SIDE_NAMES[side]}
            </h2>
            <dl className="tsim-facts">
              <dt>Search</dt>
              <dd data-testid={`tsim-search-${side}`}>{block.search}</dd>
            </dl>
            <div className="tsim-teams" aria-label="Fire teams" data-testid={`tsim-plans-${side}`}>
              {block.fireTeams.map((team) => (
                <button
                  key={team.number}
                  type="button"
                  className="combat-log-line tsim-team"
                  data-testid={`tsim-team-${side}-${team.number}`}
                  data-sound="select"
                  title="Select the Combatants of this Fire team"
                  onClick={(event) => {
                    props.onSelectTeam(team.combatants.map((item) => item.id));
                    letGo(event);
                  }}
                >
                  <strong>{team.heading}</strong>
                  {team.combatants.map((item) => (
                    <span key={item.id} className="tsim-job">
                      {item.leader ? `★ ${item.name}` : item.name} {item.does}
                    </span>
                  ))}
                </button>
              ))}
            </div>
            <h3 className="label">Tactician log</h3>
            <div className="tsim-log" data-testid={`tsim-tactician-log-${side}`}>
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
