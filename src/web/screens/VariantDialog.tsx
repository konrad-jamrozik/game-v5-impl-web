/**
 * VARIANT, ASIM, Launch: the values of the game that are changed for the runs of the next Launch, each beside the one that
 * the game has. The game itself stays as it is.
 */
import { useEffect, useRef, useState } from 'react';
import { BASIC_AI_THRESHOLDS, TUNING_PARAMETERS, type TuningParameter } from '../../ai/index.ts';
import {
  changesIn,
  nameOfValues,
  tuningValue,
  variantName,
  withTuning,
} from '../../simulators/variants/variant.ts';
import { NOTHING_CHANGED, type Choices } from '../autopilot-runs/choices.ts';
import { groupDigits } from '../format.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { Button, CloseControl, NumberField } from '../ui.tsx';

const SUBJECTS: readonly TuningParameter['about'][] = ['Missions', 'Research', 'Purchases'];

/** The value that a parameter can have which is nearest to what was typed; the one of the game for what is no number. */
function valueTyped(parameter: TuningParameter, text: string): number {
  const typed = Number(text);
  return text === '' || !Number.isFinite(typed)
    ? BASIC_AI_THRESHOLDS[parameter.key]
    : Math.max(parameter.least, Math.round(typed / parameter.step) * parameter.step);
}

export function VariantDialog(props: {
  changed: Choices['changed'];
  onChange: (changed: Choices['changed']) => void;
  onClose: () => void;
}) {
  const { changed, onChange } = props;
  const { name, values } = changed;
  const [typed, setTyped] = useState(name);
  const dialog = useRef<HTMLDivElement>(null);
  const nameIt = () => {
    const next = variantName(typed);
    setTyped(next);
    if (next !== name) {
      onChange({ name: next, values });
    }
  };
  const close = useRef<() => void>(() => undefined);
  close.current = () => {
    nameIt();
    props.onClose();
  };
  useEffect(() => {
    dialog.current?.querySelector<HTMLButtonElement>('.close-control')?.focus();
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        playSound(SOUND.back);
        close.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  const set = (parameter: TuningParameter, value: number) => {
    onChange({ name, values: withTuning(values, parameter, value) });
  };
  const changes = changesIn(values).length;
  return (
    <div
      className="scrim"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          playSound(SOUND.back);
          close.current();
        }
      }}
    >
      <div
        ref={dialog}
        className="dialog variant-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="variant-title"
        data-testid="variant-dialog"
      >
        <header className="dialog-head">
          <h2 id="variant-title">Other values</h2>
        </header>
        <CloseControl
          testId="variant-close"
          onClose={() => {
            close.current();
          }}
        />
        <div className="dialog-body variant-body">
          {SUBJECTS.map((about) => (
            <section key={about} aria-label={about}>
              <h3 className="label">Basic Autopilot AI: {about}</h3>
              {TUNING_PARAMETERS.filter((parameter) => parameter.about === about).map((parameter) => {
                const inGame = BASIC_AI_THRESHOLDS[parameter.key];
                const value = tuningValue(values, parameter);
                return (
                  <div key={parameter.key} className="variant-row" title={parameter.sets}>
                    <span className={value === inGame ? undefined : 'tone-accent'}>{parameter.name}</span>
                    <NumberField
                      label={parameter.name}
                      testId={`variant-${parameter.key}`}
                      stored={String(value)}
                      step={parameter.step}
                      min={parameter.least}
                      onCommit={(text) => {
                        set(parameter, valueTyped(parameter, text));
                      }}
                    />
                    <span className="muted">{groupDigits(inGame)} in the game</span>
                    {value === inGame ? null : (
                      <Button
                        testId={`variant-revert-${parameter.key}`}
                        onClick={() => {
                          set(parameter, inGame);
                        }}
                      >
                        Revert
                      </Button>
                    )}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
        <div className="dialog-actions variant-actions">
          <label className="variant-name" title="By which name the runs tell with what they were played">
            Name
            <input
              data-testid="variant-name"
              value={typed}
              placeholder={changes === 0 ? '' : nameOfValues(values)}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
              onBlur={nameIt}
            />
          </label>
          <Button
            testId="variant-reset"
            tooltip="Give every value the one that it has in the game"
            disabledReason={changes === 0 ? 'Every value is as in the game' : null}
            onClick={() => {
              setTyped('');
              onChange(NOTHING_CHANGED);
            }}
          >
            Reset all
          </Button>
        </div>
      </div>
    </div>
  );
}
