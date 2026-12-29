/**
 * SSIM, Values: the Values tab of the Shooting simulator: the Shooting values, each in a field in which it can be changed.
 * One table holds a row for each Weapon handling, and those under it hold the TacticalCombatParameters that shooting reads.
 * A value that is changed stands at once in every Firing cone, Hit chance, chart, and Fire of the screen.
 */
import {
  SHOT_TYPES,
  SHOT_TYPE_KEYS,
  SHOT_TYPE_NAMES,
  STEP_TYPES,
  STEP_TYPE_NAMES,
  type WeaponHandling,
} from '../../engine/index.ts';
import { groupsInGame, type ValuePlace } from '../../simulators/variants/values.ts';
import { useValueEditing } from '../variants/value-editing.ts';
import {
  PropertyName,
  ValueList,
  ValueTable,
  ValuesHead,
  type ValueColumn,
  type ValueRow,
} from './ValueFields.tsx';

const columns = (...names: readonly string[]): readonly ValueColumn[] => names.map((name) => ({ name }));

/** The values of a Weapon handling that a shot reads. */
const HANDLING_COLUMNS = columns(
  'raise',
  'lower',
  'recover',
  'start_spread',
  'best_spread',
  'aim_half_time',
  'kick',
  'tracking',
  'range',
  'pellets',
  'pellet_spread',
);

/** The group that holds the Weapon handling of a Weapon. */
const groupOfHandling = (weapon: string): string =>
  Object.entries(groupsInGame()).find(
    ([group, values]) => group.startsWith('weapon_handlings.') && values['weapon'] === weapon,
  )?.[0] ?? '';

/** A value of the TacticalCombatParameters, or one that holds others. */
const parameter = (name: string): ValuePlace => ({ group: 'tactical_combat_parameters', path: [name] });

const SHOT_TYPE_COLUMNS = columns('aim', 'fires');
const SHOT_TYPE_ROWS: readonly ValueRow[] = SHOT_TYPES.map((shotType) => ({
  place: parameter(SHOT_TYPE_KEYS[shotType]),
  name: SHOT_TYPE_NAMES[shotType],
}));

const STEP_TYPE_COLUMNS = columns('pace', 'unsteadiness');
const STEP_TYPE_ROWS: readonly ValueRow[] = STEP_TYPES.map((stepType) => ({
  place: parameter(`${stepType}_step`),
  name: STEP_TYPE_NAMES[stepType],
}));

/** The other TacticalCombatParameters that shooting reads. */
const PARAMETER_LINES = [
  'hip_raise_share',
  'burst_interval',
  'exact_level',
  'low_level_penalty',
  'standard_pace',
  'standard_pace_per_level',
  'sight_range',
  'sight_range_per_level',
  'kneeling_aim_factor',
  'kneeling_kick_factor',
  'unseen_attacker_spread',
  'unsteadiness_half_time',
].map((name) => ({ place: parameter(name), name: <PropertyName name={name} />, label: name }));

export function ValuesTab({
  handlings,
  weaponName,
}: {
  /** Those of the Weapons with which somebody shoots. */
  handlings: readonly WeaponHandling[];
  weaponName: (weapon: string) => string;
}) {
  const editing = useValueEditing();
  const rows: readonly ValueRow[] = handlings.map(({ weapon, shotTypes }) => ({
    place: { group: groupOfHandling(weapon), path: [] },
    name: weaponName(weapon),
    details: shotTypes.map((shotType) => SHOT_TYPE_NAMES[shotType]).join(', '),
  }));
  return (
    <div className="ssim-values" data-testid="ssim-values">
      <ValuesHead
        editing={editing}
        places={[...rows, ...SHOT_TYPE_ROWS, ...STEP_TYPE_ROWS, ...PARAMETER_LINES].map(({ place }) => place)}
      />
      <ValueTable editing={editing} parts={[{ head: 'Weapon handling', rows }]} columns={HANDLING_COLUMNS} />
      <div className="ssim-values-parameters">
        <ValueTable
          editing={editing}
          parts={[{ head: 'Shot type', rows: SHOT_TYPE_ROWS }]}
          columns={SHOT_TYPE_COLUMNS}
        />
        <ValueTable
          editing={editing}
          parts={[{ head: 'Step type', rows: STEP_TYPE_ROWS }]}
          columns={STEP_TYPE_COLUMNS}
        />
        <ValueList editing={editing} lines={PARAMETER_LINES} />
      </div>
    </div>
  );
}
