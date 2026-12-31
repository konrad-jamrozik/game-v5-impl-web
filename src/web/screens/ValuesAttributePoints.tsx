/**
 * VALUES, Attribute points: the tab of what each Attribute level costs, of the whole way to it from level 0, and of how
 * soon Missions and Training bring an Agent there, with a slider beside each value.
 */
import { useState } from 'react';
import { GAME_BUILD, levelWord, type GdrCatalog } from '../../engine/index.ts';
import { valuesAnswer } from '../../simulators/result-basis.ts';
import {
  LAST_LEVEL,
  costRatios,
  levelAfterMissionsOf,
  levelAfterTrainingOf,
  levelCosts,
  missionsTo,
  pointsValuesOf,
  trainingTurnsTo,
  type PointsValues,
} from '../../simulators/values/attribute-points.ts';
import { withPart, type ValuePlace } from '../../simulators/variants/values.ts';
import { levelText, levelTone } from '../attributes.ts';
import { groupDigits } from '../format.ts';
import { placeText, type ValueEditing } from '../variants/value-editing.ts';
import { useTried } from '../variants/tried.ts';
import { ResultBasisTable } from './ResultBasis.tsx';
import { SpanChart } from './SpanChart.tsx';
import {
  PlaceSlider,
  ValueSlider,
  inFileUnits,
  inHundredths,
  useSliding,
  useWidth,
  type Drafts,
  type Sliding,
} from './ValueSliders.tsx';
import { Answers, GroupValues, ValuesPane, type ValuesTabProps } from './ValuesParts.tsx';

const COSTS = 'attribute_parameters';
const TRAINING = 'agent_parameters';

const LEVEL_COST: ValuePlace = { group: COSTS, path: ['level_cost'] };
const LEVEL_COST_GROWTH: ValuePlace = { group: COSTS, path: ['level_cost_growth'] };
const MISSION_POINTS: ValuePlace = { group: COSTS, path: ['mission_points'] };
const TRAINING_POINTS: ValuePlace = { group: TRAINING, path: ['training_points_per_turn'] };

/** The levels up to which the whole way can be drawn on one bar. */
const WAYS = [4, 7, 10, 13] as const;

/** The levels that the table of the way there shows. */
const GOALS = [4, 5, 6, 7, 8, 9, 10] as const;

/** How many Missions, and how many Turns of Training, the charts span. */
const MISSIONS_DRAWN = 30;
const TURNS_DRAWN = 150;

/** The key of the slider of what one Mission brings. */
const missionKey = (part: number): string => `${placeText(MISSION_POINTS)}.${String(part)}`;

/** The values of the tab as the Variant that is tried has them, with what the sliders hold while they are dragged. */
function valuesWith(gdrs: GdrCatalog, drafts: Drafts): PointsValues {
  const { levelCost, levelCostGrowth, missionPoints, trainingPoints } = pointsValuesOf(gdrs);
  return {
    levelCost: drafts[placeText(LEVEL_COST)] ?? levelCost,
    levelCostGrowth: inHundredths(drafts, LEVEL_COST_GROWTH, levelCostGrowth),
    missionPoints: missionPoints.map((points, part) => drafts[missionKey(part)] ?? points),
    trainingPoints: drafts[placeText(TRAINING_POINTS)] ?? trainingPoints,
  };
}

/** A level as the tab writes it, with its word, e.g. "5.2, Average". */
const levelSaid = (level: number): string => `${levelText(level)}, ${levelWord('toughness', level)}`;

const countText = (count: number | null): string => (count === null ? 'Never' : groupDigits(count));

/**
 * The whole way from level 0 up to a level on one bar, to scale: each notch is a whole level, and the room between two
 * notches is what that level costs. A number or a word is left out where it has no room; its notch stays.
 */
function WholeWay({ values, upTo }: { values: PointsValues; upTo: number }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const costs = levelCosts(values).slice(0, upTo);
  const totals = [0, ...costs.map(({ total }) => total)];
  const whole = totals.at(-1) ?? 0;
  const x = (level: number): number => (whole <= 0 ? 0 : (width * (totals[level] ?? 0)) / whole);
  // From the top down, so that the wide levels keep their numbers and the crowded ones at the start give way.
  const levels: number[] = [];
  const sums: number[] = [];
  for (let level = upTo, lastLevel = Infinity, lastSum = Infinity; level >= 0; level -= 1) {
    if (lastLevel - x(level) >= 14 || (level === 0 && lastLevel > 22)) {
      levels.push(level);
      lastLevel = x(level);
    }
    if (level > 0 && lastSum - x(level) >= 64) {
      sums.push(level);
      lastSum = x(level);
    }
  }
  const end = (level: number): string => (level === upTo ? ' apts-end' : level === 0 ? ' apts-start' : '');
  return (
    <div
      className="apts-way"
      ref={box}
      role="img"
      aria-label={`The Attribute points of the way from level 0: ${totals.map((total, level) => `${String(level)} at ${groupDigits(Math.round(total))}`).join(', ')}`}
      data-testid="apts-way"
    >
      {width > 0
        ? costs.map(({ level, cost }) => {
            const room = x(level) - x(level - 1);
            const word = levelWord('toughness', 100 * level);
            return (
              <div
                key={level}
                className={`apts-way-part ${levelTone(100 * level)}`}
                style={{ left: x(level - 1), width: room }}
                title={`${String(level - 1)} to ${String(level)}, ${word}, or ${levelWord('meleeSkill', 100 * level)} in a Combat skill: ${groupDigits(Math.round(cost))} Attribute points`}
              >
                <span>{room > 7 * word.length + 12 ? word : ''}</span>
              </div>
            );
          })
        : null}
      {width > 0
        ? totals.map((_, level) => (
            <i
              key={level}
              className="apts-notch"
              style={{ left: Math.min(width - 1, Math.max(1, x(level))) }}
            />
          ))
        : null}
      {width > 0
        ? levels.map((level) => (
            <span
              key={`l${String(level)}`}
              className={`apts-way-level${end(level)}`}
              style={{ left: x(level) }}
            >
              {level}
            </span>
          ))
        : null}
      {width > 0
        ? sums.map((level) => (
            <span
              key={`s${String(level)}`}
              className={`apts-way-sum figure${end(level)}`}
              style={{ left: x(level) }}
            >
              {groupDigits(Math.round(totals[level] ?? 0))}
            </span>
          ))
        : null}
    </div>
  );
}

/** Each whole level on its own bar: what it costs, how many times the first one it costs, and the way from level 0. */
function EachLevel({ values }: { values: PointsValues }) {
  const costs = levelCosts(values);
  const first = costs[0]?.cost ?? 1;
  const most = Math.max(...costs.map(({ cost }) => cost), 1);
  return (
    <div className="apts-levels" data-testid="apts-levels">
      <span />
      <span />
      <span className="apts-head">This level</span>
      <span className="apts-head" title="How many times the way from 0 to 1 this level costs">
        Times the first
      </span>
      <span className="apts-head">From 0</span>
      {costs.map(({ level, cost, total }) => (
        <div key={level} className="apts-level-line" data-testid={`apts-level-${String(level)}`}>
          <span className="apts-level-name">
            {level - 1} to {level},{' '}
            <span
              className={levelTone(100 * level)}
              title={`${levelWord('meleeSkill', 100 * level)} in a Combat skill`}
            >
              {levelWord('toughness', 100 * level)}
            </span>
          </span>
          <span className={`apts-bar ${levelTone(100 * level)}`}>
            <i style={{ width: `${String((100 * cost) / most)}%` }} />
          </span>
          <b className="figure">{groupDigits(Math.round(cost))}</b>
          <em className="figure">{(cost / first).toFixed(1)}×</em>
          <em className="figure">{groupDigits(Math.round(total))}</em>
        </div>
      ))}
    </div>
  );
}

/** What each Mission brings, the sum so far, and the level that somebody who was hired at a level reaches by it. */
function EachMission({ values, hired }: { values: PointsValues; hired: number }) {
  const shown = values.missionPoints.length + 2;
  let sum = 0;
  const lines = Array.from({ length: shown }, (_, before) => {
    const points = values.missionPoints[before] ?? values.missionPoints.at(-1) ?? 0;
    sum += points;
    const level = levelAfterMissionsOf(values, hired, before + 1);
    return { mission: before + 1, points, sum, level };
  });
  return (
    <table className="simulator-table apts-table" data-testid="apts-missions">
      <thead>
        <tr>
          <th>Mission</th>
          <th title="What the Mission brings to each of the twelve Attributes">Attribute points</th>
          <th title="What the Missions so far have brought to each Attribute">In all</th>
          <th title="The level after it, of an average Agent as they are hired">Level</th>
        </tr>
      </thead>
      <tbody>
        {lines.map(({ mission, points, sum: all, level }) => (
          <tr key={mission}>
            <td className="figure">{mission}</td>
            <td className="figure">{groupDigits(points)}</td>
            <td className="figure">{groupDigits(all)}</td>
            <td className={levelTone(level)}>{levelSaid(level)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** How soon an Agent as they are hired reaches each level: by Missions alone, and by Training alone. */
function WayThere({ values, hired }: { values: PointsValues; hired: number }) {
  return (
    <table className="simulator-table apts-table" data-testid="apts-way-there">
      <thead>
        <tr>
          <th>Level</th>
          <th title="Missions that they survive, and nothing else">Missions</th>
          <th title="Turns of Training, each of which brings its Attribute points, and nothing else">
            Turns of Training
          </th>
        </tr>
      </thead>
      <tbody>
        {GOALS.filter((goal) => 100 * goal > hired).map((goal) => (
          <tr key={goal} data-testid={`apts-way-there-${String(goal)}`}>
            <td className={levelTone(100 * goal)}>
              {goal}, {levelWord('toughness', 100 * goal)}
            </td>
            <td className="figure">{countText(missionsTo(values, hired, 100 * goal))}</td>
            <td className="figure">{countText(trainingTurnsTo(values, hired, 100 * goal))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The sliders of the values of the tab, each of which the drawings follow while it is dragged. */
/** A slider for what each Mission brings: the first, the second, and so on, and every later one. */
function MissionSliders({
  editing,
  sliding,
  missionPoints,
}: {
  editing: ValueEditing;
  sliding: Sliding;
  missionPoints: readonly number[];
}) {
  return missionPoints.map((points, part) => {
    const key = missionKey(part);
    const label = part === missionPoints.length - 1 ? 'Each later Mission' : `Mission ${String(part + 1)}`;
    return (
      <ValueSlider
        key={key}
        label={label}
        testId={`slider-${key}`}
        value={points}
        range={{ min: 0, max: 1000, step: 10 }}
        onDrag={(value) => {
          sliding.drag(key, value);
        }}
        onRelease={() => {
          sliding.release(key, MISSION_POINTS, (value) =>
            withPart(editing.textAt(MISSION_POINTS), part, String(value)),
          );
        }}
      />
    );
  });
}

export function ValuesAttributePoints({ editing, gdrs }: ValuesTabProps) {
  const { chosen } = useTried();
  const sliding = useSliding(editing);
  const [upTo, setUpTo] = useState<number>(10);
  const values = valuesWith(gdrs, sliding.drafts);
  const shown = pointsValuesOf(gdrs);
  const hired = gdrs.agentArchetype.level;
  const ratios = costRatios(values);
  const ofHired = `Of an average Agent as they are hired, at level ${levelText(hired)}`;
  const levelLine = (
    title: string,
    testId: string,
    to: number,
    unit: string,
    color: string,
    of: (count: number) => number,
  ) => (
    <SpanChart
      title={title}
      testId={testId}
      from={0}
      to={to}
      unit={unit}
      series={[
        {
          key: testId,
          name: title,
          color,
          values: Array.from({ length: to + 1 }, (_, count) => of(count) / 100),
        },
      ]}
      top={LAST_LEVEL}
      // The top of the axis says its level alone: with its word, it would not fit left of the plot.
      valueText={(level) => (level >= LAST_LEVEL ? String(LAST_LEVEL) : levelSaid(Math.round(100 * level)))}
    />
  );
  return (
    <div className="values-row">
      <div className="values-stack">
        <ValuesPane title="What a level costs" help="In Attribute points">
          <GroupValues editing={editing} group={COSTS} names={['level_cost', 'level_cost_growth']} />
          <div className="value-sliders">
            <PlaceSlider
              sliding={sliding}
              place={LEVEL_COST}
              label="From 0 to 1"
              range={{ min: 10, max: 500, step: 10 }}
              current={shown.levelCost}
            />
            <PlaceSlider
              sliding={sliding}
              place={LEVEL_COST_GROWTH}
              label="Times the level before"
              range={{ min: 1, max: 2.5, step: 0.05 }}
              current={inFileUnits(shown.levelCostGrowth)}
            />
          </div>
        </ValuesPane>
        <ValuesPane
          title="Missions"
          help="What each Mission that an Agent survives brings to each of their twelve Attributes"
        >
          <GroupValues editing={editing} group={COSTS} names={['mission_points']} />
          <div className="value-sliders">
            <MissionSliders editing={editing} sliding={sliding} missionPoints={values.missionPoints} />
          </div>
        </ValuesPane>
        <ValuesPane
          title="Training"
          help="What a Turn of Training brings to each of the twelve Attributes, before the Agency buys any Upgrade"
        >
          <GroupValues editing={editing} group={TRAINING} names={['training_points_per_turn']} />
          <div className="value-sliders">
            <PlaceSlider
              sliding={sliding}
              place={TRAINING_POINTS}
              label="A Turn of Training"
              range={{ min: 0, max: 100, step: 1 }}
              current={shown.trainingPoints}
            />
          </div>
        </ValuesPane>
      </div>
      <div className="values-stack values-made">
        <ValuesPane
          title="The whole way on one bar"
          aside={
            <div className="apts-ways" role="group" aria-label="Up to level">
              {WAYS.map((way) => (
                <button
                  key={way}
                  type="button"
                  className="btn btn-plain"
                  aria-pressed={way === upTo}
                  data-testid={`apts-way-${String(way)}`}
                  onClick={() => {
                    setUpTo(way);
                  }}
                >
                  {way}
                </button>
              ))}
            </div>
          }
        >
          <WholeWay values={values} upTo={upTo} />
        </ValuesPane>
        <ValuesPane title="Each level on its own bar">
          <EachLevel values={values} />
          <Answers
            testId="apts-ratios"
            lines={[
              {
                key: 'high',
                question: 'The way from 8 to 9, against the way from 1 to 2',
                answer: `${ratios.highAgainstLow.toFixed(1)}×`,
              },
              {
                key: 'far',
                question: 'One Attribute from 3 to 10',
                answer: `${groupDigits(Math.round(ratios.threeToTen))} Attribute points`,
              },
              {
                key: 'many',
                question: 'Attributes from 3 to 6 for the same Attribute points',
                answer: ratios.attributesThreeToSix.toFixed(1),
              },
            ]}
          />
        </ValuesPane>
        <div className="apts-pair">
          <ValuesPane title="Each Mission" help={ofHired}>
            <EachMission values={values} hired={hired} />
          </ValuesPane>
          <ValuesPane title="The way there" help={ofHired}>
            <WayThere values={values} hired={hired} />
          </ValuesPane>
        </div>
        <ValuesPane title="Their level" help={ofHired}>
          <div className="apts-charts">
            {levelLine(
              'After so many Missions',
              'apts-missions-chart',
              MISSIONS_DRAWN,
              'Missions',
              '#8BC34A',
              (missions) => levelAfterMissionsOf(values, hired, missions),
            )}
            {levelLine(
              'After so many Turns of Training',
              'apts-training-chart',
              TURNS_DRAWN,
              'Turns',
              '#4FC3F7',
              (turns) => levelAfterTrainingOf(values, hired, turns),
            )}
          </div>
          <ResultBasisTable bases={[{ part: 'The lines', values: valuesAnswer(chosen, GAME_BUILD) }]} />
        </ValuesPane>
      </div>
    </div>
  );
}
