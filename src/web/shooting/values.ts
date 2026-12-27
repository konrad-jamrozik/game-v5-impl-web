/**
 * SSIM, Values: the fields of the editor of the Shooting values, each named by the property of its GDR and shown in the
 * units the GDR authors it in, e.g. a Spread of 540 hundredths of a degree as 5.4; the edits that a field's text makes;
 * and the text that "Copy as GDR text" copies. Whether a value is permitted is the engine's to say: a text that names
 * no number in the units of the field is handed to it as it reads, for it to refuse.
 */
import {
  SHOT_TYPES,
  STEP_TYPES,
  type ShotType,
  type StepType,
  type TacticalRules,
  type WeaponHandling,
} from '../../engine/index.ts';
import type { ShootingEdits, ShootingValues } from './options.ts';

/** How a value is held: as a whole number, or as a Decimal quantity in hundredths. */
export type ValueUnit = 'whole' | 'hundredths';

/** A field of a Weapon handling: its property as a Tactical combat holds it, and as the GDR names it. */
export interface HandlingField {
  readonly property: keyof WeaponHandling;
  readonly key: string;
  readonly unit: ValueUnit;
  /** Whether the GDR may leave it out, i.e. whether an empty field stands for none. */
  readonly optional: boolean;
}

/**
 * SSIM, Values: a field for each property of a Weapon handling but `weapon` and `shot_types`, and those that no shot
 * reads, i.e. `weight`, `magazine`, `refill_time`, and `refill_fires`, in the GDR's order.
 */
export const HANDLING_FIELDS: readonly HandlingField[] = [
  { property: 'raise', key: 'raise', unit: 'whole', optional: false },
  { property: 'lower', key: 'lower', unit: 'whole', optional: false },
  { property: 'recover', key: 'recover', unit: 'whole', optional: false },
  { property: 'startSpread', key: 'start_spread', unit: 'hundredths', optional: false },
  { property: 'bestSpread', key: 'best_spread', unit: 'hundredths', optional: false },
  { property: 'aimHalfTime', key: 'aim_half_time', unit: 'whole', optional: false },
  { property: 'kick', key: 'kick', unit: 'hundredths', optional: false },
  { property: 'tracking', key: 'tracking', unit: 'hundredths', optional: false },
  { property: 'range', key: 'range', unit: 'whole', optional: false },
  { property: 'pellets', key: 'pellets', unit: 'whole', optional: true },
  { property: 'pelletSpread', key: 'pellet_spread', unit: 'hundredths', optional: true },
];

/** A field of the TacticalCombatParameters: the path of its property as a Tactical combat holds it, and its GDR name. */
export interface ParameterField {
  readonly path: string;
  readonly key: string;
  readonly unit: ValueUnit;
}

/** The property of the TacticalCombatParameters that holds the values of each Step type. */
const STEP_TYPE_PROPERTIES: Readonly<Record<StepType, string>> = {
  cautious: 'cautiousStep',
  standard: 'standardStep',
  sprint: 'sprintStep',
};

/** SSIM, Values: the `aim` and the `fires` of each Shot type, one row each. */
export const SHOT_TYPE_ROWS: readonly {
  readonly shotType: ShotType;
  readonly fields: readonly ParameterField[];
}[] = SHOT_TYPES.map((shotType) => ({
  shotType,
  fields: [
    { path: `shotTypes.${shotType}.aim`, key: 'aim', unit: 'whole' },
    { path: `shotTypes.${shotType}.fires`, key: 'fires', unit: 'whole' },
  ],
}));

/** SSIM, Values: the `pace` and the `unsteadiness` of each Step type, one row each. */
export const STEP_TYPE_ROWS: readonly {
  readonly stepType: StepType;
  readonly fields: readonly ParameterField[];
}[] = STEP_TYPES.map((stepType) => ({
  stepType,
  fields: [
    { path: `${STEP_TYPE_PROPERTIES[stepType]}.pace`, key: 'pace', unit: 'hundredths' },
    { path: `${STEP_TYPE_PROPERTIES[stepType]}.unsteadiness`, key: 'unsteadiness', unit: 'hundredths' },
  ],
}));

/** SSIM, Values: the other properties of the TacticalCombatParameters that shooting reads, one row each. */
export const PARAMETER_FIELDS: readonly ParameterField[] = [
  { path: 'hipRaiseShare', key: 'hip_raise_share', unit: 'hundredths' },
  { path: 'burstInterval', key: 'burst_interval', unit: 'whole' },
  { path: 'exactLevel', key: 'exact_level', unit: 'hundredths' },
  { path: 'lowLevelPenalty', key: 'low_level_penalty', unit: 'hundredths' },
  { path: 'standardPace', key: 'standard_pace', unit: 'hundredths' },
  { path: 'standardPacePerLevel', key: 'standard_pace_per_level', unit: 'hundredths' },
  { path: 'sightRange', key: 'sight_range', unit: 'hundredths' },
  { path: 'sightRangePerLevel', key: 'sight_range_per_level', unit: 'hundredths' },
  { path: 'kneelingAimFactor', key: 'kneeling_aim_factor', unit: 'hundredths' },
  { path: 'kneelingKickFactor', key: 'kneeling_kick_factor', unit: 'hundredths' },
  { path: 'unseenAttackerSpread', key: 'unseen_attacker_spread', unit: 'hundredths' },
  { path: 'unsteadinessHalfTime', key: 'unsteadiness_half_time', unit: 'whole' },
];

/** The number at a path of the TacticalCombatParameters, e.g. `shotTypes.snapShot.aim`; null where it holds none. */
export function parameterAt(parameters: TacticalRules, path: string): number | null {
  let at: unknown = parameters;
  for (const key of path.split('.')) {
    if (typeof at !== 'object' || at === null) {
      return null;
    }
    at = (at as Record<string, unknown>)[key];
  }
  return typeof at === 'number' ? at : null;
}

/** A value as its field shows it, in the units of its GDR, e.g. 540 hundredths as "5.4", and none as an empty text. */
export function valueText(value: number | null, unit: ValueUnit): string {
  if (value === null) {
    return '';
  }
  if (unit === 'whole' || !Number.isSafeInteger(value)) {
    return String(unit === 'whole' ? value : value / 100);
  }
  const sign = value < 0 ? '-' : '';
  const magnitude = Math.abs(value);
  const decimals = String(magnitude % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return `${sign}${Math.floor(magnitude / 100)}${decimals === '' ? '' : `.${decimals}`}`;
}

/**
 * The value a field's text gives, in the units a Tactical combat holds it in: a whole number of hundredths for a
 * Decimal quantity written with at most two decimals, e.g. "5.4" as 540, and none for an empty optional field. Any
 * other text gives the number it reads as, or NaN, which the engine refuses with its reason.
 */
export function valueOfText(text: string, unit: ValueUnit, optional: boolean): number | null {
  const trimmed = text.trim();
  if (trimmed === '' && optional) {
    return null;
  }
  if (trimmed === '') {
    return Number.NaN;
  }
  if (unit === 'whole') {
    return Number(trimmed);
  }
  const exact = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (exact !== null) {
    return Number(exact[1]) * 100 + Number((exact[2] ?? '').padEnd(2, '0'));
  }
  return Number(trimmed) * 100;
}

/**
 * SSIM, Values, Edits: the edits with the property `property` of the Weapon handling of `weapon` set to `value`; an
 * edit that sets the value of the Game build, `base`, is no edit, so the field is not outlined.
 */
export function withHandlingEdit(
  edits: ShootingEdits,
  base: ShootingValues,
  weapon: string,
  property: keyof WeaponHandling,
  value: number | null,
): ShootingEdits {
  const original = base.handlings.find((item) => item.weapon === weapon)?.[property];
  const { [property]: _dropped, ...others } = edits.handlings[weapon] ?? {};
  const edit = original === value ? others : { ...others, [property]: value };
  const { [weapon]: _was, ...handlings } = edits.handlings;
  return {
    ...edits,
    handlings: Object.keys(edit).length === 0 ? handlings : { ...handlings, [weapon]: edit },
  };
}

/** SSIM, Values, Edits: the edits with the property of the TacticalCombatParameters at `path` set to `value`. */
export function withParameterEdit(
  edits: ShootingEdits,
  base: ShootingValues,
  path: string,
  value: number,
): ShootingEdits {
  const { [path]: _dropped, ...parameters } = edits.parameters;
  return {
    ...edits,
    parameters: parameterAt(base.parameters, path) === value ? parameters : { ...parameters, [path]: value },
  };
}

/** SSIM, Values, Reset: the edits without those of the Weapon handling of `weapon`. */
export function withoutHandlingEdits(edits: ShootingEdits, weapon: string): ShootingEdits {
  const { [weapon]: _dropped, ...handlings } = edits.handlings;
  return { ...edits, handlings };
}

/** SSIM, Values, Reset: the edits without those of the properties of the TacticalCombatParameters at `paths`. */
export function withoutParameterEdits(edits: ShootingEdits, paths: readonly string[]): ShootingEdits {
  return {
    ...edits,
    parameters: Object.fromEntries(
      Object.entries(edits.parameters).filter(([path]) => !paths.includes(path)),
    ),
  };
}

/**
 * SSIM, Values, Copy as GDR text: the GDR files that hold the Shooting values, each after a line naming its file, as
 * `shootingValuesGdrText` writes them.
 */
export function gdrCopyText(files: readonly { readonly path: string; readonly text: string }[]): string {
  return `${files.map((file) => `# content/${file.path}\n${file.text}`).join('\n\n')}\n`;
}
