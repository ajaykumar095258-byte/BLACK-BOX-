import test from "node:test";
import assert from "node:assert/strict";
import { KnowledgeStore } from "../src/core/knowledge-store.js";
import { Reasoner } from "../src/core/reasoner.js";
import { ChatEngine } from "../src/core/chat-engine.js";
test("chat creates a session and handles greeting", () => { const chat = new ChatEngine(new Reasoner(new KnowledgeStore())); const result = chat.reply({ message: "Hello" }); assert.ok(result.sessionId); assert.match(result.message, /BLACKBOX/); assert.equal(result.history.length, 2); });
test("chat calculates arithmetic and keeps session history", () => { const chat = new ChatEngine(new Reasoner(new KnowledgeStore())); const first = chat.reply({ message: "calculate 9 * (3 + 1)" }); assert.equal(first.message, "Result: 36"); const second = chat.reply({ sessionId: first.sessionId, message: "hello again" }); assert.equal(second.sessionId, first.sessionId); assert.equal(second.history.length, 4); assert.equal(chat.history(first.sessionId).history.length, 4); });
test("chat does not invent unknown knowledge", () => { const chat = new ChatEngine(new Reasoner(new KnowledgeStore())); const result = chat.reply({ message: "Tell me about a fact not in the database" }); assert.match(result.message, /verified knowledge stored/); });