import { createHash } from "node:crypto";
const normalize = (value) => String(value ?? "").trim().replace(/\s+/g, " ");
const digest = (value) => createHash("sha256").update(value).digest("hex");
export class KnowledgeStore {
  #records = new Map(); #fingerprints = new Map(); #edges = new Map(); #nextId = 1;
  add({ subject, predicate, object, source = "user", confidence = 1 } = {}) {
    subject = normalize(subject); predicate = normalize(predicate); object = normalize(object); source = normalize(source) || "unknown";
    if (!subject || !predicate || !object) throw new TypeError("subject, predicate and object are required");
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new RangeError("confidence must be between 0 and 1");
    const fingerprint = digest([subject, predicate, object].map(x => x.toLocaleLowerCase()).join("\0"));
    const existing = this.#fingerprints.get(fingerprint);
    if (existing) { const record = this.#records.get(existing); if (!record.sources.includes(source)) record.sources.push(source); record.confidence = Math.max(record.confidence, confidence); return { ...structuredClone(record), duplicate: true }; }
    const id = String(this.#nextId++).padStart(12, "0");
    const record = { id, subject, predicate, object, source, sources: [source], confidence, createdAt: new Date().toISOString() };
    this.#records.set(id, record); this.#fingerprints.set(fingerprint, id);
    return { ...structuredClone(record), duplicate: false };
  }
  get(id) { const record = this.#records.get(String(id)); return record ? structuredClone(record) : null; }
  search(query = "") {
    const q = normalize(query).toLocaleLowerCase();
    return [...this.#records.values()].filter(r => !q || [r.subject, r.predicate, r.object].some(v => v.toLocaleLowerCase().includes(q))).map(r => structuredClone(r));
  }
  link(from, to, relation = "related") {
    from = String(from); to = String(to); relation = normalize(relation);
    if (!this.#records.has(from) || !this.#records.has(to)) throw new Error("both knowledge IDs must exist");
    if (!relation) throw new TypeError("relation is required");
    const key = from + ":" + to + ":" + relation; this.#edges.set(key, { from, to, relation }); return { ...this.#edges.get(key) };
  }
  related(id) { id = String(id); return [...this.#edges.values()].filter(e => e.from === id || e.to === id).map(e => ({ ...e })); }
  stats() { return { records: this.#records.size, relationships: this.#edges.size, nextId: this.#nextId }; }
  snapshot() { return { version: 1, records: this.search(), edges: [...this.#edges.values()] }; }
  restore(snapshot) {
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.records) || !Array.isArray(snapshot.edges)) throw new Error("invalid knowledge snapshot");
    const idMap = new Map();
    for (const item of snapshot.records) {
      if (!item || typeof item.id !== "string" || idMap.has(item.id)) throw new Error("invalid or duplicate knowledge record ID");
      const sources = Array.isArray(item.sources) && item.sources.length ? item.sources : [item.source || "unknown"];
      let added;
      for (const source of sources) added = this.add({ subject: item.subject, predicate: item.predicate, object: item.object, source, confidence: item.confidence });
      idMap.set(item.id, added.id);
    }
    for (const edge of snapshot.edges) {
      if (!edge || !idMap.has(String(edge.from)) || !idMap.has(String(edge.to))) throw new Error("knowledge relationship references an unknown record");
      this.link(idMap.get(String(edge.from)), idMap.get(String(edge.to)), edge.relation);
    }
    return this.stats();
  }
  importSnapshot(snapshot, mode = "merge") {
    if (mode !== "merge" && mode !== "replace") throw new Error("mode must be merge or replace");
    const validated = new KnowledgeStore();
    validated.restore(snapshot);
    if (mode === "replace") {
      this.#records.clear(); this.#fingerprints.clear(); this.#edges.clear(); this.#nextId = 1;
      this.restore(validated.snapshot());
      return { mode, ...this.stats() };
    }
    const idMap = new Map();
    for (const item of snapshot.records) {
      const sources = Array.isArray(item.sources) && item.sources.length ? item.sources : [item.source || "unknown"];
      let added;
      for (const source of sources) added = this.add({ subject: item.subject, predicate: item.predicate, object: item.object, source, confidence: item.confidence });
      idMap.set(item.id, added.id);
    }
    for (const edge of snapshot.edges) this.link(idMap.get(edge.from), idMap.get(edge.to), edge.relation);
    return { mode, ...this.stats() };
  }
}
