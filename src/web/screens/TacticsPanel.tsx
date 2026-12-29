/**
 * TSIM, Tactics panel: what the Tactics simulator puts in the Combat panel: the Drill tab of the setup, and the
 * Tactician and Values tabs. They draw what the Tactics simulator hands them and report what the Game
 * designer asks for; what they say is decided in `tactics/lines.ts`. Its Combatant archetypes tab is that of
 * `CombatSetup.tsx`.
 */
import {
  SIDES,
  SIDE_NAMES,
  STANCE_NAMES,
  type CombatMode,
  type TacticalCombatState,
} from '../../engine/index.ts';
import type { Drill } from '../../simulators/tactics/drill-ground.ts';
import { DRILLS } from '../../simulators/tactics/drills.ts';
import {
  TEST_TIERS,
  TACTICAL_AI_TESTS,
  expectationText,
} from '../../simulators/tactics/tactical-ai-tests.ts';
import type { SetupContent } from '../../simulators/team-rows.ts';
import { groupsInGame, type ValuePlace } from '../../simulators/variants/values.ts';
import { MAP_PALETTE } from '../tactical-combat/palette.ts';
import { drillLines, tacticianBlock, tacticianEntries, tacticianEntryLine } from '../tactics/lines.ts';
import { VALUES_CHOICES } from '../tactics/value-notes.ts';
import { letGo } from '../ui.tsx';
import { useValueEditing } from '../variants/value-editing.ts';
import { SetupFoot } from './CombatSetup.tsx';
import { PropertyName, ValueList, ValuesHead } from './ValueFields.tsx';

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
  /** What the Combatants are filled from. */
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

const VALUES_PLACES: readonly ValuePlace[] = VALUES_CHOICES.map(({ group }) => ({ group, path: [] }));

/**
 * TSIM, Values: the select of the GDR, and one line for each of its values. How many values are changed, and Reset all, are
 * about all the GDRs that the select offers.
 */
export function ValuesTab({ group, onGroup }: { group: string; onGroup: (group: string) => void }) {
  const editing = useValueEditing();
  const notes = VALUES_CHOICES.find((choice) => choice.group === group)?.notes;
  return (
    <div className="tsim-tab" data-testid="tsim-values">
      <section className="combat-panel-part">
        <label className="combat-seed">
          <span className="label">Values of</span>
          <select
            data-testid="tsim-values-of"
            value={group}
            onChange={(event) => {
              onGroup(event.target.value);
              letGo(event);
            }}
          >
            {VALUES_CHOICES.map((choice, index) => {
              const count = editing.countOf(VALUES_PLACES.slice(index, index + 1));
              return (
                <option key={choice.group} value={choice.group}>
                  {count === 0 ? choice.label : `${choice.label} (${count})`}
                </option>
              );
            })}
          </select>
        </label>
        <ValuesHead editing={editing} places={VALUES_PLACES} />
      </section>
      <section className="combat-panel-part">
        <ValueList
          editing={editing}
          lines={Object.keys(groupsInGame()[group] ?? {}).map((name) => ({
            place: { group, path: [name] },
            name: <PropertyName name={name} />,
            label: name,
            note: notes?.[name],
          }))}
        />
      </section>
    </div>
  );
}
