import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ConversationMemory } from "../src/core/conversation-memory.js";
import { ConversationMemoryPersistence } from "../src/core/conversation-memory-persistence.js";

test("conversation memory persists across runtime restarts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "blackbox-memory-"));
  const file = join(directory, "memory.json");
  try {
    const first = new ConversationMemory();
    first.remember({ key: "project", value: "BLACKBOX", sessionId: "session-a" });
    const persistence = new ConversationMemoryPersistence(file);
    await persistence.save(first);
    const restarted = new ConversationMemory();
    assert.equal((await new ConversationMemoryPersistence(file).load(restarted)).loaded, true);
    assert.equal(restarted.recall("project", "session-a").value, "BLACKBOX");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("missing memory file starts empty", async () => {
  const directory = await mkdtemp(join(tmpdir(), "blackbox-memory-"));
  try {
    const memory = new ConversationMemory();
    assert.deepEqual(await new ConversationMemoryPersistence(join(directory, "missing.json")).load(memory), { loaded: false, items: 0, sessions: 0 });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
