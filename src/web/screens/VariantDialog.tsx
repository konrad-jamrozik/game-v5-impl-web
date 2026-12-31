/**
 * MENU, The Variant that is tried: all that is otherwise in it than in the game, each value beside the one of the game; its
 * Cheats; the Tuning parameters, which no other screen shows; and by which name and for which reason it is kept.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { TUNING_PARAMETERS, type TuningParameter } from '../../ai/index.ts';
import { placeOfTuning } from '../../simulators/variants/values.ts';
import { VARIANTS_FOLDER } from '../../simulators/variants/variant-files.ts';
import { diceOf, variantName, type Cheats } from '../../simulators/variants/variant.ts';
import { within } from '../autopilot-runs/choices.ts';
import { askToConfirm, useConfirmation } from '../confirm.ts';
import { useRecordings } from '../recordings/recordings.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { notify } from '../store.ts';
import { Button, CloseControl, NumberField } from '../ui.tsx';
import { askForVariantsFolder, useKeptVariants } from '../variants/kept-variants.ts';
import { isKept } from '../variants/tried-variant.ts';
import { deleteTried, keepTried, tryChanges, useTried } from '../variants/tried.ts';
import { useValueEditing } from '../variants/value-editing.ts';
import { FolderLine } from './FolderLine.tsx';
import { ChangedValues, ValueList, changedPlaces } from './ValueFields.tsx';

const SUBJECTS: readonly TuningParameter['about'][] = ['Missions', 'Research', 'Purchases'];

/** VARIANT, Cheats, Always hitting: whose every shot hits. */
const ALWAYS_HITTING = [
  { side: undefined, name: 'Nobody' },
  { side: 'agents', name: 'Agents' },
  { side: 'enemies', name: 'Enemies' },
] as const;

/** VARIANT, No aftermath, and ODDS, Modeled aftermath: what Missions that Assumed odds decide cost. */
const AFTERMATHS = [
  { aftermath: undefined, name: 'No aftermath', what: 'No Mission costs the Agents anything, Won or Lost' },
  {
    aftermath: 'modeled',
    name: 'Modeled aftermath',
    what: 'What a fight of the same team would have cost that ends in this way, as where a Mission is settled quickly',
  },
] as const;

/** The Assumed odds until somebody says otherwise, in percent. */
const WON_AT_FIRST = 70;

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title}>
    <h3 className="label">{title}</h3>
    {children}
  </section>
);

export function VariantDialog({ onClose }: { onClose: () => void }) {
  const tried = useTried();
  const { chosen } = tried;
  const { variants, unread, failure } = useKeptVariants();
  const folder = useRecordings().folder.state;
  const editing = useValueEditing();
  const dialog = useRef<HTMLDivElement>(null);
  /** What was typed for the name and for the reason; null while they are those of the Variant. */
  const [typed, setTyped] = useState<{ readonly name: string | null; readonly why: string | null }>({
    name: null,
    why: null,
  });
  const name = typed.name ?? chosen?.name ?? '';
  const why = typed.why ?? chosen?.why ?? '';
  const kept = isKept(tried);

  const values = chosen?.values ?? {};
  const dice = diceOf(chosen ?? undefined);
  const setCheats = ({
    always_hit: side,
    missions_by_dice: by,
  }: { [Cheat in keyof Cheats]: Cheats[Cheat] | undefined }) => {
    const cheats: Cheats = {
      ...(side === undefined ? {} : { always_hit: side }),
      ...(by === undefined ? {} : { missions_by_dice: by }),
    };
    const refusal = tryChanges({ values, ...(Object.keys(cheats).length === 0 ? {} : { cheats }) });
    if (refusal !== null) {
      notify('error', refusal);
    }
  };

  /** Has the browser allow the game to write into the folder again, which only a press may ask for. */
  const openFolder = async () => {
    if (folder === 'notAllowed') {
      await askForVariantsFolder(false);
    }
  };
  const keep = async () => {
    const as = variantName(name);
    if (
      variants.some((each) => each.name === as) &&
      !(kept && as === chosen?.name) &&
      !(await askToConfirm({
        title: `Replace the Variant ${as}?`,
        body: 'Another Variant that is kept has this name. It is replaced.',
        confirm: 'Replace',
        irreversible: true,
      }))
    ) {
      return;
    }
    await openFolder();
    if (await keepTried(as, why.trim())) {
      setTyped({ name: null, why: null });
    }
  };
  const drop = async () => {
    if (
      await askToConfirm({
        title: `Delete the Variant ${chosen?.name ?? ''}?`,
        body: 'It is deleted for every simulator and for every command. What was played with it still tells what it was.',
        confirm: 'Delete',
        irreversible: true,
      })
    ) {
      await openFolder();
      await deleteTried();
    }
  };

  const confirming = useConfirmation() !== null;
  const escape = useRef<() => void>(() => undefined);
  escape.current = onClose;
  useEffect(() => {
    dialog.current?.querySelector<HTMLButtonElement>('.close-control')?.focus();
  }, []);
  useEffect(() => {
    if (confirming) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        playSound(SOUND.back);
        escape.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [confirming]);

  // Outside the simulator, whose row of controls has a look of its own.
  return createPortal(
    <div
      className="scrim"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          playSound(SOUND.back);
          onClose();
        }
      }}
      // The simulator beneath takes no keyboard shortcut meanwhile.
      onKeyDown={(event) => {
        event.stopPropagation();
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
          <h2 id="variant-title">
            {chosen === null ? (
              'The game as it is'
            ) : (
              <>
                Variant <span className="auto-id">{chosen.name}</span>
              </>
            )}
          </h2>
        </header>
        <CloseControl testId="variant-close" onClose={onClose} />
        <div className="dialog-body variant-body">
          {changedPlaces(editing).length === 0 ? null : (
            <Part title="Changed values">
              <ChangedValues editing={editing} places={changedPlaces(editing)} />
            </Part>
          )}
          <Part title="Cheats">
            <div className="variant-cheat">
              <span title="Every shot of theirs goes where it is aimed">Who always hits</span>
              {ALWAYS_HITTING.map(({ side, name: who }) => (
                <Button
                  key={who}
                  testId={`variant-hits-${side ?? 'nobody'}`}
                  sound="select"
                  pressed={chosen?.cheats?.always_hit === side}
                  onClick={() => {
                    setCheats({ always_hit: side, missions_by_dice: dice });
                  }}
                >
                  {who}
                </Button>
              ))}
            </div>
            <div className="variant-cheat">
              <label
                className="inline"
                title="Nobody fights: one draw against these odds decides whether a Mission of a Campaign is Won, whoever goes and wherever it is"
              >
                <input
                  type="checkbox"
                  data-testid="variant-dice"
                  checked={dice !== undefined}
                  onChange={(event) => {
                    setCheats({
                      always_hit: chosen?.cheats?.always_hit,
                      missions_by_dice: event.target.checked ? { won: WON_AT_FIRST } : undefined,
                    });
                  }}
                />
                <span>Assumed odds</span>
              </label>
              {dice === undefined ? null : (
                <>
                  <span className="variant-won">
                    <NumberField
                      label="Missions Won, in percent"
                      testId="variant-dice-won"
                      min={0}
                      stored={String(dice.won)}
                      onCommit={(text) => {
                        setCheats({
                          always_hit: chosen?.cheats?.always_hit,
                          missions_by_dice: { ...dice, won: within(text, 0, 100, dice.won) },
                        });
                      }}
                    />
                    % Won
                  </span>
                  {AFTERMATHS.map(({ aftermath, name: called, what }) => (
                    <Button
                      key={called}
                      testId={`variant-aftermath-${aftermath ?? 'none'}`}
                      sound="select"
                      tooltip={what}
                      pressed={dice.aftermath === aftermath}
                      onClick={() => {
                        setCheats({
                          always_hit: chosen?.cheats?.always_hit,
                          missions_by_dice: {
                            won: dice.won,
                            ...(aftermath === undefined ? {} : { aftermath }),
                          },
                        });
                      }}
                    >
                      {called}
                    </Button>
                  ))}
                </>
              )}
            </div>
          </Part>
          {SUBJECTS.map((about) => (
            <Part key={about} title={`Basic Autopilot AI: ${about}`}>
              <ValueList
                editing={editing}
                lines={TUNING_PARAMETERS.filter((parameter) => parameter.about === about).map(
                  (parameter) => ({
                    place: placeOfTuning(parameter),
                    name: parameter.name,
                    label: parameter.name,
                    note: parameter.sets,
                  }),
                )}
              />
            </Part>
          ))}
        </div>
        <div className="dialog-actions variant-actions">
          <label className="variant-name" title="By which name it is in the list, and in the folder">
            Name
            <input
              data-testid="variant-name"
              value={name}
              disabled={chosen === null}
              onChange={(event) => {
                setTyped({ ...typed, name: event.target.value });
              }}
            />
          </label>
          <label className="variant-name variant-why" title="What it is to show, in a few words">
            Reason
            <input
              data-testid="variant-why"
              value={why}
              disabled={chosen === null}
              onChange={(event) => {
                setTyped({ ...typed, why: event.target.value });
              }}
            />
          </label>
          <FolderLine
            part={VARIANTS_FOLDER}
            tooltip="Each Variant that is kept is written as a file into the folder, where every command finds it by its name, and a file that somebody else writes there is in the list"
            failure={failure}
            testId="variant-folder"
            onAsk={askForVariantsFolder}
          />
          <Button
            kind="primary"
            testId="variant-keep"
            tooltip="Keep it in the list, and in the folder"
            disabledReason={
              chosen === null
                ? 'Nothing is otherwise than in the game'
                : variantName(name) === ''
                  ? 'It needs a name'
                  : why.trim() === ''
                    ? 'It needs a reason'
                    : kept && variantName(name) === chosen.name && why.trim() === chosen.why
                      ? 'It is kept'
                      : null
            }
            onClick={() => {
              void keep();
            }}
          >
            Keep
          </Button>
          <Button
            testId="variant-delete"
            disabledReason={kept ? null : 'It is not kept'}
            onClick={() => {
              void drop();
            }}
          >
            Delete
          </Button>
          <Button
            testId="variant-reset"
            tooltip="Try the game as it is"
            disabledReason={chosen === null ? 'Everything is as in the game' : null}
            onClick={() => {
              setTyped({ name: null, why: null });
              // One that is kept stays as it is in the list.
              tryChanges({ values: {} });
            }}
          >
            Reset all
          </Button>
          {unread.map(({ name: file, why: wrong }) => (
            <p key={file} className="tone-warning variant-unread">
              {file}.yaml cannot be read: {wrong}
            </p>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
