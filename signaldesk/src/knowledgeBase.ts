import { setTimeout as sleep } from "node:timers/promises";
import type { Collection, Db, Document } from "mongodb";
import type { Category, Priority } from "./classifier.js";
import { fuseRankings } from "./rankFusion.js";

export const EMBEDDING_DIMENSIONS = 384;
const EXAMPLE_COUNT = 5;
// More than we need from each search, so that fusion can find what both of them agree on.
const RESULTS_PER_SEARCH = 20;
// Lucene refuses searches for more than 1024 different words.
const MAX_SEARCH_LENGTH = 2000;

const INDEX_TIMEOUT_MS = 60_000;

const VECTOR_INDEX = "by_meaning";
const KEYWORD_INDEX = "by_keywords";

export interface KnowledgeEntry {
  /** A seed entry has its ticket's ID. */
  _id: string;
  /** Where it came from: the prepared dataset, or a human review. */
  origin: "seed" | "review";
  text: string;
  category: Category;
  priority: Priority;
  embedding: number[];
}

/** A knowledge base entry that was retrieved for an incident. */
export interface Example {
  id: string;
  text: string;
  category: Category;
  priority: Priority;
}

type FoundEntry = Omit<KnowledgeEntry, "embedding">;

/** Turns a text into numbers, so that texts with similar meanings get similar numbers. */
export type Embed = (text: string) => Promise<number[]>;

export function knowledgeBase(db: Db): Collection<KnowledgeEntry> {
  return db.collection<KnowledgeEntry>("knowledge_base");
}

/** Creates the search indexes that are missing, and waits until all of them can be used. */
export async function createSearchIndexes(db: Db): Promise<void> {
  const { collectionName } = knowledgeBase(db);
  const exists = await db.listCollections({ name: collectionName }).hasNext();
  if (!exists) await db.createCollection(collectionName);

  const indexes = await knowledgeBase(db).listSearchIndexes().toArray();
  const isMissing = (name: string) => !indexes.some((index) => index.name === name);

  if (isMissing(VECTOR_INDEX)) {
    const vector = {
      type: "vector",
      path: "embedding",
      numDimensions: EMBEDDING_DIMENSIONS,
      similarity: "cosine",
    };
    await knowledgeBase(db).createSearchIndex({
      name: VECTOR_INDEX,
      type: "vectorSearch",
      definition: { fields: [vector] },
    });
  }
  if (isMissing(KEYWORD_INDEX)) {
    // The English analyzer lets "payments" find "payment".
    const text = { type: "string", analyzer: "lucene.english" };
    await knowledgeBase(db).createSearchIndex({
      name: KEYWORD_INDEX,
      definition: { mappings: { dynamic: false, fields: { text } } },
    });
  }

  const deadline = Date.now() + INDEX_TIMEOUT_MS;
  while (!(await areIndexesReady(db))) {
    if (Date.now() > deadline) throw new Error("The search indexes did not become ready in time");
    await sleep(500);
  }
}

async function areIndexesReady(db: Db): Promise<boolean> {
  const indexes = await knowledgeBase(db).listSearchIndexes().toArray();
  // The driver's type lacks the queryable field.
  return [VECTOR_INDEX, KEYWORD_INDEX].every((name) =>
    indexes.some((index) => index.name === name && "queryable" in index && index.queryable),
  );
}

/** Finds up to 5 entries that are most relevant to a text by meaning and keywords together. */
export async function findExamples(db: Db, embed: Embed, text: string): Promise<Example[]> {
  const rankings = await Promise.all([
    searchByMeaning(db, await embed(text)),
    searchByKeywords(db, text),
  ]);

  return fuseRankings(rankings, EXAMPLE_COUNT).map(({ _id, text, category, priority }) => ({
    id: _id,
    text,
    category,
    priority,
  }));
}

/** Vector search. Exact, because the knowledge base is small and results should be repeatable. */
export function searchByMeaning(db: Db, queryVector: number[]): Promise<FoundEntry[]> {
  return search(db, {
    $vectorSearch: {
      index: VECTOR_INDEX,
      path: "embedding",
      queryVector,
      exact: true,
      limit: RESULTS_PER_SEARCH,
    },
  });
}

/** BM25 search: rare words that a text shares with an entry count the most. */
export function searchByKeywords(db: Db, text: string): Promise<FoundEntry[]> {
  const query = text.slice(0, MAX_SEARCH_LENGTH);
  return search(db, { $search: { index: KEYWORD_INDEX, text: { query, path: "text" } } });
}

function search(db: Db, stage: Document): Promise<FoundEntry[]> {
  return knowledgeBase(db)
    .aggregate<FoundEntry>([stage, { $limit: RESULTS_PER_SEARCH }, { $unset: "embedding" }])
    .toArray();
}
