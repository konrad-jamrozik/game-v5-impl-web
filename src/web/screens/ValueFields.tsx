/**
 * MENU, The Variant that is tried, Changing a value: the fields in which the values of the game are read and changed, each
 * under the name that its GDR gives it, and the tables in which they stand, whatever screen shows them.
 */
import { Fragment, useState, type CSSProperties, type ReactNode } from 'react';
import { groupsInGame, valueAt, valueText, type ValuePlace } from '../../simulators/variants/values.ts';
import { groupDigits } from '../format.ts';
import { placeText, type ValueEditing } from '../variants/value-editing.ts';
import { Button } from '../ui.tsx';

/** What the game itself has at a place, for a reader. */
function inGame(place: ValuePlace): string {
  const value = valueAt(groupsInGame(), place);
  return `${typeof value === 'number' ? groupDigits(value) : valueText(value)} in the game`;
}

/** The name of a property as its GDR has it, e.g. `start_spread`, which may break after each underscore. */
export const PropertyName = ({ name }: { name: string }) =>
  name.split('_').map((part, place, parts) => (
    <span key={place} className="value-name-part">
      {part}
      {place < parts.length - 1 ? '_' : ''}
    </span>
  ));

/** The field of one value: it hands its text over when it is left or Enter is pressed, not on every keystroke. */
function ValueField({
  editing,
  place,
  label,
  note = '',
}: {
  editing: ValueEditing;
  place: ValuePlace;
  /** What a reader calls the value, e.g. "kick of the Rifle". */
  label: string;
  /** What the value means. */
  note?: string | undefined;
}) {
  const shown = editing.textAt(place);
  const refusal = editing.refusalAt(place);
  /** What is being typed; null while the field shows what the value is. */
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    setDraft(null);
    if (draft !== null && draft.trim() !== shown) {
      editing.enter(place, draft);
    }
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      className={`value-field${refusal !== null ? ' value-refused' : editing.isChanged(place) ? ' value-changed' : ''}`}
      aria-label={label}
      aria-invalid={refusal !== null}
      title={refusal ?? [note === '' ? label : note, inGame(place)].join('. ')}
      data-testid={`value-${placeText(place)}`}
      value={draft ?? shown}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        }
      }}
    />
  );
}

/** Gives the values that some places hold those that they have in the game. */
function ResetButton({
  editing,
  places,
  testId,
  children,
}: {
  editing: ValueEditing;
  places: readonly ValuePlace[];
  testId: string;
  children: string;
}) {
  const isAsInGame =
    editing.countOf(places) === 0 && places.every((place) => editing.refusalAt(place) === null);
  return (
    <Button
      testId={testId}
      sound="select"
      disabledReason={isAsInGame ? 'As in the game' : null}
      onClick={() => {
        editing.reset(places);
      }}
    >
      {children}
    </Button>
  );
}

/** What stands over the values of a panel: how many of them are changed, Reset all, and why the last one was refused. */
export function ValuesHead({ editing, places }: { editing: ValueEditing; places: readonly ValuePlace[] }) {
  const count = editing.countOf(places);
  return (
    <div className="values-head">
      <ResetButton editing={editing} places={places} testId="values-reset-all">
        Reset all
      </ResetButton>
      <span className="secondary" data-testid="values-count">
        {count === 0
          ? 'Every value is as in the game.'
          : `${groupDigits(count)} ${count === 1 ? 'value is' : 'values are'} changed.`}
      </span>
      {editing.refusal === null ? null : (
        <span className="tone-bad" data-testid="values-refusal">
          {editing.refusal}
        </span>
      )}
    </div>
  );
}

/** One row of a table of values: all that it holds lies at one place, e.g. in one group. */
export interface ValueRow {
  readonly place: ValuePlace;
  /** Whose values they are, e.g. "Rifle". */
  readonly name: string;
  /** What stands under the name. */
  readonly details?: string;
  /** What the tooltip of the name says. */
  readonly title?: string;
}

export interface ValueColumn {
  /** The name of the property, as its GDR has it. */
  readonly name: string;
  readonly note?: string;
}

/** A table with a row for each of several things that have the same values, and a column for each value. */
export function ValueTable({
  editing,
  parts,
  columns,
  has = () => true,
}: {
  editing: ValueEditing;
  /** The rows, under a head for each kind of them, e.g. one for each side. */
  parts: readonly {
    readonly head: string;
    readonly style?: CSSProperties;
    readonly rows: readonly ValueRow[];
  }[];
  columns: readonly ValueColumn[];
  /** Whether what a row is about can have the value of a column. */
  has?: (row: ValueRow, column: string) => boolean;
}) {
  return (
    <table className="values-table">
      {/* Each head stands over its own rows, so that those of the second part are read without scrolling. */}
      {parts.map(({ head, style, rows }) => (
        <Fragment key={head}>
          <tbody>
            <tr>
              <th scope="rowgroup" style={style}>
                {head}
              </th>
              {columns.map(({ name, note }) => (
                <th key={name} scope="col" className="value-name" title={note}>
                  <PropertyName name={name} />
                </th>
              ))}
              <th aria-label="Reset" />
            </tr>
            {rows.map((row) => (
              <tr key={placeText(row.place)}>
                <th scope="row" title={row.title}>
                  {row.name}
                  {row.details === undefined ? null : <small>{row.details}</small>}
                </th>
                {columns.map(({ name, note }) => (
                  <td key={name}>
                    {has(row, name) ? (
                      <ValueField
                        editing={editing}
                        place={{ group: row.place.group, path: [...row.place.path, name] }}
                        label={`${name} of ${row.name}`}
                        note={note}
                      />
                    ) : null}
                  </td>
                ))}
                <td>
                  <ResetButton
                    editing={editing}
                    places={[row.place]}
                    testId={`value-reset-${placeText(row.place)}`}
                  >
                    Reset
                  </ResetButton>
                </td>
              </tr>
            ))}
          </tbody>
        </Fragment>
      ))}
    </table>
  );
}

/** A list with a line for each value: its name, its field, what the game has, and Reset. */
export const ValueList = ({
  editing,
  lines,
}: {
  editing: ValueEditing;
  lines: readonly {
    readonly place: ValuePlace;
    readonly name: ReactNode;
    readonly label: string;
    readonly note?: string | undefined;
  }[];
}) => (
  <table className="values-table values-list">
    <tbody>
      {lines.map(({ place, name, label, note }) => (
        <tr key={placeText(place)}>
          <th scope="row" title={note}>
            {name}
          </th>
          <td>
            <ValueField editing={editing} place={place} label={label} note={note} />
          </td>
          <td className="muted">{inGame(place)}</td>
          <td>
            <ResetButton editing={editing} places={[place]} testId={`value-reset-${placeText(place)}`}>
              Reset
            </ResetButton>
          </td>
        </tr>
      ))}
    </tbody>
  </table>
);
