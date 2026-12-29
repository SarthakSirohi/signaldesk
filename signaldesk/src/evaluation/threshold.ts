export const TARGET_ACCURACY = 0.95;
export const MIN_ACCEPTED = 50;

// The final confidence of an item without an answer. Below every threshold, so a person gets it.
export const NOT_ANSWERED = -1;

export interface AssessedItem {
  finalConfidence: number;
  // Whether the LLM gave the item's category.
  isCorrect: boolean;
}

// What a threshold does to a set of items.
export interface ThresholdResult {
  threshold: number;
  // How many items are at or above the threshold, and so need no review.
  accepted: number;
  // How many of the accepted items are correct.
  correct: number;
  // How many items are wrong in total, and how many of those are sent to a person.
  wrong: number;
  caught: number;
}

export function applyThreshold(items: AssessedItem[], threshold: number): ThresholdResult {
  const accepted = items.filter(({ finalConfidence }) => finalConfidence >= threshold);
  const correct = accepted.filter(({ isCorrect }) => isCorrect).length;
  const wrong = items.filter(({ isCorrect }) => !isCorrect).length;
  return {
    threshold,
    accepted: accepted.length,
    correct,
    wrong,
    caught: wrong - (accepted.length - correct),
  };
}

// What each possible threshold does, lowest first. Only the values that occur can matter.
export function listThresholds(items: AssessedItem[]): ThresholdResult[] {
  return [...new Set(items.map(({ finalConfidence }) => finalConfidence))]
    .filter((value) => value !== NOT_ANSWERED)
    .sort((a, b) => a - b)
    .map((threshold) => applyThreshold(items, threshold));
}

export function meetsTarget({ accepted, correct }: ThresholdResult): boolean {
  return accepted >= MIN_ACCEPTED && correct / accepted >= TARGET_ACCURACY;
}

// Chooses the lowest threshold at which at least 95% of the accepted items are correct, because a
// lower one needs fewer reviews. Returns undefined when none of them reaches that.
export function chooseThreshold(items: AssessedItem[]): ThresholdResult | undefined {
  return listThresholds(items).find(meetsTarget);
}

// The likely range of a share that was measured on few items: its 95% Wilson interval.
export function likelyRange(count: number, total: number): [low: number, high: number] {
  if (total === 0) return [0, 1];
  const z = 1.96;
  const share = count / total;
  const middle = share + z ** 2 / (2 * total);
  const spread = z * Math.sqrt((share * (1 - share)) / total + z ** 2 / (4 * total ** 2));
  const scale = 1 + z ** 2 / total;
  return [Math.max(0, (middle - spread) / scale), Math.min(1, (middle + spread) / scale)];
}
