import { expect, it } from "vitest";
import { CATEGORIES } from "../src/classifier.js";
import { hiddenFor, selectReviewItems } from "../src/evaluation/reviewItems.js";
import type { KnowledgeEntry } from "../src/knowledgeBase.js";

// Unit vectors: entries with the same number have the same meaning, and all others differ.
const embedding = (meaning: number) =>
  Array.from({ length: 200 }, (_, index) => (index === meaning ? 1 : 0));
const entry = (id: string, text: string, meaning: number): KnowledgeEntry => ({
  _id: id,
  origin: "seed",
  text,
  category: "auth",
  priority: "P2",
  embedding: embedding(meaning),
});

const entries = CATEGORIES.flatMap((category) =>
  Array.from({ length: category === "auth" ? 45 : 120 }, (_, index) => ({
    ...entry(`${category}-${index}`, `${category} ${index}`, index),
    category,
  })),
);

it("splits each category evenly over two halves that share no ticket", () => {
  const items = selectReviewItems(entries);
  const count = (split: string, category: string) =>
    items.filter((item) => item.split === split && item.category === category).length;

  for (const split of ["calibration", "holdout"]) {
    expect(CATEGORIES.map((category) => count(split, category))).toEqual([30, 22, 30, 30, 30, 30]);
  }
  expect(new Set(items.map(({ id }) => id)).size).toBe(items.length);
});

it("selects the same items whatever the order of the entries", () => {
  expect(selectReviewItems([...entries].reverse())).toEqual(selectReviewItems(entries));
});

it("hides a ticket and its near copies from its own search, but nothing else", () => {
  const found = hiddenFor("a", [
    entry("a", "I cannot log in to my account", 1),
    entry("same-words", "I cannot log in to my account today", 2),
    entry("same-meaning", "Signing in fails", 1),
    entry("other", "Password reset mail never arrives", 3),
  ]);

  expect(found).toEqual(["a", "same-words", "same-meaning"]);
});

it("hides nothing for a text that is not an entry", () => {
  expect(hiddenFor("warm-up", entries)).toEqual([]);
});
