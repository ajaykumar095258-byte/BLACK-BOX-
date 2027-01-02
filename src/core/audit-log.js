import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export class KnowledgeAuditLog {
  #events = [];
  #nextId = 1;

  append({ action, recordIds = [], summary = {} } = {}) {
    if (typeof action !== "string" || !action.trim()) throw new TypeError("audit action is required");
    if (!Array.isArray(recordIds) || recordIds.some(id => typeof id !== "string" || !id)) throw new TypeError("recordIds must be an array of non-empty strings");
    if (!summary || typeof summary !== "object" || Array.isArray(summary)) throw new TypeError("summary must be an object");
    const event = Object.freeze({ id: String(this.#nextId++).padStart(12, "0"), action: action.trim(), recordIds: [...new Set(recordIds)], summary: structuredClone(summary), timestamp: new Date().toISOString() });
    this.#events.push(event);
    return structuredClone(event);
  }

  list({ recordId, action, limit = 100, offset = 0 } = {}) {
    let events = this.#events;
    if (recordId !== undefined) events = events.filter(event => event.recordIds.includes(String(recordId)));
    if (action !== undefined) events = events.filter(event => event.action === action);
    const start = Number.isInteger(offset) && offset > 0 ? offset : 0;
    const count = Number.isInteger(limit) ? Math.max(0, Math.min(500, limit)) : 100;
    return events.slice(start, start + count).reverse().map(event => structuredClone(event));
  }

  snapshot() { return { version: 1, events: this.#events.map(event => structuredClone(event)) }; }

  restore(snapshot) {
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.events)) throw new Error("invalid audit snapshot");
    const ids = new Set();
    let previousTime = "";
    for (const event of snapshot.events) {
      if (!event || typeof event.id !== "string" || ids.has(event.id) || typeof event.action !== "string" || !event.action.trim() || !Array.isArray(event.recordIds) || event.recordIds.some(id => typeof id !== "string") || !event.summary || typeof event.summary !== "object" || Array.isArray(event.summary) || typeof event.timestamp !== "string" || !Number.isFinite(Date.parse(event.timestamp))) throw new Error("invalid audit event");
      if (previousTime && event.timestamp < previousTime) throw new Error("audit events must be chronological");
      ids.add(event.id);
      previousTime = event.timestamp;
    }
    this.#events = snapshot.events.map(event => Object.freeze(structuredClone(event)));
    this.#nextId = this.#events.reduce((max, event) => Math.max(max, Number(event.id) || 0), 0) + 1;
    return { events: this.#events.length };
  }

  async load(filePath) {
    try { this.restore(JSON.parse(await readFile(filePath, "utf8"))); return { loaded: true, events: this.#events.length }; }
    catch (error) { if (error.code === "ENOENT") return { loaded: false, events: 0 }; throw new Error("audit log could not be loaded: " + error.message); }
  }

  async save(filePath) {
    await mkdir(dirname(filePath), { recursive: true });
    const temporary = filePath + ".tmp";
    await writeFile(temporary, JSON.stringify(this.snapshot(), null, 2), "utf8");
    await rename(temporary, filePath);
    return { events: this.#events.length };
  }
}
