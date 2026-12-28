/**
 * MISSION, Mission resolution: while an Advance turn waits for the Tactical combats of its Missions, this dialog shows
 * how far each of them is. Nothing beneath it takes a click or a key meanwhile, because the Turn is ending.
 */
import { useEffect } from 'react';
import { TIME_UNIT, type CurrentLiveWorldStateView } from '../../engine/index.ts';
import { groupDigits } from '../format.ts';
import { instanceNumber, missionSiteTitle } from '../mission-gains.ts';
import { MissionSiteTitleView } from '../mission-site-title.tsx';
import { useMissionFights } from '../missions/mission-fights.ts';
import { Meter } from '../ui.tsx';

export function MissionFights({ state }: { state: CurrentLiveWorldStateView }) {
  const fights = useMissionFights();
  const open = fights.length > 0;
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);
  if (!open) {
    return null;
  }
  // The engine asks for the Tactical combats in the order of the numbers of their Missions.
  const missions = state.missions
    .filter(({ lifecycle }) => lifecycle === 'Deployed')
    .sort((a, b) => Number(instanceNumber(a.id)) - Number(instanceNumber(b.id)));
  const factionName = (id: string) => state.factions.find((faction) => faction.id === id)?.name ?? id;
  return (
    <div className="scrim">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Missions"
        data-testid="mission-fights"
      >
        <header className="dialog-head">
          <h2>Missions</h2>
        </header>
        <div className="dialog-body mission-fights">
          {fights.map(({ look, result }, place) => {
            const mission = missions[place];
            const site = state.missionSites.find(({ id }) => id === mission?.missionSite);
            if (mission === undefined || site === undefined) {
              return null;
            }
            const enemies = site.enemies.length;
            const out =
              result === null
                ? (look?.out.enemies ?? 0)
                : result.enemies.filter(({ condition }) => condition !== 'ableToFight').length;
            return (
              <div key={mission.id} className="mission-fight">
                <MissionSiteTitleView
                  title={missionSiteTitle(site.id, site, { name: site.name, kind: site.kind }, factionName)}
                />
                <span className="muted">
                  {groupDigits(mission.teamSent.length)} Agents against {groupDigits(enemies)} Enemies
                </span>
                <Meter
                  value={out}
                  max={enemies}
                  label={`${groupDigits(out)} of ${groupDigits(enemies)} Enemies out of the fight`}
                />
                <span className="figure">
                  {groupDigits(Math.floor((result?.time ?? look?.time ?? 0) / TIME_UNIT))} TU
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
