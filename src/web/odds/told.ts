/** ODDS, How the odds are told: what is said of the odds of a team. Nothing here reads a browser. */
import { wonTone } from '../won-share.ts';

/** The odds are told in steps of so many points, because they are not known more exactly. */
const STEP = 5;

/** The label from each number on, as the number is told. */
const LABELS: readonly (readonly [from: number, label: string])[] = [
  [95, 'Excellent'],
  [90, 'Very good'],
  [85, 'Good'],
  [80, 'Somewhat risky'],
  [70, 'Risky'],
  [60, 'Very risky'],
  [50, 'Reckless'],
  [40, 'Very reckless'],
  [30, 'Extremely reckless'],
  [20, 'Desperate'],
  [10, 'Very desperate'],
  [STEP, 'Almost hopeless'],
];
const HOPELESS = 'Hopeless';

/** The widest text of all odds, so that a box can keep a place for it. */
export const WIDEST_ODDS = LABELS.map(([from, label]) => `${label}, about ${from}%`).reduce((widest, text) =>
  text.length > widest.length ? text : widest,
);

interface ToldOdds {
  readonly label: string;
  /** What stands beside the label, e.g. "about 85%"; nothing is told as certain. */
  readonly number: string;
  readonly tone: string;
}

/** What is said of odds from 0 to 1. */
export function toldOdds(odds: number): ToldOdds {
  const percent = STEP * Math.round((100 * odds) / STEP);
  return {
    label: LABELS.find(([from]) => percent >= from)?.[1] ?? HOPELESS,
    number: percent === 0 ? `under ${STEP}%` : percent === 100 ? `over ${100 - STEP}%` : `about ${percent}%`,
    tone: wonTone(percent),
  };
}
