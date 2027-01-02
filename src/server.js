import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { KnowledgeStore } from "./core/knowledge-store.js";
import { KnowledgeSourceReputation } from "./core/source-reputation.js";
import { KnowledgeAuditLog } from "./core/audit-log.js";
import { KnowledgePersistence } from "./core/persistence.js";
import { ChatSessionPersistence } from "./core/chat-persistence.js";
import { KnowledgeVerifier } from "./core/knowledge-verifier.js";
import { KnowledgeQualityScorer } from "./core/knowledge-quality.js";
import { LearningIngest } from "./core/learning-ingest.js";
import { MediaEngine } from "./core/media-engine.js";
import { ImageGenerator } from "./core/image-generator.js";
import { Reasoner } from "./core/reasoner.js";
import { ChatEngine } from "./core/chat-engine.js";
import { LanguageModelClient } from "./core/language-model-client.js";
import { UnifiedAICore } from "./core/unified-ai-core.js";
import { RelationshipDiscovery } from "./core/relationship-discovery.js";
import { ConversationMemory } from "./core/conversation-memory.js";
import { ConversationMemoryPersistence } from "./core/conversation-memory-persistence.js";
import { VoiceEngine } from "./core/voice-engine.js";
import { VoiceInteraction } from "./core/voice-interaction.js";
import { readJson } from "./core/http-input.js";

const store = new KnowledgeStore();
const persistence = new KnowledgePersistence(process.env.BLACKBOX_DATA || "./data/knowledge.json");
const audit = new KnowledgeAuditLog();
const auditPath = process.env.BLACKBOX_AUDIT_DATA || "./data/knowledge-audit.json";
const chatPersistence = new ChatSessionPersistence(process.env.BLACKBOX_CHAT_DATA || "./data/chats.json");
const reasoner = new Reasoner(store);
const relationshipDiscovery = new RelationshipDiscovery(store);
const languageModel = new LanguageModelClient();
const memory = new ConversationMemory();
const memoryPersistence = new ConversationMemoryPersistence(process.env.BLACKBOX_MEMORY_DATA || "./data/memory.json");
const chat = new ChatEngine(reasoner, languageModel);
const voice = new VoiceEngine();
const aiCore = new UnifiedAICore({ chat, reasoner, media: new MediaEngine(), imageGenerator: new ImageGenerator(), knowledgeStore: store, memory, voice });
const voiceInteraction = new VoiceInteraction({ voice, aiCore, chatPersistence });
const verifier = new KnowledgeVerifier(store);
const quality = new KnowledgeQualityScorer(store, verifier);
const sourceReputation = new KnowledgeSourceReputation(store);
const learning = new LearningIngest(store, verifier);
const media = aiCore.engines.media;
const imageGenerator = aiCore.engines.imageGenerator;
const staticFiles = { "/": ["./public/index.html", "text/html; charset=utf-8"], "/app.js": ["./public/app.js", "text/javascript; charset=utf-8"], "/style.css": ["./public/style.css", "text/css; charset=utf-8"], "/voice.js": ["./public/voice.js", "text/javascript; charset=utf-8"] };
const send = (res, status, data) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(data)); };

const server = createServer({ requestTimeout: 120000, headersTimeout: 15000, keepAliveTimeout: 5000, maxRequestsPerSocket: 1000 }, async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (req.method === "GET" && staticFiles[url.pathname]) { const [path, type] = staticFiles[url.pathname]; const body = await readFile(path); res.writeHead(200, { "content-type": type }); return res.end(body); }
    if (req.method === "GET" && /^\/generated\/[0-9a-f-]+\.png$/i.test(url.pathname)) {
      const filename = url.pathname.slice("/generated/".length);
      const body = await readFile(join(process.env.BLACKBOX_IMAGE_OUTPUT || "data/generated", filename));
      res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" }); return res.end(body);
    }
    if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { status: "ok", name: "BLACKBOX", version: "0.6.0", stats: { knowledge: store.stats(), chat: chat.stats() } });
    if (req.method === "GET" && url.pathname === "/knowledge/relationship-candidates") { const limit = Math.min(500, Math.max(0, Number.parseInt(url.searchParams.get("limit") || "100", 10) || 0)); return send(res, 200, relationshipDiscovery.discover({ limit })); }
    if (req.method === "GET" && url.pathname === "/knowledge/quality") return send(res, 200, { summary: quality.summary(), records: quality.inspectAll() });
    if (req.method === "GET" && url.pathname.startsWith("/knowledge/") && url.pathname.endsWith("/quality")) { const id = decodeURIComponent(url.pathname.split("/")[2]); const record = store.get(id); return record ? send(res, 200, quality.inspect(record)) : send(res, 404, { error: "knowledge record not found" }); }
    if (req.method === "GET" && url.pathname === "/knowledge/sources") return send(res, 200, { sources: sourceReputation.list() });
    if (req.method === "GET" && url.pathname.startsWith("/knowledge/sources/") && url.pathname.endsWith("/reputation")) { const source = decodeURIComponent(url.pathname.slice("/knowledge/sources/".length, -"/reputation".length)); const reputation = sourceReputation.get(source); return reputation ? send(res, 200, reputation) : send(res, 404, { error: "knowledge source not found" }); }
    if (req.method === "GET" && url.pathname === "/knowledge") {
      const limitValue = url.searchParams.get("limit");
      const offsetValue = url.searchParams.get("offset");
      const confidenceValue = url.searchParams.get("minConfidence");
      const options = {};
      if (limitValue !== null) options.limit = Math.min(500, Math.max(0, Number.parseInt(limitValue, 10) || 0));
      if (offsetValue !== null) options.offset = Math.max(0, Number.parseInt(offsetValue, 10) || 0);
      if (confidenceValue !== null) options.minConfidence = Number(confidenceValue);
      for (const field of ["source", "subject", "predicate", "object", "sortBy"]) {
        const value = url.searchParams.get(field);
        if (value !== null) options[field] = value;
      }
      const records = url.searchParams.get("related") === "true"
        ? store.searchRelated(url.searchParams.get("q") || "", options)
        : store.search(url.searchParams.get("q") || "", options);
      return send(res, 200, { records, count: records.length, filters: options });
    }
    if (req.method === "GET" && url.pathname === "/knowledge/audit") { const limit = Math.min(500, Math.max(0, Number.parseInt(url.searchParams.get("limit") || "100", 10) || 0)); const offset = Math.max(0, Number.parseInt(url.searchParams.get("offset") || "0", 10) || 0); return send(res, 200, { events: audit.list({ recordId: url.searchParams.get("recordId") || undefined, action: url.searchParams.get("action") || undefined, limit, offset }), total: audit.snapshot().events.length }); }
    if (req.method === "GET" && url.pathname.startsWith("/knowledge/") && url.pathname.endsWith("/history") && url.pathname.split("/").length === 4) { const id = decodeURIComponent(url.pathname.split("/")[2]); const record = store.get(id); return record ? send(res, 200, { recordId: id, events: audit.list({ recordId: id, limit: 500 }) }) : send(res, 404, { error: "knowledge record not found" }); }
    if (req.method === "GET" && url.pathname === "/knowledge/export") {
      const snapshot = store.snapshot();
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="blackbox-knowledge-backup.json"' });
      return res.end(JSON.stringify({ exportedAt: new Date().toISOString(), snapshot }, null, 2));
    }
    if (req.method === "POST" && url.pathname === "/knowledge/import") {
      const body = await readJson(req, 10000000);
      const result = store.importSnapshot(body.snapshot, body.mode || "merge");
      await persistence.save(store);
      audit.append({ action: "import", recordIds: store.search().map(record => record.id), summary: { mode: result.mode, records: result.records, relationships: result.relationships } });
      await audit.save(auditPath);
      return send(res, 200, { imported: true, ...result });
    }
    if (req.method === "PATCH" && /^\/knowledge\/[^/]+$/.test(url.pathname)) {
      const id = decodeURIComponent(url.pathname.split("/").at(-1));
      const record = store.update(id, await readJson(req));
      if (!record) return send(res, 404, { error: "knowledge record not found" });
      await persistence.save(store);
      audit.append({ action: "update", recordIds: [id], summary: { fields: ["subject", "predicate", "object", "source", "confidence"].filter(key => Object.hasOwn(record, key)) } });
      await audit.save(auditPath);
      return send(res, 200, record);
    }
    if (req.method === "DELETE" && /^\/knowledge\/[^/]+$/.test(url.pathname)) {
      const id = decodeURIComponent(url.pathname.split("/").at(-1));
      const result = store.delete(id);
      if (!result) return send(res, 404, { error: "knowledge record not found" });
      await persistence.save(store);
      audit.append({ action: "delete", recordIds: [id], summary: { relationshipsDeleted: result.relationshipsDeleted } });
      await audit.save(auditPath);
      return send(res, 200, { deleted: true, ...result });
    }
    if (req.method === "GET" && url.pathname.startsWith("/knowledge/") && url.pathname.endsWith("/evidence")) { const id = decodeURIComponent(url.pathname.split("/")[2]); const evidence = store.evidence(id); return evidence === null ? send(res, 404, { error: "knowledge record not found" }) : send(res, 200, { recordId: id, evidence }); }
    if (req.method === "POST" && url.pathname.startsWith("/knowledge/") && url.pathname.endsWith("/evidence")) { const id = decodeURIComponent(url.pathname.split("/")[2]); const evidence = store.addEvidence(id, await readJson(req)); if (!evidence) return send(res, 404, { error: "knowledge record not found" }); await persistence.save(store); audit.append({ action: evidence.duplicate ? "evidence-duplicate" : "evidence-added", recordIds: [id], summary: { source: evidence.source, type: evidence.type, confidence: evidence.confidence, duplicate: evidence.duplicate } }); await audit.save(auditPath); return send(res, evidence.duplicate ? 200 : 201, evidence); }
    if (req.method === "GET" && url.pathname.startsWith("/knowledge/")) { const record = store.get(url.pathname.split("/").at(-1)); return record ? send(res, 200, record) : send(res, 404, { error: "knowledge record not found" }); }
    if (req.method === "POST" && url.pathname === "/knowledge") { const record = store.add(await readJson(req)); await persistence.save(store); audit.append({ action: record.duplicate ? "duplicate-source-added" : "create", recordIds: [record.id], summary: { source: record.source, duplicate: record.duplicate } }); await audit.save(auditPath); return send(res, 201, record); }
    if (req.method === "POST" && url.pathname === "/knowledge/bulk") { const body = await readJson(req, 1000000); const result = learning.bulk(body.records, body.links || []); await persistence.save(store); audit.append({ action: "bulk-import", recordIds: result.records.map(record => record.id), summary: { accepted: result.accepted, newRecords: result.newRecords, duplicates: result.duplicates, relationshipsCreated: result.relationshipsCreated } }); await audit.save(auditPath); return send(res, 201, result); }
    if (req.method === "POST" && url.pathname === "/learn") { const result = learning.ingest((await readJson(req)).records); await persistence.save(store); audit.append({ action: "learn", recordIds: store.search().slice(-result.accepted).map(record => record.id), summary: { accepted: result.accepted, newRecords: result.newRecords, duplicates: result.duplicates } }); await audit.save(auditPath); return send(res, 201, result); }
    if (req.method === "GET" && url.pathname === "/knowledge/conflicts") return send(res, 200, { conflicts: verifier.conflictGroups() });
    if (req.method === "POST" && url.pathname === "/knowledge/conflicts/resolve") {
      const body = await readJson(req);
      if (typeof body.subject !== "string" || typeof body.predicate !== "string" || typeof body.recordId !== "string") return send(res, 400, { error: "subject, predicate and recordId are required" });
      const result = verifier.resolve(body.subject, body.predicate, body.recordId);
      await persistence.save(store);
      audit.append({ action: "conflict-resolution", recordIds: [body.recordId], summary: { subject: body.subject, predicate: body.predicate } });
      await audit.save(auditPath);
      return send(res, 200, result);
    }
    if (req.method === "GET" && url.pathname === "/verify") return send(res, 200, { records: verifier.inspectAll() });
    if (req.method === "GET" && url.pathname.startsWith("/verify/")) { const record = store.get(url.pathname.split("/").at(-1)); return record ? send(res, 200, verifier.inspect(record)) : send(res, 404, { error: "knowledge record not found" }); }
    if (req.method === "GET" && url.pathname === "/ai/status") return send(res, 200, aiCore.status());
    if (req.method === "GET" && url.pathname === "/voice/status") return send(res, 200, voiceInteraction.status());
    if (req.method === "POST" && url.pathname === "/voice/enroll") return send(res, 201, await voice.enroll(await readJson(req, 1500000)));
    if (req.method === "POST" && url.pathname === "/voice/recognize") return send(res, 200, await voice.recognize(await readJson(req, 1500000)));
    if (req.method === "POST" && url.pathname === "/voice/turn") return send(res, 200, await voiceInteraction.processTranscript(await readJson(req)));
    if (req.method === "POST" && url.pathname === "/voice/turn/audio") return send(res, 200, await voiceInteraction.processAudio(await readJson(req, 1500000)));
    if (req.method === "POST" && url.pathname === "/voice/speak") return send(res, 200, await voice.speak(await readJson(req)));
    if (req.method === "POST" && url.pathname === "/ai/execute") { const output = await aiCore.execute(await readJson(req)); if (output.task === "chat") await chatPersistence.save(chat); if (output.task === "memory" && output.result?.deleted !== false) await memoryPersistence.save(memory); return send(res, 200, output); }
    if (req.method === "POST" && url.pathname === "/chat") { const output = await aiCore.execute({ ...await readJson(req), task: "chat" }); await chatPersistence.save(chat); return send(res, 200, output.result); }
    if (req.method === "POST" && url.pathname === "/chat/stream") {
      const output = await aiCore.execute({ ...await readJson(req), task: "chat" });
      const result = output.result;
      await chatPersistence.save(chat);
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        "connection": "keep-alive",
        "x-accel-buffering": "no"
      });
      res.flushHeaders?.();
      for (const token of Array.from(result.message)) {
        if (res.destroyed) return;
        res.write("event: token\ndata: " + JSON.stringify({ token }) + "\n\n");
        await new Promise(resolve => setTimeout(resolve, 8));
      }
      if (!res.destroyed) res.end("event: done\ndata: " + JSON.stringify({ sessionId: result.sessionId, history: result.history }) + "\n\n");
      return;
    }
    if (req.method === "GET" && url.pathname === "/chat") return send(res, 200, { sessions: chat.listSessions() });
    if (req.method === "GET" && url.pathname.startsWith("/chat/")) { const history = chat.history(decodeURIComponent(url.pathname.split("/").at(-1))); return history ? send(res, 200, history) : send(res, 404, { error: "chat session not found" }); }
    if (req.method === "PATCH" && url.pathname.split("/").length === 4 && url.pathname.split("/")[1] === "chat" && url.pathname.split("/")[3] !== "" && Number.isInteger(Number(url.pathname.split("/")[3]))) {
      const parts = url.pathname.split("/");
      const result = chat.editUserMessage(decodeURIComponent(parts[2]), Number(parts[3]), (await readJson(req)).content);
      await chatPersistence.save(chat);
      return send(res, 200, result);
    }
    if (req.method === "DELETE" && url.pathname.split("/").length === 4 && url.pathname.split("/")[1] === "chat" && url.pathname.split("/")[3] !== "" && Number.isInteger(Number(url.pathname.split("/")[3]))) {
      const parts = url.pathname.split("/");
      const result = chat.deleteMessage(decodeURIComponent(parts[2]), Number(parts[3]));
      await chatPersistence.save(chat);
      return send(res, 200, result);
    }
    if (req.method === "POST" && url.pathname.split("/").length === 4 && url.pathname.split("/")[1] === "chat" && url.pathname.split("/")[3] === "regenerate") {
      const sessionId = decodeURIComponent(url.pathname.split("/")[2]);
      const result = chat.regenerate(sessionId);
      await chatPersistence.save(chat);
      return send(res, 200, result);
    }
    if (req.method === "DELETE" && url.pathname.split("/").length === 3 && url.pathname.split("/")[1] === "chat") {
      const sessionId = decodeURIComponent(url.pathname.split("/")[2]);
      const deleted = chat.deleteSession(sessionId);
      await chatPersistence.save(chat);
      return deleted ? send(res, 200, { deleted: true, sessionId }) : send(res, 404, { error: "chat session not found" });
    }
    if (req.method === "POST" && url.pathname === "/reason") { const body = await readJson(req); return send(res, 200, (await aiCore.execute({ ...body, task: "reason" })).result); }
    if (req.method === "POST" && url.pathname === "/reason/explain") { const body = await readJson(req); if (typeof body.query !== "string") return send(res, 400, { error: "query is required" }); return send(res, 200, reasoner.explain(body.query, body.filters || {})); }
    if (req.method === "POST" && url.pathname === "/calculate") return send(res, 200, (await aiCore.execute({ ...await readJson(req), task: "calculate" })).result);
    if (req.method === "GET" && url.pathname === "/media/capabilities") return send(res, 200, media.capabilities());
    if (req.method === "POST" && url.pathname === "/media/generate") {
      const result = (await aiCore.execute({ ...await readJson(req), task: "image" })).result;
      return send(res, 201, result);
    }
    if (req.method === "POST" && url.pathname === "/media/jobs") return send(res, 202, media.createJob(await readJson(req)));
    if (req.method === "GET" && url.pathname.startsWith("/media/jobs/")) { const job = media.get(url.pathname.split("/").at(-1)); return job ? send(res, 200, job) : send(res, 404, { error: "media job not found" }); }
    return send(res, 404, { error: "route not found" });
  } catch (error) {
    if (res.destroyed || res.writableEnded) return;
    const status = error.statusCode || (error.code === "ENOENT" ? 404 : 500);
    if (status >= 500) console.error("BLACKBOX request failed:", error);
    return send(res, status, { error: status >= 500 ? "internal server error" : error.message });
  }
});

const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("PORT must be an integer between 0 and 65535");

await persistence.load(store);
await chatPersistence.load(chat);
await memoryPersistence.load(memory);
await audit.load(auditPath);

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log("BLACKBOX received " + signal + "; shutting down gracefully");
  server.close(async error => {
    try {
      await Promise.all([
        persistence.save(store),
        chatPersistence.save(chat),
        memoryPersistence.save(memory),
        audit.save(auditPath)
      ]);
      if (error) throw error;
      console.log("BLACKBOX shutdown complete");
      process.exitCode = 0;
    } catch (saveError) {
      console.error("BLACKBOX shutdown persistence failed:", saveError);
      process.exitCode = 1;
    }
  });
  server.closeIdleConnections?.();
}
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
server.on("clientError", (error, socket) => {
  console.warn("BLACKBOX HTTP client error:", error.message);
  if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\\r\\nConnection: close\\r\\n\\r\\n");
});
server.listen(port, process.env.HOST || "127.0.0.1", () => console.log("BLACKBOX runtime listening on :" + port));
