/**
 * MSCR: the Mission screen, over the Campaign screen, for the Tactical combat of a Mission that the Player plays or
 * watches, which `MissionFight.tsx` shows. The Campaign screen stays as it is beneath, so that it shows again as the Player
 * left it. The Autopilot simulator shows its Combats so too.
 */
import { useEffect, useRef } from 'react';
import type { MissionOnScreen } from '../missions/mission-on-screen.ts';
import { MissionFight } from './MissionFight.tsx';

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
      <MissionFight mission={mission} onClose={onClose} />
    </div>
  );
}
