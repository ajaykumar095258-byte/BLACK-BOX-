import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { KnowledgeSourceReputation } from "../src/core/source-reputation.js";

test("source reputation aggregates record and evidence observations transparently", () => {
  const store = new KnowledgeStore();
  const a = store.add({ subject: "Earth", predicate: "is", object: "planet", source: "Atlas", confidence: 0.9 });
  store.addEvidence(a.id, { source: "Atlas", type: "reference", confidence: 0.8 });
  const b = store.add({ subject: "Mars", predicate: "is", object: "planet", source: "Atlas", confidence: 0.7 });
  store.addEvidence(b.id, { source: "Observatory", type: "measurement", confidence: 1 });
  const reputation = new KnowledgeSourceReputation(store);
  const atlas = reputation.get("atlas");
  assert.equal(atlas.source, "Atlas");
  assert.equal(atlas.observations, 3);
  assert.equal(atlas.recordCount, 2);
  assert.equal(atlas.evidenceCount, 1);
  assert.equal(atlas.reputationKind, "declared-confidence-estimate");
  assert.ok(atlas.reputation > 0.5 && atlas.reputation < 1);
  assert.equal(atlas.history.length, 3);
  assert.equal(reputation.get("missing"), null);
});

test("source reputation is deterministic and updates when evidence is added", () => {
  const store = new KnowledgeStore();
  const record = store.add({ subject: "A", predicate: "is", object: "B", source: "Source A", confidence: 0.5 });
  const reputation = new KnowledgeSourceReputation(store);
  const before = reputation.get("Source A").reputation;
  store.addEvidence(record.id, { source: "Source A", confidence: 1 });
  const after = reputation.get("Source A").reputation;
  assert.ok(after > before);
  assert.equal(reputation.list().length, 1);
});

test("source reputation validates its smoothing configuration", () => {
  const store = new KnowledgeStore();
  assert.throws(() => new KnowledgeSourceReputation(store, { prior: 2 }), /prior must be between/);
  assert.throws(() => new KnowledgeSourceReputation(store, { priorWeight: -1 }), /priorWeight must be non-negative/);
});
