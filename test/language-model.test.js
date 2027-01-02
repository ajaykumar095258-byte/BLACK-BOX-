import test from "node:test";
import assert from "node:assert/strict";
import { BlackboxLanguageModel } from "../src/core/language-model.js";

test("language model learns next-token transitions from local text", () => {
  const model = new BlackboxLanguageModel();
  const stats = model.train(["blackbox learns language", "blackbox learns patterns"]);
  assert.equal(stats.trained, true);
  assert.equal(stats.documentCount, 2);
  assert.ok(stats.vocabularySize >= 4);
  const result = model.generate("blackbox", { maxTokens: 2, seed: 7 });
  assert.equal(result.generatedTokens, 2);
  assert.match(result.text, /^blackbox learns/);
  assert.equal(result.experimental, true);
});

test("language model generation is deterministic for a fixed seed", () => {
  const model = new BlackboxLanguageModel();
  model.train(["one two three", "one two four", "one five"]);
  assert.deepEqual(model.generate("one", { maxTokens: 5, seed: 23 }), model.generate("one", { maxTokens: 5, seed: 23 }));
});

test("language model checkpoint restores learned transitions", () => {
  const model = new BlackboxLanguageModel();
  model.train(["hello world", "hello there"]);
  const restored = new BlackboxLanguageModel();
  restored.restore(model.snapshot());
  assert.deepEqual(restored.stats(), model.stats());
  assert.deepEqual(restored.generate("hello", { maxTokens: 1, seed: 2 }), model.generate("hello", { maxTokens: 1, seed: 2 }));
});

test("language model validates training and generation input", () => {
  const model = new BlackboxLanguageModel();
  assert.throws(() => model.train([]), /non-empty array/);
  assert.throws(() => model.generate("hello"), /not been trained/);
  model.train(["hello world"]);
  assert.throws(() => model.generate("hello", { maxTokens: 201 }), /1 to 200/);
  assert.throws(() => model.restore({ version: 99 }), /invalid language-model checkpoint/);
});
