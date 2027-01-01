import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { KnowledgeStore } from "./core/knowledge-store.js";
import { KnowledgePersistence } from "./core/persistence.js";
import { Reasoner } from "./core/reasoner.js";
import { ChatEngine } from "./core/chat-engine.js";

const store = new KnowledgeStore();
const persistence = new KnowledgePersistence(process.env.BLACKBOX_DATA || "./data/knowledge.json");
const reasoner = new Reasoner(store);
const chat = new ChatEngine(reasoner);
const staticFiles = { "/": ["./public/index.html", "text/html; charset=utf-8"], "/app.js": ["./public/app.js", "text/javascript; charset=utf-8"], "/style.css": ["./public/style.css", "text/css; charset=utf-8"] };
const send = (res, status, data) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(data)); };

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (req.method === "GET" && staticFiles[url.pathname]) { const [path, type] = staticFiles[url.pathname]; const body = await readFile(path); res.writeHead(200, { "content-type": type }); return res.end(body); }
    if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { status: "ok", name: "BLACKBOX", version: "0.3.0", stats: store.stats() });
    if (req.method === "GET" && url.pathname === "/knowledge") return send(res, 200, { records: store.search(url.searchParams.get("q") || "") });
    if (req.method === "GET" && url.pathname.startsWith("/knowledge/")) { const record = store.get(url.pathname.split("/").at(-1)); return record ? send(res, 200, record) : send(res, 404, { error: "knowledge record not found" }); }
    if (req.method === "POST" && url.pathname === "/knowledge") { const record = store.add(await readJson(req)); await persistence.save(store); return send(res, 201, record); }
    if (req.method === "POST" && url.pathname === "/chat") return send(res, 200, chat.reply(await readJson(req)));
    if (req.method === "GET" && url.pathname.startsWith("/chat/")) { const history = chat.history(url.pathname.split("/").at(-1)); return history ? send(res, 200, history) : send(res, 404, { error: "chat session not found" }); }
    if (req.method === "POST" && url.pathname === "/reason") { const body = await readJson(req); if (typeof body.query !== "string") return send(res, 400, { error: "query is required" }); return send(res, 200, reasoner.answer(body.query)); }
    if (req.method === "POST" && url.pathname === "/calculate") return send(res, 200, reasoner.calculate((await readJson(req)).expression));
    return send(res, 404, { error: "route not found" });
  } catch (error) { return send(res, 400, { error: error.message }); }
});

async function readJson(req) { let raw = ""; for await (const chunk of req) { raw += chunk; if (raw.length > 100000) throw new Error("request body too large"); } try { return JSON.parse(raw || "{}"); } catch { throw new Error("invalid JSON body"); } }
const port = Number(process.env.PORT || 3000);
await persistence.load(store);
server.listen(port, process.env.HOST || "127.0.0.1", () => console.log("BLACKBOX runtime listening on :" + port));