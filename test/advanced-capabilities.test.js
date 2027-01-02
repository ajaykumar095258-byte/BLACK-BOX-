import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { Reasoner } from "../src/core/reasoner.js";
import { ChatEngine } from "../src/core/chat-engine.js";
import { ChatSessionPersistence } from "../src/core/chat-persistence.js";
import { KnowledgeVerifier } from "../src/core/knowledge-verifier.js";
import { LearningIngest } from "../src/core/learning-ingest.js";
import { MediaEngine } from "../src/core/media-engine.js";

test("chat context can recall the previous user question", () => {
  const chat = new ChatEngine(new Reasoner(new KnowledgeStore()));
  const first = chat.reply({ message: "Tell me about Saturn" });
  const second = chat.reply({ sessionId: first.sessionId, message: "What did I ask?" });
  assert.match(second.message, /Tell me about Saturn/);
});

test("chat sessions survive restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "blackbox-chat-"));
  try {
    const path = join(dir, "chats.json");
    const first = new ChatEngine(new Reasoner(new KnowledgeStore()));
    const reply = first.reply({ message: "Hello" });
    await new ChatSessionPersistence(path).save(first);
    const second = new ChatEngine(new Reasoner(new KnowledgeStore()));
    const loaded = await new ChatSessionPersistence(path).load(second);
    assert.equal(loaded.sessions, 1);
    assert.equal(second.history(reply.sessionId).history.length, 2);
    const next = second.reply({ sessionId: reply.sessionId, message: "Repeat that" });
    assert.match(next.message, /Hello! I am BLACKBOX/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("chat persistence serializes consecutive writes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "blackbox-chat-"));
  try {
    const chat = new ChatEngine(new Reasoner(new KnowledgeStore()));
    const persistence = new ChatSessionPersistence(join(dir, "chats.json"));
    chat.reply({ message: "first" });
    const one = persistence.save(chat);
    chat.reply({ message: "second" });
    const two = persistence.save(chat);
    await Promise.all([one, two]);
    const restored = new ChatEngine(new Reasoner(new KnowledgeStore()));
    await persistence.load(restored);
    assert.equal(restored.stats().messages, 4);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("knowledge verifier flags conflicting claims", () => {
  const store = new KnowledgeStore();
  const verifier = new KnowledgeVerifier(store);
  const first = store.add({ subject: "Planet X", predicate: "has status", object: "confirmed", source: "source-a" });
  store.add({ subject: "Planet X", predicate: "has status", object: "unconfirmed", source: "source-b" });
  assert.equal(verifier.inspect(first).status, "conflict");
  assert.equal(verifier.inspect(first).conflicts.length, 1);
});

test("knowledge verifier distinguishes corroboration from a single source", () => {
  const store = new KnowledgeStore();
  const verifier = new KnowledgeVerifier(store);
  const item = store.add({ subject: "Water", predicate: "formula", object: "H2O", source: "book-a" });
  assert.equal(verifier.inspect(item).status, "unconfirmed");
  store.add({ subject: "Water", predicate: "formula", object: "H2O", source: "book-b" });
  assert.equal(verifier.inspect(store.get(item.id)).status, "corroborated");
});

test("learning ingestion validates a batch and records provenance", () => {
  const store = new KnowledgeStore();
  const verifier = new KnowledgeVerifier(store);
  const learning = new LearningIngest(store, verifier);
  const result = learning.ingest([
    { subject: "Mars", predicate: "is", object: "a planet", source: "reference-1" },
    { subject: "Mars", predicate: "is", object: "a planet", source: "reference-2" }
  ]);
  assert.equal(result.accepted, 2);
  assert.equal(result.newRecords, 1);
  assert.equal(result.duplicates, 1);
  assert.equal(store.search("Mars")[0].sources.length, 2);
  assert.throws(() => learning.ingest([{ subject: "bad" }]), /subject, predicate, object and source/);
});

test("reasoner returns a trace for evidence-backed answers", () => {
  const store = new KnowledgeStore();
  store.add({ subject: "Earth", predicate: "is", object: "a planet", source: "reference", confidence: 0.9 });
  const result = new Reasoner(store).explain("Earth");
  assert.equal(result.ok, true);
  assert.equal(result.steps.length, 4);
  assert.equal(result.evidence[0].confidence, 0.9);
});

test("media engine exposes honest capability state and tracks blocked jobs", () => {
  const media = new MediaEngine();
  assert.equal(media.capabilities().image.available, false);
  const job = media.createJob({ type: "image", prompt: "A mountain landscape" });
  assert.equal(job.status, "blocked");
  assert.match(media.get(job.id).message, /Train BLACKBOX RPF v2/);
  assert.throws(() => media.createJob({ type: "audio", prompt: "test" }), /image or video/);
});
