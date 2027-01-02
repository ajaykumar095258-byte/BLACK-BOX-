const splitUnits = text => String(text).normalize("NFKC").match(/[\\p{L}\\p{N}_]+|\\s+|[^\\s]/gu) || [];

export class BlackboxTokenizer {
  constructor({ vocabulary = [], merges = [] } = {}) {
    this.vocabulary = [...vocabulary];
    this.merges = merges.map(pair => [...pair]);
    this.ranks = new Map(this.merges.map(([left, right], index) => [left + "\u0000" + right, index]));
    this.ids = new Map(this.vocabulary.map((token, index) => [token, index]));
  }

  train(texts, { vocabSize = 2048, minFrequency = 2 } = {}) {
    if (!Array.isArray(texts) || !texts.length || texts.some(text => typeof text !== "string" || !text.trim())) throw new TypeError("texts must be a non-empty array of non-empty strings");
    if (!Number.isInteger(vocabSize) || vocabSize < 16 || vocabSize > 100000) throw new RangeError("vocabSize must be from 16 to 100000");
    if (!Number.isInteger(minFrequency) || minFrequency < 2) throw new RangeError("minFrequency must be at least 2");
    let sequences = texts.map(text => splitUnits(text).flatMap(unit => [...unit]));
    const base = new Set(sequences.flat());
    const merges = [];
    while (base.size + merges.length < vocabSize) {
      const counts = new Map();
      for (const sequence of sequences) for (let i = 0; i < sequence.length - 1; i++) {
        const pair = [sequence[i], sequence[i + 1]], key = pair.join("\u0000");
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      if (!best || best[1] < minFrequency) break;
      const pair = best[0].split("\u0000"), merged = pair.join("");
      merges.push(pair);
      sequences = sequences.map(sequence => {
        const next = [];
        for (let i = 0; i < sequence.length; i++) {
          if (sequence[i] === pair[0] && sequence[i + 1] === pair[1]) { next.push(merged); i++; }
          else next.push(sequence[i]);
        }
        return next;
      });
      base.add(merged);
    }
    this.merges = merges;
    this.vocabulary = [...base].sort((a, b) => a.localeCompare(b));
    this.ranks = new Map(merges.map(([left, right], index) => [left + "\u0000" + right, index]));
    this.ids = new Map(this.vocabulary.map((token, index) => [token, index]));
    return this.stats();
  }

  encode(text) {
    if (typeof text !== "string") throw new TypeError("text must be a string");
    const output = [];
    for (const unit of splitUnits(text)) {
      let pieces = [...unit];
      while (pieces.length > 1) {
        let bestIndex = -1, bestRank = Infinity;
        for (let i = 0; i < pieces.length - 1; i++) {
          const rank = this.ranks.get(pieces[i] + "\u0000" + pieces[i + 1]);
          if (rank !== undefined && rank < bestRank) { bestRank = rank; bestIndex = i; }
        }
        if (bestIndex < 0) break;
        pieces.splice(bestIndex, 2, pieces[bestIndex] + pieces[bestIndex + 1]);
      }
      output.push(...pieces);
    }
    return output.map(piece => {
      const id = this.ids.get(piece);
      if (id === undefined) throw new Error("tokenizer vocabulary does not contain input; retrain or extend the tokenizer");
      return id;
    });
  }

  decode(ids) {
    if (!Array.isArray(ids)) throw new TypeError("ids must be an array");
    return ids.map(id => {
      if (!Number.isInteger(id) || id < 0 || id >= this.vocabulary.length) throw new RangeError("token ID is outside the vocabulary");
      return this.vocabulary[id];
    }).join("");
  }

  snapshot() { return { version: 1, vocabulary: [...this.vocabulary], merges: this.merges.map(pair => [...pair]) }; }

  restore(snapshot) {
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.vocabulary) || !Array.isArray(snapshot.merges) || snapshot.merges.some(pair => !Array.isArray(pair) || pair.length !== 2 || pair.some(token => typeof token !== "string"))) throw new Error("invalid tokenizer checkpoint");
    this.vocabulary = [...snapshot.vocabulary];
    this.merges = snapshot.merges.map(pair => [...pair]);
    this.ranks = new Map(this.merges.map(([left, right], index) => [left + "\u0000" + right, index]));
    this.ids = new Map(this.vocabulary.map((token, index) => [token, index]));
    return this.stats();
  }

  stats() { return { vocabularySize: this.vocabulary.length, mergeCount: this.merges.length, trained: this.vocabulary.length > 0 }; }
}
