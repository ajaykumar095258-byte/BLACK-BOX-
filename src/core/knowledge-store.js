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
  search(query = "", { limit = Infinity, offset = 0 } = {}) {
    const q = normalize(query).toLocaleLowerCase();
    const tokens = [...new Set(q.match(/[\\p{L}\\p{N}]+/gu) || [])];
    const start = Number.isInteger(offset) && offset > 0 ? offset : 0;
    const max = limit === Infinity ? Infinity : Math.max(0, Number.isInteger(limit) ? limit : 0);
    if (!q) return [...this.#records.values()].slice(start, start + max).map(r => structuredClone(r));
    if (!tokens.length) return [];
    const ranked = [];
    for (const record of this.#records.values()) {
      const fields = [
        { value: record.subject.toLocaleLowerCase(), weight: 5 },
        { value: record.predicate.toLocaleLowerCase(), weight: 3 },
        { value: record.object.toLocaleLowerCase(), weight: 2 }
      ];
      let score = 0;
      let matched = 0;
      for (const token of tokens) {
        let tokenScore = 0;
        for (const field of fields) {
          if (field.value.includes(token)) tokenScore = Math.max(tokenScore, field.weight * (field.value === token ? 2 : 1));
        }
        if (tokenScore) { matched++; score += tokenScore; }
      }
      if (!matched) continue;
      score += matched / tokens.length * 4;
      if (q.length > 2 && [record.subject, record.predicate, record.object].some(v => v.toLocaleLowerCase().includes(q))) score += 8;
      ranked.push({ record, score });
    }
    ranked.sort((a, b) => b.score - a.score || b.record.confidence - a.record.confidence || a.record.id.localeCompare(b.record.id));
    return ranked.slice(start, start + max).map(({ record }) => structuredClone(record));
  }
  searchRelated(query = "", { limit = 10 } = {}) {
    const direct = this.search(query);
    const result = [...direct];
    const seen = new Set(direct.map(record => record.id));
    for (const record of direct) {
      for (const edge of this.related(record.id)) {
        const relatedId = edge.from === record.id ? edge.to : edge.from;
        if (seen.has(relatedId)) continue;
        const related = this.get(relatedId);
        if (related) { result.push(related); seen.add(relatedId); }
        if (result.length >= limit) return result.slice(0, limit);
      }
    }
    return result.slice(0, limit);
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
