const STOP_WORDS = new Set(["a","an","the","is","are","was","were","be","been","being","what","which","who","whom","whose","where","when","why","how","does","do","did","can","could","would","should","tell","me","about","please","explain","describe","of","to","for","in","on","at","and","or","with","from","it","its"]);
const queryTerms = query => (query.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(term => !STOP_WORDS.has(term));

const relevance = (record, terms, original) => {
  const fields = [
    { value: record.subject.toLocaleLowerCase(), weight: 5 },
    { value: record.predicate.toLocaleLowerCase(), weight: 3 },
    { value: record.object.toLocaleLowerCase(), weight: 2 }
  ];
  let score = 0, matched = 0;
  for (const term of terms) {
    let best = 0;
    for (const field of fields) {
      if (field.value === term) best = Math.max(best, field.weight * 2);
      else if (field.value.includes(term)) best = Math.max(best, field.weight);
    }
    if (best) { score += best; matched++; }
  }
  const full = original.toLocaleLowerCase();
  if (full.length > 2 && fields.some(field => field.value.includes(full))) score += 12;
  return { score, coverage: terms.length ? matched / terms.length : 0 };
};

export class Reasoner {
  constructor(store) { this.store = store; }
  answer(query, filters = {}) {
    if (typeof query !== "string" || !query.trim()) return { ok: false, answer: "Please provide a question.", evidence: [], confidence: 0 };
    const original = query.trim(), terms = queryTerms(original), normalized = terms.join(" ");
    let matches = normalized ? this.store.searchRelated(normalized, { limit: 30, ...filters }) : [];
    if (!matches.length) matches = this.store.searchRelated(original, { limit: 30, ...filters });
    if (!matches.length) return { ok: false, answer: "I don't have a verified knowledge record for that yet.", evidence: [], confidence: 0 };
    const ranked = matches.map(record => ({ record, ...relevance(record, terms, original) }))
      .filter(item => item.score > 0 || terms.length === 0)
      .sort((a,b) => b.score-a.score || b.coverage-a.coverage || b.record.confidence-a.record.confidence || a.record.id.localeCompare(b.record.id));
    const seen = new Set(), best = [];
    for (const item of ranked) {
      const key = [item.record.subject,item.record.predicate,item.record.object].map(value=>value.toLocaleLowerCase()).join("\0");
      if (seen.has(key)) continue;
      seen.add(key); best.push(item.record);
      if (best.length === 5) break;
    }
    if (!best.length) return { ok:false, answer:"I don't have a verified knowledge record for that yet.", evidence:[], confidence:0 };
    return {
      ok:true,
      answer:best.map(record=>[record.subject,record.predicate,record.object].join(" — ")).join("\n"),
      evidence:best.map(({id,source,sources,confidence,evidence})=>({id,source,sources,confidence,evidenceCount:(evidence||[]).length})),
      confidence:Number((best.reduce((sum,record)=>sum+record.confidence,0)/best.length).toFixed(3))
    };
  }
  infer(query, { maxHops = 2, ...filters } = {}) {
    if (!Number.isInteger(maxHops) || maxHops < 0 || maxHops > 4) throw new RangeError("maxHops must be an integer from 0 to 4");
    const base = this.answer(query, filters);
    if (!base.ok) return { ...base, inferences: [], inferenceCount: 0 };
    const queue = base.evidence.map(item => ({ id:item.id, path:[item.id], hops:0 }));
    const visited = new Set(queue.map(item=>item.id));
    const inferences = [];
    while (queue.length) {
      const current = queue.shift();
      if (current.hops >= maxHops) continue;
      for (const edge of this.store.related(current.id)) {
        const nextId = edge.from === current.id ? edge.to : edge.from;
        if (visited.has(nextId)) continue;
        const record = this.store.get(nextId);
        if (!record || record.confidence < (filters.minConfidence ?? 0)) continue;
        if (filters.source && !record.sources.some(value=>value.toLocaleLowerCase()===String(filters.source).toLocaleLowerCase())) continue;
        visited.add(nextId);
        const item = { record:{id:record.id,subject:record.subject,predicate:record.predicate,object:record.object,confidence:record.confidence}, relation:edge.relation, path:[...current.path,nextId], hops:current.hops+1, derived:true };
        inferences.push(item);
        queue.push({id:nextId,path:item.path,hops:item.hops});
      }
    }
    return { ...base, inferences, inferenceCount:inferences.length };
  }
  explain(query, filters = {}) {
    const result = this.answer(query, filters);
    return { ...result, steps: result.ok ? [
      {step:1,operation:"retrieve",detail:"Apply source and confidence filters, then retrieve matching and explicitly linked records."},
      {step:2,operation:"rank",detail:"Rank records by subject, predicate and object relevance; remove duplicate facts."},
      {step:3,operation:"trace",detail:"Attach record IDs, provenance, evidence counts and stored confidence."},
      {step:4,operation:"conclude",detail:"Return only statements present in the knowledge store."}
    ] : [{step:1,operation:"stop",detail:"No matching evidence; no conclusion is produced."}] };
  }
  calculate(expression) {
    if (typeof expression !== "string" || expression.length > 200) throw new TypeError("invalid expression");
    const tokens=expression.match(/\d+(?:\.\d+)?|[()+*/-]/g)??[];
    if(tokens.join("")!==expression.replace(/\s+/g,""))throw new Error("unsupported characters in expression");
    let i=0;
    const primary=()=>{const token=tokens[i++];if(token==="("){const value=addSub();if(tokens[i++]!==")")throw new Error("missing closing parenthesis");return value;}if(token===undefined||!/^\d/.test(token))throw new Error("number expected");return Number(token);};
    const mulDiv=()=>{let value=primary();while(tokens[i]==="*"||tokens[i]==="/"){const op=tokens[i++],rhs=primary();if(op==="/"&&rhs===0)throw new Error("division by zero");value=op==="*"?value*rhs:value/rhs;}return value;};
    const addSub=()=>{let value=mulDiv();while(tokens[i]==="+"||tokens[i]==="-"){const op=tokens[i++],rhs=mulDiv();value=op==="+"?value+rhs:value-rhs;}return value;};
    const value=addSub();if(i!==tokens.length||!Number.isFinite(value))throw new Error("invalid expression");return {expression,value};
  }
}
