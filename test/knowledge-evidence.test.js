import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { KnowledgeVerifier } from "../src/core/knowledge-verifier.js";

test("knowledge records accept evidence with type, URL and reliability", () => {
  const store = new KnowledgeStore();
  const record = store.add({ subject: "Earth", predicate: "has shape", object: "roughly spherical", source: "science textbook" });
  const evidence = store.addEvidence(record.id, { source: "NASA reference", type: "reference", url: "https://example.org/earth", confidence: 0.95, notes: "Planet overview" });
  assert.equal(evidence.duplicate, false);
  assert.equal(store.get(record.id).evidence[0].confidence, 0.95);
  assert.equal(store.evidence(record.id).length, 1);
});

test("duplicate evidence is deduplicated and invalid evidence is rejected", () => {
  const store = new KnowledgeStore();
  const record = store.add({ subject: "A", predicate: "is", object: "B" });
  store.addEvidence(record.id, { source: "Source A", type: "article", url: "https://example.org/a", confidence: 0.8 });
  assert.equal(store.addEvidence(record.id, { source: "Source A", type: "article", url: "https://example.org/a", confidence: 0.8 }).duplicate, true);
  assert.throws(() => store.addEvidence(record.id, { source: "bad", url: "javascript:alert(1)" }), /HTTP or HTTPS/);
  assert.throws(() => store.addEvidence(record.id, { source: "bad", confidence: 1.2 }), /between 0 and 1/);
});

test("evidence survives snapshot restore and appears in verification", () => {
  const store = new KnowledgeStore();
  const record = store.add({ subject: "Water", predicate: "boils at", object: "100 C", source: "lab" });
  store.addEvidence(record.id, { source: "Lab report", type: "measurement", confidence: 0.9 });
  const restored = new KnowledgeStore();
  restored.restore(store.snapshot());
  const result = new KnowledgeVerifier(restored).inspect(restored.get(record.id));
  assert.equal(result.evidenceCount, 1);
  assert.equal(result.evidenceReliability, 0.9);
  assert.equal(result.evidence[0].source, "Lab report");
});

test("evidence may be included during record creation and import", () => {
  const store = new KnowledgeStore();
  const record = store.add({ subject: "Moon", predicate: "orbits", object: "Earth", source: "astronomy", evidence: [{ source: "Observatory", type: "observation", confidence: 0.88 }] });
  const restored = new KnowledgeStore();
  restored.restore(store.snapshot());
  assert.equal(restored.get(record.id).evidence[0].source, "Observatory");
});
