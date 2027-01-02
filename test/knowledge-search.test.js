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
  const results = store.searchRelated("Delhi capital", { limit: 10 });
  assert.equal(results[0].id, capital.id);
  assert.equal(results[1].id, population.id);
});
