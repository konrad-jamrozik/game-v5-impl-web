/**
 * CSIM2, Mission screen: the screen of a Tactical combat, over the Campaign screen, for the Tactical combat of a Mission that
 * the Player plays or watches; and CRPLAY, Whole screen: the Quick combat replay in the same place, for a Mission fought as
 * a Quick combat. The Campaign screen stays as it is beneath, so that it shows again as the Player left it.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { musicControlShownAt } from '../combat-simulator-v2.ts';
import {
  closeTitleOf,
  type MissionOnScreen,
  type QuickMissionWatched,
} from '../missions/mission-on-screen.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { typingIn } from '../ui.tsx';
import { CombatSimulatorV2 } from './CombatSimulatorV2.tsx';
import { QuickCombatOnScreen } from './QuickCombatReplay.tsx';

/** Nothing on this screen opens another Tactical recording. */
const OPENS_NOTHING = (): void => undefined;

/** What covers the whole Campaign screen for one Mission. */
function OverCampaign({ name, children }: { name: string; children: ReactNode }) {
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
      aria-label={name}
      data-testid="mission-screen"
    >
      {children}
    </div>
  );
}

export function MissionScreen({ mission, onClose }: { mission: MissionOnScreen; onClose: () => void }) {
  return (
    <OverCampaign name={mission.title.name}>
      <CombatSimulatorV2
        musicShown={musicControlShownAt(window.location.search)}
        onClose={onClose}
        opened={mission.does === 'watch' ? mission.opened : null}
        onOpen={OPENS_NOTHING}
        mission={mission}
      />
    </OverCampaign>
  );
}

export function QuickMissionScreen({
  mission,
  onClose,
}: {
  mission: QuickMissionWatched;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !typingIn(event.target)) {
        event.preventDefault();
        playSound(SOUND.back);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <OverCampaign name={mission.title.name}>
      <QuickCombatOnScreen
        report={mission.report}
        title={mission.title.name}
        shortName={mission.shortName}
        closeTitle={closeTitleOf(mission)}
        onClose={onClose}
      />
    </OverCampaign>
  );
}
