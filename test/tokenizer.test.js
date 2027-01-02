import test from "node:test";
import assert from "node:assert/strict";
import { BlackboxTokenizer } from "../src/core/tokenizer.js";

test("subword tokenizer learns merges and preserves text exactly", () => {
  const tokenizer = new BlackboxTokenizer();
  const stats = tokenizer.train(["blackbox language model", "blackbox language learning", "blackbox model"], { vocabSize: 128 });
  assert.equal(stats.trained, true);
  assert.ok(stats.mergeCount > 0);
  const source = "blackbox language model!";
  assert.equal(tokenizer.decode(tokenizer.encode(source)), source);
});

test("tokenizer checkpoint restores identical encoding", () => {
  const tokenizer = new BlackboxTokenizer();
  tokenizer.train(["hello there", "hello world", "hello again"]);
  const restored = new BlackboxTokenizer();
  restored.restore(tokenizer.snapshot());
  assert.deepEqual(restored.encode("hello there"), tokenizer.encode("hello there"));
});

test("tokenizer rejects invalid input and unknown vocabulary", () => {
  const tokenizer = new BlackboxTokenizer();
  assert.throws(() => tokenizer.train([]), /non-empty array/);
  assert.throws(() => tokenizer.encode("unknown"), /does not contain input/);
  tokenizer.train(["known words", "known tokens"]);
  assert.throws(() => tokenizer.decode([999]), /outside the vocabulary/);
  assert.throws(() => tokenizer.restore({ version: 9 }), /invalid tokenizer checkpoint/);
});

test("tokenizer handles Hindi and punctuation", () => {
  const tokenizer = new BlackboxTokenizer();
  const source = "नमस्ते दुनिया! BLACKBOX.";
  tokenizer.train([source, "नमस्ते दुनिया"]);
  assert.equal(tokenizer.decode(tokenizer.encode(source)), source);
});
