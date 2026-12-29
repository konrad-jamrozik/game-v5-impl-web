/**
 * MENU, The Variant that is tried, Changing a value: the fields in which the values of the game are read and changed, each
 * under the name that its GDR gives it, and the tables in which they stand, whatever screen shows them.
 */
import { Fragment, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import {
  BASIC_AI,
  groupsInGame,
  nameOfPlace,
  stepped,
  textOfPart,
  valueAt,
  valueText,
  withPart,
  type ListPart,
  type ValuePlace,
} from '../../simulators/variants/values.ts';
import { groupDigits } from '../format.ts';
import { placeText, type ValueEditing } from '../variants/value-editing.ts';
import { Button } from '../ui.tsx';

/** Every field has room for so many characters; that of a longer text, e.g. a list, is as wide as it, up to a limit. */
const SHORT = 9;
const LONGEST = 64;

/** What a field shows and changes, beside where that is. */
interface FieldKind {
  /** Which part of the value it shows, where that is a list. */
  readonly part?: ListPart | undefined;
  /** The values that it offers in a list, where the game can have only a few. */
  readonly choices?: readonly { readonly value: string; readonly name: string }[] | undefined;
  /** Whether the value is a count that the game leaves out where it is 0, e.g. how many of an Enemy there are. */
  readonly zeroIsNone?: boolean | undefined;
}

/** What the game itself has at a place, as the text of a field; empty for none. */
function textInGame(place: ValuePlace, part?: ListPart): string {
  const value = valueAt(groupsInGame(), place);
  const text = value === undefined || value === null ? '' : valueText(value);
  return part === undefined ? text : textOfPart(text, part);
}

/** What the game itself has at some places, for a reader; only once where it has the same at all of them. */
function inGame(places: readonly ValuePlace[], { part, choices }: FieldKind = {}): string {
  const texts = new Set(
    places.map((place) => {
      const text = textInGame(place, part);
      return text === ''
        ? 'none'
        : Number.isFinite(Number(text))
          ? groupDigits(Number(text))
          : (choices?.find(({ value }) => value === text)?.name ?? text);
    }),
  );
  return `${[...texts].join(', ')} in the game`;
}

/** The head of a column, e.g. the name of a property as its GDR has it, which may break after each of its words. */
export const PropertyName = ({ name }: { name: string }) =>
  name.split(/(?<=[_ .])/).map((part, place) => (
    <span key={place} className="value-name-part">
      {part}
    </span>
  ));

/**
 * The field of one value, or of one that several things have, e.g. the same Lead of each Faction. It hands its text over
 * when it is left or Enter is pressed, not on every keystroke, and at once when an arrow key makes a number larger or
 * smaller.
 */
function ValueField({
  editing,
  places,
  part,
  choices,
  zeroIsNone = false,
  label,
  note = '',
}: FieldKind & {
  editing: ValueEditing;
  /** The place of the value; several where all of them take what is entered. */
  places: readonly ValuePlace[];
  /** What a reader calls the value, e.g. "kick of the Rifle". */
  label: string;
  /** What the value means. */
  note?: string | undefined;
}) {
  const texts = places.map((place) => {
    const text = editing.textAt(place);
    return part === undefined ? text : textOfPart(text, part);
  });
  const shown = new Set(texts).size === 1 ? (texts[0] ?? '') : texts.join(', ');
  const refusal = places.map(editing.refusalAt).find((why) => why !== null) ?? null;
  const isChanged = places.some(
    (place, at) => editing.isChanged(place) && texts[at] !== textInGame(place, part),
  );
  /** What is being typed; null while the field shows what the value is. */
  const [draft, setDraft] = useState<string | null>(null);
  const enter = (typed: string) => {
    // As many texts as there are places are entered as they are shown, each for its own.
    const each = typed.split(',');
    editing.enter(
      places.map((place, at) => {
        const own = (places.length > 1 && each.length === places.length ? (each[at] ?? '') : typed).trim();
        const text = zeroIsNone && Number(own) === 0 ? '' : own;
        return { place, text: part === undefined ? text : withPart(editing.textAt(place), part, text) };
      }),
    );
  };
  const commit = () => {
    setDraft(null);
    if (draft !== null && draft.trim() !== shown) {
      enter(draft);
    }
  };
  const step = (event: KeyboardEvent, up: number) => {
    const text = draft ?? shown;
    const [first] = places;
    const next = stepped(
      text === '' && zeroIsNone ? '0' : text,
      first === undefined ? '' : textInGame(first, part),
      event.shiftKey ? 10 * up : up,
    );
    if (next !== null) {
      event.preventDefault();
      setDraft(null);
      enter(next);
    }
  };
  const [first] = places;
  const longest = Math.max(shown.length, ...places.map((place) => textInGame(place, part).length));
  const field = {
    className: `value-field${choices === undefined ? '' : ' value-choice'}${refusal !== null ? ' value-refused' : isChanged ? ' value-changed' : ''}`,
    'aria-label': label,
    'aria-invalid': refusal !== null,
    title: refusal ?? [note === '' ? label : note, inGame(places, { part, choices })].join('. '),
    'data-testid': `value-${first === undefined ? '' : placeText(first)}${part === undefined ? '' : `.${part}`}`,
  };
  return choices !== undefined ? (
    <select
      {...field}
      value={shown}
      onChange={(event) => {
        enter(event.target.value);
      }}
    >
      {choices.some(({ value }) => value === shown) ? null : <option value={shown}>{shown}</option>}
      {choices.map(({ value, name }) => (
        <option key={value} value={value}>
          {name}
        </option>
      ))}
    </select>
  ) : (
    <input
      {...field}
      type="text"
      inputMode="decimal"
      style={longest > SHORT ? { width: `${Math.min(longest, LONGEST) + 2}ch` } : undefined}
      value={draft ?? shown}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          step(event, event.key === 'ArrowUp' ? 1 : -1);
        }
      }}
    />
  );
}

/** Gives the values that some places hold those that they have in the game. In a table only a sign has room. */
function ResetButton({
  editing,
  places,
  testId,
  children,
}: {
  editing: ValueEditing;
  places: readonly ValuePlace[];
  testId: string;
  children?: string;
}) {
  const isAsInGame =
    editing.countOf(places) === 0 && places.every((place) => editing.refusalAt(place) === null);
  return (
    <Button
      testId={testId}
      sound="select"
      disabledReason={isAsInGame ? 'As in the game' : null}
      tooltip={children === undefined ? 'Reset' : undefined}
      onClick={() => {
        editing.reset(places);
      }}
    >
      {children ?? <span aria-label="Reset">↺</span>}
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
  /** The places of other things that have the same values, which its fields change together with its own. */
  readonly alike?: readonly ValuePlace[];
  /** Whose values they are, e.g. "Rifle". */
  readonly name: string;
  /** What stands under the name. */
  readonly details?: string;
  /** What the tooltip of the name says. */
  readonly title?: string;
}

export interface ValueColumn extends FieldKind {
  /** The name of the property, as its GDR has it. */
  readonly name: string;
  /** What stands over it in place of its name, e.g. where several columns show parts of one property. */
  readonly head?: string;
  /** Where the property is found from the place of a row, unless it is there under its name. */
  readonly path?: readonly string[];
  readonly note?: string;
}

/** A column with what follows from the values of each row. */
export interface MadeColumn<Row extends ValueRow = ValueRow> {
  /** Names it for a test. */
  readonly key: string;
  readonly head: string;
  readonly note?: string;
  readonly of: (row: Row) => ReactNode;
}

const placesOf = ({ place, alike = [] }: ValueRow, path: readonly string[] = []): readonly ValuePlace[] =>
  [place, ...alike].map((each) => ({ group: each.group, path: [...each.path, ...path] }));

/** A table with a row for each of several things that have the same values, and a column for each value. */
export function ValueTable<Row extends ValueRow = ValueRow>({
  editing,
  parts,
  columns,
  made = [],
  has = () => true,
}: {
  editing: ValueEditing;
  /** The rows, under a head for each kind of them, e.g. one for each side. */
  parts: readonly {
    readonly head: string;
    readonly style?: CSSProperties;
    readonly rows: readonly Row[];
  }[];
  columns: readonly ValueColumn[];
  /** What follows from the values, right of them. */
  made?: readonly MadeColumn<Row>[];
  /** Whether what a row is about can have the value of a column. */
  has?: (row: Row, column: string) => boolean;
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
              {columns.map(({ name, head: over = name, part, note }) => (
                <th key={`${name}.${part ?? ''}`} scope="col" className="value-name" title={note}>
                  <PropertyName name={over} />
                </th>
              ))}
              {made.map(({ key, head: over, note }) => (
                <th key={key} scope="col" className="value-made-name" title={note}>
                  <PropertyName name={over} />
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
                {columns.map(({ name, head: over = name, path = [name], note, ...kind }) => (
                  <td key={`${name}.${kind.part ?? ''}`}>
                    {has(row, name) ? (
                      <ValueField
                        {...kind}
                        editing={editing}
                        places={placesOf(row, path)}
                        label={`${over} of ${row.name}`}
                        note={note}
                      />
                    ) : null}
                  </td>
                ))}
                {made.map(({ key, of }) => (
                  <td key={key} className="value-made" data-testid={`made-${placeText(row.place)}.${key}`}>
                    {of(row)}
                  </td>
                ))}
                <td>
                  <ResetButton
                    editing={editing}
                    places={placesOf(row)}
                    testId={`value-reset-${placeText(row.place)}`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </Fragment>
      ))}
    </table>
  );
}

/** One line of a list of values. */
export interface ValueLine extends FieldKind {
  readonly place: ValuePlace;
  readonly name: ReactNode;
  readonly label: string;
  readonly note?: string | undefined;
}

/** A list with a line for each value: its name, its field, what the game has, and Reset. */
export const ValueList = ({ editing, lines }: { editing: ValueEditing; lines: readonly ValueLine[] }) => (
  <table className="values-table values-list">
    <tbody>
      {lines.map(({ place, name, label, note, ...kind }) => (
        <tr key={`${placeText(place)}.${kind.part ?? ''}`}>
          <th scope="row" title={note}>
            {name}
          </th>
          <td>
            <ValueField {...kind} editing={editing} places={[place]} label={label} note={note} />
          </td>
          <td className="muted">{inGame([place], kind)}</td>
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

/** All that is otherwise than in the game, but not the Tuning parameters of the Basic Autopilot AI. */
export const changedPlaces = ({ changed }: ValueEditing): readonly ValuePlace[] =>
  changed.filter(({ group }) => group !== BASIC_AI);

/** Some values, whatever they are about, each beside the one of the game. */
export const ChangedValues = ({
  editing,
  places,
}: {
  editing: ValueEditing;
  places: readonly ValuePlace[];
}) => (
  <ValueList
    editing={editing}
    lines={places.map((place) => ({
      place,
      name: nameOfPlace(place),
      label: nameOfPlace(place),
    }))}
  />
);
