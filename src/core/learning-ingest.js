export class LearningIngest {
  constructor(store, verifier) { this.store = store; this.verifier = verifier; }

  validate(records) {
    if (!Array.isArray(records) || records.length < 1 || records.length > 500) {
      throw new RangeError("records must contain between 1 and 500 items");
    }
    for (const item of records) {
      if (!item || typeof item !== "object" || Array.isArray(item) ||
          typeof item.subject !== "string" || !item.subject.trim() ||
          typeof item.predicate !== "string" || !item.predicate.trim() ||
          typeof item.object !== "string" || !item.object.trim() ||
          typeof item.source !== "string" || !item.source.trim()) {
        throw new TypeError("each record needs subject, predicate, object and source");
      }
      if (item.confidence !== undefined &&
          (!Number.isFinite(item.confidence) || item.confidence < 0 || item.confidence > 1)) {
        throw new RangeError("confidence must be between 0 and 1");
      }
      if (item.evidence !== undefined) {
        if (!Array.isArray(item.evidence)) throw new TypeError("evidence must be an array");
        for (const evidence of item.evidence) {
          if (!evidence || typeof evidence !== "object" || Array.isArray(evidence) || typeof evidence.source !== "string" || !evidence.source.trim()) throw new TypeError("each evidence item needs a source");
          if (evidence.confidence !== undefined && (!Number.isFinite(evidence.confidence) || evidence.confidence < 0 || evidence.confidence > 1)) throw new RangeError("evidence confidence must be between 0 and 1");
          if (evidence.url) {
            let parsed;
            try { parsed = new URL(evidence.url); } catch { throw new TypeError("evidence URL must be a valid HTTP(S) URL"); }
            if (!["http:", "https:"].includes(parsed.protocol)) throw new TypeError("evidence URL must use HTTP or HTTPS");
          }
        }
      }
    }
    return records;
  }

  ingest(records) {
    this.validate(records);
    const added = records.map(item => this.store.add(item));
    return { accepted: added.length, newRecords: added.filter(x => !x.duplicate).length,
      duplicates: added.filter(x => x.duplicate).length,
      verification: added.map(record => this.verifier.inspect(record)) };
  }

  bulk(records, links = []) {
    this.validate(records);
    if (!Array.isArray(links) || links.length > 1000) throw new RangeError("links must be an array of at most 1000 items");
    for (const link of links) {
      if (!link || !Number.isInteger(link.from) || !Number.isInteger(link.to) ||
          link.from < 0 || link.to < 0 || link.from >= records.length || link.to >= records.length ||
          typeof link.relation !== "string" || !link.relation.trim()) {
        throw new TypeError("each link needs valid from/to record indexes and a relation");
      }
    }
    const added = records.map(item => this.store.add(item));
    const relationships = links.map(link => this.store.link(added[link.from].id, added[link.to].id, link.relation));
    return {
      accepted: added.length,
      newRecords: added.filter(x => !x.duplicate).length,
      duplicates: added.filter(x => x.duplicate).length,
      relationshipsCreated: relationships.length,
      records: added,
      relationships,
      verification: added.map(record => this.verifier.inspect(record))
    };
  }
}
