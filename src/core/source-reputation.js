export class KnowledgeSourceReputation {
  constructor(store, { prior = 0.5, priorWeight = 2 } = {}) {
    if (!store || typeof store.search !== "function") throw new TypeError("a knowledge store is required");
    if (!Number.isFinite(prior) || prior < 0 || prior > 1) throw new RangeError("prior must be between 0 and 1");
    if (!Number.isFinite(priorWeight) || priorWeight < 0) throw new RangeError("priorWeight must be non-negative");
    this.store = store;
    this.prior = prior;
    this.priorWeight = priorWeight;
  }

  list() {
    const sources = new Map();
    const add = (name, observation) => {
      const key = String(name || "unknown").trim() || "unknown";
      if (!sources.has(key)) sources.set(key, []);
      sources.get(key).push(observation);
    };

    for (const record of this.store.search()) {
      add(record.source, {
        kind: "record-source",
        recordId: record.id,
        confidence: Number.isFinite(record.confidence) ? record.confidence : this.prior,
        timestamp: record.createdAt || null
      });
      for (const item of record.evidence || []) {
        add(item.source, {
          kind: "evidence",
          recordId: record.id,
          evidenceId: item.id,
          type: item.type || "user-provided",
          confidence: Number.isFinite(item.confidence) ? item.confidence : this.prior,
          timestamp: item.addedAt || null
        });
      }
      for (const source of record.sources || []) {
        if (source !== record.source) add(source, {
          kind: "record-source",
          recordId: record.id,
          confidence: Number.isFinite(record.confidence) ? record.confidence : this.prior,
          timestamp: record.createdAt || null
        });
      }
    }

    return [...sources.entries()].map(([source, observations]) => this.#summarize(source, observations))
      .sort((a, b) => b.observations - a.observations || a.source.localeCompare(b.source));
  }

  get(source) {
    const name = String(source || "").trim();
    if (!name) return null;
    const item = this.list().find(entry => entry.source.toLocaleLowerCase() === name.toLocaleLowerCase());
    return item || null;
  }

  #summarize(source, observations) {
    const ordered = [...observations].sort((a, b) => String(a.timestamp || "").localeCompare(String(b.timestamp || "")));
    const total = observations.reduce((sum, item) => sum + item.confidence, 0);
    const score = (this.prior * this.priorWeight + total) / (this.priorWeight + observations.length || 1);
    return {
      source,
      reputation: Number(score.toFixed(3)),
      reputationKind: "declared-confidence-estimate",
      observations: observations.length,
      evidenceCount: observations.filter(item => item.kind === "evidence").length,
      recordCount: new Set(observations.map(item => item.recordId)).size,
      firstSeen: ordered[0]?.timestamp || null,
      lastSeen: ordered.at(-1)?.timestamp || null,
      history: ordered
    };
  }
}
