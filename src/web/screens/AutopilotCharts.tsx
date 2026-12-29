/**
 * ASIM: charts beside each other in a pane of the Autopilot simulator. Each of them can show alone on the whole screen, as
 * in the Charts View, and Escape goes back.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '../ui.tsx';
import { ChartsFullScreenContext, WholeScreen } from './ChartFullScreen.tsx';

export function ChartGrid(props: { testId: string; className?: string; children: ReactNode }) {
  const [fullKey, setFullKey] = useState<string | null>(null);
  useEffect(() => {
    if (fullKey === null) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setFullKey(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [fullKey]);
  const full = fullKey !== null;
  return (
    <ChartsFullScreenContext value={{ fullKey, open: setFullKey }}>
      <WholeScreen active={full}>
        {full ? (
          <Button
            testId="auto-chart-back"
            keyHint="Esc"
            sound="back"
            className="auto-chart-back"
            onClick={() => {
              setFullKey(null);
            }}
          >
            Back
          </Button>
        ) : null}
        <div
          className={
            full
              ? 'detail-body charts-full'
              : `auto-charts${props.className === undefined ? '' : ` ${props.className}`}`
          }
          data-testid={props.testId}
        >
          {props.children}
        </div>
      </WholeScreen>
    </ChartsFullScreenContext>
  );
}
