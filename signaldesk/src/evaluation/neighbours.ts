import type { KnowledgeEntry } from "../knowledgeBase.js";
import { meaningOverlapOf } from "./nearCopy.js";
import { MAX_MEANING_OVERLAP } from "./seedEntries.js";

type Label = "category" | "priority";
type LabelledEntry = Pick<KnowledgeEntry, Label | "embedding">;

// Predicts each entry's label as the most common one among the entries that are closest in meaning,
// leaving out the entry itself and its near copies.
export function predictFromNeighbours(
  entries: LabelledEntry[],
  label: Label,
  count: number,
): (string | undefined)[] {
  return entries.map((entry) => {
    const nearest = entries
      .filter((other) => other !== entry)
      .map((other) => ({ other, overlap: meaningOverlapOf(entry.embedding, other.embedding) }))
      .filter(({ overlap }) => overlap <= MAX_MEANING_OVERLAP)
      .sort((a, b) => b.overlap - a.overlap)
      .slice(0, count);
    return mostCommon(nearest.map(({ other }) => other[label]));
  });
}

// When several are equally common, the one that comes first wins.
export function mostCommon(values: string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort(([, a], [, b]) => b - a)[0]?.[0];
}
