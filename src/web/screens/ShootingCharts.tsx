/**
 * SSIM, Charts: the Charts tab of the Shooting simulator, which measures every Weapon at once by the controls of the
 * Shot tab and the ground as it stands: an Aim slider and a Distance slider above four charts, Firing cone against the time
 * of the Aim, Hit chance against distance, Shot after shot, and Hits expected in 400 Ticks. What each measures is asked
 * of the engine by `shooting/charts.ts`; the sliders are read late, so that they move while the charts follow.
 */
import { useDeferredValue, useMemo, type CSSProperties } from 'react';
import {
  SHOOTING_GROUND_SIZE,
  SHOT_TYPES,
  SHOT_TYPE_NAMES,
  aimTime,
  isFromHip,
  type ShotType,
  type TilePosition,
  type WeaponHandling,
} from '../../engine/index.ts';
import { sliderFill } from '../slider.ts';
import {
  FIRES_READ,
  VOLLEYS_SPAN,
  aimSeries,
  distanceSeries,
  hitsExpected,
  placedOnTiles,
  shotAfterShot,
  singleFireAims,
  tilesOnLine,
  weaponColour,
} from '../shooting/charts.ts';
import { hitChancesOf, type CombatSimulatorTools, type PlacedCombat } from '../shooting/measure.ts';
import {
  CHART_AIM_MOST,
  CHART_DISTANCE_LEAST,
  CHART_DISTANCE_MOST,
  type ShootingControls,
  type ShootingValues,
} from '../shooting/options.ts';
import { distanceText, percentText, spreadDegreesText } from '../shooting/shot.ts';
import { ShootingChart, type ChartSeries } from './ShootingChart.tsx';

const NO_COMBAT_MESSAGE = 'The shooter has no place to shoot from.';

/** A Probability in thousandths as a percentage, e.g. "41.7%", for a chart whose values are percentages. */
const percentOfValue = (value: number): string => `${value.toFixed(1)}%`;

/** SSIM, Charts, Hits expected in 400 Ticks: the hits expected with one decimal, e.g. "2.4". */
const hitsText = (hits: number): string => hits.toFixed(1);

const clamp = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value));

function Slider(props: {
  label: string;
  testId: string;
  value: number;
  least: number;
  most: number;
  text: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="ssim-chart-slider">
      <span className="label">{props.label}</span>
      <span
        className="slider"
        style={{ '--fill': sliderFill(props.value, props.least, props.most) } as CSSProperties}
      >
        <input
          type="range"
          min={props.least}
          max={props.most}
          step={1}
          value={props.value}
          aria-label={props.label}
          data-testid={props.testId}
          onChange={(event) => {
            props.onChange(Number(event.target.value));
          }}
        />
      </span>
      <span className="figure">{props.text}</span>
    </label>
  );
}

export function ChartsTab(props: {
  tools: CombatSimulatorTools;
  values: ShootingValues;
  handling: WeaponHandling;
  shotType: ShotType;
  controls: ShootingControls;
  combat: PlacedCombat | null;
  /** The Tile of the target. */
  target: TilePosition;
  /** The distance from the shooter to the target, in Tiles. */
  distance: number;
  weaponName: (weapon: string) => string;
  setControls: (change: Partial<ShootingControls>) => void;
}) {
  const { tools, values, handling, shotType, controls, combat, setControls } = props;
  const { shootingLevel, shooterKneeling, lastStep, targetCrossing } = controls;
  const aimControls = useMemo(
    () => ({ shootingLevel, shooterKneeling, lastStep, targetCrossing }),
    [shootingLevel, shooterKneeling, lastStep, targetCrossing],
  );
  // SSIM, Charts: the Aim slider opens at the Aim of the Shot type, and the Distance slider follows the shooter.
  const aim = controls.chartAim ?? clamp(aimTime(values.parameters, handling, shotType), 0, CHART_AIM_MOST);
  const distance = controls.chartDistance ?? clamp(props.distance, CHART_DISTANCE_LEAST, CHART_DISTANCE_MOST);
  const lateAim = useDeferredValue(aim);
  const lateDistance = useDeferredValue(distance);
  const hidden = useMemo(() => new Set(controls.chartsHidden), [controls.chartsHidden]);
  const toggle = (weapon: string) => {
    setControls({
      chartsHidden: hidden.has(weapon)
        ? controls.chartsHidden.filter((item) => item !== weapon)
        : [...controls.chartsHidden, weapon],
    });
  };

  // The Tiles change only where the shooter or the target does.
  const placedTile = combat?.ok === true ? combat.shooterTile : controls.shooterTile;
  const { x: tileX, y: tileY } = placedTile;
  const { x: targetX, y: targetY } = props.target;
  const tiles = useMemo(
    () => tilesOnLine({ x: tileX, y: tileY }, { x: targetX, y: targetY }, SHOOTING_GROUND_SIZE),
    [tileX, tileY, targetX, targetY],
  );
  const states = useMemo(
    () => (combat === null ? [] : placedOnTiles(tools, combat, tiles, shooterKneeling)),
    [tools, combat, tiles, shooterKneeling],
  );
  const sliderState = states[lateDistance - CHART_DISTANCE_LEAST] ?? null;

  const aims = useMemo(
    () => aimSeries(tools, values, aimControls, lateDistance),
    [tools, values, aimControls, lateDistance],
  );
  const hitChances = useMemo(
    () =>
      combat === null
        ? new Map<string, readonly (number | null)[]>()
        : distanceSeries(tools, values, aimControls, combat, states, lateAim, aims),
    [tools, values, aimControls, combat, states, lateAim, aims],
  );
  const volleys = useMemo(
    () => shotAfterShot(tools, values, handling, shotType, aimControls, lateDistance),
    [tools, values, handling, shotType, aimControls, lateDistance],
  );
  const firstFires = useMemo(() => volleys?.fires.slice(0, FIRES_READ) ?? [], [volleys]);
  const firstChances = useMemo(
    () =>
      sliderState === null || combat === null || !combat.ok
        ? null
        : hitChancesOf(
            tools,
            sliderState,
            combat.shooter,
            combat.target,
            firstFires,
            null,
            isFromHip(shotType),
          ),
    [tools, sliderState, combat, firstFires, shotType],
  );
  const table = useMemo(
    () =>
      combat === null
        ? new Map<string, Readonly<Record<ShotType, number | null>>>()
        : hitsExpected(tools, values, aimControls, combat, sliderState, lateDistance),
    [tools, values, aimControls, combat, sliderState, lateDistance],
  );

  const weapons = values.handlings.map((item, place) => ({
    key: item.weapon,
    name: props.weaponName(item.weapon),
    color: weaponColour(place),
  }));
  const aimChart: readonly ChartSeries[] = weapons.map((weapon) => ({
    ...weapon,
    values: (aims.get(weapon.key) ?? []).map(({ spread }) => spread),
  }));
  const aimDots = values.handlings.flatMap((item) =>
    singleFireAims(values, item)
      .filter((single) => single.aim <= CHART_AIM_MOST)
      .flatMap((single) => {
        const shot = aims.get(item.weapon)?.[single.aim];
        return shot === undefined ? [] : [{ key: item.weapon, x: single.aim, y: shot.spread }];
      }),
  );
  const distanceChart: readonly ChartSeries[] = weapons.map((weapon) => ({
    ...weapon,
    values: (hitChances.get(weapon.key) ?? []).map((chance) => (chance === null ? null : chance / 10)),
  }));
  const hitsOfShot = table.get(handling.weapon)?.[shotType] ?? null;
  const shooterSeries: readonly ChartSeries[] = [
    {
      key: handling.weapon,
      name: props.weaponName(handling.weapon),
      color: weaponColour(values.handlings.indexOf(handling)),
      values: volleys?.spreads ?? [],
    },
  ];

  return (
    <div className="ssim-charts" data-testid="ssim-charts">
      <div className="ssim-part ssim-chart-sliders">
        <Slider
          label="Aim"
          testId="ssim-chart-aim"
          value={aim}
          least={0}
          most={CHART_AIM_MOST}
          text={`${aim} Ticks`}
          onChange={(value) => {
            setControls({ chartAim: value });
          }}
        />
        <Slider
          label="Distance"
          testId="ssim-chart-distance"
          value={distance}
          least={CHART_DISTANCE_LEAST}
          most={CHART_DISTANCE_MOST}
          text={distanceText(distance)}
          onChange={(value) => {
            setControls({ chartDistance: value });
          }}
        />
      </div>
      {combat === null || !combat.ok ? (
        <p className="warning-text">{combat?.ok === false ? combat.message : NO_COMBAT_MESSAGE}</p>
      ) : null}
      <div className="ssim-chart-grid">
        <ShootingChart
          title="Firing cone against the time of the Aim"
          testId="ssim-chart-spread"
          from={0}
          to={CHART_AIM_MOST}
          unit="Ticks"
          series={aimChart}
          dots={aimDots}
          markers={[aim]}
          valueText={spreadDegreesText}
          hidden={hidden}
          onToggle={toggle}
        />
        <ShootingChart
          title="Hit chance against distance"
          testId="ssim-chart-hit-chance"
          from={CHART_DISTANCE_LEAST}
          to={CHART_DISTANCE_MOST}
          unit="Tiles"
          series={distanceChart}
          markers={[distance]}
          top={100}
          valueText={percentOfValue}
          hidden={hidden}
          onToggle={toggle}
        />
        <ShootingChart
          title="Shot after shot"
          testId="ssim-chart-shot-after-shot"
          from={0}
          to={VOLLEYS_SPAN}
          unit="Ticks"
          series={shooterSeries}
          dots={(volleys?.fires ?? []).map((fire) => ({
            key: handling.weapon,
            x: fire.time,
            y: fire.spread,
          }))}
          valueText={spreadDegreesText}
        >
          <div className="ssim-fires" data-testid="ssim-fires">
            <span>
              Fires <span className="figure">{volleys?.fires.length ?? 0}</span>
            </span>
            <span>
              Hits expected{' '}
              <span className="figure" data-testid="ssim-fires-hits">
                {hitsOfShot === null ? '–' : hitsText(hitsOfShot)}
              </span>
            </span>
          </div>
          {firstFires.length === 0 ? null : (
            <table className="ssim-table ssim-fires-table">
              <thead>
                <tr>
                  <th>Fire</th>
                  {firstFires.map((_, place) => (
                    <th key={place} className="num">
                      {place + 1}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Firing cone</th>
                  {firstFires.map((fire, place) => (
                    <td key={place} className="num">
                      {spreadDegreesText(fire.spread)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Hit chance</th>
                  {firstFires.map((_, place) => {
                    const chance = firstChances?.[place];
                    return (
                      <td key={place} className="num">
                        {chance === undefined ? 'None' : percentText(chance)}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          )}
        </ShootingChart>
        <figure className="chart ssim-chart ssim-chart-wide" data-testid="ssim-hits-expected">
          <figcaption>
            <h4>Hits expected in 400 Ticks</h4>
          </figcaption>
          <table className="ssim-table ssim-hits-table">
            <thead>
              <tr>
                <th>Weapon</th>
                {SHOT_TYPES.map((item) => (
                  <th key={item} className="num">
                    {SHOT_TYPE_NAMES[item]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {values.handlings.map((item) => {
                const row = table.get(item.weapon);
                const most = Math.max(...SHOT_TYPES.map((type) => row?.[type] ?? Number.NEGATIVE_INFINITY));
                return (
                  <tr key={item.weapon}>
                    <td>{props.weaponName(item.weapon)}</td>
                    {SHOT_TYPES.map((type) => {
                      const hits = row?.[type] ?? null;
                      // The greatest of each Weapon in bold.
                      const greatest = hits !== null && hitsText(hits) === hitsText(most);
                      return (
                        <td key={type} className={`num${greatest ? ' ssim-most' : ''}`}>
                          {hits === null ? '–' : hitsText(hits)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </figure>
      </div>
    </div>
  );
}
