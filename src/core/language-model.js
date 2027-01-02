const tokenize = text => String(text).normalize("NFKC").match(/[\p{L}\p{N}_]+|[^\s]/gu) || [];
const key = token => token.toLocaleLowerCase();

export class BlackboxLanguageModel {
  constructor() {
    this.vocabulary = [];
    this.transitions = {};
    this.starts = {};
    this.tokenCount = 0;
    this.documentCount = 0;
  }

  train(texts) {
    if (!Array.isArray(texts) || texts.length === 0) throw new TypeError("texts must be a non-empty array");
    const vocab = new Set(this.vocabulary);
    for (const text of texts) {
      if (typeof text !== "string" || !text.trim()) throw new TypeError("each training document must be a non-empty string");
      const tokens = tokenize(text);
      if (!tokens.length) continue;
      for (const token of tokens) vocab.add(token);
      const first = key(tokens[0]);
      this.starts[first] = (this.starts[first] || 0) + 1;
      for (let i = 0; i < tokens.length - 1; i++) {
        const from = key(tokens[i]), to = tokens[i + 1];
        this.transitions[from] ||= {};
        this.transitions[from][to] = (this.transitions[from][to] || 0) + 1;
      }
      this.tokenCount += tokens.length;
      this.documentCount++;
    }
    this.vocabulary = [...vocab].sort((a, b) => a.localeCompare(b));
    return this.stats();
  }

  generate(prompt, { maxTokens = 40, seed = 1 } = {}) {
    if (typeof prompt !== "string") throw new TypeError("prompt must be a string");
    if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 200) throw new RangeError("maxTokens must be from 1 to 200");
    if (!Number.isInteger(seed)) throw new TypeError("seed must be an integer");
    if (!this.tokenCount) throw new Error("language model has not been trained");
    const output = tokenize(prompt);
    let state = seed >>> 0;
    const random = () => { state = (1664525 * state + 1013904223) >>> 0; return state / 0x100000000; };
    for (let step = 0; step < maxTokens; step++) {
      const options = this.transitions[key(output.at(-1))];
      const candidates = options && Object.keys(options).length ? options : this.starts;
      const entries = Object.entries(candidates);
      const total = entries.reduce((sum, [, count]) => sum + count, 0);
      if (!total) break;
      let pick = random() * total, next = entries.at(-1)[0];
      for (const [token, count] of entries) { pick -= count; if (pick < 0) { next = token; break; } }
      output.push(next);
    }
    return { text: output.join(" "), generatedTokens: Math.max(0, output.length - tokenize(prompt).length), experimental: true };
  }

  snapshot() {
    return { version: 1, vocabulary: [...this.vocabulary], transitions: structuredClone(this.transitions), starts: { ...this.starts }, tokenCount: this.tokenCount, documentCount: this.documentCount };
  }

  restore(snapshot) {
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.vocabulary) || !snapshot.transitions || typeof snapshot.transitions !== "object" || !snapshot.starts || typeof snapshot.starts !== "object" || !Number.isInteger(snapshot.tokenCount) || snapshot.tokenCount < 0 || !Number.isInteger(snapshot.documentCount) || snapshot.documentCount < 0) throw new Error("invalid language-model checkpoint");
    this.vocabulary = [...snapshot.vocabulary];
    this.transitions = structuredClone(snapshot.transitions);
    this.starts = { ...snapshot.starts };
    this.tokenCount = snapshot.tokenCount;
    this.documentCount = snapshot.documentCount;
    return this.stats();
  }

  stats() {
    return { trained: this.tokenCount > 0, vocabularySize: this.vocabulary.length, tokenCount: this.tokenCount, documentCount: this.documentCount, architecture: "project-authored unigram/bigram next-token baseline", experimental: true };
  }
}
