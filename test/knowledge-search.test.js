import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";

test("knowledge search ranks subject matches ahead of weaker field matches", () => {
  const store = new KnowledgeStore();
  const weak = store.add({ subject: "Item A", predicate: "mentions", object: "Delhi capital city" });
  const strong = store.add({ subject: "Delhi", predicate: "is the capital of", object: "India" });
  const results = store.search("Delhi");
  assert.deepEqual(results.map(record => record.id), [strong.id, weak.id]);
});

test("knowledge search rewards multi-term coverage and supports pagination", () => {
  const store = new KnowledgeStore();
  const partial = store.add({ subject: "Delhi", predicate: "has", object: "many parks" });
  const full = store.add({ subject: "Delhi", predicate: "is capital", object: "India" });
  const results = store.search("Delhi capital");
  assert.equal(results[0].id, full.id);
  assert.deepEqual(store.search("Delhi", { limit: 1, offset: 1 }).map(record => record.id), [partial.id]);
});

test("knowledge search returns an empty list when no query token matches", () => {
  const store = new KnowledgeStore();
  store.add({ subject: "Delhi", predicate: "is capital of", object: "India" });
  assert.deepEqual(store.search("ocean volcano"), []);
});

test("related search appends explicitly linked records after direct matches", () => {
  const store = new KnowledgeStore();
  const capital = store.add({ subject: "Delhi", predicate: "is capital of", object: "India" });
  const population = store.add({ subject: "Delhi", predicate: "has population context", object: "urban area" });
  store.link(capital.id, population.id, "same city");
  const results = store.searchRelated("capital", { limit: 10 });
  assert.equal(results[0].id, capital.id);
  assert.equal(results[1].id, population.id);
});


test("knowledge search filters by source and minimum confidence", () => {
  const store = new KnowledgeStore();
  const trusted = store.add({ subject: "Solar system", predicate: "contains", object: "planets", source: "verified-book", confidence: 0.95 });
  store.add({ subject: "Solar system", predicate: "contains", object: "guesses", source: "unverified-note", confidence: 0.25 });
  assert.deepEqual(store.search("solar", { source: "verified-book" }).map(record => record.id), [trusted.id]);
  assert.deepEqual(store.search("solar", { minConfidence: 0.8 }).map(record => record.id), [trusted.id]);
});

test("duplicate facts retain searchable provenance from multiple sources", () => {
  const store = new KnowledgeStore();
  const first = store.add({ subject: "Earth", predicate: "orbits", object: "Sun", source: "book", confidence: 0.6 });
  store.add({ subject: "Earth", predicate: "orbits", object: "Sun", source: "encyclopedia", confidence: 0.9 });
  const results = store.search("Earth", { source: "encyclopedia", minConfidence: 0.8 });
  assert.equal(results.length, 1);
  assert.equal(results[0].id, first.id);
  assert.deepEqual(results[0].sources, ["book", "encyclopedia"]);
});

test("knowledge search supports confidence, newest and oldest sorting", () => {
  const store = new KnowledgeStore();
  const low = store.add({ subject: "Fact low", predicate: "is", object: "stored", confidence: 0.3 });
  const high = store.add({ subject: "Fact high", predicate: "is", object: "stored", confidence: 0.9 });
  assert.equal(store.search("fact", { sortBy: "confidence" })[0].id, high.id);
  assert.equal(store.search("fact", { sortBy: "oldest" })[0].id, low.id);
  assert.equal(store.search("fact", { sortBy: "newest" })[0].id, high.id);
});

test("related knowledge respects source and confidence filters", () => {
  const store = new KnowledgeStore();
  const main = store.add({ subject: "Mars", predicate: "is", object: "planet", source: "science", confidence: 0.9 });
  const low = store.add({ subject: "Mars", predicate: "has", object: "moons", source: "science", confidence: 0.2 });
  store.link(main.id, low.id, "related fact");
  assert.deepEqual(store.searchRelated("planet", { source: "science", minConfidence: 0.8 }).map(record => record.id), [main.id]);
});

test("invalid confidence threshold and sort mode are rejected", () => {
  const store = new KnowledgeStore();
  assert.throws(() => store.search("x", { minConfidence: 1.2 }), /minConfidence/);
  assert.throws(() => store.search("x", { sortBy: "random" }), /sortBy/);
});
