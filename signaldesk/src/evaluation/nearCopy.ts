/** The different words of a text, in lower case and without punctuation. */
export function wordsOf(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z0-9]+/g));
}

/** How alike two texts are: the words they share, as a part of all the words in either. */
export function overlapOf(wordsOfA: Set<string>, wordsOfB: Set<string>): number {
  const shared = [...wordsOfA].filter((word) => wordsOfB.has(word)).length;
  return shared / (wordsOfA.size + wordsOfB.size - shared);
}

/** How alike two meanings are, from their embeddings: 1 is the same meaning (cosine similarity). */
export function meaningOverlapOf(a: number[], b: number[]): number {
  // Embeddings have length 1, so this sum is their cosine similarity.
  return a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);
}
