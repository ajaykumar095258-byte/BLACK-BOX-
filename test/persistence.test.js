import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { KnowledgePersistence } from "../src/core/persistence.js";

test("knowledge persists across store instances", async () => {
  const dir = await mkdtemp(join(tmpdir(), "blackbox-"));
  try {
    const path = join(dir, "knowledge.json");
    const first = new KnowledgeStore();
    const a = first.add({ subject: "Earth", predicate: "is", object: "a planet", source: "test" });
    const b = first.add({ subject: "Solar System", predicate: "contains", object: "Earth", source: "test" });
    first.link(a.id, b.id, "member-of");
    await new KnowledgePersistence(path).save(first);
    const second = new KnowledgeStore();
    const loaded = await new KnowledgePersistence(path).load(second);
    assert.equal(loaded.loaded, true);
    assert.equal(second.get(a.id).object, "a planet");
    assert.equal(second.related(a.id).length, 1);
    assert.equal(second.stats().records, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("missing knowledge file starts with an empty store", async () => {
  const dir = await mkdtemp(join(tmpdir(), "blackbox-"));
  try {
    const store = new KnowledgeStore();
    const result = await new KnowledgePersistence(join(dir, "missing.json")).load(store);
    assert.deepEqual(result, { loaded: false, records: 0 });
  } finally { await rm(dir, { recursive: true, force: true }); }
});
