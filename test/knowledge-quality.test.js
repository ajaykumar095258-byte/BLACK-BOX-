import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { KnowledgeVerifier } from "../src/core/knowledge-verifier.js";
import { KnowledgeQualityScorer } from "../src/core/knowledge-quality.js";

test("quality scoring explains completeness, evidence and source diversity", () => {
  const store = new KnowledgeStore();
  const record = store.add({
    subject: "Water", predicate: "boils at", object: "100 C at sea level",
    source: "Reference A", confidence: 0.9,
    evidence: [
      { source: "Reference B", confidence: 0.8, type: "reference" },
      { source: "Lab notes", confidence: 1, type: "measurement" }
    ]
  });
  const scorer = new KnowledgeQualityScorer(store, new KnowledgeVerifier(store));
  const result = scorer.inspect(record);
  assert.equal(result.grade, "high");
  assert.equal(result.evidenceCount, 2);
  assert.equal(result.sourceCount, 3);
  assert.equal(result.components.completeness, 1);
  assert.equal(result.conflict, false);
  assert.ok(result.score <= 1 && result.score >= 0);
});

test("conflicts reduce quality and summary counts them", () => {
  const store = new KnowledgeStore();
  const first = store.add({ subject: "A", predicate: "has value", object: "one", source: "S1", confidence: 0.9 });
  store.add({ subject: "A", predicate: "has value", object: "two", source: "S2", confidence: 0.9 });
  const scorer = new KnowledgeQualityScorer(store, new KnowledgeVerifier(store));
  const result = scorer.inspect(first);
  assert.equal(result.conflict, true);
  assert.equal(result.components.conflictPenalty, 0.25);
  assert.equal(scorer.summary().conflicts, 2);
});

test("empty store summary is safe", () => {
  const scorer = new KnowledgeQualityScorer(new KnowledgeStore());
  assert.deepEqual(scorer.summary(), { total: 0, averageScore: 0, high: 0, medium: 0, low: 0, conflicts: 0 });
});
