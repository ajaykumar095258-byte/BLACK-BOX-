import test from "node:test";
import assert from "node:assert/strict";
import { ChatEngine } from "../src/core/chat-engine.js";
import { LanguageModelClient } from "../src/core/language-model-client.js";

const reasoner = {
  answer: () => ({ ok: false }),
  calculate: () => ({ value: 0 })
};

test("local Transformer is opt-in and disabled without a checkpoint", () => {
  const client = new LanguageModelClient({ checkpoint: "" });
  assert.equal(client.enabled, false);
});

test("chat uses local Transformer only when knowledge retrieval has no answer", async () => {
  const calls = [];
  const client = {
    enabled: true,
    async generate(prompt) {
      calls.push(prompt);
      return "A locally generated answer.";
    }
  };
  const chat = new ChatEngine(reasoner, client);
  const result = await chat.replyWithModel({ message: "Explain a new topic" });
  assert.equal(result.message, "A locally generated answer.");
  assert.equal(result.modelUsed, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /User: Explain a new topic/);
});

test("local inference failure preserves the safe knowledge fallback", async () => {
  const chat = new ChatEngine(reasoner, {
    enabled: true,
    async generate() { throw new Error("checkpoint unavailable"); }
  });
  const result = await chat.replyWithModel({ message: "Explain a new topic" });
  assert.equal(result.modelUsed, false);
  assert.match(result.message, /not have enough verified knowledge/);
});

test("deterministic arithmetic bypasses local generation", async () => {
  let called = false;
  const chat = new ChatEngine(reasoner, {
    enabled: true,
    async generate() { called = true; return "wrong"; }
  });
  const result = await chat.replyWithModel({ message: "calculate 2 + 2" });
  assert.equal(result.message, "Result: 0");
  assert.equal(result.modelUsed, false);
  assert.equal(called, false);
});
