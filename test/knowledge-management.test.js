import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";

test("update keeps identity, refreshes fingerprint and preserves relationships", () => {
  const store = new KnowledgeStore();
  const a = store.add({subject:"Earth",predicate:"is",object:"terrestrial planet"});
  const b = store.add({subject:"Solar system",predicate:"contains",object:"Earth"});
  store.link(a.id,b.id,"related");
  const updated = store.update(a.id,{object:"terrestrial planet",confidence:0.8});
  assert.equal(updated.id,a.id);
  assert.equal(updated.object,"terrestrial planet");
  assert.equal(updated.confidence,0.8);
  assert.equal(store.search("terrestrial")[0].id,a.id);
  assert.equal(store.related(a.id).length,1);
  assert.equal(store.add({subject:"Earth",predicate:"is",object:"terrestrial planet"}).duplicate,true);
  assert.equal(store.add({subject:"Earth",predicate:"is",object:"planet"}).duplicate,false);
});

test("update rejects duplicate collisions without changing the original record", () => {
  const store = new KnowledgeStore();
  const a = store.add({subject:"A",predicate:"is",object:"one"});
  store.add({subject:"B",predicate:"is",object:"two"});
  assert.throws(()=>store.update(a.id,{subject:"B",predicate:"is",object:"two"}),/duplicate/);
  assert.equal(store.get(a.id).subject,"A");
  assert.equal(store.search("A")[0].id,a.id);
});

test("delete removes fingerprint and all connected relationships", () => {
  const store = new KnowledgeStore();
  const a = store.add({subject:"A",predicate:"is",object:"one"});
  const b = store.add({subject:"B",predicate:"is",object:"two"});
  const c = store.add({subject:"C",predicate:"is",object:"three"});
  store.link(a.id,b.id);
  store.link(c.id,a.id);
  assert.deepEqual(store.delete(a.id),{id:a.id,relationshipsDeleted:2});
  assert.equal(store.get(a.id),null);
  assert.equal(store.related(b.id).length,0);
  assert.equal(store.add({subject:"A",predicate:"is",object:"one"}).duplicate,false);
  assert.equal(store.delete(a.id),null);
});
