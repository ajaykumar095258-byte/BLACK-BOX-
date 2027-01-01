export class LearningIngest {
  constructor(store, verifier) { this.store = store; this.verifier = verifier; }
  ingest(records) {
    if (!Array.isArray(records) || records.length < 1 || records.length > 100) {
      throw new RangeError("records must contain between 1 and 100 items");
    }
    for (const item of records) {
      if (!item || typeof item !== "object" ||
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
    }
    const added = records.map(item => this.store.add(item));
    return { accepted: added.length, newRecords: added.filter(x => !x.duplicate).length,
      duplicates: added.filter(x => x.duplicate).length,
      verification: added.map(record => this.verifier.inspect(record)) };
  }
}
