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

test("restored chat keeps its evidence-backed topic for follow-up questions", async () => {
  const directory = await mkdtemp(join(tmpdir(), "blackbox-context-"));
  const filePath = join(directory, "chats.json");
  try {
    const store = new KnowledgeStore();
    store.add({ subject: "Delhi", predicate: "is the capital of", object: "India", source: "reference", confidence: 0.9 });
    store.add({ subject: "Delhi", predicate: "has a population recorded as", object: "a value in the census", source: "reference", confidence: 0.8 });
    const createChat = () => new ChatEngine(new Reasoner(store));
    const firstRuntime = createChat();
    const first = firstRuntime.reply({ message: "Tell me about Delhi" });
    await new ChatSessionPersistence(filePath).save(firstRuntime);

    const restartedRuntime = createChat();
    await new ChatSessionPersistence(filePath).load(restartedRuntime);
    const followUp = restartedRuntime.reply({ sessionId: first.sessionId, message: "what about its population?" });
    assert.match(followUp.message, /Delhi/);
    assert.match(followUp.message, /population/i);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
