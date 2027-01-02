import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { Reasoner } from "../src/core/reasoner.js";
test("knowledge records receive numeric IDs and can be retrieved", () => { const s = new KnowledgeStore(); const x = s.add({ subject: "Earth", predicate: "is", object: "a planet", source: "test" }); assert.match(x.id, /^\d{12}$/); assert.equal(s.get(x.id).object, "a planet"); });
test("duplicate facts are deduplicated and provenance is retained", () => { const s = new KnowledgeStore(); s.add({ subject: "Water", predicate: "formula", object: "H2O", source: "source-a" }); const x = s.add({ subject: "Water", predicate: "formula", object: "H2O", source: "source-b" }); assert.equal(x.duplicate, true); assert.deepEqual(s.get(x.id).sources, ["source-a", "source-b"]); assert.equal(s.stats().records, 1); });
test("relationships require existing records", () => { const s = new KnowledgeStore(); const a = s.add({ subject: "A", predicate: "type", object: "concept" }); const b = s.add({ subject: "B", predicate: "type", object: "concept" }); assert.equal(s.link(a.id, b.id, "related").relation, "related"); assert.equal(s.related(a.id).length, 1); assert.throws(() => s.link(a.id, "999", "related")); });
test("reasoner returns evidence and does not invent missing facts", () => { const s = new KnowledgeStore(); const r = new Reasoner(s); assert.equal(r.answer("unknown").ok, false); s.add({ subject: "Earth", predicate: "is", object: "a planet", source: "test" }); assert.equal(r.answer("Earth").ok, true); });
test("reasoner understands natural-language question framing around stored terms", () => {
  const store = new KnowledgeStore();
  store.add({ subject: "Delhi", predicate: "is the capital of", object: "India", source: "reference", confidence: 0.9 });
  const result = new Reasoner(store).answer("What is the capital of India?");
  assert.equal(result.ok, true);
  assert.match(result.answer, /Delhi/);
  assert.equal(result.evidence.length, 1);
});

test("calculator respects precedence and parentheses", () => { const r = new Reasoner(new KnowledgeStore()); assert.equal(r.calculate("2 + 3 * (4 - 1)").value, 11); assert.throws(() => r.calculate("2 / 0")); assert.throws(() => r.calculate("process.exit()")); });

test("reasoner ranks subject matches above weaker object mentions and exposes evidence counts", () => {
  const store = new KnowledgeStore();
  store.add({ subject: "Mercury", predicate: "is", object: "a planet", source: "astronomy", confidence: 0.9, evidence: [{ source: "reference-book", type: "publication", confidence: 0.95 }] });
  store.add({ subject: "Lead", predicate: "contains", object: "mercury", source: "chemistry", confidence: 0.8 });
  const result = new Reasoner(store).answer("Tell me about Mercury");
  assert.equal(result.ok, true);
  assert.match(result.answer.split("\\n")[0], /^Mercury —/);
  assert.equal(result.evidence[0].evidenceCount, 1);
  assert.equal(result.confidence, 0.85);
});

test("reasoner honors confidence filters and keeps unsupported questions unanswered", () => {
  const store = new KnowledgeStore();
  store.add({ subject: "Mars", predicate: "has", object: "two moons", source: "reference", confidence: 0.6 });
  const reasoner = new Reasoner(store);
  assert.equal(reasoner.answer("Mars", { minConfidence: 0.8 }).ok, false);
  assert.equal(reasoner.answer("Jupiter", { minConfidence: 0.2 }).ok, false);
});

test("reasoner performs bounded multi-hop inference over explicitly linked facts", () => {
  const store = new KnowledgeStore();
  const first = store.add({ subject: "Delhi", predicate: "is capital of", object: "India", source: "reference", confidence: 0.9 });
  const second = store.add({ subject: "India", predicate: "is in", object: "Asia", source: "atlas", confidence: 0.85 });
  const third = store.add({ subject: "Asia", predicate: "contains", object: "many countries", source: "atlas", confidence: 0.8 });
  store.link(first.id, second.id, "entity bridge");
  store.link(second.id, third.id, "entity bridge");
  const reasoner = new Reasoner(store);
  const oneHop = reasoner.infer("Delhi", { maxHops: 1 });
  assert.equal(oneHop.inferenceCount, 1);
  assert.equal(oneHop.inferences[0].record.id, second.id);
  const twoHops = reasoner.infer("Delhi", { maxHops: 2 });
  assert.equal(twoHops.inferenceCount, 2);
  assert.deepEqual(twoHops.inferences[1].path, [first.id, second.id, third.id]);
  assert.throws(() => reasoner.infer("Delhi", { maxHops: 5 }), /maxHops/);
});

test("multi-hop inference respects confidence and source filters", () => {
  const store = new KnowledgeStore();
  const start = store.add({ subject: "A", predicate: "links", object: "B", source: "base", confidence: 0.9 });
  const next = store.add({ subject: "B", predicate: "links", object: "C", source: "other", confidence: 0.4 });
  store.link(start.id, next.id, "connected");
  const result = new Reasoner(store).infer("A", { maxHops: 2, minConfidence: 0.8, source: "base" });
  assert.equal(result.inferenceCount, 0);
});
