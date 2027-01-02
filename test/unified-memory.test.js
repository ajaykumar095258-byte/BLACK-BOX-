import test from "node:test";
import assert from "node:assert/strict";
import { UnifiedAICore } from "../src/core/unified-ai-core.js";
import { ConversationMemory } from "../src/core/conversation-memory.js";

test("unified core routes memory remember, recall, search and forget", async () => {
  const memory = new ConversationMemory();
  const core = new UnifiedAICore({
    chat: { replyWithModel: async () => ({}) },
    reasoner: { answer: () => ({}), calculate: () => ({}) },
    media: { capabilities: () => ({ video: { reason: "not ready" } }) },
    imageGenerator: { generate: async () => ({}) },
    knowledgeStore: { stats: () => ({ records: 0 }) },
    memory
  });
  await core.execute({ task: "memory", action: "remember", key: "topic", value: "Knowledge", sessionId: "s1" });
  assert.equal((await core.execute({ task: "memory", action: "recall", key: "topic", sessionId: "s1" })).result.value, "Knowledge");
  assert.equal((await core.execute({ task: "memory", action: "search", query: "know" })).result.length, 1);
  assert.deepEqual((await core.execute({ task: "memory", action: "forget", key: "topic", sessionId: "s1" })).result, { deleted: true });
  assert.equal(core.status().engines.memory.items, 0);
});
