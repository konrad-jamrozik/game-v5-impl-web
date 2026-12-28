/** What the scripts that measure values from fights share: systems of equations and logistic regression. */

type Vector = readonly number[];

/** Solves a system of linear equations by Gauss and Jordan. */
export function solved(matrix: readonly (readonly number[])[], right: Vector): number[] {
  const size = right.length;
  const rows = matrix.map((row, place) => [...row, right[place] as number]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(rows[row]![column]!) > Math.abs(rows[pivot]![column]!)) {
        pivot = row;
      }
    }
    [rows[column], rows[pivot]] = [rows[pivot]!, rows[column]!];
    for (let row = 0; row < size; row += 1) {
      const factor = rows[row]![column]! / rows[column]![column]!;
      if (row !== column && factor !== 0) {
        for (let cell = column; cell <= size; cell += 1) {
          rows[row]![cell]! -= factor * rows[column]![cell]!;
        }
      }
    }
  }
  return rows.map((row, place) => row[size]! / row[place]!);
}

/** The standard error of each value of a fit, from how the likelihood bends at its best. */
export const errorsOf = (bend: readonly (readonly number[])[]): number[] =>
  bend.map((_, place) =>
    Math.sqrt(
      solved(
        bend,
        bend.map((__, other) => Number(place === other)),
      )[place]!,
    ),
  );

/**
 * The weights by which a weighted sum of what is known of each case foretells best, as a logit, whether it came true.
 * Each weight is held near `expected`, the more so the higher `pull` is.
 */
export function logisticWeights(
  known: readonly Vector[],
  cameTrue: readonly boolean[],
  expected: Vector,
  pull: number,
): { readonly weights: Vector; readonly errors: Vector } {
  let weights = [...expected];
  let bend: number[][] = [];
  for (let step = 0; step < 25; step += 1) {
    const slopes = weights.map((weight, place) => pull * (expected[place]! - weight));
    bend = weights.map((_, row) => weights.map((__, column) => (row === column ? pull : 0)));
    known.forEach((values, index) => {
      const chance =
        1 / (1 + Math.exp(-values.reduce((sum, value, place) => sum + value * weights[place]!, 0)));
      values.forEach((value, row) => {
        slopes[row]! += (Number(cameTrue[index]) - chance) * value;
        values.forEach((other, column) => {
          bend[row]![column]! += chance * (1 - chance) * value * other;
        });
      });
    });
    const change = solved(bend, slopes);
    weights = weights.map((weight, place) => weight + change[place]!);
  }
  return { weights, errors: errorsOf(bend) };
}
