export class Reasoner {
  constructor(store) { this.store = store; }

  answer(query) {
    const matches = this.store.search(query);
    if (!matches.length) {
      return { ok: false, answer: "I don't have a verified knowledge record for that yet.", evidence: [], confidence: 0 };
    }
    const best = matches.slice(0, 10);
    return {
      ok: true,
      answer: best.map(r => `${r.subject} — ${r.predicate} — ${r.object}`).join("\\n"),
      evidence: best.map(({ id, source, confidence }) => ({ id, source, confidence })),
      confidence: best.reduce((sum, r) => sum + r.confidence, 0) / best.length
    };
  }

  calculate(expression) {
    if (typeof expression !== "string" || expression.length > 200) throw new TypeError("invalid expression");
    const tokens = expression.match(/\\d+(?:\\.\\d+)?|[()+*/-]/g) ?? [];
    if (tokens.join("") !== expression.replace(/\\s+/g, "")) throw new Error("unsupported characters in expression");
    let i = 0;
    const primary = () => {
      const token = tokens[i++];
      if (token === "(") {
        const value = addSub();
        if (tokens[i++] !== ")") throw new Error("missing closing parenthesis");
        return value;
      }
      if (token === undefined || !/^\\d/.test(token)) throw new Error("number expected");
      return Number(token);
    };
    const mulDiv = () => {
      let value = primary();
      while (tokens[i] === "*" || tokens[i] === "/") {
        const op = tokens[i++], rhs = primary();
        if (op === "/" && rhs === 0) throw new Error("division by zero");
        value = op === "*" ? value * rhs : value / rhs;
      }
      return value;
    };
    const addSub = () => {
      let value = mulDiv();
      while (tokens[i] === "+" || tokens[i] === "-") {
        const op = tokens[i++], rhs = mulDiv();
        value = op === "+" ? value + rhs : value - rhs;
      }
      return value;
    };
    const value = addSub();
    if (i !== tokens.length || !Number.isFinite(value)) throw new Error("invalid expression");
    return { expression, value };
  }
}
