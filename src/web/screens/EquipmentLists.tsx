/**
 * TRVIEW, Sections, Equipment; MVIEW, Concluded Mission site: the Recovered list in Positive and the Spent list in
 * Danger of one Mission, each with its Sale value beside its label and left out when empty.
 */
import { groupDigits } from '../format.ts';
import type { EquipmentList, MissionEquipment } from '../mission-gains.ts';

function EquipmentListBlock(props: { label: string; list: EquipmentList; tone: string }) {
  const { label, list, tone } = props;
  return list.entries.length === 0 ? null : (
    <div className="report-item" data-testid={`equipment-${label.toLowerCase()}`}>
      <div className="report-equipment-head">
        {label} <span className="muted small">· worth {groupDigits(list.value)}</span>
      </div>
      <ul className={`report-equipment-entries ${tone}`}>
        {list.entries.map((entry) => (
          <li key={entry.id}>
            <span className="figure">{groupDigits(entry.count)}</span> {entry.name}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EquipmentLists(props: { lists: MissionEquipment }) {
  return (
    <>
      <EquipmentListBlock label="Recovered" list={props.lists.recovered} tone="tone-good" />
      <EquipmentListBlock label="Spent" list={props.lists.spent} tone="tone-bad" />
    </>
  );
}
