export class KnowledgeVerifier {
  constructor(store, { multiValuePredicates = [] } = {}) { this.store = store; this.multiValuePredicates = new Set(multiValuePredicates.map(value => String(value).trim().toLocaleLowerCase())); }

  conflictGroups() {
    const groups = new Map();
    for (const record of this.store.search()) {
      const key = [record.subject, record.predicate].map(value => value.toLocaleLowerCase()).join("\0");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(record);
    }
    return [...groups.values()]
      .filter(records => new Set(records.map(record => record.object.toLocaleLowerCase())).size > 1)
      .filter(records => !this.multiValuePredicates.has(records[0].predicate.toLocaleLowerCase()))
      .map(records => {
        const evidence = records.map(record => ({
          ...record,
          independentSources: new Set([...(record.sources || [record.source]), ...(record.evidence || []).map(item => item.source)].filter(source => source !== "human-conflict-resolution")).size,
          evidenceItems: record.evidence || [],
          evidenceReliability: (record.evidence || []).length ? Number(((record.evidence || []).reduce((sum, item) => sum + item.confidence, 0) / record.evidence.length).toFixed(3)) : null,
          evidenceScore: Number((record.confidence * 0.7 + Math.min(1, new Set((record.sources || [record.source]).filter(source => source !== "human-conflict-resolution")).size / 4) * 0.3).toFixed(3)),
          resolved: (record.sources || []).includes("human-conflict-resolution")
        })).sort((a, b) => b.evidenceScore - a.evidenceScore || b.createdAt.localeCompare(a.createdAt));
        return { subject: records[0].subject, predicate: records[0].predicate, status: evidence.some(item => item.resolved) ? "resolution-recorded" : "unresolved", evidence };
      });
  }

  resolve(subject, predicate, recordId) {
    const group = this.conflictGroups().find(item =>
      item.subject.toLocaleLowerCase() === String(subject).trim().toLocaleLowerCase() &&
      item.predicate.toLocaleLowerCase() === String(predicate).trim().toLocaleLowerCase()
    );
    if (!group) throw new Error("conflict group not found");
    const selected = group.evidence.find(item => item.id === String(recordId));
    if (!selected) throw new Error("selected record does not belong to this conflict group");
    const result = this.store.add({
      subject: selected.subject, predicate: selected.predicate, object: selected.object,
      source: "human-conflict-resolution", confidence: selected.confidence
    });
    return { resolved: true, selectedRecordId: selected.id, selectedObject: selected.object, alternativesPreserved: group.evidence.length, record: result };
  }

  inspect(record) {
    if (!record || !record.id) throw new TypeError("a stored knowledge record is required");
    const conflicts = this.store.search(record.subject).filter(other =>
      other.id !== record.id &&
      other.subject.toLocaleLowerCase() === record.subject.toLocaleLowerCase() &&
      other.predicate.toLocaleLowerCase() === record.predicate.toLocaleLowerCase() &&
      other.object.toLocaleLowerCase() !== record.object.toLocaleLowerCase()
    );
    const evidence = record.evidence || [];
    const independentSources = new Set([...(record.sources || [record.source]), ...evidence.map(item => item.source)]).size;
    const evidenceReliability = evidence.length ? Number((evidence.reduce((sum, item) => sum + item.confidence, 0) / evidence.length).toFixed(3)) : null;
    return {
      id: record.id,
      status: conflicts.length ? "conflict" : independentSources >= 2 ? "corroborated" : "unconfirmed",
      confidence: record.confidence,
      independentSources,
      evidenceCount: evidence.length,
      evidenceReliability,
      evidence: structuredClone(evidence),
      conflicts: conflicts.map(({ id, subject, predicate, object, source, sources, confidence }) => ({ id, subject, predicate, object, source, sources, confidence })),
      note: conflicts.length ? "Conflicting records need human review." :
        independentSources >= 2 ? "Multiple sources support this record; source quality still matters." :
        "Only one source is recorded. This is not independently verified."
    };
  }
  inspectAll() { return this.store.search().map(record => this.inspect(record)); }
}
