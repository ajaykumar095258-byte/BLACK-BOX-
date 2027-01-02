import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { RelationshipDiscovery } from "../src/core/relationship-discovery.js";

test("relationship discovery suggests exact entity matches without creating links", () => {
  const store = new KnowledgeStore();
  const a = store.add({ subject: "Delhi", predicate: "capital of", object: "India" });
  const b = store.add({ subject: "India", predicate: "located in", object: "Asia" });
  const before = store.snapshot();
  const result = new RelationshipDiscovery(store).discover();
  assert.equal(result.reviewRequired, true);
  assert.ok(result.candidates.some(item => item.recordIds.includes(a.id) && item.recordIds.includes(b.id)));
  assert.deepEqual(store.snapshot(), before);
  assert.equal(store.related(a.id).length, 0);
});

test("relationship discovery is deterministic, suppresses duplicates and self-links", () => {
  const store = new KnowledgeStore();
  store.add({ subject: "Solar system", predicate: "contains", object: "planets" });
  store.add({ subject: "Solar system", predicate: "includes", object: "moons" });
  store.add({ subject: "Ocean", predicate: "contains", object: "water" });
  const discovery = new RelationshipDiscovery(store);
  const first = discovery.discover();
  const second = discovery.discover();
  assert.deepEqual(first, second);
  assert.equal(first.candidates.length, 1);
  assert.equal(new Set(first.candidates[0].recordIds).size, 2);
  assert.equal(first.candidates[0].reason, "Exact field match");
});

test("relationship discovery validates bounds and limits output", () => {
  const store = new KnowledgeStore();
  store.add({ subject: "Delhi", predicate: "capital city", object: "India" });
  store.add({ subject: "Delhi", predicate: "major city", object: "India region" });
  const discovery = new RelationshipDiscovery(store);
  assert.equal(discovery.discover({ limit: 0 }).count, 0);
  assert.throws(() => discovery.discover({ limit: 501 }), /limit/);
  assert.throws(() => discovery.discover({ minScore: 2 }), /minScore/);
});
