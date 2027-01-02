const STOP_WORDS = new Set(["a","an","the","is","are","was","were","be","been","being","and","or","of","to","for","in","on","at","by","with","from","has","have","had","this","that","these","those","many","some","other","related","fact","facts","type","kind"]);
const normalize = value => String(value ?? "").trim().toLocaleLowerCase().replace(/\\s+/g, " ");
const terms = value => [...new Set((normalize(value).match(/[\\p{L}\\p{N}]+/gu) || []).filter(term => term.length > 2 && !STOP_WORDS.has(term)))];

export class RelationshipDiscovery {
  constructor(store) {
    if (!store || typeof store.search !== "function") throw new TypeError("a knowledge store is required");
    this.store = store;
  }

  discover({ limit = 100, minScore = 0.34 } = {}) {
    if (!Number.isInteger(limit) || limit < 0 || limit > 500) throw new RangeError("limit must be an integer from 0 to 500");
    if (!Number.isFinite(minScore) || minScore < 0 || minScore > 1) throw new RangeError("minScore must be between 0 and 1");
    const records = this.store.search("");
    const candidates = [];
    for (let i = 0; i < records.length; i++) {
      const left = records[i];
      const leftFields = [left.subject, left.predicate, left.object].map(normalize);
      const leftTerms = new Set(leftFields.flatMap(terms));
      for (let j = i + 1; j < records.length; j++) {
        const right = records[j];
        if (left.id === right.id) continue;
        const rightFields = [right.subject, right.predicate, right.object].map(normalize);
        const rightTerms = new Set(rightFields.flatMap(terms));
        const shared = [...leftTerms].filter(term => rightTerms.has(term)).sort();
        const exactFields = leftFields.flatMap((value, index) => rightFields.map((other, otherIndex) => value && value === other && (index !== 1 || otherIndex !== 1) ? { left: ["subject","predicate","object"][index], right: ["subject","predicate","object"][otherIndex] } : null)).filter(Boolean);
        const unionSize = new Set([...leftTerms, ...rightTerms]).size;
        const overlap = unionSize ? shared.length / unionSize : 0;
        const score = exactFields.length ? Math.max(0.85, Math.min(1, 0.85 + exactFields.length * 0.05)) : Math.min(0.8, overlap);
        if ((!exactFields.length && shared.length < 2) || score < minScore) continue;
        candidates.push({
          recordIds: [left.id, right.id],
          score: Number(score.toFixed(3)),
          reason: exactFields.length ? "Exact field match" : "Shared distinctive terms",
          sharedTerms: shared,
          exactFields
        });
      }
    }
    candidates.sort((a,b) => b.score-a.score || a.recordIds[0].localeCompare(b.recordIds[0]) || a.recordIds[1].localeCompare(b.recordIds[1]));
    return { candidates: candidates.slice(0, limit), count: Math.min(candidates.length, limit), totalCandidates: candidates.length, reviewRequired: true };
  }
}
