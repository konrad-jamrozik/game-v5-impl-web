/**
 * CSIM, Setup: what the Combat panel shows while no Tactical combat is under way: the Teams tab, which says who fights,
 * the Combatant archetypes tab, which the Tactics simulator has too, and under either the Combat mode, the seed, the
 * Plain view checkbox, and Place. What a row holds is decided in `tactical-combat/team-rows.ts`.
 */
import type { ReactNode } from 'react';
import {
  COMBAT_MODES,
  COMBAT_MODE_NAMES,
  EXPLOSIVES_CARRIED_MAX,
  SIDES,
  SIDE_NAMES,
  type CombatMode,
  type Side,
} from '../../engine/index.ts';
import { groupOf } from '../../simulators/variants/values.ts';
import { levelText } from '../attributes.ts';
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
import { useValueEditing } from '../variants/value-editing.ts';
import { PanelTabs } from './PanelTabs.tsx';
import { ValueTable, ValuesHead, type ValueColumn, type ValueRow } from './ValueFields.tsx';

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

/** CSIM, Combatant archetypes: the group of the values of a Combatant archetype, as the GDR files have it. */
const archetypeGroup = (side: Side, id: string): string =>
  groupOf(side === 'agents' ? 'agent_archetypes' : 'enemy_archetypes', id);

const TERROR = 'terror';

/** CSIM, Combatant archetypes: the columns. */
const ARCHETYPE_COLUMNS: readonly ValueColumn[] = [
  {
    name: 'level',
    note: 'Their level in each of the twelve Attributes; an Agent has it before their first Mission',
  },
  { name: TERROR, note: 'The points of Morale damage that the first sight of them does to each opponent' },
];

/** The groups of the Combatant archetypes who have Terror: an Agent has none. */
const isOfEnemies = ({ place }: ValueRow): boolean => place.group.startsWith('enemy_archetypes');

/**
 * CSIM, Combatant archetypes: the table of what each kind of Combatant is good at, whose values can be changed. The Tactics
 * simulator shows it too.
 */
export function ArchetypesTab({ content }: { content: SetupContent }) {
  const editing = useValueEditing();
  const parts = SIDES.map((side) => ({
    head: SIDE_NAMES[side],
    style: { color: MAP_PALETTE.areas[side] },
    rows: content.archetypes
      .filter((archetype) => archetype.side === side)
      .map((archetype) => ({
        place: { group: archetypeGroup(side, archetype.id), path: [] },
        name: archetype.name,
        title: `${archetype.description} Carries: ${carriedLine(content, archetype)}.`,
      })),
  }));
  return (
    <section className="combat-panel-part" aria-label="Combatant archetypes" data-testid="combat-archetypes">
      <ValuesHead editing={editing} places={parts.flatMap(({ rows }) => rows.map(({ place }) => place))} />
      <ValueTable
        editing={editing}
        parts={parts}
        columns={ARCHETYPE_COLUMNS}
        has={(row, column) => column !== TERROR || isOfEnemies(row)}
      />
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
  /** What stays in sight over all of that. */
  over?: ReactNode;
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
      {props.over}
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
  /** What the setup is filled from. A row opens with what its Combatant archetype has, also as the other tab changed it. */
  content: SetupContent;
  tab: CombatSetupTab;
  onTab: (tab: CombatSetupTab) => void;
  teams: TeamsSetup;
  onTeams: (teams: TeamsSetup) => void;
  mode: CombatMode;
  onMode: (mode: CombatMode) => void;
  seed: string;
  onSeed: (seed: string) => void;
  plainViewOn: boolean;
  onPlainView: (on: boolean) => void;
  mapValid: boolean;
  /** The message of the rejection of the setup; null while there is none. */
  message: string | null;
  /** How the two sides measure up. */
  compared: ReactNode;
  onPlace: () => void;
}) {
  const { content, teams } = props;
  return (
    <>
      <PanelTabs testId="combat-setup" tabs={COMBAT_SETUP_TABS} current={props.tab} onTab={props.onTab} />
      {props.tab === 'teams' ? (
        <section className="combat-panel-part combat-setup-teams" aria-label="Teams">
          {SIDES.map((side) => (
            <TeamSide
              key={side}
              content={content}
              side={side}
              setup={teams[side]}
              onSetup={(setup) => {
                props.onTeams({ ...teams, [side]: setup });
              }}
            />
          ))}
        </section>
      ) : (
        <ArchetypesTab content={content} />
      )}
      <SetupFoot
        over={props.compared}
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
