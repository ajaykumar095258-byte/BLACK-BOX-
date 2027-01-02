import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { KnowledgeVerifier } from "../src/core/knowledge-verifier.js";
import { LearningIngest } from "../src/core/learning-ingest.js";

test("bulk learning adds records, resolves duplicates and creates indexed relationships", () => {
  const store = new KnowledgeStore();
  const ingest = new LearningIngest(store, new KnowledgeVerifier(store));
  const result = ingest.bulk([
    {subject:"Earth",predicate:"is",object:"planet",source:"bulk"},
    {subject:"Mars",predicate:"is",object:"planet",source:"bulk"},
    {subject:"Earth",predicate:"is",object:"planet",source:"archive"}
  ], [{from:0,to:1,relation:"neighbor"}]);
  assert.equal(result.accepted,3);
  assert.equal(result.newRecords,2);
  assert.equal(result.duplicates,1);
  assert.equal(result.relationshipsCreated,1);
  assert.equal(store.stats().relationships,1);
  assert.equal(store.get(result.records[0].id).sources.includes("archive"),true);
});

test("bulk validation rejects malformed records or links before mutating knowledge", () => {
  const store = new KnowledgeStore();
  const ingest = new LearningIngest(store, new KnowledgeVerifier(store));
  assert.throws(()=>ingest.bulk([{subject:"A",predicate:"is",object:"one",source:"test"}],[{from:0,to:4,relation:"bad"}]),/valid from\/to/);
  assert.equal(store.stats().records,0);
  assert.equal(store.stats().relationships,0);
  assert.throws(()=>ingest.bulk([{subject:"",predicate:"is",object:"one",source:"test"}]),/each record needs/);
  assert.equal(store.stats().records,0);
});

test("bulk limits record and relationship counts", () => {
  const store = new KnowledgeStore();
  const ingest = new LearningIngest(store, new KnowledgeVerifier(store));
  assert.throws(()=>ingest.bulk(Array.from({length:501},()=>({subject:"x",predicate:"y",object:"z",source:"test"}))),/between 1 and 500/);
  assert.equal(store.stats().records,0);
});

test("bulk evidence validation rejects invalid entries before any records are added", () => {
  const store = new KnowledgeStore();
  const ingest = new LearningIngest(store, new KnowledgeVerifier(store));
  assert.throws(() => ingest.bulk([
    { subject: "A", predicate: "is", object: "valid", source: "test" },
    { subject: "B", predicate: "is", object: "invalid", source: "test", evidence: [{ source: "bad", url: "javascript:alert(1)" }] }
  ]), /HTTP or HTTPS/);
  assert.equal(store.stats().records, 0);
});
