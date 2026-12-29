/**
 * VALUES, All values: every number of the rules under the name that it has in a Variant, kind by kind, and a search over
 * all of them.
 */
import { useState } from 'react';
import { nameOfPlace, valueAt, groupsInGame, type ValuePlace } from '../../simulators/variants/values.ts';
import { groupDigits } from '../format.ts';
import { Button } from '../ui.tsx';
import { kindsOfValues, nameIn, numbersNamed, type KindOfValues } from '../values/kinds.ts';
import type { ValueEditing } from '../variants/value-editing.ts';
import { PropertyName, ValueList, ValueTable, type ValueLine } from './ValueFields.tsx';
import { ValuesPane, type ValuesTabProps } from './ValuesParts.tsx';

/** A table of a kind has at most so many columns; a kind with more names shows as lists. */
const MOST_COLUMNS = 20;
/** So many lines a list has before the next one begins beside it, and so many the search shows. */
const LINES_EACH = 26;
const MOST_FOUND = 4 * LINES_EACH;

function Lists({ editing, lines }: { editing: ValueEditing; lines: readonly ValueLine[] }) {
  return (
    <div className="values-row">
      {Array.from({ length: Math.ceil(lines.length / LINES_EACH) }, (_, at) => (
        <ValueList key={at} editing={editing} lines={lines.slice(at * LINES_EACH, (at + 1) * LINES_EACH)} />
      ))}
    </div>
  );
}

function Kind({ editing, kind: { kind, things, names } }: { editing: ValueEditing; kind: KindOfValues }) {
  return things.length > 1 && names.length <= MOST_COLUMNS ? (
    <ValuesPane title={kind} isName>
      <ValueTable
        editing={editing}
        parts={[{ head: '', rows: things.map(({ group, name }) => ({ name, place: { group, path: [] } })) }]}
        columns={names.map((name) => ({ name, path: name.split('.') }))}
        has={({ place }, name) => valueAt(groupsInGame(), { ...place, path: name.split('.') }) !== undefined}
      />
    </ValuesPane>
  ) : (
    <>
      {things.map(({ group, numbers }) => (
        <ValuesPane key={group} title={group} isName>
          <Lists
            editing={editing}
            lines={numbers.map((place) => ({
              place,
              name: <PropertyName name={nameIn(place)} />,
              label: nameOfPlace(place),
            }))}
          />
        </ValuesPane>
      ))}
    </>
  );
}

function Found({ editing, places }: { editing: ValueEditing; places: readonly ValuePlace[] }) {
  return (
    <ValuesPane
      title="Found"
      aside={
        <span className="secondary" data-testid="values-found">
          {places.length > MOST_FOUND
            ? `The first ${groupDigits(MOST_FOUND)} of ${groupDigits(places.length)}`
            : groupDigits(places.length)}
        </span>
      }
    >
      <Lists
        editing={editing}
        lines={places.slice(0, MOST_FOUND).map((place) => ({
          place,
          name: nameOfPlace(place),
          label: nameOfPlace(place),
        }))}
      />
    </ValuesPane>
  );
}

export function ValuesAll({ editing, options, onOptions }: ValuesTabProps) {
  const [sought, setSought] = useState('');
  const kinds = kindsOfValues();
  const shown = kinds.find(({ kind }) => kind === options.kind) ?? kinds[0];
  return (
    <div className="values-row values-tab-all">
      <nav className="pane values-pane values-kinds" aria-label="Kinds of values">
        <input
          type="search"
          aria-label="Search all values"
          placeholder="Search all values"
          data-testid="values-search"
          value={sought}
          onChange={(event) => {
            setSought(event.target.value);
          }}
        />
        {kinds.map(({ kind, things }) => (
          <Button
            key={kind}
            testId={`values-kind-${kind}`}
            sound="select"
            pressed={sought.trim() === '' && kind === shown?.kind}
            onClick={() => {
              setSought('');
              onOptions({ kind });
            }}
          >
            {kind}{' '}
            <small className="muted">
              {groupDigits(things.reduce((sum, { numbers }) => sum + numbers.length, 0))}
            </small>
          </Button>
        ))}
      </nav>
      <div className="values-stack">
        {sought.trim() !== '' ? (
          <Found editing={editing} places={numbersNamed(sought)} />
        ) : shown === undefined ? null : (
          <Kind editing={editing} kind={shown} />
        )}
      </div>
    </div>
  );
}
