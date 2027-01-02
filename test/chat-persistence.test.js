import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { Reasoner } from "../src/core/reasoner.js";
import { ChatEngine } from "../src/core/chat-engine.js";
import { ChatSessionPersistence } from "../src/core/chat-persistence.js";

test("chat sessions survive a runtime restart and can be deleted persistently", async () => {
  const directory = await mkdtemp(join(tmpdir(), "blackbox-chat-"));
  const filePath = join(directory, "chats.json");
  try {
    const createChat = () => new ChatEngine(new Reasoner(new KnowledgeStore()));
    const firstRuntime = createChat();
    const first = firstRuntime.reply({ message: "calculate 7 * 8" });
    const persistence = new ChatSessionPersistence(filePath);
    await persistence.save(firstRuntime);

    const restartedRuntime = createChat();
    const restartedPersistence = new ChatSessionPersistence(filePath);
    const loaded = await restartedPersistence.load(restartedRuntime);
    assert.equal(loaded.loaded, true);
    assert.equal(loaded.sessions, 1);
    assert.equal(restartedRuntime.history(first.sessionId).history[1].content, "Result: 56");

    restartedRuntime.deleteSession(first.sessionId);
    await restartedPersistence.save(restartedRuntime);
    const finalRuntime = createChat();
    await new ChatSessionPersistence(filePath).load(finalRuntime);
    assert.equal(finalRuntime.stats().sessions, 0);
    assert.deepEqual(JSON.parse(await readFile(filePath, "utf8")).sessions, []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
