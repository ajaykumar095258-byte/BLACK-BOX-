import test from "node:test";
import assert from "node:assert/strict";
import { ConversationMemory } from "../src/core/conversation-memory.js";

test("conversation memory remembers, updates and recalls session-scoped facts", () => {
  const memory = new ConversationMemory();
  const saved = memory.remember({ key: "preferred language", value: "Hindi", sessionId: "s1" });
  assert.equal(memory.recall("PREFERRED LANGUAGE", "s1").value, "Hindi");
  assert.equal(memory.recall("preferred language", "s2"), null);
  const updated = memory.remember({ key: "preferred language", value: "English", sessionId: "s1" });
  assert.equal(updated.id, saved.id);
  assert.equal(memory.stats().items, 1);
  assert.equal(memory.recall("preferred language", "s1").value, "English");
});

test("conversation memory searches, scopes and deletes entries", () => {
  const memory = new ConversationMemory();
  memory.remember({ key: "project", value: "BLACKBOX", sessionId: "s1" });
  memory.remember({ key: "project", value: "Other", sessionId: "s2" });
  assert.equal(memory.search("black", { sessionId: "s1" }).length, 1);
  assert.equal(memory.forget("project", "s1"), true);
  assert.equal(memory.forgetSession("s2"), 1);
  assert.deepEqual(memory.stats(), { items: 0, sessions: 0 });
});

test("conversation memory snapshot restores and rejects invalid data atomically", () => {
  const memory = new ConversationMemory();
  memory.remember({ key: "topic", value: "Reasoning", sessionId: "s1" });
  const snapshot = memory.snapshot();
  const restored = new ConversationMemory();
  restored.restore(snapshot);
  assert.equal(restored.recall("topic", "s1").value, "Reasoning");
  assert.throws(() => restored.restore({ version: 1, items: [{ key: "bad", value: "", sessionId: "s1" }] }), /invalid conversation memory item/);
  assert.equal(restored.recall("topic", "s1").value, "Reasoning");
});

test("conversation memory enforces capacity and input bounds", () => {
  const memory = new ConversationMemory({ maxItems: 1, maxValueLength: 8 });
  memory.remember({ key: "a", value: "12345678" });
  assert.throws(() => memory.remember({ key: "b", value: "x" }), /full/);
  assert.throws(() => memory.remember({ key: "long", value: "123456789" }), /too long/);
});
