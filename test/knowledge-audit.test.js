import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KnowledgeAuditLog } from "../src/core/audit-log.js";

test("audit log appends immutable events and filters record history", () => {
  const log = new KnowledgeAuditLog();
  const first = log.append({ action: "create", recordIds: ["a"], summary: { source: "manual" } });
  log.append({ action: "update", recordIds: ["a", "b"], summary: { fields: ["object"] } });
  assert.equal(log.list({ recordId: "a" }).length, 2);
  assert.equal(log.list({ recordId: "b" }).length, 1);
  assert.equal(log.list({ action: "create" })[0].id, first.id);
  first.summary.source = "tampered";
  assert.equal(log.list()[1].summary.source, "manual");
});

test("audit snapshot restores events and continues unique IDs", () => {
  const log = new KnowledgeAuditLog();
  log.append({ action: "create", recordIds: ["a"] });
  const restored = new KnowledgeAuditLog();
  restored.restore(log.snapshot());
  const next = restored.append({ action: "delete", recordIds: ["a"] });
  assert.equal(next.id, "000000000002");
  assert.equal(restored.list().length, 2);
});

test("invalid audit snapshots are rejected without accepting malformed events", () => {
  const log = new KnowledgeAuditLog();
  assert.throws(() => log.restore({ version: 1, events: [{ id: "x", action: "create", recordIds: [], summary: {}, timestamp: "bad" }] }), /invalid audit event/);
});

test("audit log persists atomically and reloads", async () => {
  const dir = await mkdtemp(join(tmpdir(), "blackbox-audit-"));
  const path = join(dir, "audit.json");
  try {
    const log = new KnowledgeAuditLog();
    log.append({ action: "create", recordIds: ["r1"] });
    await log.save(path);
    const loaded = new KnowledgeAuditLog();
    assert.deepEqual(await loaded.load(path), { loaded: true, events: 1 });
    assert.equal(loaded.list({ recordId: "r1" })[0].action, "create");
    assert.match(await readFile(path, "utf8"), /"version": 1/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
