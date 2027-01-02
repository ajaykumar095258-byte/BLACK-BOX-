import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";

const sample = () => {
  const source = new KnowledgeStore();
  const a = source.add({ subject: "Earth", predicate: "type", object: "planet", source: "seed" });
  const b = source.add({ subject: "Solar System", predicate: "contains", object: "Earth", source: "seed" });
  source.link(a.id, b.id, "contains");
  return source.snapshot();
};

test("knowledge snapshot export and import preserve records and relationships", () => {
  const backup = sample();
  const restored = new KnowledgeStore();
  const result = restored.importSnapshot(backup, "replace");
  assert.equal(result.records, 2);
  assert.equal(restored.search("Earth").length, 2);
  const earth = restored.search("Earth").find(x => x.subject === "Earth");
  assert.equal(restored.related(earth.id).length, 1);
});

test("merge import remaps relationship IDs and deduplicates existing knowledge", () => {
  const target = new KnowledgeStore();
  target.add({ subject: "Existing", predicate: "status", object: "kept" });
  const result = target.importSnapshot(sample(), "merge");
  assert.equal(result.records, 3);
  const earth = target.search("Earth").find(x => x.subject === "Earth");
  assert.equal(target.related(earth.id).length, 1);
  target.importSnapshot(sample(), "merge");
  assert.equal(target.stats().records, 3);
});

test("invalid replacement backup leaves existing knowledge untouched", () => {
  const target = new KnowledgeStore();
  const existing = target.add({ subject: "Local", predicate: "status", object: "safe" });
  const invalid = { version: 1, records: [{ id: "x", subject: "Broken" }], edges: [] };
  assert.throws(() => target.importSnapshot(invalid, "replace"));
  assert.equal(target.get(existing.id).object, "safe");
  assert.equal(target.stats().records, 1);
});

test("unknown import mode is rejected", () => {
  assert.throws(() => new KnowledgeStore().importSnapshot(sample(), "overwrite"), /mode must be/);
});
