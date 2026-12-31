/** What the scripts that measure values from fights share: systems of equations. */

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
