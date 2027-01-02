import test from "node:test";
import assert from "node:assert/strict";
import { LanguageModelClient } from "../src/core/language-model-client.js";

test("disabled language runtime returns null without launching Python", async () => {
  let launched = false;
  const client = new LanguageModelClient({ runner: async () => { launched = true; } });
  assert.equal(client.enabled, false);
  assert.equal(await client.generate("hello"), null);
  assert.equal(launched, false);
});

test("language runtime passes bounded generation settings and returns clean output", async () => {
  let call;
  const client = new LanguageModelClient({
    checkpoint: "data/model.pt",
    python: "python3",
    maxNewTokens: 24,
    runner: async (...args) => { call = args; return { stdout: "  learned text\n" }; }
  });
  assert.equal(await client.generate("hello", { temperature: 0.5, topK: 12, seed: 9 }), "learned text");
  assert.equal(call[0], "python3");
  assert.equal(call[1][0], "language-model/generate.py");
  assert.equal(call[1][call[1].indexOf("--max-new-tokens") + 1], "24");
  assert.equal(call[1][call[1].indexOf("--temperature") + 1], "0.5");
  assert.equal(call[1][call[1].indexOf("--top-k") + 1], "12");
  assert.equal(call[1][call[1].indexOf("--seed") + 1], "9");
  assert.equal(call[2].timeout, 30000);
});

test("language runtime exposes safe status without checkpoint path", () => {
  const client = new LanguageModelClient({ checkpoint: "/private/model.pt" });
  assert.deepEqual(client.status(), {
    enabled: true, runtime: "python-cpu", checkpointConfigured: true,
    maxNewTokens: 160, timeoutMs: 30000
  });
  assert.equal(JSON.stringify(client.status()).includes("/private"), false);
});

test("language runtime validates configuration and request settings", async () => {
  assert.throws(() => new LanguageModelClient({ maxNewTokens: 513 }), /between 1 and 512/);
  assert.throws(() => new LanguageModelClient({ timeoutMs: 0 }), /positive integer/);
  const client = new LanguageModelClient({ checkpoint: "model.pt", runner: async () => ({ stdout: "" }) });
  await assert.rejects(client.generate(" "), /prompt is required/);
  await assert.rejects(client.generate("hello", { temperature: 0 }), /positive finite number/);
  await assert.rejects(client.generate("hello", { maxNewTokens: 0 }), /between 1 and 512/);
});
