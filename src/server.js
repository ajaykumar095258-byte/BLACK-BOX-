import { createServer } from "node:http";
import { KnowledgeStore } from "./core/knowledge-store.js";
import { KnowledgePersistence } from "./core/persistence.js";
import { Reasoner } from "./core/reasoner.js";

const store = new KnowledgeStore();
const persistence = new KnowledgePersistence(process.env.BLACKBOX_DATA || "./data/knowledge.json");
const reasoner = new Reasoner(store);
const send = (res, status, data) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" });
  res.end(JSON.stringify(data));
};

const server = createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type" });
    return res.end();
  }
  const url = new URL(req.url, "http://localhost");
  try {
    if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { status: "ok", name: "BLACKBOX", version: "0.2.0", stats: store.stats() });
    if (req.method === "GET" && url.pathname === "/knowledge") return send(res, 200, { records: store.search(url.searchParams.get("q") ?? "") });
    if (req.method === "GET" && url.pathname.startsWith("/knowledge/")) {
      const record = store.get(url.pathname.split("/").at(-1));
      return record ? send(res, 200, record) : send(res, 404, { error: "knowledge record not found" });
    }
    if (req.method === "POST" && url.pathname === "/knowledge") {
      const body = await readJson(req);
      const record = store.add(body);
      await persistence.save(store);
      return send(res, 201, record);
    }
    if (req.method === "POST" && url.pathname === "/reason") {
      const body = await readJson(req);
      if (typeof body.query !== "string") return send(res, 400, { error: "query is required" });
      return send(res, 200, reasoner.answer(body.query));
    }
    if (req.method === "POST" && url.pathname === "/calculate") {
      const body = await readJson(req);
      return send(res, 200, reasoner.calculate(body.expression));
    }
    return send(res, 404, { error: "route not found" });
  } catch (error) {
    return send(res, 400, { error: error.message });
  }
});

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error("request body too large");
  }
  try { return JSON.parse(raw || "{}"); } catch { throw new Error("invalid JSON body"); }
}

const port = Number(process.env.PORT || 3000);
await persistence.load(store);
server.listen(port, "0.0.0.0", () => console.log("BLACKBOX runtime listening on :" + port));
