import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  countSearchable,
  createSearchIndexes,
  EMBEDDING_DIMENSIONS,
  type Embed,
  findExamples,
  type KnowledgeEntry,
  knowledgeBase,
  searchByKeywords,
  searchByMeaning,
} from "../src/knowledgeBase.js";
import { useTestDatabase } from "./testDatabase.js";

// A new name each time: MongoDB can mistake a deleted search index for a new one of the same name.
const db = useTestDatabase(`knowledge_${Date.now()}`);

// Stands in for the embedding model: texts about the same topic get the same direction.
const topics = [/charge|payment/i, /login|password/i, /crash/i, /refund/i];
const embed: Embed = async (text) =>
  Array.from({ length: EMBEDDING_DIMENSIONS }, (_, index) => (topics[index]?.test(text) ? 1 : 0.01));

const entry = async (id: string, text: string): Promise<KnowledgeEntry> => ({
  _id: id,
  origin: "seed",
  text,
  category: "billing",
  priority: "P2",
  embedding: await embed(text),
});
const idsOf = (results: { _id: string }[]) => results.map(({ _id }) => _id);

beforeAll(async () => {
  await createSearchIndexes(db);
}, 60_000);

it("finds no examples in an empty knowledge base", async () => {
  expect(await findExamples(db, embed, "I was charged twice")).toEqual([]);
});

describe("with entries", () => {
  beforeAll(async () => {
    await knowledgeBase(db).insertMany([
      await entry("payment", "Double payment on my card"),
      await entry("password", "Password reset link expired"),
      await entry("crash", "The app crashes with ECONNREFUSED"),
    ]);
    // The search indexes follow the collection with a short delay.
    await vi.waitFor(
      async () => {
        expect(await searchByMeaning(db, await embed("crash"))).toHaveLength(3);
        expect(await searchByKeywords(db, "card password app")).toHaveLength(3);
      },
      { timeout: 50_000, interval: 250 },
    );
  }, 60_000);

  it("finds an entry with the same meaning but different words", async () => {
    const found = await searchByMeaning(db, await embed("I was charged twice"));

    expect(idsOf(found)[0]).toBe("payment");
  });

  it("finds an entry by an exact keyword", async () => {
    expect(idsOf(await searchByKeywords(db, "Got ECONNREFUSED again"))).toEqual(["crash"]);
  });

  it("returns examples with their labels but without their embeddings", async () => {
    const [best] = await findExamples(db, embed, "Payment problem with my card");

    expect(best).toEqual({
      id: "payment",
      text: "Double payment on my card",
      category: "billing",
      priority: "P2",
    });
  });

  it("leaves out hidden entries", async () => {
    const found = await findExamples(db, embed, "Payment problem with my card", { hidden: ["payment"] });

    expect(found.map(({ id }) => id).sort()).toEqual(["crash", "password"]);
  });

  it.each([["punctuation only", "?!"], ["a very long text", "card payment ".repeat(20_000)]])(
    "copes with %s",
    async (_kind, text) => {
      await expect(findExamples(db, embed, text)).resolves.toBeInstanceOf(Array);
    },
  );

  it("counts the entries that both searches can already find", async () => {
    expect(await countSearchable(db, "seed")).toBe(3);
    expect(await countSearchable(db, "review")).toBe(0);
  });

  describe("when review entries are the best matches", () => {
    const text = "Refund for the duplicate payment on my card";
    // More than one search returns, so they would push out every seed entry.
    const REVIEWS = 25;

    beforeAll(async () => {
      const review = await entry("review", text);
      await knowledgeBase(db).insertMany(
        Array.from({ length: REVIEWS }, (_, index) => ({
          ...review,
          _id: `review-${index}`,
          origin: "review" as const,
        })),
      );
      await vi.waitFor(
        async () => expect(await countSearchable(db, "review")).toBe(REVIEWS),
        { timeout: 50_000, interval: 250 },
      );
    }, 60_000);

    it.each(["vector", "keyword", "hybrid"] as const)(
      "%s search finds them for an incident, but never when only seed entries are allowed",
      async (search) => {
        const all = await findExamples(db, embed, text, { search });
        const seedOnly = await findExamples(db, embed, text, { search, origin: "seed" });

        expect(all.every(({ id }) => id.startsWith("review"))).toBe(true);
        expect(seedOnly[0]?.id).toBe("payment");
        expect(seedOnly.some(({ id }) => id.startsWith("review"))).toBe(false);
      },
    );
  });
});
