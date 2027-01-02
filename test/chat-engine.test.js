import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { Reasoner } from "../src/core/reasoner.js";
import { ChatEngine } from "../src/core/chat-engine.js";
test("chat creates a session and handles greeting", () => { const chat = new ChatEngine(new Reasoner(new KnowledgeStore())); const result = chat.reply({ message: "Hello" }); assert.ok(result.sessionId); assert.match(result.message, /BLACKBOX/); assert.equal(result.history.length, 2); });
test("chat calculates arithmetic and keeps session history", () => { const chat = new ChatEngine(new Reasoner(new KnowledgeStore())); const first = chat.reply({ message: "calculate 9 * (3 + 1)" }); assert.equal(first.message, "Result: 36"); const second = chat.reply({ sessionId: first.sessionId, message: "hello again" }); assert.equal(second.sessionId, first.sessionId); assert.equal(second.history.length, 4); assert.equal(chat.history(first.sessionId).history.length, 4); });
test("chat does not invent unknown knowledge", () => { const chat = new ChatEngine(new Reasoner(new KnowledgeStore())); const result = chat.reply({ message: "Tell me about a fact not in the database" }); assert.match(result.message, /verified knowledge stored/); });
test("chat can edit a user message and regenerate its answer", () => {
  const chat = new ChatEngine(new Reasoner(new KnowledgeStore()));
  const first = chat.reply({ message: "calculate 2 + 2" });
  const edited = chat.editUserMessage(first.sessionId, 0, "calculate 3 * 5");
  assert.equal(edited.history[0].content, "calculate 3 * 5");
  assert.equal(edited.history[1].content, "Result: 15");
  const regenerated = chat.regenerate(first.sessionId);
  assert.equal(regenerated.history[1].content, "Result: 15");
});
test("chat can delete a message pair and delete a session", () => {
  const chat = new ChatEngine(new Reasoner(new KnowledgeStore()));
  const first = chat.reply({ message: "hello" });
  const afterDelete = chat.deleteMessage(first.sessionId, 0);
  assert.equal(afterDelete.history.length, 0);
  assert.equal(chat.deleteSession(first.sessionId), true);
  assert.equal(chat.history(first.sessionId), null);
});

test("chat lists saved sessions with a useful preview", () => {
  const chat = new ChatEngine(new Reasoner(new KnowledgeStore()));
  const first = chat.reply({ message: "hello saved chat" });
  const sessions = chat.listSessions();
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].sessionId, first.sessionId);
  assert.equal(sessions[0].messageCount, 2);
  assert.match(sessions[0].preview, /Hello!/);
});

test("chat resolves follow-up questions using the active conversation topic", () => {
  const store = new KnowledgeStore();
  store.add({ subject: "Delhi", predicate: "is the capital of", object: "India", source: "reference", confidence: 0.9 });
  store.add({ subject: "Delhi", predicate: "has a population recorded as", object: "a value in the census", source: "reference", confidence: 0.8 });
  const chat = new ChatEngine(new Reasoner(store));
  const first = chat.reply({ message: "Tell me about Delhi" });
  assert.match(first.message, /Delhi/);
  const followUp = chat.reply({ sessionId: first.sessionId, message: "what about its population?" });
  assert.match(followUp.message, /population/i);
  assert.match(followUp.message, /Delhi/);
});

test("chat leaves follow-up wording unchanged when there is no known active topic", () => {
  const chat = new ChatEngine(new Reasoner(new KnowledgeStore()));
  const result = chat.reply({ message: "what about its population?" });
  assert.match(result.message, /verified knowledge stored/);
});

test("chat retains the last evidence-backed topic across an unrelated turn", () => {
  const store = new KnowledgeStore();
  store.add({ subject: "Delhi", predicate: "is the capital of", object: "India", source: "reference", confidence: 0.9 });
  store.add({ subject: "Delhi", predicate: "has a population recorded as", object: "a value in the census", source: "reference", confidence: 0.8 });
  const chat = new ChatEngine(new Reasoner(store));
  const first = chat.reply({ message: "Tell me about Delhi" });
  chat.reply({ sessionId: first.sessionId, message: "Tell me about an unknown topic" });
  const followUp = chat.reply({ sessionId: first.sessionId, message: "what about its population?" });
  assert.match(followUp.message, /Delhi/);
  assert.match(followUp.message, /population/i);
});
