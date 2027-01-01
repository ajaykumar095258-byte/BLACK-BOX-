import { randomUUID } from "node:crypto";

export class ChatEngine {
  #sessions = new Map();
  constructor(reasoner) { this.reasoner = reasoner; }
  reply({ sessionId, message } = {}) {
    if (typeof message !== "string" || !message.trim()) throw new TypeError("message is required");
    const text = message.trim().slice(0, 4000);
    const id = sessionId || randomUUID();
    let session = this.#sessions.get(id);
    if (!session) { session = { id, messages: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }; this.#sessions.set(id, session); }
    const previousUser = [...session.messages].reverse().find(item => item.role === "user");
    let response;
    const math = text.match(/^(?:calculate|solve)\s+(.+)$/i);
    if (math) { try { response = "Result: " + this.reasoner.calculate(math[1]).value; } catch { response = "I could not safely evaluate that expression. Please check the numbers and operators."; } }
    else if (/^(hi|hello|hey|namaste)\b/i.test(text)) response = "Hello! I am BLACKBOX. I can currently search stored knowledge and solve basic arithmetic. My learning and reasoning capabilities are still being developed.";
    else if (/^(what did i ask|what was my last question|repeat my last question)\??$/i.test(text)) response = previousUser ? "Your previous question was: " + previousUser.content : "There is no earlier question in this session.";
    else if (/^(what did you say|repeat that|say that again)\??$/i.test(text)) {
      const previousAssistant = [...session.messages].reverse().find(item => item.role === "assistant");
      response = previousAssistant ? previousAssistant.content : "I have not answered anything earlier in this session.";
    } else {
      const result = this.reasoner.answer(text);
      response = result.ok ? result.answer : "I do not have enough verified knowledge stored to answer that yet. Add a sourced fact to the knowledge store and I can retrieve it.";
    }
    const now = new Date().toISOString();
    session.messages.push({ role: "user", content: text, createdAt: now }, { role: "assistant", content: response, createdAt: now });
    if (session.messages.length > 40) session.messages.splice(0, session.messages.length - 40);
    session.updatedAt = now;
    return { sessionId: id, message: response, history: session.messages.map(m => ({ ...m })) };
  }
  history(sessionId) { const session = this.#sessions.get(String(sessionId)); return session ? { sessionId: session.id, history: session.messages.map(m => ({ ...m })) } : null; }
  snapshot() { return { version: 1, sessions: [...this.#sessions.values()].map(s => structuredClone(s)) }; }
  restore(snapshot) {
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.sessions)) throw new Error("invalid chat snapshot");
    for (const item of snapshot.sessions) {
      if (!item || typeof item.id !== "string" || !Array.isArray(item.messages) || item.messages.length > 40) throw new Error("invalid chat session");
      const messages = item.messages.filter(m => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string" && typeof m.createdAt === "string");
      if (messages.length !== item.messages.length) throw new Error("invalid chat messages");
      this.#sessions.set(item.id, { id: item.id, createdAt: String(item.createdAt), updatedAt: String(item.updatedAt || item.createdAt), messages: structuredClone(messages) });
    }
  }
  stats() { return { sessions: this.#sessions.size, messages: [...this.#sessions.values()].reduce((n, s) => n + s.messages.length, 0) }; }
}
