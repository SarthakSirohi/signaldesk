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

// An index can't be changed by creating it again, so give it a new name when its definition changes.
const VECTOR_INDEX = {
  name: "vector",
  type: "vectorSearch",
  definition: {
    fields: [
      {
        type: "vector",
        path: "embedding",
        numDimensions: EMBEDDING_DIMENSIONS,
        similarity: "cosine",
      },
      { type: "filter", path: "origin" },
    ],
  },
};
const KEYWORD_INDEX = {
  name: "keyword",
  type: "search",
  definition: {
    mappings: {
      dynamic: false,
      fields: {
        // The English analyzer lets "payments" find "payment".
        text: { type: "string", analyzer: "lucene.english" },
        origin: { type: "token" },
      },
    },
  },
};
const SEARCH_INDEXES = [VECTOR_INDEX, KEYWORD_INDEX];

/** Everything here that decides which examples are found, so that a change can be noticed. */
export const SEARCH_SETTINGS = {
  EXAMPLE_COUNT,
  RESULTS_PER_SEARCH,
  MAX_SEARCH_LENGTH,
  SEARCH_INDEXES,
};

/** Hybrid merges the results of the other two. */
export type SearchMethod = "vector" | "keyword" | "hybrid";
type Origin = KnowledgeEntry["origin"];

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

/** Creates missing search indexes, removes outdated ones, and waits until all can be used. */
export async function createSearchIndexes(db: Db): Promise<void> {
  const { collectionName } = knowledgeBase(db);
  const exists = await db.listCollections({ name: collectionName }).hasNext();
  if (!exists) await db.createCollection(collectionName);

  const existing = await knowledgeBase(db).listSearchIndexes().toArray();
  for (const index of SEARCH_INDEXES) {
    if (existing.some(({ name }) => name === index.name)) continue;
    await knowledgeBase(db).createSearchIndex(index);
  }

  const deadline = Date.now() + INDEX_TIMEOUT_MS;
  while (!(await areIndexesReady(db))) {
    if (Date.now() > deadline) throw new Error("The search indexes did not become ready in time");
    await sleep(500);
  }

  for (const { name } of existing) {
    if (SEARCH_INDEXES.some((index) => index.name === name)) continue;
    await knowledgeBase(db).dropSearchIndex(name);
  }
}

async function areIndexesReady(db: Db): Promise<boolean> {
  const indexes = await knowledgeBase(db).listSearchIndexes().toArray();
  // The driver's type lacks the queryable field.
  return SEARCH_INDEXES.every(({ name }) =>
    indexes.some((index) => index.name === name && "queryable" in index && index.queryable),
  );
}

/**
 * Finds up to 5 entries that are most relevant to a text. Incidents use hybrid search over all
 * entries. The evaluation also tries the other methods, and allows only seed entries.
 */
export async function findExamples(
  db: Db,
  embed: Embed,
  text: string,
  { method = "hybrid", origin }: { method?: SearchMethod; origin?: Origin } = {},
): Promise<Example[]> {
  const rankings = await Promise.all([
    method === "keyword" ? [] : embed(text).then((vector) => searchByMeaning(db, vector, origin)),
    method === "vector" ? [] : searchByKeywords(db, text, origin),
  ]);

  return fuseRankings(rankings, EXAMPLE_COUNT).map(({ _id, text, category, priority }) => ({
    id: _id,
    text,
    category,
    priority,
  }));
}

/** Vector search. Exact, because the knowledge base is small and results should be repeatable. */
export function searchByMeaning(
  db: Db,
  queryVector: number[],
  origin?: Origin,
): Promise<FoundEntry[]> {
  return search(db, {
    $vectorSearch: {
      index: VECTOR_INDEX.name,
      path: "embedding",
      queryVector,
      exact: true,
      limit: RESULTS_PER_SEARCH,
      ...(origin && { filter: { origin } }),
    },
  });
}

/** BM25 search: rare words that a text shares with an entry count the most. */
export function searchByKeywords(db: Db, text: string, origin?: Origin): Promise<FoundEntry[]> {
  const words = { text: { query: text.slice(0, MAX_SEARCH_LENGTH), path: "text" } };
  const filter = origin ? [{ equals: { path: "origin", value: origin } }] : [];
  return search(db, {
    $search: { index: KEYWORD_INDEX.name, compound: { must: [words], filter } },
  });
}

function search(db: Db, stage: Document): Promise<FoundEntry[]> {
  return knowledgeBase(db)
    .aggregate<FoundEntry>([stage, { $limit: RESULTS_PER_SEARCH }, { $unset: "embedding" }])
    .toArray();
}
