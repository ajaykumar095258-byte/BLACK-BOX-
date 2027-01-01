import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { Reasoner } from "../src/core/reasoner.js";

test("knowledge records receive stable numeric IDs and can be retrieved", () => {
  const store = new KnowledgeStore();
  const item = store.add({ subject: "Earth", predicate: "is", object: "a planet", source: "test" });
  assert.match(item.id, /^\\d{12}$/);
  assert.equal(store.get(item.id).object, "a planet");
});

test("duplicate facts are deduplicated and provenance is retained", () => {
  const store = new KnowledgeStore();
  store.add({ subject: "Water", predicate: "formula", object: "H2O", source: "source-a" });
  const duplicate = store.add({ subject: "Water", predicate: "formula", object: "H2O", source: "source-b" });
  assert.equal(duplicate.duplicate, true);
  assert.deepEqual(store.get(duplicate.id).sources, ["source-a", "source-b"]);
  assert.equal(store.stats().records, 1);
});

test("relationships require existing records", () => {
  const store = new KnowledgeStore();
  const a = store.add({ subject: "A", predicate: "type", object: "concept" });
  const b = store.add({ subject: "B", predicate: "type", object: "concept" });
  assert.equal(store.link(a.id, b.id, "related").relation, "related");
  assert.equal(store.related(a.id).length, 1);
  assert.throws(() => store.link(a.id, "999", "related"));
});

test("reasoner returns evidence instead of inventing missing facts", () => {
  const store = new KnowledgeStore();
  const reasoner = new Reasoner(store);
  assert.equal(reasoner.answer("unknown").ok, false);
  store.add({ subject: "Earth", predicate: "is", object: "a planet", source: "test" });
  assert.equal(reasoner.answer("Earth").ok, true);
});

test("calculator respects arithmetic precedence and parentheses", () => {
  const reasoner = new Reasoner(new KnowledgeStore());
  assert.equal(reasoner.calculate("2 + 3 * (4 - 1)").value, 11);
  assert.throws(() => reasoner.calculate("2 / 0"));
  assert.throws(() => reasoner.calculate("process.exit()"));
});
