/**
 * MSCR: the Mission screen, over the Campaign screen, for the Tactical combat of a Mission that the Player plays or
 * watches, which `MissionFight.tsx` shows; and CRPLAY, Whole screen: the Quick combat replay in the same place, for a
 * Mission fought as a Quick combat. The Campaign screen stays as it is beneath, so that it shows again as the Player left
 * it.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import {
  closeTitleOf,
  type MissionOnScreen,
  type QuickMissionWatched,
} from '../missions/mission-on-screen.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { typingIn } from '../ui.tsx';
import { MissionFight } from './MissionFight.tsx';
import { QuickCombatOnScreen } from './QuickCombatReplay.tsx';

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
      <MissionFight mission={mission} onClose={onClose} />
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
        compared={mission.compared}
        closeTitle={closeTitleOf(mission)}
        onClose={onClose}
      />
    </OverCampaign>
  );
}
