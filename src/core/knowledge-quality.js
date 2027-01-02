export class KnowledgeQualityScorer {
  constructor(store, verifier = null) {
    if (!store || typeof store.search !== "function") throw new TypeError("a knowledge store is required");
    this.store = store;
    this.verifier = verifier;
  }

  inspect(record) {
    if (!record || typeof record !== "object" || !record.id) throw new TypeError("a stored knowledge record is required");
    const fields = ["subject", "predicate", "object", "source"];
    const completeness = fields.filter(key => typeof record[key] === "string" && record[key].trim()).length / fields.length;
    const evidence = Array.isArray(record.evidence) ? record.evidence : [];
    const evidenceCoverage = Math.min(1, evidence.length / 2);
    const evidenceReliability = evidence.length
      ? evidence.reduce((sum, item) => sum + (Number.isFinite(item.confidence) ? item.confidence : 0.5), 0) / evidence.length
      : 0;
    const sources = new Set([...(record.sources || [record.source]), ...evidence.map(item => item.source)].filter(Boolean));
    const sourceDiversity = Math.min(1, sources.size / 3);
    const confidence = Number.isFinite(record.confidence) ? record.confidence : 0.5;
    const hasConflict = this.verifier
      ? this.verifier.conflictGroups().some(group => group.evidence.some(item => item.id === record.id))
      : this.store.search(record.subject).some(other =>
          other.id !== record.id &&
          other.subject.toLocaleLowerCase() === record.subject.toLocaleLowerCase() &&
          other.predicate.toLocaleLowerCase() === record.predicate.toLocaleLowerCase() &&
          other.object.toLocaleLowerCase() !== record.object.toLocaleLowerCase()
        );
    const components = {
      completeness: Number(completeness.toFixed(3)),
      declaredConfidence: Number(confidence.toFixed(3)),
      evidenceCoverage: Number(evidenceCoverage.toFixed(3)),
      evidenceReliability: Number(evidenceReliability.toFixed(3)),
      sourceDiversity: Number(sourceDiversity.toFixed(3)),
      conflictPenalty: hasConflict ? 0.25 : 0
    };
    const raw = completeness * 0.2 + confidence * 0.25 +
      evidenceCoverage * 0.15 + evidenceReliability * 0.2 +
      sourceDiversity * 0.2 - components.conflictPenalty;
    const score = Math.max(0, Math.min(1, raw));
    return {
      id: record.id,
      score: Number(score.toFixed(3)),
      grade: score >= 0.85 ? "high" : score >= 0.6 ? "medium" : "low",
      components,
      evidenceCount: evidence.length,
      sourceCount: sources.size,
      conflict: hasConflict,
      limitations: [
        "Scores are heuristic quality indicators, not proof that a fact is true.",
        "Confidence and evidence reliability are declared values, not independently verified measurements."
      ]
    };
  }

  inspectAll() {
    return this.store.search().map(record => this.inspect(record))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  }

  summary() {
    const records = this.inspectAll();
    const average = records.length ? records.reduce((sum, item) => sum + item.score, 0) / records.length : 0;
    return {
      total: records.length,
      averageScore: Number(average.toFixed(3)),
      high: records.filter(item => item.grade === "high").length,
      medium: records.filter(item => item.grade === "medium").length,
      low: records.filter(item => item.grade === "low").length,
      conflicts: records.filter(item => item.conflict).length
    };
  }
}
