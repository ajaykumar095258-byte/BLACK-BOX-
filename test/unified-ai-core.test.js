import test from "node:test";
import assert from "node:assert/strict";
import { UnifiedAICore } from "../src/core/unified-ai-core.js";

const makeCore = () => {
  const calls = [];
  const chat = { languageModel: { enabled: true }, async replyWithModel(input) { calls.push(["chat", input]); return { message: "hello" }; } };
  const reasoner = { answer(query, filters) { calls.push(["reason", query]); return { ok: true, answer: "fact" }; }, calculate(expression) { return { expression, value: 4 }; } };
  const media = { capabilities: () => ({ video: { reason: "video engine not implemented" } }) };
  const imageGenerator = { async generate(prompt) { return { prompt, imageUrl: "/generated/test.png" }; } };
  const knowledgeStore = { stats: () => ({ records: 3 }) };
  return { core: new UnifiedAICore({ chat, reasoner, media, imageGenerator, knowledgeStore }), calls };
};

test("Unified AI Core routes chat and preserves session input", async () => {
  const { core, calls } = makeCore();
  const output = await core.execute({ message: "hello", sessionId: "s1" });
  assert.equal(output.task, "chat");
  assert.deepEqual(calls[0], ["chat", { message: "hello", sessionId: "s1" }]);
});

test("Unified AI Core routes explicit reasoning and calculation tasks", async () => {
  const { core, calls } = makeCore();
  assert.equal((await core.execute({ task: "reason", query: "known fact" })).result.answer, "fact");
  assert.equal((await core.execute({ task: "calculate", expression: "2 + 2" })).result.value, 4);
  assert.equal(calls[0][0], "reason");
});

test("Unified AI Core routes image and reports unsupported video honestly", async () => {
  const { core } = makeCore();
  assert.equal((await core.execute({ task: "image", prompt: "forest" })).result.imageUrl, "/generated/test.png");
  const video = await core.execute({ task: "video", prompt: "forest" });
  assert.equal(video.result.available, false);
  assert.equal(video.result.status, "not-implemented");
});

test("Unified AI Core status reports connected engines and current capabilities", () => {
  const { core } = makeCore();
  const status = core.status();
  assert.equal(status.engines.chat.localLanguageModel, true);
  assert.equal(status.engines.knowledge.records, 3);
});

test("Unified AI Core rejects unknown tasks and missing required input", async () => {
  const { core } = makeCore();
  assert.throws(() => core.route({ task: "unknown" }), /unsupported task/);
  await assert.rejects(core.execute({ task: "reason" }), /query is required/);
});
