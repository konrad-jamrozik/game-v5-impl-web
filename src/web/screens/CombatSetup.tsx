/**
 * CSIM, Setup: what the Combat panel shows while no Tactical combat is under way: the Teams tab, which says who fights,
 * the Combatant archetypes tab, which the Tactics simulator has too, and under either the Combat mode, the seed, the
 * Plain view checkbox, and Place. What a row and a field hold is decided in `tactical-combat/team-rows.ts` and in
 * `tactical-combat/archetypes.ts`.
 */
import { useMemo, useState } from 'react';
import {
  COMBAT_MODES,
  COMBAT_MODE_NAMES,
  EXPLOSIVES_CARRIED_MAX,
  SIDES,
  SIDE_NAMES,
  type CombatMode,
  type CombatantArchetype,
  type Side,
} from '../../engine/index.ts';
import { levelText } from '../attributes.ts';
import {
  ARCHETYPE_COLUMNS,
  NO_ARCHETYPE_EDITS,
  archetypeCountLine,
  archetypeEditCount,
  archetypeValue,
  archetypeValueOfText,
  archetypeValueText,
  archetypesCopyText,
  hasArchetypeValue,
  editedValue,
  permittedLine,
  withArchetypeEdit,
  withoutArchetypeEdits,
  type ArchetypeColumn,
  type ArchetypeEdits,
} from '../tactical-combat/archetypes.ts';
import { INVALID_MAP_LINE } from '../tactical-combat/combat-model.ts';
import { MAP_PALETTE } from '../tactical-combat/palette.ts';
import {
  MISSIONS_MOST,
  archetypeOfRow,
  carriedLine,
  explosiveCountOfText,
  hasMissions,
  isRowExplosiveSet,
  isRowValueSet,
  levelOfRow,
  mostHealthText,
  offeredArchetypes,
  rowExplosive,
  rowValue,
  rowsOfTeam,
  setupContentWith,
  withAddedRow,
  withRowExplosive,
  withRowValue,
  type CombatantRow,
  type RowField,
  type SetupContent,
  type SideSetup,
  type TeamsSetup,
} from '../tactical-combat/team-rows.ts';
import { groupDigits } from '../format.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { Button, letGo } from '../ui.tsx';
import { PanelTabs } from './PanelTabs.tsx';

/** CSIM, Setup: its two tabs. */
export type CombatSetupTab = 'teams' | 'archetypes';

/** CSIM, Setup: the tab at which it opens. */
export const OPENING_SETUP_TAB: CombatSetupTab = 'teams';

const COMBAT_SETUP_TABS: readonly { readonly tab: CombatSetupTab; readonly label: string }[] = [
  { tab: 'teams', label: 'Teams' },
  { tab: 'archetypes', label: 'Combatant archetypes' },
];

/** A select or a field whose value is not the one it opens with is outlined in Accent. */
const setClass = (set: boolean): string => (set ? ' combat-set' : '');

/** CSIM, Setup, Teams: the Weapon select or the Armor select of a row. */
function RowSelect(props: {
  content: SetupContent;
  row: CombatantRow;
  field: Extract<RowField, 'weapon' | 'armor'>;
  label: string;
  testId: string;
  onRow: (row: CombatantRow) => void;
}) {
  const { content, row, field } = props;
  return (
    <select
      className={setClass(isRowValueSet(content, row, field))}
      aria-label={props.label}
      data-testid={props.testId}
      value={rowValue(content, row, field)}
      onChange={(event) => {
        props.onRow(withRowValue(content, row, field, event.target.value));
      }}
    >
      {(field === 'weapon' ? content.weapons : content.armors).map((item) => (
        <option key={item.id} value={item.id}>
          {item.name}
        </option>
      ))}
    </select>
  );
}

/** CSIM, Setup, Teams: the number field of the Missions, of the current Health, or of the exhaustion of a row. */
function RowNumber(props: {
  content: SetupContent;
  row: CombatantRow;
  field: Extract<RowField, 'missions' | 'currentHealth' | 'exhaustion'>;
  label: string;
  testId: string;
  most?: number;
  onRow: (row: CombatantRow) => void;
}) {
  const { content, row, field } = props;
  return (
    <input
      className={`simulator-number${setClass(isRowValueSet(content, row, field))}`}
      type="number"
      min={0}
      max={props.most}
      aria-label={props.label}
      data-testid={props.testId}
      value={rowValue(content, row, field)}
      onChange={(event) => {
        props.onRow(withRowValue(content, row, field, event.target.value));
      }}
    />
  );
}

/** CSIM, Setup, Teams: one Combatant: its Combatant archetype, and what it has of that or in place of it. */
function TeamRow(props: {
  content: SetupContent;
  side: Side;
  index: number;
  row: CombatantRow;
  /** Whether the table has the column of the Missions. */
  missions: boolean;
  onRow: (row: CombatantRow) => void;
  onRemove: () => void;
}) {
  const { content, side, row, onRow } = props;
  const archetype = archetypeOfRow(content, row);
  const level = levelOfRow(content, row);
  const place = props.index + 1;
  const testId = `combat-setup-${side}-${place}`;
  const whose = `of Combatant ${groupDigits(place)} of the ${SIDE_NAMES[side]}`;
  return (
    <tr>
      <td>
        <select
          aria-label={`Combatant archetype ${whose}`}
          title={archetype.description}
          data-testid={`${testId}-archetype`}
          value={row.archetype}
          onChange={(event) => {
            // Selecting a Combatant archetype fills the whole row again.
            onRow({ archetype: event.target.value });
          }}
        >
          {offeredArchetypes(content, side).map((group) => (
            <optgroup key={group.side} label={SIDE_NAMES[group.side]}>
              {group.archetypes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </td>
      {props.missions ? (
        <td>
          {hasMissions(content, row) ? (
            <RowNumber
              content={content}
              row={row}
              field="missions"
              label={`Missions ${whose}`}
              testId={`${testId}-missions`}
              most={MISSIONS_MOST}
              onRow={onRow}
            />
          ) : null}
        </td>
      ) : null}
      <td className="figure" data-testid={`${testId}-level`}>
        {Number.isNaN(level) ? '' : levelText(level)}
      </td>
      <td>
        <RowSelect
          content={content}
          row={row}
          field="weapon"
          label={`Weapon ${whose}`}
          testId={`${testId}-weapon`}
          onRow={onRow}
        />
      </td>
      <td>
        <RowSelect
          content={content}
          row={row}
          field="armor"
          label={`Armor ${whose}`}
          testId={`${testId}-armor`}
          onRow={onRow}
        />
      </td>
      <td className="combat-setup-health">
        <RowNumber
          content={content}
          row={row}
          field="currentHealth"
          label={`Current Health ${whose}`}
          testId={`${testId}-health`}
          onRow={onRow}
        />
        <span className="figure muted"> / {mostHealthText(content, row)}</span>
      </td>
      <td>
        <RowNumber
          content={content}
          row={row}
          field="exhaustion"
          label={`Exhaustion ${whose}`}
          testId={`${testId}-exhaustion`}
          onRow={onRow}
        />
      </td>
      {content.explosives.map((explosive) => (
        <td key={explosive.id} className="combat-setup-explosives">
          <input
            className={`simulator-number${setClass(isRowExplosiveSet(content, row, explosive.id))}`}
            type="number"
            min={0}
            max={EXPLOSIVES_CARRIED_MAX}
            step={1}
            aria-label={`${explosive.name} ${whose}`}
            data-testid={`${testId}-${explosive.id}`}
            value={rowExplosive(content, row, explosive.id)}
            onChange={(event) => {
              onRow(withRowExplosive(content, row, explosive.id, explosiveCountOfText(event.target.value)));
            }}
          />
        </td>
      ))}
      <td>
        <button
          type="button"
          className="btn btn-plain simulator-remove"
          aria-label={`Remove Combatant ${groupDigits(place)} of the ${SIDE_NAMES[side]}`}
          title="Remove"
          data-testid={`combat-remove-${side}-${place}`}
          data-sound="select"
          onClick={props.onRemove}
        >
          ×
        </button>
      </td>
    </tr>
  );
}

/**
 * CSIM, Setup, Teams: a side: its count, its select of teams, Add, and its rows. The Quick combat simulator shows the
 * same two sides.
 */
export function TeamSide(props: {
  content: SetupContent;
  side: Side;
  setup: SideSetup;
  onSetup: (setup: SideSetup) => void;
}) {
  const { content, side, setup } = props;
  const { rows } = setup;
  const setRows = (next: readonly CombatantRow[]) => {
    props.onSetup({ ...setup, rows: next });
  };
  const missions = rows.some((row) => hasMissions(content, row));
  return (
    <div className="simulator-side" data-testid={`combat-setup-${side}`}>
      <header className="combat-setup-head">
        <h3 style={{ color: MAP_PALETTE.areas[side] }}>
          {SIDE_NAMES[side]} <span className="figure muted">{groupDigits(rows.length)}</span>
        </h3>
        <select
          aria-label={`Team of the ${SIDE_NAMES[side]}`}
          data-testid={`combat-team-${side}`}
          value={setup.team}
          onChange={(event) => {
            const team = event.target.value;
            playSound(SOUND.select);
            props.onSetup({ team, rows: rowsOfTeam(content, team) });
          }}
        >
          {content.teams
            .filter((team) => team.side === side)
            .map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
        </select>
        <Button
          testId={`combat-add-${side}`}
          sound="select"
          onClick={() => {
            setRows(withAddedRow(content, side, rows));
          }}
        >
          Add
        </Button>
      </header>
      {rows.length === 0 ? null : (
        <div className="combat-setup-rows">
          <table className="simulator-table combat-setup-table">
            <thead>
              <tr>
                <th>Combatant archetype</th>
                {missions ? <th title="How many Missions the Agent has survived">Missions</th> : null}
                <th title="Their level in each of the twelve Attributes">Level</th>
                <th>Weapon</th>
                <th>Armor</th>
                <th title="Their current Health, over the most they can have, which follows from their Toughness">
                  Health
                </th>
                <th title="Exhaustion">Exh.</th>
                {content.explosives.map((explosive) => (
                  <th
                    key={explosive.id}
                    className="combat-setup-explosive"
                    title={`How many of the ${explosive.name} they carry`}
                  >
                    {explosive.name.split(' ')[0]}
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <TeamRow
                  key={index}
                  content={content}
                  side={side}
                  index={index}
                  row={row}
                  missions={missions}
                  onRow={(next) => {
                    setRows(rows.map((item, at) => (at === index ? next : item)));
                  }}
                  onRemove={() => {
                    setRows(rows.filter((_, at) => at !== index));
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * CSIM, Combatant archetypes, Edits: one field. It takes its text once it is left or the Enter key is pressed. A text
 * that is no permitted value is outlined in Warning, and the field does not take it but goes back to the value it had.
 */
function ArchetypeField(props: {
  archetype: CombatantArchetype;
  column: ArchetypeColumn;
  edits: ArchetypeEdits;
  onEdits: (edits: ArchetypeEdits) => void;
}) {
  const { archetype, edits } = props;
  const { value, name } = props.column;
  const [draft, setDraft] = useState<string | null>(null);
  const given = archetypeValue(archetype, value);
  const held = editedValue(archetype, edits, value);
  const typed = draft === null ? null : archetypeValueOfText(value, draft);
  const refused = draft !== null && typed === null;
  const whose = `${name} of the ${archetype.name}`;
  const take = () => {
    setDraft(null);
    if (typed !== null && typed !== held) {
      props.onEdits(withArchetypeEdit(archetype, edits, value, typed));
    }
  };
  return (
    <input
      className={`simulator-number${refused ? ' combat-refused' : setClass(held !== given)}`}
      type="number"
      min={0}
      step={value === 'level' ? 'any' : 1}
      aria-label={whose}
      title={
        refused
          ? permittedLine(value)
          : held === given
            ? whose
            : `${whose}. Game build: ${archetypeValueText(value, given)}`
      }
      data-testid={`archetype-${archetype.id}-${value}`}
      value={draft ?? archetypeValueText(value, held)}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={take}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          take();
        }
      }}
    />
  );
}

/**
 * CSIM, Combatant archetypes: the table of what each kind of Combatant is good at, with Reset in each row, Reset all,
 * and Copy as GDR text. The Tactics simulator shows it too, for the Combatant archetypes of its Tactics values.
 */
export function ArchetypesTab(props: {
  /** What the Game build gives the setup. */
  content: SetupContent;
  edits: ArchetypeEdits;
  onEdits: (edits: ArchetypeEdits) => void;
}) {
  const { content, edits } = props;
  const [copied, setCopied] = useState(false);
  const count = archetypeEditCount(edits);
  const change = (next: ArchetypeEdits) => {
    setCopied(false);
    props.onEdits(next);
  };
  return (
    <section className="combat-panel-part" aria-label="Combatant archetypes" data-testid="combat-archetypes">
      <div className="combat-panel-buttons">
        <Button
          testId="archetypes-reset-all"
          sound="select"
          disabledReason={count > 0 ? null : 'Every value is that of the Game build'}
          onClick={() => {
            change(NO_ARCHETYPE_EDITS);
          }}
        >
          Reset all
        </Button>
        <Button
          testId="archetypes-copy-gdr"
          sound="select"
          tooltip="agent_archetypes.yaml and enemy_archetypes.yaml with the changed values"
          onClick={() => {
            void navigator.clipboard?.writeText(archetypesCopyText(content.archetypes, edits)).then(() => {
              setCopied(true);
            });
          }}
        >
          Copy as GDR text
        </Button>
        <p className="combat-panel-line secondary combat-archetypes-count" data-testid="archetypes-count">
          {archetypeCountLine(count)}
          {copied ? ' Copied.' : null}
        </p>
      </div>
      <div className="combat-archetypes-scroll">
        <table className="simulator-table combat-archetypes-table">
          {/* The heads stand over the rows of each side, so that those of the second side are read without scrolling. */}
          {SIDES.map((side) => (
            <tbody key={side}>
              <tr className="combat-archetypes-heads">
                <th scope="rowgroup" style={{ color: MAP_PALETTE.areas[side] }}>
                  {SIDE_NAMES[side]}
                </th>
                {ARCHETYPE_COLUMNS.map((column) => (
                  <th key={column.value} scope="col" title={column.note}>
                    {column.name}
                  </th>
                ))}
                <th />
              </tr>
              {content.archetypes
                .filter((archetype) => archetype.side === side)
                .map((archetype) => (
                  <tr key={archetype.id}>
                    <th
                      className="combat-archetypes-name"
                      scope="row"
                      title={`${archetype.description} Carries: ${carriedLine(content, archetype)}.`}
                    >
                      {archetype.name}
                    </th>
                    {ARCHETYPE_COLUMNS.map((column) => (
                      <td key={column.value}>
                        {hasArchetypeValue(archetype, column.value) ? (
                          <ArchetypeField
                            archetype={archetype}
                            column={column}
                            edits={edits}
                            onEdits={change}
                          />
                        ) : null}
                      </td>
                    ))}
                    <td>
                      <Button
                        testId={`archetype-reset-${archetype.id}`}
                        sound="select"
                        disabledReason={
                          edits[archetype.id] === undefined ? 'Its values are those of the Game build' : null
                        }
                        onClick={() => {
                          change(withoutArchetypeEdits(edits, archetype.id));
                        }}
                      >
                        Reset
                      </Button>
                    </td>
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}

/** CSIM, Setup, Combat mode: what the tooltip of the select says. */
const COMBAT_MODE_TOOLTIP =
  'Simultaneous: both sides act at the same time. Turn-based: one side acts, and then the other, each in a Phase';

/**
 * CSIM, Setup: the Combat mode select, the Seed field, the Plain view checkbox, and Place, which the Drill tab of the
 * Tactics simulator has too. They stay at the bottom of the Combat panel while what is over them scrolls, so that Place is
 * in reach of a long team and of the Combatant archetypes.
 */
export function SetupFoot(props: {
  mode: { readonly value: CombatMode; readonly onChoose: (mode: CombatMode) => void };
  seed: string;
  onSeed: (seed: string) => void;
  plainViewOn: boolean;
  onPlainView: (on: boolean) => void;
  /** The line that stands above Place in Warning; null while there is none. */
  line: string | null;
  /** Why Place is disabled; null while it is not. */
  disabledReason: string | null;
  onPlace: () => void;
}) {
  return (
    <section className="combat-panel-part combat-setup-foot" aria-label="Place">
      {props.line === null ? null : (
        <p className="combat-panel-line tone-warning" data-testid="combat-setup-message">
          {props.line}
        </p>
      )}
      <div className="combat-setup-place">
        <label className="combat-seed combat-mode" title={COMBAT_MODE_TOOLTIP}>
          <span className="label">Combat mode</span>
          <select
            data-testid="combat-mode"
            value={props.mode.value}
            onChange={(event) => {
              const chosen = COMBAT_MODES.find((mode) => mode === event.target.value);
              if (chosen !== undefined) {
                props.mode.onChoose(chosen);
              }
              letGo(event);
            }}
          >
            {COMBAT_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {COMBAT_MODE_NAMES[mode]}
              </option>
            ))}
          </select>
        </label>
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
        <label
          className="inline"
          title="Nothing is hidden from either side: each knows throughout where every Combatant of the other is"
        >
          <input
            type="checkbox"
            data-testid="combat-plain-view"
            checked={props.plainViewOn}
            onChange={(event) => {
              props.onPlainView(event.target.checked);
              letGo(event);
            }}
          />
          <span>Plain view</span>
        </label>
        <Button
          kind="primary"
          testId="combat-place"
          disabledReason={props.disabledReason}
          onClick={props.onPlace}
        >
          Place
        </Button>
      </div>
    </section>
  );
}

/** CSIM, Setup: the setup of the Combat simulator. */
export function CombatSetup(props: {
  /** What the Game build gives the setup. */
  content: SetupContent;
  tab: CombatSetupTab;
  onTab: (tab: CombatSetupTab) => void;
  teams: TeamsSetup;
  onTeams: (teams: TeamsSetup) => void;
  /** CSIM, Combatant archetypes: the values changed, and a change of one. */
  edits: ArchetypeEdits;
  onEdits: (edits: ArchetypeEdits) => void;
  mode: CombatMode;
  onMode: (mode: CombatMode) => void;
  seed: string;
  onSeed: (seed: string) => void;
  plainViewOn: boolean;
  onPlainView: (on: boolean) => void;
  mapValid: boolean;
  /** The message of the rejection of the setup; null while there is none. */
  message: string | null;
  onPlace: () => void;
}) {
  const { content, teams, edits } = props;
  // A row opens with what its Combatant archetype has, with the values changed on the other tab.
  const tried = useMemo(() => setupContentWith(content, edits), [content, edits]);
  return (
    <>
      <PanelTabs testId="combat-setup" tabs={COMBAT_SETUP_TABS} current={props.tab} onTab={props.onTab} />
      {props.tab === 'teams' ? (
        <section className="combat-panel-part combat-setup-teams" aria-label="Teams">
          {SIDES.map((side) => (
            <TeamSide
              key={side}
              content={tried}
              side={side}
              setup={teams[side]}
              onSetup={(setup) => {
                props.onTeams({ ...teams, [side]: setup });
              }}
            />
          ))}
        </section>
      ) : (
        <ArchetypesTab content={content} edits={edits} onEdits={props.onEdits} />
      )}
      <SetupFoot
        mode={{ value: props.mode, onChoose: props.onMode }}
        seed={props.seed}
        onSeed={props.onSeed}
        plainViewOn={props.plainViewOn}
        onPlainView={props.onPlainView}
        // While the Combat map shown is not valid, its line stands above Place; otherwise the message of a rejection does.
        line={props.mapValid ? props.message : INVALID_MAP_LINE}
        disabledReason={props.mapValid ? null : 'This Combat map is not valid'}
        onPlace={props.onPlace}
      />
    </>
  );
}
