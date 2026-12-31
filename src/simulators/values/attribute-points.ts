/**
 * VALUES, What follows from the values, Attribute points: what each Attribute level costs, what the whole way to it from
 * level 0 costs, and after how many Missions or Turns of Training an Agent reaches it. The rules of the game are asked
 * for each answer, so none of them is written here once more. Nothing here reads a browser.
 */
import { levelAfter, pointsOfLevel, pointsOfMissions, type GdrCatalog } from '../../engine/index.ts';

/** The values that the answers depend on, in the units of the GDRs. */
export interface PointsValues {
  /** The Attribute points from level 0 to level 1. */
  readonly levelCost: number;
  /** How many times what the level before it cost each further level costs, in hundredths. */
  readonly levelCostGrowth: number;
  /** What the first Mission that an Agent survives brings to each Attribute, the second, and so on; the last for every later one. */
  readonly missionPoints: readonly number[];
  /** What a Turn of Training brings to each Attribute. */
  readonly trainingPoints: number;
}

/** The values as some GDRs have them; a Turn of Training as it is before the Agency buys any Upgrade. */
export const pointsValuesOf = ({
  attributeParameters,
  agentParameters,
}: Pick<GdrCatalog, 'attributeParameters' | 'agentParameters'>): PointsValues => ({
  levelCost: attributeParameters.levelCost,
  levelCostGrowth: attributeParameters.levelCostGrowth,
  missionPoints: attributeParameters.missionPoints,
  trainingPoints: agentParameters.trainingPointsPerTurn,
});

/** The highest whole level whose cost the tab shows. */
export const LAST_LEVEL = 13;

/** What does not come about within so many Missions, or so many Turns of Training, counts as never. */
const MOST = 1000;

/** One whole level: what the way from the one below it costs, and the way from level 0. */
interface LevelCost {
  /** The whole level, e.g. 4 for the way from 3 to 4. */
  readonly level: number;
  readonly cost: number;
  readonly total: number;
}

/** The whole levels from 1 to `LAST_LEVEL`, each with what it costs. */
export function levelCosts(values: PointsValues): readonly LevelCost[] {
  return Array.from({ length: LAST_LEVEL }, (_, below) => {
    const total = pointsOfLevel(values, 100 * (below + 1));
    return { level: below + 1, cost: total - pointsOfLevel(values, 100 * below), total };
  });
}

/** The Attribute points of the way between two levels, in hundredths. */
const pointsBetween = (values: PointsValues, from: number, to: number): number =>
  pointsOfLevel(values, to) - pointsOfLevel(values, from);

/** The level of somebody who started at a level, after the first so many Missions that they survive. */
export const levelAfterMissionsOf = (values: PointsValues, from: number, missions: number): number =>
  levelAfter(values, from, pointsOfMissions(values, missions));

/** The level of somebody who started at a level, after so many Turns of Training that each brought their points. */
export const levelAfterTrainingOf = (values: PointsValues, from: number, turns: number): number =>
  levelAfter(values, from, values.trainingPoints * turns);

/** The first count at which a level is reached, from 0 on; null for never. */
function firstAt(levelAt: (count: number) => number, to: number): number | null {
  for (let count = 0; count <= MOST; count += 1) {
    if (levelAt(count) >= to) {
      return count;
    }
  }
  return null;
}

/** How many Missions somebody who starts at a level survives until they reach another one; null for never. */
export const missionsTo = (values: PointsValues, from: number, to: number): number | null =>
  firstAt((missions) => levelAfterMissionsOf(values, from, missions), to);

/** How many Turns of Training somebody who starts at a level needs until they reach another one; null for never. */
export const trainingTurnsTo = (values: PointsValues, from: number, to: number): number | null =>
  firstAt((turns) => levelAfterTrainingOf(values, from, turns), to);

/** The ratios that tell how much more a high level costs than a low one. */
interface CostRatios {
  /** How many times the way from 1 to 2 the way from 8 to 9 costs. */
  readonly highAgainstLow: number;
  /** The Attribute points of the way from 3 to 10 in one Attribute. */
  readonly threeToTen: number;
  /** How many Attributes the same points bring from 3 to 6. */
  readonly attributesThreeToSix: number;
}

export function costRatios(values: PointsValues): CostRatios {
  const threeToTen = pointsBetween(values, 300, 1000);
  return {
    highAgainstLow: pointsBetween(values, 800, 900) / pointsBetween(values, 100, 200),
    threeToTen,
    attributesThreeToSix: threeToTen / pointsBetween(values, 300, 600),
  };
}
