/**
 * TRVIEW, Tactical combat report: how each Combatant of a Mission's Tactical combat began and ended it, one row each, with
 * the Combat rating of each side before and after.
 */
import type { GrowthRecord, TacticalCombatReport } from '../../engine/index.ts';
import { AVERAGE_LEVEL_NOTE } from '../attributes.ts';
import { CombatRating } from '../combat-rating.tsx';
import { Exhaustion, healthColor, type ExhaustionLevels } from '../condition.tsx';
import { groupDigits, wholeText } from '../format.ts';
import { LevelFigure } from '../level-figure.tsx';
import { combatantRowClass, conditionText } from '../mission-outcome.ts';
import { reachedText } from '../new-levels.ts';
import { TableLink } from '../table-link.tsx';
import { PARTICIPANT_COLUMN_WIDTH } from '../table-widths.ts';
import { Grid } from '../ui.tsx';
import type { ReportTarget } from './TurnReportView.tsx';

type Combatant = TacticalCombatReport['combatants'][number];

/**
 * VIS, Tables: the fixed widths, each column wide enough for the widest value of its quantity: an Agent name of 30
 * characters, "13.0" in Level, "130 → 130/130" in Health, "123 → 123" in Armor, "100 → 100" and the warning triangle in
 * Exh., "1,234" in Dealt and Taken, "SHT 13, THR 13, …" cut short in New levels, and "Unconscious" in Condition. The
 * table is at most 1068 px in all, the width of the Detail view, so that it fits its pane in the Reference window; what a
 * Combatant wore stands in the tooltip of their name.
 */
const WIDTHS = [
  PARTICIPANT_COLUMN_WIDTH,
  '64px',
  '140px',
  '104px',
  '120px',
  '68px',
  '68px',
  '116px',
  '120px',
];

export function TacticalCombatReportView(props: {
  report: TacticalCombatReport;
  /** What the Mission of this Tactical combat brought each Agent who survived it. */
  growth: readonly GrowthRecord[];
  /** How the table names a Combatant: an Agent by Agent name, an Enemy by Enemy label. */
  nameOf: (id: string) => string;
  /** The `name` of an Item, and of what somebody without one fights with or wears. */
  itemName: (id: string) => string;
  levels: ExhaustionLevels;
  /** GUI, Links in tables: opens an Agent's details, as a Follow. */
  onOpen: (target: ReportTarget) => void;
}) {
  const { report, nameOf } = props;
  const row = (who: Combatant) => {
    // TRVIEW, Tactical combat report: the name of a Combatant and their final condition are in Danger once they are dead
    // and in Warning once they are Incapacitated, on both sides alike; the other values keep their colours.
    const ending = { side: who.side, condition: who.final.condition };
    const tone = combatantRowClass(ending);
    const reached = props.growth.find(({ agent }) => agent === who.id)?.reached;
    const levels = reached === undefined ? null : reachedText(reached);
    const isAgent = who.side === 'agent';
    return (
      <tr key={who.id} data-testid={`combatant-${who.id}`}>
        <th
          scope="row"
          className={`participant-name ${tone}`}
          title={`${nameOf(who.id)} · ${props.itemName(who.weapon)} · ${props.itemName(who.armor)}`}
          data-testid={`combatant-name-${who.id}`}
        >
          {/* GUI, Links in tables: an Agent's name is a link to its Agent details; an Enemy's label is plain text. */}
          {isAgent ? (
            <TableLink
              target={{ kind: 'agent', agent: who.id }}
              onShow={props.onOpen}
              testId={`combatant-link-${who.id}`}
            >
              {nameOf(who.id)}
            </TableLink>
          ) : (
            nameOf(who.id)
          )}
        </th>
        <td className="num">
          <LevelFigure level={who.averageLevel} />
        </td>
        <td className="num">
          {wholeText(who.start.healthHundredths)} →{' '}
          {/* VIS, Agent condition: an Agent's values take their condition colours; an Enemy's do not. */}
          <span
            style={
              isAgent
                ? { color: healthColor(who.final.healthHundredths, who.mostHealthHundredths) }
                : undefined
            }
          >
            {wholeText(who.final.healthHundredths)}
          </span>
          /{wholeText(who.mostHealthHundredths)}
        </td>
        <td className="num">
          {who.start.armorPoints === 0
            ? '0'
            : `${groupDigits(who.start.armorPoints)} → ${groupDigits(who.final.armorPoints)}`}
        </td>
        <td className="num">
          {groupDigits(who.start.exhaustion)} →{' '}
          {isAgent ? (
            <Exhaustion value={who.final.exhaustion} levels={props.levels} />
          ) : (
            groupDigits(who.final.exhaustion)
          )}
        </td>
        <td className="num">{wholeText(who.damageDealtHundredths)}</td>
        <td className="num">{wholeText(who.damageTakenHundredths)}</td>
        <td className="tone-good" data-testid={`new-levels-${who.id}`}>
          {levels}
        </td>
        <td
          className={tone}
          title={
            who.final.unconscious
              ? 'Incapacitated by Stun'
              : who.killedBy === null
                ? undefined
                : `By ${nameOf(who.killedBy)}`
          }
          data-testid={`condition-${who.id}`}
        >
          {/* TRVIEW, Tactical combat report: of the Incapacitated, whom their Stun has so is told apart. */}
          {who.final.unconscious ? 'Unconscious' : conditionText(ending)}
        </td>
      </tr>
    );
  };
  return (
    <section className="pane" data-testid="tactical-combat-report">
      <div className="pane-head">
        <h3 className="pane-title">Combatants</h3>
        <span className="muted">start → final</span>
      </div>
      <Grid widths={WIDTHS} testId="combatants">
        <thead>
          <tr>
            <th>Combatant</th>
            <th className="num" title={AVERAGE_LEVEL_NOTE}>
              Level
            </th>
            <th className="num">Health</th>
            <th className="num">Armor</th>
            <th className="num" title="Exhaustion">
              Exh.
            </th>
            <th className="num" title="Damage dealt">
              Dealt
            </th>
            <th className="num" title="Damage taken">
              Taken
            </th>
            <th title="Whole levels reached by this Mission">New levels</th>
            <th>Condition</th>
          </tr>
        </thead>
        {(['agent', 'enemy'] as const).map((side) => {
          const key = side === 'agent' ? 'agents' : 'enemies';
          return (
            <tbody key={side}>
              <tr className="group-row">
                <th scope="rowgroup" colSpan={WIDTHS.length}>
                  <span className="group-row-line">
                    <span className="label">{side === 'agent' ? 'Agents' : 'Enemies'}</span>
                    <CombatRating
                      value={`${groupDigits(report.ratingsStart[key])} → ${groupDigits(report.ratingsEnd[key])}`}
                      testId={`report-${key}-combat-rating`}
                    />
                  </span>
                </th>
              </tr>
              {report.combatants.filter((who) => who.side === side).map(row)}
            </tbody>
          );
        })}
      </Grid>
    </section>
  );
}
