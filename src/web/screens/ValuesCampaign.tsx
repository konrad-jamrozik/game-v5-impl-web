/**
 * VALUES, What follows from the values, Campaign: how a Campaign goes on average, by the Campaign estimator, beside what it
 * assumes of the Player and the values on which most of it depends.
 */
import { useMemo } from 'react';
import { GAME_BUILD, gdrsOfVariant } from '../../engine/index.ts';
import { ratingAnswer, valuesAnswer, type ResultBasis } from '../../simulators/result-basis.ts';
import {
  USUAL_CAMPAIGN,
  WON_APART,
  campaignEstimate,
  campaignEstimates,
  type CampaignAssumptions,
} from '../../simulators/values/campaign-estimate.ts';
import type { Variant } from '../../simulators/variants/variant.ts';
import { several } from '../autopilot-runs/run-lines.ts';
import { groupDigits } from '../format.ts';
import { campaignCharts } from '../values/campaign-charts.ts';
import { ASSUMED, campaignAnswers, campaignColumns, turnsTold } from '../values/campaign-lines.ts';
import { CAMPAIGN_LIMITS, LIMITS } from '../values/options.ts';
import { useTried } from '../variants/tried.ts';
import { ChartGrid } from './AutopilotCharts.tsx';
import { SeriesChart } from './SeriesChart.tsx';
import { PropertyName } from './ValueFields.tsx';
import { Answers, GroupValues, OptionNumber, ValuesPane, type ValuesTabProps } from './ValuesParts.tsx';

/** On what the charts rest: the grey lines show the game as it is while a Variant is tried. */
function basesOf(assumed: CampaignAssumptions, tried: Variant | null): readonly ResultBasis[] {
  const set = ASSUMED.filter(({ key }) => assumed[key] !== USUAL_CAMPAIGN[key]).length;
  const basisOf = (part: string, variant: Variant | null): ResultBasis => ({
    part,
    campaignMode: ['Campaign estimator'],
    combatMode: ['Averages', ...(set === 0 ? [] : [`${several(set, 'of them', 'of them')} set otherwise`])],
    rating: ratingAnswer(variant),
    values: valuesAnswer(variant, GAME_BUILD),
  });
  return tried === null
    ? [basisOf('Every line', null)]
    : [basisOf('The coloured lines', tried), basisOf('The grey lines', null)];
}

export function ValuesCampaign({ editing, gdrs, options, onOptions }: ValuesTabProps) {
  const { assumed, campaignTurns: turns } = options;
  const { rules, chosen } = useTried();
  const estimates = useMemo(() => campaignEstimates(gdrs, assumed, turns), [gdrs, assumed, turns]);
  const inGame = useMemo(() => {
    const game = rules === null ? null : gdrsOfVariant(null);
    return game?.ok === true ? campaignEstimate(game.value, assumed, turns) : null;
  }, [rules, assumed, turns]);
  const columns = campaignColumns(gdrs);
  const assume = (change: Partial<CampaignAssumptions>) => {
    onOptions({ assumed: { ...assumed, ...change } });
  };
  return (
    <div className="values-row values-tab-campaign">
      <div className="values-stack">
        <ValuesPane
          title="What is assumed of the Player"
          help="These are no values of the game. At first they are what the Basic Autopilot AI does in its Campaigns"
        >
          <div className="values-assumed">
            {ASSUMED.map(({ key, name, help }) => (
              <OptionNumber
                key={key}
                label={name}
                help={`${help}. Usually ${USUAL_CAMPAIGN[key]}`}
                testId={`values-campaign-${key}`}
                value={assumed[key]}
                limits={CAMPAIGN_LIMITS[key]}
                onValue={(value) => {
                  assume({ [key]: value });
                }}
              />
            ))}
          </div>
        </ValuesPane>
        <ValuesPane title="The money">
          <GroupValues editing={editing} group="economy_parameters" />
        </ValuesPane>
        <ValuesPane title="Attribute points">
          <GroupValues editing={editing} group="attribute_parameters" />
        </ValuesPane>
      </div>
      <div className="values-stack values-made">
        <ValuesPane
          title="A Campaign on average"
          help="An estimate: nothing is played, and whatever the game draws by chance has its mean"
          aside={
            <>
              <OptionNumber
                label="Turns"
                help="How many Turns show"
                testId="values-campaign-turns"
                value={turns}
                limits={LIMITS.turns}
                onValue={(count) => {
                  onOptions({ campaignTurns: count });
                }}
              />
              <span className="values-fact">
                The thin lines: {WON_APART} more or fewer of 100 Missions won
              </span>
            </>
          }
        >
          <Answers testId="values-campaign" lines={campaignAnswers(estimates, gdrs)} />
          <ChartGrid
            testId="values-campaign-charts"
            className="values-charts"
            bases={basesOf(assumed, rules === null ? null : chosen)}
          >
            {campaignCharts(estimates, inGame, gdrs).map((chart) => (
              <SeriesChart key={chart.key} chart={chart} fitted allTurns />
            ))}
          </ChartGrid>
          <table className="values-table values-made-table" data-testid="values-campaign-turns-table">
            <tbody>
              <tr>
                <th scope="col">Turn</th>
                {columns.map(({ head, note, isText = false }) => (
                  <th
                    key={head}
                    scope="col"
                    className={isText ? 'value-made-name values-text' : 'value-made-name'}
                    title={note}
                  >
                    <PropertyName name={head} />
                  </th>
                ))}
              </tr>
              {turnsTold(estimates.usual).map((each) => (
                <tr key={each.turn}>
                  <th scope="row">{groupDigits(each.turn)}</th>
                  {columns.map(({ head, isText = false, of }) => (
                    <td key={head} className={isText ? 'value-made values-text' : 'value-made'}>
                      {of(each)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ValuesPane>
      </div>
    </div>
  );
}
