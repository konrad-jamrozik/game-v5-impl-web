/**
 * SSIM, Charts: what the charts of the Charts tab measure, for every Weapon at once, by the controls of the Shot tab
 * and the ground as it stands. Every Firing cone is that of `getAimSpreads` or `getVolleys`, and every Hit chance that of
 * `getShotPicture` for the shooter placed by the Place input on the Tile it is measured from, so that cover bends the
 * curves; this module only chooses the Tiles and gathers what the engine answers.
 */
import {
  SHOT_TYPES,
  aimTime,
  isFromHip,
  tileDistance,
  type ShotType,
  type TacticalCombatState,
  type TilePosition,
  type VolleyFire,
  type WeaponHandling,
} from '../../engine/index.ts';
import {
  aimShooterOf,
  hitChancesOf,
  shooterPlacedAt,
  type AimControls,
  type AimedSpread,
  type CombatSimulatorTools,
  type PlacedCombat,
} from './measure.ts';
import { CHART_AIM_MOST, CHART_DISTANCE_LEAST, CHART_DISTANCE_MOST, type ShootingValues } from './options.ts';

/** SSIM, Charts, Shot after shot and Hits expected in 400 Ticks: the span of `getVolleys`, in Ticks. */
export const VOLLEYS_SPAN = 400;

/** SSIM, Charts, Shot after shot: the first six Fires are read out under the chart. */
export const FIRES_READ = 6;

/**
 * VIS, Chart series colours: one colour per Weapon, in the order of the Weapon handlings, from the series colours of
 * the Agency charts, so that neighbouring Weapons stay apart.
 */
export const WEAPON_COLOURS: readonly string[] = [
  '#7FD45F',
  '#E8C547',
  '#A77BDB',
  '#D2453D',
  '#3D8FD9',
  '#F28C28',
  '#2E8B3E',
  '#FF6F61',
  '#A9DD8F',
  '#F2A39B',
  '#6CC05B',
  '#A8322D',
];

export const weaponColour = (place: number): string =>
  WEAPON_COLOURS[place % WEAPON_COLOURS.length] ?? '#7FD45F';

/**
 * SSIM, Charts, Hit chance against distance: for each distance from 1 to 50 Tiles, the Tile that lies that far from the
 * target on the line from the target through the Tile `through`, by the distance between Tiles that Tactical combat
 * measures; null where no Tile of the ground of `size` Tiles a side lies there. The Tile `through` itself stands for its
 * own distance.
 */
export function tilesOnLine(
  through: TilePosition,
  target: TilePosition,
  size: number,
): readonly (TilePosition | null)[] {
  const dx = through.x - target.x;
  const dy = through.y - target.y;
  const length = Math.hypot(dx, dy);
  const ux = length === 0 ? 0 : dx / length;
  const uy = length === 0 ? 1 : dy / length;
  const own = tileDistance(through, target);
  const tiles: (TilePosition | null)[] = [];
  for (let distance = CHART_DISTANCE_LEAST; distance <= CHART_DISTANCE_MOST; distance += 1) {
    if (distance === own) {
      tiles.push(through);
      continue;
    }
    let found: TilePosition | null = null;
    for (let along = distance; along < distance + 2 && found === null; along += 0.05) {
      const tile = { x: Math.round(target.x + ux * along), y: Math.round(target.y + uy * along) };
      if (tileDistance(tile, target) === distance) {
        found = tile;
      }
    }
    tiles.push(
      found !== null && found.x >= 0 && found.y >= 0 && found.x < size && found.y < size ? found : null,
    );
  }
  return tiles;
}

/** SSIM, Charts, Firing cone against the time of the Aim: that of each Weapon after each Tick of the Aim, 0 to 240. */
export function aimSeries(
  tools: CombatSimulatorTools,
  values: ShootingValues,
  controls: AimControls,
  distance: number,
): ReadonlyMap<string, readonly AimedSpread[]> {
  const series = new Map<string, readonly AimedSpread[]>();
  for (const handling of values.handlings) {
    const result = tools.getAimSpreads(
      handling,
      values.parameters,
      aimShooterOf(controls, distance),
      CHART_AIM_MOST,
    );
    if (result.ok) {
      const { spreads, trained } = result.value;
      series.set(
        handling.weapon,
        spreads.map((spread, tick) => ({ spread, trained: trained[tick] ?? spread })),
      );
    }
  }
  return series;
}

/** SSIM, Charts: the Shot types a Weapon handling offers whose Volley is one Fire, with the time of the Aim of each. */
export function singleFireAims(
  values: ShootingValues,
  handling: WeaponHandling,
): readonly { readonly shotType: ShotType; readonly aim: number }[] {
  return handling.shotTypes
    .filter((shotType) => values.parameters.shotTypes[shotType].fires === 1)
    .map((shotType) => ({ shotType, aim: aimTime(values.parameters, handling, shotType) }));
}

/** The Tactical combat with the shooter on each Tile of `tiles`, or null where it may not stand there. */
export function placedOnTiles(
  tools: CombatSimulatorTools,
  combat: PlacedCombat,
  tiles: readonly (TilePosition | null)[],
  kneeling: boolean,
): readonly (TacticalCombatState | null)[] {
  return tiles.map((tile) => (tile === null ? null : shooterPlacedAt(tools, combat, tile, kneeling)));
}

/**
 * SSIM, Charts, Hit chance against distance: each Weapon's Hit chance, in thousandths, after `aim` Ticks of the Aim,
 * with the shooter on the Tile of each distance from 1 to 50 Tiles; null where it may not stand there or sees nothing
 * of the target. A shot with no Aim is a Hip shot, so it is made from the hip.
 */
export function distanceSeries(
  tools: CombatSimulatorTools,
  values: ShootingValues,
  controls: AimControls,
  combat: PlacedCombat,
  states: readonly (TacticalCombatState | null)[],
  aim: number,
  aimSpreads: ReadonlyMap<string, readonly AimedSpread[]>,
): ReadonlyMap<string, readonly (number | null)[]> {
  const series = new Map<string, (number | null)[]>(values.handlings.map((item) => [item.weapon, []]));
  states.forEach((state, place) => {
    const distance = CHART_DISTANCE_LEAST + place;
    const shots = values.handlings.map((handling): AimedSpread | null => {
      if (controls.targetCrossing === null) {
        return aimSpreads.get(handling.weapon)?.[aim] ?? null;
      }
      // A target that crosses the view crosses it faster the nearer it is, so the Firing cone differs by distance.
      const result = tools.getAimSpreads(handling, values.parameters, aimShooterOf(controls, distance), aim);
      const spread = result.ok ? result.value.spreads[aim] : undefined;
      const trained = result.ok ? result.value.trained[aim] : undefined;
      return spread === undefined || trained === undefined ? null : { spread, trained };
    });
    const asked = shots.filter((shot): shot is AimedSpread => shot !== null);
    const chances =
      state === null || !combat.ok
        ? null
        : hitChancesOf(tools, state, combat.shooter, combat.target, asked, null, aim === 0);
    let next = 0;
    values.handlings.forEach((handling, index) => {
      const has = shots[index] !== null && shots[index] !== undefined;
      const chance = has && chances !== null ? (chances[next] ?? null) : null;
      if (has) {
        next += 1;
      }
      series.get(handling.weapon)?.push(chance);
    });
  });
  return series;
}

/** SSIM, Charts, Shot after shot: the Volleys of `getVolleys` in 400 Ticks, one aiming again at once after another. */
export function shotAfterShot(
  tools: CombatSimulatorTools,
  values: ShootingValues,
  handling: WeaponHandling,
  shotType: ShotType,
  controls: AimControls,
  distance: number,
): { readonly spreads: readonly number[]; readonly fires: readonly VolleyFire[] } | null {
  const result = tools.getVolleys(
    handling,
    values.parameters,
    aimShooterOf(controls, distance),
    shotType,
    VOLLEYS_SPAN,
    false,
  );
  return result.ok ? result.value : null;
}

/**
 * SSIM, Charts, Hits expected in 400 Ticks: for each Weapon and each Shot type it offers, the sum of the Hit chances of
 * the shots of every Fire of `getVolleys` in 400 Ticks, with the shooter in `state`, i.e. at the Distance slider; null
 * where the Weapon does not offer the Shot type or the shooter sees nothing of the target, for a Hip shot from the hip.
 */
export function hitsExpected(
  tools: CombatSimulatorTools,
  values: ShootingValues,
  controls: AimControls,
  combat: PlacedCombat,
  state: TacticalCombatState | null,
  distance: number,
): ReadonlyMap<string, Readonly<Record<ShotType, number | null>>> {
  const fired = new Map<string, Partial<Record<ShotType, readonly VolleyFire[]>>>();
  /** The Fires of Hip shots, and all others, by their Firing cone. */
  const spreads = { hip: new Map<number, AimedSpread>(), raised: new Map<number, AimedSpread>() };
  for (const handling of values.handlings) {
    const row: Partial<Record<ShotType, readonly VolleyFire[]>> = {};
    for (const shotType of handling.shotTypes) {
      const volleys = shotAfterShot(tools, values, handling, shotType, controls, distance);
      if (volleys !== null) {
        row[shotType] = volleys.fires;
        for (const fire of volleys.fires) {
          spreads[isFromHip(shotType) ? 'hip' : 'raised'].set(fire.spread, fire);
        }
      }
    }
    fired.set(handling.weapon, row);
  }
  // Each Firing cone is asked about once, however many Fires have it.
  const chancesOf = (from: 'hip' | 'raised'): ReadonlyMap<number, number> | null => {
    const asked = [...spreads[from].values()];
    const chances =
      state === null || !combat.ok
        ? null
        : hitChancesOf(tools, state, combat.shooter, combat.target, asked, null, from === 'hip');
    return chances === null
      ? null
      : new Map(asked.map(({ spread }, index): [number, number] => [spread, chances[index] ?? 0]));
  };
  const hip = chancesOf('hip');
  const raised = chancesOf('raised');
  const table = new Map<string, Record<ShotType, number | null>>();
  for (const handling of values.handlings) {
    const row = fired.get(handling.weapon) ?? {};
    const pellets = handling.pellets ?? 1;
    const sums = Object.fromEntries(
      SHOT_TYPES.map((shotType) => {
        const fires = row[shotType];
        const chances = isFromHip(shotType) ? hip : raised;
        return [
          shotType,
          fires === undefined || chances === null
            ? null
            : (fires.reduce((sum, fire) => sum + (chances.get(fire.spread) ?? 0), 0) * pellets) / 1000,
        ];
      }),
    ) as Record<ShotType, number | null>;
    table.set(handling.weapon, sums);
  }
  return table;
}
