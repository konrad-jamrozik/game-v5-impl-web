/**
 * CSIM2, Mission screen: the screen of a Tactical combat, over the Campaign screen, for the Tactical combat of a Mission that
 * the Player plays or watches. The Campaign screen stays as it is beneath, so that it shows again as the Player left it.
 */
import { useEffect, useRef } from 'react';
import { musicControlShownAt } from '../combat-simulator-v2.ts';
import type { MissionOnScreen } from '../missions/mission-on-screen.ts';
import { CombatSimulatorV2 } from './CombatSimulatorV2.tsx';

/** Nothing on this screen opens another Tactical recording. */
const OPENS_NOTHING = (): void => undefined;

export function MissionScreen({ mission, onClose }: { mission: MissionOnScreen; onClose: () => void }) {
  // What lies beneath gets no key while the Mission screen is open, and the focus again once it closes.
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    screen.current?.focus();
    return () => {
      if (before instanceof HTMLElement) {
        before.focus();
      }
    };
  }, []);
  return (
    <div
      ref={screen}
      className="mission-screen"
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={mission.title.name}
      data-testid="mission-screen"
    >
      <CombatSimulatorV2
        musicShown={musicControlShownAt(window.location.search)}
        onClose={onClose}
        opened={mission.does === 'watch' ? mission.opened : null}
        onOpen={OPENS_NOTHING}
        mission={mission}
      />
    </div>
  );
}
