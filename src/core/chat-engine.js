import { randomUUID } from "node:crypto";

export class ChatEngine {
  #sessions = new Map();
  constructor(reasoner) { this.reasoner = reasoner; }
  reply({ sessionId, message } = {}) {
    if (typeof message !== "string" || !message.trim()) throw new TypeError("message is required");
    const text = message.trim().slice(0, 4000);
    const id = sessionId || randomUUID();
    let session = this.#sessions.get(id);
    if (!session) { session = { id, messages: [], createdAt: new Date().toISOString() }; this.#sessions.set(id, session); }
    let response;
    const math = text.match(/^(?:calculate|solve)\s+(.+)$/i) || text.match(/^(\d[\d\s().+\-*/]*\d|\d+)$/);
    if (math) { try { response = "Result: " + this.reasoner.calculate(math[1]).value; } catch { response = "I could not safely evaluate that expression. Please check the numbers and operators."; } }
    else if (/^(hi|hello|hey|namaste)\b/i.test(text)) response = "Hello! I am BLACKBOX. I can currently search stored knowledge and solve basic arithmetic. My learning and reasoning capabilities are still being developed.";
    else { const result = this.reasoner.answer(text); response = result.ok ? result.answer : "I do not have enough verified knowledge stored to answer that yet. Add a sourced fact to the knowledge store and I can retrieve it."; }
    session.messages.push({ role: "user", content: text, createdAt: new Date().toISOString() }, { role: "assistant", content: response, createdAt: new Date().toISOString() });
    if (session.messages.length > 40) session.messages.splice(0, session.messages.length - 40);
    return { sessionId: id, message: response, history: session.messages.map(m => ({ ...m })) };
  }
  history(sessionId) { const session = this.#sessions.get(String(sessionId)); return session ? { sessionId: session.id, history: session.messages.map(m => ({ ...m })) } : null; }
}