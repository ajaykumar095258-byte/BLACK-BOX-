import { createHash } from "node:crypto";
const normalize = (value) => String(value ?? "").trim().replace(/\s+/g, " ");
const digest = (value) => createHash("sha256").update(value).digest("hex");

export class KnowledgeStore {
  #records = new Map();
  #fingerprints = new Map();
  #edges = new Map();
  #nextId = 1;

  add({ subject, predicate, object, source = "user", confidence = 1, evidence = [] } = {}) {
    subject = normalize(subject);
    predicate = normalize(predicate);
    object = normalize(object);
    source = normalize(source) || "unknown";
    if (!subject || !predicate || !object) throw new TypeError("subject, predicate and object are required");
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new RangeError("confidence must be between 0 and 1");
    if (!Array.isArray(evidence)) throw new TypeError("evidence must be an array");
    const normalizedEvidence = evidence.map(item => this.#normalizeEvidence(item));
    const fingerprint = digest([subject, predicate, object].map(x => x.toLocaleLowerCase()).join("\0"));
    const existing = this.#fingerprints.get(fingerprint);
    if (existing) {
      const record = this.#records.get(existing);
      if (!record.sources.includes(source)) record.sources.push(source);
      record.confidence = Math.max(record.confidence, confidence);
      return { ...structuredClone(record), duplicate: true };
    }
    const id = String(this.#nextId++).padStart(12, "0");
    const record = { id, subject, predicate, object, source, sources: [source], confidence, evidence: normalizedEvidence, createdAt: new Date().toISOString() };
    this.#records.set(id, record);
    this.#fingerprints.set(fingerprint, id);
    return { ...structuredClone(record), duplicate: false };
  }

  #normalizeEvidence(item = {}) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new TypeError("evidence item must be an object");
    const source = normalize(item.source);
    const type = normalize(item.type || "user-provided");
    const confidence = item.confidence ?? 0.5;
    const url = item.url === undefined || item.url === null || item.url === "" ? null : String(item.url).trim();
    const notes = normalize(item.notes || "");
    if (!source) throw new TypeError("evidence source is required");
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new RangeError("evidence confidence must be between 0 and 1");
    if (url) {
      let parsed;
      try { parsed = new URL(url); } catch { throw new TypeError("evidence URL must be a valid HTTP(S) URL"); }
      if (!["http:", "https:"].includes(parsed.protocol)) throw new TypeError("evidence URL must use HTTP or HTTPS");
    }
    return { id: digest([source, type, url || "", notes].join("\\0")).slice(0, 20), source, type, url, confidence, notes, addedAt: new Date().toISOString() };
  }

  addEvidence(id, item) {
    const record = this.#records.get(String(id));
    if (!record) return null;
    const evidence = this.#normalizeEvidence(item);
    record.evidence ||= [];
    const existing = record.evidence.find(entry => entry.id === evidence.id);
    if (existing) return { ...structuredClone(existing), duplicate: true };
    record.evidence.push(evidence);
    if (!record.sources.includes(evidence.source)) record.sources.push(evidence.source);
    return { ...structuredClone(evidence), duplicate: false };
  }

  evidence(id) {
    const record = this.#records.get(String(id));
    return record ? structuredClone(record.evidence || []) : null;
  }

  get(id) {
    const record = this.#records.get(String(id));
    return record ? structuredClone(record) : null;
  }

  search(query = "", options = {}) {
    const {
      limit = Infinity, offset = 0, source, minConfidence = 0,
      subject, predicate, object, sortBy = "relevance"
    } = options;
    if (!Number.isFinite(minConfidence) || minConfidence < 0 || minConfidence > 1) throw new RangeError("minConfidence must be between 0 and 1");
    if (!["relevance", "confidence", "newest", "oldest"].includes(sortBy)) throw new Error("sortBy must be relevance, confidence, newest or oldest");
    const q = normalize(query).toLocaleLowerCase();
    const tokens = [...new Set(q.match(/[\p{L}\p{N}]+/gu) || [])];
    const start = Number.isInteger(offset) && offset > 0 ? offset : 0;
    const max = limit === Infinity ? Infinity : Math.max(0, Number.isInteger(limit) ? limit : 0);
    const sourceFilter = source === undefined || source === null || source === "" ? null : normalize(source).toLocaleLowerCase();
    const filters = [
      ["subject", subject],
      ["predicate", predicate],
      ["object", object]
    ].filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([field, value]) => [field, normalize(value).toLocaleLowerCase()]);
    const ranked = [];
    for (const record of this.#records.values()) {
      if (record.confidence < minConfidence) continue;
      if (sourceFilter && !record.sources.some(item => item.toLocaleLowerCase() === sourceFilter)) continue;
      if (filters.some(([field, value]) => !record[field].toLocaleLowerCase().includes(value))) continue;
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
      if (tokens.length && !matched) continue;
      if (tokens.length) {
        score += matched / tokens.length * 4;
        if (q.length > 2 && [record.subject, record.predicate, record.object].some(value => value.toLocaleLowerCase().includes(q))) score += 8;
      }
      ranked.push({ record, score });
    }
    ranked.sort((a, b) => {
      if (sortBy === "confidence") return b.record.confidence - a.record.confidence || b.score - a.score || a.record.id.localeCompare(b.record.id);
      if (sortBy === "newest") return b.record.createdAt.localeCompare(a.record.createdAt) || b.record.id.localeCompare(a.record.id);
      if (sortBy === "oldest") return a.record.createdAt.localeCompare(b.record.createdAt) || a.record.id.localeCompare(b.record.id);
      return b.score - a.score || b.record.confidence - a.record.confidence || a.record.id.localeCompare(b.record.id);
    });
    return ranked.slice(start, start + max).map(({ record }) => structuredClone(record));
  }

  searchRelated(query = "", options = {}) {
    const limit = Number.isInteger(options.limit) && options.limit >= 0 ? options.limit : 10;
    const direct = this.search(query, { ...options, limit });
    const result = [...direct];
    const seen = new Set(direct.map(record => record.id));
    if (result.length >= limit) return result.slice(0, limit);
    for (const record of direct) {
      for (const edge of this.related(record.id)) {
        const relatedId = edge.from === record.id ? edge.to : edge.from;
        if (seen.has(relatedId)) continue;
        const related = this.get(relatedId);
        const sourceMatches = !options.source || related?.sources.some(item => item.toLocaleLowerCase() === normalize(options.source).toLocaleLowerCase());
        const fieldMatches = [["subject", options.subject], ["predicate", options.predicate], ["object", options.object]]
          .every(([field, value]) => value === undefined || value === null || value === "" || related?.[field].toLocaleLowerCase().includes(normalize(value).toLocaleLowerCase()));
        if (related && related.confidence >= (options.minConfidence ?? 0) && sourceMatches && fieldMatches) {
          result.push(related);
          seen.add(relatedId);
        }
        if (result.length >= limit) return result.slice(0, limit);
      }
    }
    return result.slice(0, limit);
  }

  update(id, changes = {}) {
    id = String(id);
    const current = this.#records.get(id);
    if (!current) return null;
    if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new TypeError("changes must be an object");
    const subject = normalize(changes.subject ?? current.subject);
    const predicate = normalize(changes.predicate ?? current.predicate);
    const object = normalize(changes.object ?? current.object);
    const source = normalize(changes.source ?? current.source) || "unknown";
    const confidence = changes.confidence ?? current.confidence;
    if (!subject || !predicate || !object) throw new TypeError("subject, predicate and object are required");
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new RangeError("confidence must be between 0 and 1");
    const fp = value => digest([value.subject, value.predicate, value.object].map(x => x.toLocaleLowerCase()).join(String.fromCharCode(0)));
    const next = { subject, predicate, object };
    const collision = this.#fingerprints.get(fp(next));
    if (collision && collision !== id) throw new Error("update would create a duplicate knowledge record");
    const sources = [...new Set([...(current.sources || [current.source]), source])];
    const updated = { ...current, evidence: current.evidence || [], subject, predicate, object, source, sources, confidence, updatedAt: new Date().toISOString() };
    this.#fingerprints.delete(fp(current));
    this.#fingerprints.set(fp(updated), id);
    this.#records.set(id, updated);
    return structuredClone(updated);
  }

  delete(id) {
    id = String(id);
    const record = this.#records.get(id);
    if (!record) return null;
    const fp = digest([record.subject, record.predicate, record.object].map(x => x.toLocaleLowerCase()).join(String.fromCharCode(0)));
    this.#records.delete(id);
    this.#fingerprints.delete(fp);
    let relationshipsDeleted = 0;
    for (const [key, edge] of this.#edges) {
      if (edge.from === id || edge.to === id) { this.#edges.delete(key); relationshipsDeleted++; }
    }
    return { id, relationshipsDeleted };
  }

  link(from, to, relation = "related") {
    from = String(from);
    to = String(to);
    relation = normalize(relation);
    if (!this.#records.has(from) || !this.#records.has(to)) throw new Error("both knowledge IDs must exist");
    if (!relation) throw new TypeError("relation is required");
    const key = from + ":" + to + ":" + relation;
    this.#edges.set(key, { from, to, relation });
    return { ...this.#edges.get(key) };
  }

  related(id) {
    id = String(id);
    return [...this.#edges.values()].filter(edge => edge.from === id || edge.to === id).map(edge => ({ ...edge }));
  }

  stats() { return { records: this.#records.size, relationships: this.#edges.size, nextId: this.#nextId }; }
  snapshot() { return { version: 1, records: this.search(), edges: [...this.#edges.values()] }; }

  restore(snapshot) {
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.records) || !Array.isArray(snapshot.edges)) throw new Error("invalid knowledge snapshot");
    const idMap = new Map();
    for (const item of snapshot.records) {
      if (!item || typeof item.id !== "string" || idMap.has(item.id)) throw new Error("invalid or duplicate knowledge record ID");
      const sources = Array.isArray(item.sources) && item.sources.length ? item.sources : [item.source || "unknown"];
      let added;
      for (const source of sources) added = this.add({ subject: item.subject, predicate: item.predicate, object: item.object, source, confidence: item.confidence, evidence: item.evidence || [] });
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
      this.#records.clear();
      this.#fingerprints.clear();
      this.#edges.clear();
      this.#nextId = 1;
      this.restore(validated.snapshot());
      return { mode, ...this.stats() };
    }
    const idMap = new Map();
    for (const item of snapshot.records) {
      const sources = Array.isArray(item.sources) && item.sources.length ? item.sources : [item.source || "unknown"];
      let added;
      for (const source of sources) added = this.add({ subject: item.subject, predicate: item.predicate, object: item.object, source, confidence: item.confidence, evidence: item.evidence || [] });
      idMap.set(item.id, added.id);
    }
    for (const edge of snapshot.edges) this.link(idMap.get(edge.from), idMap.get(edge.to), edge.relation);
    return { mode, ...this.stats() };
  }
}
