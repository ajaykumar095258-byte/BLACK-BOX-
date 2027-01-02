import { randomUUID } from "node:crypto";

export class ChatEngine {
  #sessions = new Map();
  constructor(reasoner, languageModel = null) { this.reasoner = reasoner; this.languageModel = languageModel; }

  #resolveContext(text, priorMessages = []) {
    const followUp = /^(?:and\b|also\b|what about\b|how about\b|what is its\b|what are its\b|where is it\b|when did it\b|why is it\b|tell me more\b|explain more\b|more about\b)/i.test(text.trim());
    if (!followUp) return text;
    const previousAssistant = [...priorMessages].reverse().find(item => item.role === "assistant" && /^(.+?)\s+—/m.test(item.content));
    const topic = previousAssistant?.content.match(/^(.+?)\s+—/m)?.[1]?.trim();
    if (!topic || topic.length > 100) return text;
    if (/^(?:tell me more|explain more|more about)/i.test(text.trim())) return topic;
    return topic + " " + text.trim().replace(/^(?:and\s+|also\s+|what about\s+|how about\s+|what is its\s+|what are its\s+|where is it\s+|when did it\s+|why is it\s+)/i, "");
  }

  #composeResponse(text, priorMessages = []) {
    text = this.#resolveContext(text, priorMessages);
    const previousUser = [...priorMessages].reverse().find(item => item.role === "user");
    if (/^(hi|hello|hey|namaste)\b/i.test(text)) {
      return "Hello! I am BLACKBOX. I can currently search stored knowledge and solve basic arithmetic. My learning and reasoning capabilities are still being developed.";
    }
    const math = text.match(/^(?:calculate|solve)\s+(.+)$/i);
    if (math) {
      try { return "Result: " + this.reasoner.calculate(math[1]).value; }
      catch { return "I could not safely evaluate that expression. Please check the numbers and operators."; }
    }
    if (/^(what did i ask|what was my last question|repeat my last question)\??$/i.test(text)) {
      return previousUser ? "Your previous question was: " + previousUser.content : "There is no earlier question in this session.";
    }
    if (/^(what did you say|repeat that|say that again)\??$/i.test(text)) {
      const previousAssistant = [...priorMessages].reverse().find(item => item.role === "assistant");
      return previousAssistant ? previousAssistant.content : "I have not answered anything earlier in this session.";
    }
    const result = this.reasoner.answer(text);
    return result.ok
      ? result.answer
      : "I do not have enough verified knowledge stored to answer that yet. Add a sourced fact to the knowledge store and I can retrieve it.";
  }

  reply({ sessionId, message } = {}) {
    if (typeof message !== "string" || !message.trim()) throw new TypeError("message is required");
    const text = message.trim().slice(0, 4000);
    const id = sessionId || randomUUID();
    let session = this.#sessions.get(id);
    if (!session) {
      session = { id, messages: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      this.#sessions.set(id, session);
    }
    const response = this.#composeResponse(text, session.messages);
    const now = new Date().toISOString();
    session.messages.push({ role: "user", content: text, createdAt: now }, { role: "assistant", content: response, createdAt: now });
    if (session.messages.length > 40) session.messages.splice(0, session.messages.length - 40);
    session.updatedAt = now;
    return { sessionId: id, message: response, history: session.messages.map(m => ({ ...m })) };
  }

  async replyWithModel({ sessionId, message } = {}) {
    if (typeof message !== "string" || !message.trim()) throw new TypeError("message is required");
    const text = message.trim().slice(0, 4000);
    const id = sessionId || randomUUID();
    let session = this.#sessions.get(id);
    if (!session) {
      session = { id, messages: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      this.#sessions.set(id, session);
    }
    let response = this.#composeResponse(text, session.messages);
    const fallback = "I do not have enough verified knowledge stored to answer that yet. Add a sourced fact to the knowledge store and I can retrieve it.";
    let modelUsed = false;
    if (response === fallback && this.languageModel?.enabled) {
      try {
        const prompt = session.messages.slice(-12).map(item => (item.role === "user" ? "User: " : "BLACKBOX: ") + item.content).concat("User: " + this.#resolveContext(text, session.messages), "BLACKBOX:").join("\n");
        const generated = await this.languageModel.generate(prompt);
        if (generated) {
          response = generated;
          modelUsed = true;
        }
      } catch {
        // Keep the verified-knowledge fallback if local inference is unavailable.
      }
    }
    const now = new Date().toISOString();
    session.messages.push({ role: "user", content: text, createdAt: now }, { role: "assistant", content: response, createdAt: now, ...(modelUsed ? { inference: "local-transformer-experimental" } : {}) });
    if (session.messages.length > 40) session.messages.splice(0, session.messages.length - 40);
    session.updatedAt = now;
    return { sessionId: id, message: response, modelUsed, history: session.messages.map(m => ({ ...m })) };
  }

  history(sessionId) {
    const session = this.#sessions.get(String(sessionId));
    return session ? { sessionId: session.id, history: session.messages.map(m => ({ ...m })) } : null;
  }

  listSessions() {
    return [...this.#sessions.values()]
      .map(session => ({
        sessionId: session.id,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        messageCount: session.messages.length,
        preview: session.messages.at(-1)?.content.slice(0, 100) || "Empty conversation"
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  editUserMessage(sessionId, index, content) {
    const session = this.#sessions.get(String(sessionId));
    if (!session) throw new Error("chat session not found");
    if (!Number.isInteger(index) || index < 0 || index >= session.messages.length) throw new RangeError("message index is invalid");
    if (typeof content !== "string" || !content.trim() || content.length > 4000) throw new TypeError("edited message must contain 1 to 4000 characters");
    const message = session.messages[index];
    if (message.role !== "user") throw new TypeError("only user messages can be edited");
    message.content = content.trim();
    message.editedAt = new Date().toISOString();
    const response = this.#composeResponse(message.content, session.messages.slice(0, index));
    const next = session.messages[index + 1];
    const now = new Date().toISOString();
    if (next?.role === "assistant") {
      next.content = response;
      next.createdAt = now;
      next.regeneratedAt = now;
    } else {
      session.messages.splice(index + 1, 0, { role: "assistant", content: response, createdAt: now });
    }
    session.updatedAt = now;
    return this.history(sessionId);
  }

  deleteMessage(sessionId, index) {
    const session = this.#sessions.get(String(sessionId));
    if (!session) throw new Error("chat session not found");
    if (!Number.isInteger(index) || index < 0 || index >= session.messages.length) throw new RangeError("message index is invalid");
    const removed = session.messages.splice(index, 1)[0];
    if (removed.role === "user" && session.messages[index]?.role === "assistant") session.messages.splice(index, 1);
    session.updatedAt = new Date().toISOString();
    return this.history(sessionId);
  }

  deleteSession(sessionId) {
    return this.#sessions.delete(String(sessionId));
  }

  regenerate(sessionId) {
    const session = this.#sessions.get(String(sessionId));
    if (!session) throw new Error("chat session not found");
    const index = session.messages.map(m => m.role).lastIndexOf("user");
    if (index < 0) throw new Error("there is no user message to regenerate");
    const response = this.#composeResponse(session.messages[index].content, session.messages.slice(0, index));
    const now = new Date().toISOString();
    const next = session.messages[index + 1];
    if (next?.role === "assistant") {
      next.content = response;
      next.createdAt = now;
      next.regeneratedAt = now;
    } else {
      session.messages.splice(index + 1, 0, { role: "assistant", content: response, createdAt: now });
    }
    session.updatedAt = now;
    return this.history(sessionId);
  }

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
