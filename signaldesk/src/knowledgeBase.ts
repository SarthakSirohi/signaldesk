import { setTimeout as sleep } from "node:timers/promises";
import type { Collection, Db, Document } from "mongodb";
import type { Category, Priority } from "./classifier.js";
import { fuseRankings, K } from "./rankFusion.js";

export const EMBEDDING_DIMENSIONS = 384;
export const EXAMPLE_COUNT = 5;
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

// The settings that decide which examples are found. The evaluation notices when they change.
export const SEARCH_SETTINGS = {
  EXAMPLE_COUNT,
  RANK_FUSION_K: K,
  RESULTS_PER_SEARCH,
  MAX_SEARCH_LENGTH,
  SEARCH_INDEXES,
};

// Hybrid merges the results of the other two.
export type SearchType = "vector" | "keyword" | "hybrid";
type Origin = KnowledgeEntry["origin"];

export interface KnowledgeEntry {
  // A seed entry has its ticket's ID, and a review entry has "review-" and its incident's ID.
  _id: string;
  // Where it came from: the prepared dataset, or a human review.
  origin: "seed" | "review";
  text: string;
  category: Category;
  priority: Priority;
  embedding: number[];
}

// A knowledge base entry that was retrieved for an incident.
export interface Example {
  id: string;
  text: string;
  category: Category;
  priority: Priority;
}

export interface FindOptions {
  search?: SearchType;
  origin?: Origin;
  // IDs of entries to leave out, such as the ticket that is being evaluated.
  hidden?: string[];
}

type FoundEntry = Omit<KnowledgeEntry, "embedding">;

// Turns a text into numbers, so that texts with similar meanings get similar numbers.
export type Embed = (text: string) => Promise<number[]>;

export function knowledgeBase(db: Db): Collection<KnowledgeEntry> {
  return db.collection<KnowledgeEntry>("knowledge_base");
}

// Creates the search indexes that are missing, and waits until all of them can be used.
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
}

async function areIndexesReady(db: Db): Promise<boolean> {
  const indexes = await knowledgeBase(db).listSearchIndexes().toArray();
  // The driver's type lacks the queryable field.
  return SEARCH_INDEXES.every(({ name }) =>
    indexes.some((index) => index.name === name && "queryable" in index && index.queryable),
  );
}

// Finds up to 5 entries that are most relevant to a text. Incidents use hybrid search over all
// entries. The evaluation also tries each search alone, and allows only seed entries.
export async function findExamples(
  db: Db,
  embed: Embed,
  text: string,
  { search = "hybrid", origin, hidden = [] }: FindOptions = {},
): Promise<Example[]> {
  const rankings = await Promise.all([
    search === "keyword" ? [] : embed(text).then((vector) => searchByMeaning(db, vector, origin)),
    search === "vector" ? [] : searchByKeywords(db, text, origin),
  ]);

  // Hidden before the merge, so that the others get the ranks they would have without these.
  const visible = rankings.map((ranking) => ranking.filter(({ _id }) => !hidden.includes(_id)));
  return fuseRankings(visible, EXAMPLE_COUNT).map(({ _id, text, category, priority }) => ({
    id: _id,
    text,
    category,
    priority,
  }));
}

// Vector search. Exact, because the knowledge base is small and results should be repeatable.
export function searchByMeaning(
  db: Db,
  queryVector: number[],
  origin?: Origin,
): Promise<FoundEntry[]> {
  return runSearch(db, {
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

// BM25 search: rare words that a text shares with an entry count the most.
export function searchByKeywords(db: Db, text: string, origin?: Origin): Promise<FoundEntry[]> {
  const words = { text: { query: text.slice(0, MAX_SEARCH_LENGTH), path: "text" } };
  const filter = origin ? [{ equals: { path: "origin", value: origin } }] : [];
  return runSearch(db, {
    $search: { index: KEYWORD_INDEX.name, compound: { must: [words], filter } },
  });
}

function runSearch(db: Db, stage: Document): Promise<FoundEntry[]> {
  return knowledgeBase(db)
    .aggregate<FoundEntry>([stage, { $limit: RESULTS_PER_SEARCH }, { $unset: "embedding" }])
    .toArray();
}

// Counts the entries that both searches can find. New entries take a moment to be searchable.
export async function countSearchable(db: Db, origin: Origin): Promise<number> {
  const total = await knowledgeBase(db).countDocuments({ origin });
  const vectorSearch = {
    index: VECTOR_INDEX.name,
    path: "embedding",
    queryVector: Array(EMBEDDING_DIMENSIONS).fill(1),
    exact: true,
    limit: Math.max(total, 1),
    filter: { origin },
  };
  const keywordSearch = {
    index: KEYWORD_INDEX.name,
    equals: { path: "origin", value: origin },
  };
  const [byMeaning, byKeywords] = await Promise.all(
    [{ $vectorSearch: vectorSearch }, { $search: keywordSearch }].map((stage) =>
      knowledgeBase(db).aggregate([stage, { $project: { _id: 1 } }]).toArray(),
    ),
  );
  return Math.min(byMeaning?.length ?? 0, byKeywords?.length ?? 0);
}
