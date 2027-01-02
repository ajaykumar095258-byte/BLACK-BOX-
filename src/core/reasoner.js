const STOP_WORDS = new Set(["a","an","the","is","are","was","were","be","been","being","what","which","who","whom","whose","where","when","why","how","does","do","did","can","could","would","should","tell","me","about","please","explain","describe","of","to","for","in","on","at","and","or","with","from","it","its"]);
const queryTerms = query => (query.toLocaleLowerCase().match(/[\\p{L}\\p{N}]+/gu) || []).filter(term => !STOP_WORDS.has(term));

export class Reasoner {
  constructor(store) { this.store = store; }
  answer(query, filters = {}) {
    if (typeof query !== "string" || !query.trim()) return { ok: false, answer: "Please provide a question.", evidence: [], confidence: 0 };
    const original = query.trim();
    const terms = queryTerms(original);
    const normalized = terms.join(" ");
    let matches = this.store.searchRelated(original, { limit: 10, ...filters });
    if (!matches.length && normalized && normalized !== original.toLocaleLowerCase()) {
      matches = this.store.searchRelated(normalized, { limit: 10, ...filters });
    }
    if (!matches.length) return { ok: false, answer: "I don't have a verified knowledge record for that yet.", evidence: [], confidence: 0 };
    const best = matches.slice(0, 10);
    return { ok: true, answer: best.map(r => [r.subject, r.predicate, r.object].join(" — ")).join("\\n"), evidence: best.map(({ id, source, sources, confidence }) => ({ id, source, sources, confidence })), confidence: best.reduce((sum, r) => sum + r.confidence, 0) / best.length };
  }
  explain(query, filters = {}) {
    const result = this.answer(query, filters);
    return { ...result, steps: result.ok ? [
      { step: 1, operation: "retrieve", detail: "Apply source and confidence filters, rank matching records, and optionally include explicitly linked records." },
      { step: 2, operation: "trace", detail: "Attach record IDs, provenance and confidence." },
      { step: 3, operation: "conclude", detail: "Return only evidence-backed statements." }
    ] : [{ step: 1, operation: "stop", detail: "No matching evidence; no conclusion is produced." }] };
  }
  calculate(expression) {
    if (typeof expression !== "string" || expression.length > 200) throw new TypeError("invalid expression");
    const tokens = expression.match(/\d+(?:\.\d+)?|[()+*/-]/g) ?? [];
    if (tokens.join("") !== expression.replace(/\s+/g, "")) throw new Error("unsupported characters in expression");
    let i = 0;
    const primary = () => {
      const token = tokens[i++];
      if (token === "(") { const value = addSub(); if (tokens[i++] !== ")") throw new Error("missing closing parenthesis"); return value; }
      if (token === undefined || !/^\d/.test(token)) throw new Error("number expected");
      return Number(token);
    };
    const mulDiv = () => { let value = primary(); while (tokens[i] === "*" || tokens[i] === "/") { const op = tokens[i++], rhs = primary(); if (op === "/" && rhs === 0) throw new Error("division by zero"); value = op === "*" ? value * rhs : value / rhs; } return value; };
    const addSub = () => { let value = mulDiv(); while (tokens[i] === "+" || tokens[i] === "-") { const op = tokens[i++], rhs = mulDiv(); value = op === "+" ? value + rhs : value - rhs; } return value; };
    const value = addSub();
    if (i !== tokens.length || !Number.isFinite(value)) throw new Error("invalid expression");
    return { expression, value };
  }
}
