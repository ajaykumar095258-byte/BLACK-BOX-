export class KnowledgeVerifier {
  constructor(store) { this.store = store; }
  inspect(record) {
    if (!record || !record.id) throw new TypeError("a stored knowledge record is required");
    const conflicts = this.store.search(record.subject).filter(other =>
      other.id !== record.id &&
      other.subject.toLocaleLowerCase() === record.subject.toLocaleLowerCase() &&
      other.predicate.toLocaleLowerCase() === record.predicate.toLocaleLowerCase() &&
      other.object.toLocaleLowerCase() !== record.object.toLocaleLowerCase()
    );
    const independentSources = new Set(record.sources || [record.source]).size;
    return {
      id: record.id,
      status: conflicts.length ? "conflict" : independentSources >= 2 ? "corroborated" : "unconfirmed",
      confidence: record.confidence,
      independentSources,
      conflicts: conflicts.map(({ id, subject, predicate, object, source, confidence }) => ({ id, subject, predicate, object, source, confidence })),
      note: conflicts.length ? "Conflicting records need human review." :
        independentSources >= 2 ? "Multiple sources support this record; source quality still matters." :
        "Only one source is recorded. This is not independently verified."
    };
  }
  inspectAll() { return this.store.search().map(record => this.inspect(record)); }
}
