import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { KnowledgeVerifier } from "../src/core/knowledge-verifier.js";

test("groups conflicting facts and ranks evidence without dropping alternatives", () => {
  const store = new KnowledgeStore();
  store.add({subject:"Sky",predicate:"color",object:"blue",source:"source-a",confidence:0.7});
  store.add({subject:"Sky",predicate:"color",object:"gray",source:"source-b",confidence:0.9});
  store.add({subject:"Sky",predicate:"color",object:"blue",source:"source-c",confidence:0.8});
  const groups = new KnowledgeVerifier(store).conflictGroups();
  assert.equal(groups.length,1);
  assert.equal(groups[0].evidence.length,2);
  assert.equal(groups[0].evidence[0].object,"blue");
  assert.equal(groups[0].evidence[0].independentSources,2);
  assert.equal(groups[0].status,"unresolved");
});

test("human resolution records selected provenance and preserves competing facts", () => {
  const store = new KnowledgeStore();
  const first = store.add({subject:"Water",predicate:"state",object:"liquid",source:"source-a",confidence:0.8});
  store.add({subject:"Water",predicate:"state",object:"gas",source:"source-b",confidence:0.6});
  const verifier = new KnowledgeVerifier(store);
  const result = verifier.resolve("Water","state",first.id);
  assert.equal(result.resolved,true);
  assert.equal(result.alternativesPreserved,2);
  assert.equal(store.search("Water").length,2);
  assert.ok(store.get(first.id).sources.includes("human-conflict-resolution"));
  assert.equal(verifier.conflictGroups()[0].status,"resolution-recorded");
});

test("resolution rejects unknown groups and records outside the group", () => {
  const store = new KnowledgeStore();
  store.add({subject:"A",predicate:"p",object:"one"});
  const verifier = new KnowledgeVerifier(store);
  assert.throws(() => verifier.resolve("A","p","missing"),/conflict group not found/);
  store.add({subject:"A",predicate:"p",object:"two"});
  store.add({subject:"B",predicate:"p",object:"three"});
  assert.throws(() => verifier.resolve("A","p","000000000003"),/does not belong/);
});

test("does not treat configured multi-valued predicates as conflicts", () => {
  const store = new KnowledgeStore();
  store.add({subject:"Person",predicate:"speaks",object:"English",source:"a"});
  store.add({subject:"Person",predicate:"speaks",object:"Hindi",source:"b"});
  assert.equal(new KnowledgeVerifier(store,{multiValuePredicates:["speaks"]}).conflictGroups().length,0);
});

test("human resolution provenance does not inflate independent evidence", () => {
  const store = new KnowledgeStore();
  const selected = store.add({subject:"Earth",predicate:"shape",object:"round",source:"source-a",confidence:0.8});
  store.add({subject:"Earth",predicate:"shape",object:"flat",source:"source-b",confidence:0.5});
  const verifier = new KnowledgeVerifier(store);
  verifier.resolve("Earth","shape",selected.id);
  const group = verifier.conflictGroups()[0];
  const selectedEvidence = group.evidence.find(item => item.id === selected.id);
  assert.equal(selectedEvidence.independentSources,1);
});
