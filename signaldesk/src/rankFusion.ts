// The usual constant for Reciprocal Rank Fusion. It keeps one first place from deciding everything.
export const K = 60;

/**
 * Merges rankings of the same kind of result with Reciprocal Rank Fusion. Each ranking gives a
 * result 1 / (K + its rank), counted from 1, and the results with the highest totals come first.
 */
export function fuseRankings<Result extends { _id: string }>(
  rankings: Result[][],
  limit: number,
): Result[] {
  const fused = new Map<string, { result: Result; score: number }>();

  for (const ranking of rankings) {
    for (const [index, result] of ranking.entries()) {
      const score = (fused.get(result._id)?.score ?? 0) + 1 / (K + index + 1);
      fused.set(result._id, { result, score });
    }
  }

  return [...fused.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ result }) => result);
}
