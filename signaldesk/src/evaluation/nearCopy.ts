/** The different words of a text, in lower case and without punctuation. */
export function wordsOf(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z0-9]+/g));
}

/** How alike two texts are: the words they share, as a part of all the words in either. */
export function overlapOf(wordsOfA: Set<string>, wordsOfB: Set<string>): number {
  const shared = [...wordsOfA].filter((word) => wordsOfB.has(word)).length;
  return shared / (wordsOfA.size + wordsOfB.size - shared);
}
