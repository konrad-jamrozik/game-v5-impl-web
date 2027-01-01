/**
 * MENU, Simulators: the Simulators dialog of the Main menu, which lists each screen it offers as a neutral button with
 * one line beside it that says what the screen is for, and under them the Tactical recordings. Its close control, the
 * Escape key, which the Main menu hears, and a click outside it close it and leave the Main menu as it was.
 */
import { useEffect, useRef } from 'react';
import type { Simulator } from '../../simulators/addresses.ts';
import type { OpenedRecording } from '../recordings/opening.ts';
import type { OfferedSimulator } from '../simulators.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { Button, CloseControl } from '../ui.tsx';
import { RecordingsList } from './RecordingsList.tsx';

const TEST_IDS: Readonly<Record<Simulator, string>> = {
  autopilotSimulator: 'open-autopilot-simulator',
  combatRatingViewer: 'open-combat-rating-viewer',
  combatSimulator: 'open-combat-simulator',
  demolitionSimulator: 'open-demolition-simulator',
  oneOnOneSimulator: 'open-one-on-one-simulator',
  shootingSimulator: 'open-shooting-simulator',
  tacticsSimulator: 'open-tactics-simulator',
  testSuite: 'open-test-suite',
  valuesScreen: 'open-values',
};

export function SimulatorsDialog(props: {
  simulators: readonly OfferedSimulator[];
  onOpen: (simulator: Simulator) => void;
  /** TREC, Coming back to a fight: opens a Tactical recording. */
  onOpenRecording: (opened: OpenedRecording) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialog.current?.querySelector<HTMLButtonElement>('.close-control')?.focus();
  }, []);
  return (
    <div
      className="scrim"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          playSound(SOUND.back);
          props.onClose();
        }
      }}
    >
      <div
        ref={dialog}
        className="dialog simulators-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="simulators-title"
        data-testid="simulators"
      >
        <header className="dialog-head">
          <h2 id="simulators-title">Simulators</h2>
        </header>
        <CloseControl testId="close-simulators" onClose={props.onClose} />
        <div className="dialog-body simulators-body">
          {props.simulators.map((item) => (
            <div key={item.simulator} className="simulators-row">
              <Button
                testId={TEST_IDS[item.simulator]}
                onClick={() => {
                  props.onOpen(item.simulator);
                }}
              >
                {item.name}
              </Button>
              <p className="secondary">{item.purpose}</p>
            </div>
          ))}
          <RecordingsList onOpen={props.onOpenRecording} />
        </div>
      </div>
    </div>
  );
}
