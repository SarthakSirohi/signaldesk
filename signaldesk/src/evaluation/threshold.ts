export const TARGET_ACCURACY = 0.85;
export const MIN_ACCEPTED = 10;

export interface AssessedItem {
  finalConfidence: number;
  /** Whether the LLM gave the item's category. */
  isCorrect: boolean;
}

export interface ThresholdOption {
  threshold: number;
  /** How many items are at or above the threshold, and so need no review. */
  accepted: number;
  /** How many of the accepted items are correct. */
  correct: number;
  /** Whether at least 85% of the accepted items are correct. */
  meetsTarget: boolean;
}

/** What each possible threshold would accept, lowest first. Only the values that occur can matter. */
export function listThresholds(items: AssessedItem[]): ThresholdOption[] {
  const values = [...new Set(items.map(({ finalConfidence }) => finalConfidence))];

  return values
    .sort((a, b) => a - b)
    .map((threshold) => {
      const accepted = items.filter(({ finalConfidence }) => finalConfidence >= threshold);
      const correct = accepted.filter(({ isCorrect }) => isCorrect).length;
      return {
        threshold,
        accepted: accepted.length,
        correct,
        meetsTarget: correct / accepted.length >= TARGET_ACCURACY,
      };
    });
}

/**
 * Chooses the lowest threshold that accepts at least 10 items, of which at least 85% are correct.
 * When there is none, chooses the most accurate one that accepts at least 10.
 */
export function chooseThreshold(items: AssessedItem[]): ThresholdOption {
  const candidates = listThresholds(items).filter(({ accepted }) => accepted >= MIN_ACCEPTED);
  const accuracyOf = ({ correct, accepted }: ThresholdOption) => correct / accepted;

  const choice =
    candidates.find(({ meetsTarget }) => meetsTarget) ??
    // The sort keeps equally accurate thresholds in order, so the lowest of them comes first.
    candidates.sort((a, b) => accuracyOf(b) - accuracyOf(a))[0];
  if (!choice) throw new Error(`Choosing a threshold needs at least ${MIN_ACCEPTED} items`);
  return choice;
}
