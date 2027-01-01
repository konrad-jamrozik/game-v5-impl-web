/** VALUES, Layout: what the tabs of the Values screen are made of, whatever each of them is about. */
import { useState, type ReactNode } from 'react';
import type { GdrCatalog } from '../../engine/index.ts';
import type { InvestigatingTeam } from '../../simulators/values/leads.ts';
import { valuesOf } from '../../simulators/variants/values.ts';
import type { AnswerLine } from '../values/answer-lines.ts';
import {
  LIMITS,
  levelTyped,
  numberWithin,
  type NumberLimits,
  type ValuesOptions,
} from '../values/options.ts';
import type { ValueEditing } from '../variants/value-editing.ts';
import { NumberField } from '../ui.tsx';
import { PropertyName, ValueList, type ValueLine } from './ValueFields.tsx';

/** What each tab works with. */
export interface ValuesTabProps {
  readonly editing: ValueEditing;
  /** The GDRs with the values of the Variant that is tried. */
  readonly gdrs: GdrCatalog;
  readonly options: ValuesOptions;
  readonly onOptions: (change: Partial<ValuesOptions>) => void;
  /** Opens the Combat rating viewer. */
  readonly onRatingViewer: () => void;
}

/** A pane of a tab, with what stands beside its title. */
export const ValuesPane = ({
  title,
  isName = false,
  help,
  aside,
  children,
}: {
  title: string;
  /** Whether the title is a name of the GDRs, e.g. `weapon_handlings`. */
  isName?: boolean;
  help?: string;
  aside?: ReactNode;
  children: ReactNode;
}) => (
  <section className="pane values-pane" aria-label={title}>
    <header className="values-pane-head">
      <h2 className={isName ? 'values-named' : undefined} title={help}>
        {title}
      </h2>
      {aside}
    </header>
    {children}
  </section>
);

/** All values of a group, or those of them that are named, as a list. The name of one within another has a dot. */
export const GroupValues = ({
  editing,
  group,
  names = valuesOf(group).map(({ path }) => path.join('.')),
  notes = {},
  kinds = {},
}: {
  editing: ValueEditing;
  group: string;
  names?: readonly string[];
  notes?: Readonly<Record<string, string>>;
  /** What the fields of some of them offer. */
  kinds?: Readonly<Record<string, Pick<ValueLine, 'choices'>>>;
}) => (
  <ValueList
    editing={editing}
    lines={names.map((name) => ({
      place: { group, path: name.split('.') },
      name: <PropertyName name={name.split('.').at(-1) ?? name} />,
      label: name,
      note: notes[name],
      ...kinds[name],
    }))}
  />
);

/** What follows from the values of a tab. */
export const Answers = ({ testId, lines }: { testId: string; lines: readonly AnswerLine[] }) => (
  <dl className="values-answers" data-testid={testId}>
    {lines.map(({ key, question, answer, note }) => (
      <div key={key} title={note}>
        <dt>{question}</dt>
        <dd className="figure" data-testid={`${testId}-${key}`}>
          {answer}
        </dd>
      </div>
    ))}
  </dl>
);

/** The field of a number that the Game designer sets. What the field does not take goes back to what it was. */
function OptionField({
  label,
  help,
  testId,
  stored,
  limits: { least, step = 1 },
  onText,
}: {
  label: string;
  help?: string | undefined;
  testId: string;
  stored: string;
  limits: NumberLimits;
  /** Takes what was typed, and tells what the field shows for it. */
  onText: (text: string) => string;
}) {
  const [taken, setTaken] = useState(0);
  return (
    <label className="values-option" title={help}>
      <span>{label}</span>
      <NumberField
        key={taken}
        label={label}
        testId={testId}
        stored={stored}
        min={least}
        step={step}
        onCommit={(text) => {
          if (onText(text) !== text) {
            setTaken(taken + 1);
          }
        }}
      />
    </label>
  );
}

/** A number that the Game designer sets, and which is no value of the game. */
export const OptionNumber = ({
  label,
  help,
  testId,
  value,
  limits,
  onValue,
}: {
  label: string;
  help?: string;
  testId: string;
  value: number;
  limits: NumberLimits;
  onValue: (value: number) => void;
}) => (
  <OptionField
    label={label}
    help={help}
    testId={testId}
    stored={String(value)}
    limits={limits}
    onText={(text) => {
      const next = numberWithin(text, limits, value);
      onValue(next);
      return String(next);
    }}
  />
);

/** A level that the Game designer sets, kept in hundredths. */
export const OptionLevel = ({
  testId,
  level,
  onLevel,
}: {
  testId: string;
  level: number;
  onLevel: (level: number) => void;
}) => (
  <OptionField
    label="Level"
    help="Their level in each of the twelve Attributes"
    testId={testId}
    stored={String(level / 100)}
    limits={LIMITS.level}
    onText={(text) => {
      const next = levelTyped(text, level);
      onLevel(next);
      return String(next / 100);
    }}
  />
);

/** How many investigate together, and how good they are. */
export const InvestigatorOptions = ({
  testId,
  team,
  onTeam,
}: {
  testId: string;
  team: InvestigatingTeam;
  onTeam: (team: InvestigatingTeam) => void;
}) => (
  <>
    <OptionNumber
      label="Agents"
      help="How many investigate together"
      testId={`${testId}-agents`}
      value={team.agents}
      limits={LIMITS.agents}
      onValue={(agents) => {
        onTeam({ ...team, agents });
      }}
    />
    <OptionLevel
      testId={`${testId}-level`}
      level={team.level}
      onLevel={(level) => {
        onTeam({ ...team, level });
      }}
    />
  </>
);
