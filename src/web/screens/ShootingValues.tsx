/**
 * SSIM, Values: the Values tab of the Shooting simulator, an editor of the Shooting values. A table holds one row for
 * each Weapon handling, with a field for each of its properties but `weapon` and `shot_types`, which it shows as text,
 * and tables below it hold the properties of the TacticalCombatParameters that shooting reads. A value entered that its
 * GDR permits stands at once everywhere; one it would not permit changes nothing, and its field shows why, in the
 * engine's words. A value that stays refused is held in its field, so that a value that only another one makes
 * permitted, e.g. `pellets` with `pellet_spread`, stands once that other one is entered.
 */
import { useEffect, useState } from 'react';
import {
  SHOT_TYPE_NAMES,
  STEP_TYPE_NAMES,
  shootingValuesGdrText,
  type WeaponHandling,
} from '../../engine/index.ts';
import { valuesProblem, type CombatSimulatorTools } from '../shooting/measure.ts';
import { NO_EDITS, shootingValuesOf, type ShootingEdits, type ShootingValues } from '../shooting/options.ts';
import {
  HANDLING_FIELDS,
  PARAMETER_FIELDS,
  SHOT_TYPE_ROWS,
  STEP_TYPE_ROWS,
  gdrCopyText,
  parameterAt,
  valueOfText,
  valueText,
  withHandlingEdit,
  withParameterEdit,
  withoutHandlingEdits,
  withoutParameterEdits,
  type ParameterField,
  type ValueUnit,
} from '../shooting/values.ts';
import { Button } from '../ui.tsx';

/** How long "Copied" stands beside the button after a copy, in milliseconds. */
const COPIED_MILLISECONDS = 2000;

/** The identifier of the field of a property of a Weapon handling, and of one of the TacticalCombatParameters. */
const handlingFieldId = (weapon: string, property: keyof WeaponHandling): string => `h:${weapon}:${property}`;
const parameterFieldId = (path: string): string => `p:${path}`;

/** The texts held in fields whose values were refused, by the identifier of each field. */
type Drafts = Readonly<Record<string, string>>;

/** A refusal: the field whose value the engine refused last, and its reason. */
interface Refusal {
  readonly field: string;
  readonly message: string;
}

/**
 * The header of a column, named by the property of its GDR, e.g. `start_spread`, with a break after each underscore,
 * so that a narrow column takes the name on lines of its own.
 */
function PropertyHeader(props: { name: string }) {
  const parts = props.name.split('_');
  return (
    <th className="num ssim-key">
      {parts.map((part, place) => (
        <span key={place}>{place < parts.length - 1 ? `${part}_` : part}</span>
      ))}
    </th>
  );
}

/** A field of a value: it hands its text over when it is left or Enter is pressed, not on every keystroke. */
function ValueInput(props: {
  label: string;
  testId: string;
  shown: string;
  edited: boolean;
  refused: string | null;
  onCommit: (text: string) => void;
}) {
  const [draft, setDraft] = useState<{ from: string; text: string }>({
    from: props.shown,
    text: props.shown,
  });
  const text = draft.from === props.shown ? draft.text : props.shown;
  const commit = () => {
    if (text.trim() !== props.shown) {
      props.onCommit(text.trim());
    }
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      className={`ssim-value${props.edited ? ' ssim-value-edited' : ''}${props.refused === null ? '' : ' ssim-value-refused'}`}
      aria-label={props.label}
      aria-invalid={props.refused !== null}
      title={props.refused ?? undefined}
      data-testid={props.testId}
      value={text}
      onChange={(event) => {
        setDraft({ from: props.shown, text: event.target.value });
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

export function ValuesTab(props: {
  tools: CombatSimulatorTools;
  /** The Shooting values of the Game build. */
  base: ShootingValues;
  edits: ShootingEdits;
  values: ShootingValues;
  weaponName: (weapon: string) => string;
  setEdits: (edits: ShootingEdits) => void;
}) {
  const { tools, base, edits, values } = props;
  const [drafts, setDrafts] = useState<Drafts>({});
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setCopied(false);
    }, COPIED_MILLISECONDS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copied]);

  /** The edits with each held text of `held` in place of the value of its field. */
  const editsWith = (from: ShootingEdits, held: Drafts): ShootingEdits => {
    let next = from;
    for (const [field, text] of Object.entries(held)) {
      const [kind, ...rest] = field.split(':');
      if (kind === 'h') {
        const [weapon = '', property = ''] = rest;
        const spec = HANDLING_FIELDS.find((item) => item.property === property);
        if (spec !== undefined) {
          next = withHandlingEdit(
            next,
            base,
            weapon,
            spec.property,
            valueOfText(text, spec.unit, spec.optional),
          );
        }
      } else {
        const path = rest.join(':');
        const spec = parameterFieldOf(path);
        const value = spec === null ? Number.NaN : valueOfText(text, spec.unit, false);
        next = withParameterEdit(next, base, path, value ?? Number.NaN);
      }
    }
    return next;
  };

  /**
   * SSIM, Values, Edits: the edits stand where the engine permits the Shooting values they make; otherwise nothing
   * changes, and `field` keeps its text and shows why.
   */
  const tryEdits = (candidate: ShootingEdits, held: Drafts, field: string | null) => {
    const problem = valuesProblem(tools, shootingValuesOf(base, candidate));
    if (problem === null) {
      props.setEdits(candidate);
      setDrafts({});
      setRefusal(null);
      return;
    }
    setDrafts(held);
    setRefusal({ field: field ?? '', message: problem });
  };
  const commit = (field: string, text: string) => {
    const held = { ...drafts, [field]: text };
    tryEdits(editsWith(edits, held), held, field);
  };
  /** SSIM, Values, Reset: the values of some fields return to those of the Game build. */
  const reset = (candidate: ShootingEdits, fields: (field: string) => boolean) => {
    const held = Object.fromEntries(Object.entries(drafts).filter(([field]) => !fields(field)));
    tryEdits(
      editsWith(candidate, held),
      held,
      refusal !== null && fields(refusal.field) ? null : (refusal?.field ?? null),
    );
  };

  const inputOf = (
    field: string,
    label: string,
    current: number | null,
    original: number | null,
    unit: ValueUnit,
  ) => (
    <ValueInput
      key={field}
      label={label}
      testId={`ssim-value-${field.replaceAll(':', '-').replaceAll('.', '-')}`}
      shown={drafts[field] ?? valueText(current, unit)}
      edited={current !== original}
      refused={
        drafts[field] === undefined ? null : refusal?.field === field ? refusal.message : 'Not applied'
      }
      onCommit={(text) => {
        commit(field, text);
      }}
    />
  );
  const parameterInput = (field: ParameterField, label: string) =>
    inputOf(
      parameterFieldId(field.path),
      label,
      parameterAt(values.parameters, field.path),
      parameterAt(base.parameters, field.path),
      field.unit,
    );
  const parameterReset = (fields: readonly ParameterField[], testId: string) => {
    const paths = fields.map((field) => field.path);
    const edited = paths.some((path) => edits.parameters[path] !== undefined);
    const held = paths.some((path) => drafts[parameterFieldId(path)] !== undefined);
    return (
      <Button
        testId={testId}
        sound="select"
        disabledReason={edited || held ? null : 'The values are those of the Game build'}
        onClick={() => {
          reset(withoutParameterEdits(edits, paths), (field) =>
            paths.some((path) => field === parameterFieldId(path)),
          );
        }}
      >
        Reset
      </Button>
    );
  };
  const anyEdit =
    Object.keys(edits.handlings).length > 0 ||
    Object.keys(edits.parameters).length > 0 ||
    Object.keys(drafts).length > 0;

  return (
    <div className="ssim-values" data-testid="ssim-values">
      <div className="ssim-part ssim-values-actions">
        <Button
          testId="ssim-reset-all"
          sound="select"
          disabledReason={anyEdit ? null : 'The values are those of the Game build'}
          onClick={() => {
            props.setEdits(NO_EDITS);
            setDrafts({});
            setRefusal(null);
          }}
        >
          Reset all
        </Button>
        <Button
          testId="ssim-copy-gdr"
          sound="select"
          tooltip="weapon_handlings.yaml and tactical_combat_parameters.yaml with the Shooting values"
          onClick={() => {
            // The text stands for the whole file, so it holds the Weapons with which nobody shoots as well.
            const all = props.tools.getWeaponHandlings();
            const handlings = (all.ok ? all.value : values.handlings).map(
              (each) => values.handlings.find(({ weapon }) => weapon === each.weapon) ?? each,
            );
            const text = gdrCopyText(shootingValuesGdrText(handlings, values.parameters));
            void navigator.clipboard?.writeText(text).then(() => {
              setCopied(true);
            });
          }}
        >
          Copy as GDR text
        </Button>
        {copied ? <span className="secondary">Copied</span> : null}
      </div>
      {refusal === null ? null : (
        <p className="warning-text ssim-values-refusal" data-testid="ssim-values-refusal">
          {refusal.message}
        </p>
      )}

      <h4 className="ssim-values-heading">Weapon handlings</h4>
      <table className="ssim-table ssim-values-table">
        <thead>
          <tr>
            <th>weapon</th>
            {HANDLING_FIELDS.map((field) => (
              <PropertyHeader key={field.key} name={field.key} />
            ))}
            <th aria-label="Reset" />
          </tr>
        </thead>
        <tbody>
          {values.handlings.map((handling) => {
            const original = base.handlings.find((item) => item.weapon === handling.weapon);
            const held = Object.keys(drafts).some((field) => field.startsWith(`h:${handling.weapon}:`));
            return (
              <tr key={handling.weapon} data-testid={`ssim-values-${handling.weapon}`}>
                <td className="ssim-values-weapon">
                  <span>{props.weaponName(handling.weapon)}</span>
                  <small className="muted">
                    {handling.weapon}: {handling.shotTypes.map((item) => SHOT_TYPE_NAMES[item]).join(', ')}
                  </small>
                </td>
                {HANDLING_FIELDS.map((field) => (
                  <td key={field.key} className="num">
                    {inputOf(
                      handlingFieldId(handling.weapon, field.property),
                      `${field.key} of ${props.weaponName(handling.weapon)}`,
                      handling[field.property] as number | null,
                      (original?.[field.property] ?? null) as number | null,
                      field.unit,
                    )}
                  </td>
                ))}
                <td>
                  <Button
                    testId={`ssim-reset-${handling.weapon}`}
                    sound="select"
                    disabledReason={
                      edits.handlings[handling.weapon] !== undefined || held
                        ? null
                        : 'The values are those of the Game build'
                    }
                    onClick={() => {
                      reset(withoutHandlingEdits(edits, handling.weapon), (field) =>
                        field.startsWith(`h:${handling.weapon}:`),
                      );
                    }}
                  >
                    Reset
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h4 className="ssim-values-heading">TacticalCombatParameters</h4>
      <div className="ssim-values-parameters">
        <table className="ssim-table ssim-values-table">
          <thead>
            <tr>
              <th>Shot type</th>
              <PropertyHeader name="aim" />
              <PropertyHeader name="fires" />
              <th aria-label="Reset" />
            </tr>
          </thead>
          <tbody>
            {SHOT_TYPE_ROWS.map((row) => (
              <tr key={row.shotType}>
                <td>{SHOT_TYPE_NAMES[row.shotType]}</td>
                {row.fields.map((field) => (
                  <td key={field.key} className="num">
                    {parameterInput(field, `${field.key} of the ${SHOT_TYPE_NAMES[row.shotType]}`)}
                  </td>
                ))}
                <td>{parameterReset(row.fields, `ssim-reset-${row.shotType}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="ssim-table ssim-values-table">
          <thead>
            <tr>
              <th>Step type</th>
              <PropertyHeader name="step_time" />
              <PropertyHeader name="unsteadiness" />
              <th aria-label="Reset" />
            </tr>
          </thead>
          <tbody>
            {STEP_TYPE_ROWS.map((row) => (
              <tr key={row.stepType}>
                <td>{STEP_TYPE_NAMES[row.stepType]}</td>
                {row.fields.map((field) => (
                  <td key={field.key} className="num">
                    {parameterInput(field, `${field.key} of the ${STEP_TYPE_NAMES[row.stepType]}`)}
                  </td>
                ))}
                <td>{parameterReset(row.fields, `ssim-reset-${row.stepType}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="ssim-table ssim-values-table">
          <tbody>
            {PARAMETER_FIELDS.map((field) => (
              <tr key={field.path}>
                <td className="ssim-key">{field.key}</td>
                <td className="num">{parameterInput(field, field.key)}</td>
                <td>{parameterReset([field], `ssim-reset-${field.path}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The field of the TacticalCombatParameters at `path`, or null. */
function parameterFieldOf(path: string): ParameterField | null {
  return (
    [
      ...PARAMETER_FIELDS,
      ...SHOT_TYPE_ROWS.flatMap((row) => row.fields),
      ...STEP_TYPE_ROWS.flatMap((row) => row.fields),
    ].find((field) => field.path === path) ?? null
  );
}
