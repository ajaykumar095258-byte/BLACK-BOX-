const normalize = value => String(value ?? "").trim().replace(/\s+/g, " ");

export class ConversationMemory {
  #items = new Map();
  constructor({ maxItems = 500, maxValueLength = 2000 } = {}) {
    if (!Number.isInteger(maxItems) || maxItems < 1 || maxItems > 10000) throw new RangeError("maxItems must be from 1 to 10000");
    if (!Number.isInteger(maxValueLength) || maxValueLength < 1 || maxValueLength > 10000) throw new RangeError("maxValueLength must be from 1 to 10000");
    this.maxItems = maxItems;
    this.maxValueLength = maxValueLength;
  }
  remember({ key, value, sessionId = "global", source = "user" } = {}) {
    key = normalize(key); value = normalize(value); sessionId = normalize(sessionId) || "global"; source = normalize(source) || "unknown";
    if (!key || key.length > 120) throw new TypeError("memory key must contain 1 to 120 characters");
    if (!value || value.length > this.maxValueLength) throw new TypeError("memory value is empty or too long");
    const id = sessionId + "::" + key.toLocaleLowerCase();
    const previous = this.#items.get(id);
    if (!previous && this.#items.size >= this.maxItems) throw new RangeError("conversation memory is full");
    const item = { id, key, value, sessionId, source, createdAt: previous?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
    this.#items.set(id, item);
    return structuredClone(item);
  }
  recall(key, sessionId = "global") {
    key = normalize(key); sessionId = normalize(sessionId) || "global";
    const item = this.#items.get(sessionId + "::" + key.toLocaleLowerCase());
    return item ? structuredClone(item) : null;
  }
  search(query = "", { sessionId, limit = 20 } = {}) {
    query = normalize(query).toLocaleLowerCase();
    if (!Number.isInteger(limit) || limit < 0 || limit > 500) throw new RangeError("limit must be from 0 to 500");
    return [...this.#items.values()]
      .filter(item => (sessionId === undefined || item.sessionId === String(sessionId)) &&
        (!query || item.key.toLocaleLowerCase().includes(query) || item.value.toLocaleLowerCase().includes(query)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
      .slice(0, limit).map(item => structuredClone(item));
  }
  forget(key, sessionId = "global") {
    key = normalize(key); sessionId = normalize(sessionId) || "global";
    return this.#items.delete(sessionId + "::" + key.toLocaleLowerCase());
  }
  forgetSession(sessionId) {
    sessionId = String(sessionId);
    let deleted = 0;
    for (const [id, item] of this.#items) if (item.sessionId === sessionId) { this.#items.delete(id); deleted++; }
    return deleted;
  }
  snapshot() { return { version: 1, items: this.search("", { limit: 500 }) }; }
  restore(snapshot) {
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.items) || snapshot.items.length > this.maxItems) throw new Error("invalid conversation memory snapshot");
    const staged = new Map();
    for (const item of snapshot.items) {
      if (!item || typeof item.key !== "string" || typeof item.value !== "string" || typeof item.sessionId !== "string") throw new Error("invalid conversation memory item");
      const key = normalize(item.key), value = normalize(item.value), sessionId = normalize(item.sessionId);
      if (!key || !value || !sessionId || value.length > this.maxValueLength) throw new Error("invalid conversation memory item");
      const id = sessionId + "::" + key.toLocaleLowerCase();
      if (staged.has(id)) throw new Error("duplicate conversation memory key");
      staged.set(id, { id, key, value, sessionId, source: normalize(item.source) || "unknown", createdAt: String(item.createdAt || new Date().toISOString()), updatedAt: String(item.updatedAt || item.createdAt || new Date().toISOString()) });
    }
    this.#items = staged;
    return this.stats();
  }
  stats() { return { items: this.#items.size, sessions: new Set([...this.#items.values()].map(item => item.sessionId)).size }; }
}
