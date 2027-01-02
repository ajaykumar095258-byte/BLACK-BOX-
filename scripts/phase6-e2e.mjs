import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ConversationMemory } from "../src/core/conversation-memory.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const fixturePath = join(root, "test-data", "phase6-bilingual.json");
const cases = JSON.parse(await readFile(fixturePath, "utf8"));
const dataDir = await mkdtemp(join(tmpdir(), "blackbox-phase6-"));
const reserve = createServer();
await new Promise((resolve, reject) => reserve.once("error", reject).listen(0, "127.0.0.1", resolve));
const port = reserve.address().port;
await new Promise(resolve => reserve.close(resolve));

const env = {
  ...process.env,
  HOST: "127.0.0.1",
  PORT: String(port),
  BLACKBOX_DATA: join(dataDir, "knowledge.json"),
  BLACKBOX_AUDIT_DATA: join(dataDir, "audit.json"),
  BLACKBOX_CHAT_DATA: join(dataDir, "chats.json"),
  BLACKBOX_MEMORY_DATA: join(dataDir, "memory.json"),
  BLACKBOX_IMAGE_OUTPUT: join(dataDir, "generated"),
  BLACKBOX_VOICE_DATA: join(dataDir, "voice-templates.json")
};
const child = spawn(process.execPath, ["src/server.js"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
let logs = "";
child.stdout.setEncoding("utf8");
child.stderr.setEncoding("utf8");
child.stdout.on("data", chunk => { logs += chunk; });
child.stderr.on("data", chunk => { logs += chunk; });

const base = `http://127.0.0.1:${port}`;
async function waitForServer() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("BLACKBOX exited during startup: " + logs);
    try {
      const response = await fetch(base + "/health");
      if (response.ok) return response.json();
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("BLACKBOX did not become healthy: " + logs);
}
async function json(path, options = {}) {
  const response = await fetch(base + path, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) }
  });
  const body = await response.json();
  assert.ok(response.ok, `${options.method || "GET"} ${path} returned ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

let stopped = false;
try {
  const health = await waitForServer();
  assert.equal(health.status, "ok");
  assert.equal(health.name, "BLACKBOX");

  const status = await json("/ai/status");
  assert.equal(status.engines.chat.connected, true);
  assert.equal(status.engines.reasoning.connected, true);
  assert.equal(status.engines.knowledge.connected, true);

  const record = await json("/knowledge", {
    method: "POST",
    body: JSON.stringify({ subject: "Earth", predicate: "is", object: "a planet", source: "phase6-e2e", confidence: 0.99 })
  });
  assert.ok(record.id);
  const search = await json("/knowledge?q=Earth");
  assert.ok(search.records.some(item => item.id === record.id));
  const answer = await json("/reason", { method: "POST", body: JSON.stringify({ query: "What is Earth?" }) });
  assert.equal(answer.ok, true);
  assert.match(answer.answer, /Earth/);

  const calculation = await json("/calculate", { method: "POST", body: JSON.stringify({ expression: "6 * (7 + 1)" }) });
  assert.equal(calculation.value, 48);

  const voiceAsset = await fetch(base + "/voice.js");
  assert.equal(voiceAsset.status, 200, "voice browser module must be served");
  const voiceSource = await voiceAsset.text();
  assert.match(voiceSource, /#voice-talk/);
  assert.match(voiceSource, /handsFreeLoop/);
  assert.match(voiceSource, /#voice-start/);

  const sampleRate = 16000;
  const sampleCount = sampleRate;
  const wav = Buffer.alloc(44 + sampleCount * 2);
  wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVE", 8); wav.write("fmt ", 12); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(sampleCount * 2, 40);
  for (let index = 0; index < sampleCount; index++) {
    wav.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * 220 * index / sampleRate)), 44 + index * 2);
  }
  const audioBase64 = wav.toString("base64");
  const enrolled = await json("/voice/enroll", {
    method: "POST",
    body: JSON.stringify({ phrase: "calculate 6 * 7", audioBase64 })
  });
  assert.equal(enrolled.enrolled, true);
  const recognized = await json("/voice/recognize", {
    method: "POST",
    body: JSON.stringify({ audioBase64 })
  });
  assert.equal(recognized.matched, true);
  assert.equal(recognized.text, "calculate 6 * 7");
  const audioTurn = await json("/voice/turn/audio", {
    method: "POST",
    body: JSON.stringify({ audioBase64, sessionId: "phase6-voice-audio-e2e" })
  });
  assert.equal(audioTurn.recognized, true);
  assert.equal(audioTurn.task, "calculate");
  assert.equal(audioTurn.responseText, "The result is 42.");
  assert.equal(audioTurn.speech.mimeType, "audio/wav");
  assert.ok(audioTurn.speech.audioBase64.length > 100);

  const hindiCalculation = await json("/voice/turn", {
    method: "POST",
    body: JSON.stringify({ sessionId: "phase6-hindi-voice-e2e", transcript: "8 guna 9 kitna hota hai" })
  });
  assert.equal(hindiCalculation.task, "calculate");
  assert.equal(hindiCalculation.responseText, "The result is 72.");
  const unavailableImage = await json("/voice/turn", {
    method: "POST",
    body: JSON.stringify({ sessionId: "phase6-image-voice-e2e", transcript: "Create an image of a forest" })
  });
  assert.match(unavailableImage.responseText, /training checkpoint/);
  assert.ok(unavailableImage.speech.audioBase64.length > 100);

  const voiceStatus = await json("/voice/status");
  assert.equal(voiceStatus.interaction, "voice-first");
  assert.equal(voiceStatus.recognition.unrestrictedSpeechToText, false);
  const voiceTurn = await json("/voice/turn", {
    method: "POST",
    body: JSON.stringify({ sessionId: "phase6-voice-e2e", transcript: "calculate 6 * 7" })
  });
  assert.equal(voiceTurn.task, "calculate");
  assert.equal(voiceTurn.responseText, "The result is 42.");
  assert.equal(voiceTurn.speech.mimeType, "audio/wav");
  assert.ok(voiceTurn.speech.audioBase64.length > 100);

  for (const item of cases) {
    const chat = await json("/chat", { method: "POST", body: JSON.stringify({ message: item.message }) });
    assert.equal(typeof chat.message, "string");
    assert.ok(chat.message.trim().length > 0, item.language + " chat response was empty");
    assert.ok(chat.sessionId);
    const history = await json("/chat/" + encodeURIComponent(chat.sessionId));
    assert.equal(history.history.length, 2);
  }

  const memory = await json("/ai/execute", {
    method: "POST",
    body: JSON.stringify({ task: "memory", action: "remember", key: "phase6-check", value: "temporary test value", sessionId: "phase6" })
  });
  assert.equal(memory.result.key, "phase6-check");
  const recalled = await json("/ai/execute", {
    method: "POST",
    body: JSON.stringify({ task: "memory", action: "recall", key: "phase6-check", sessionId: "phase6" })
  });
  assert.equal(recalled.result.value, "temporary test value");
  await json("/ai/execute", {
    method: "POST",
    body: JSON.stringify({ task: "memory", action: "forget", key: "phase6-check", sessionId: "phase6" })
  });
  const memoryStatus = await json("/ai/status");
  assert.equal(memoryStatus.engines.memory.items, 0, "memory lifecycle left a retained item");

  const memoryProbe = new ConversationMemory({ maxItems: 100 });
  for (let index = 0; index < 5000; index++) {
    const key = "leak-probe-" + index;
    memoryProbe.remember({ key, value: "temporary", sessionId: "leak-check" });
    memoryProbe.forget(key, "leak-check");
  }
  assert.equal(memoryProbe.stats().items, 0, "memory retained items after 5,000 remember/forget cycles");

  const loadStarted = performance.now();
  const load = await Promise.all(Array.from({ length: 30 }, () => fetch(base + "/health")));
  const loadDurationMs = performance.now() - loadStarted;
  assert.ok(load.every(response => response.status === 200), "concurrent health requests failed");
  assert.ok(loadDurationMs < 10000, "concurrent health requests exceeded the 10-second safety ceiling");

  const exportResult = await json("/knowledge/export");
  assert.ok(exportResult.snapshot.records.some(item => item.id === record.id));

  child.kill("SIGTERM");
  const exit = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("BLACKBOX did not shut down: " + logs)), 10000);
    child.once("exit", (code, signal) => { clearTimeout(timeout); resolve({ code, signal }); });
  });
  stopped = true;
  const gracefulExit = exit.code === 0 || (process.platform === "win32" && exit.code === null && exit.signal === "SIGTERM");
  assert.ok(gracefulExit, "BLACKBOX graceful shutdown failed: " + JSON.stringify(exit) + " " + logs);
  const persisted = JSON.parse(await readFile(join(dataDir, "knowledge.json"), "utf8"));
  assert.ok(persisted.records.some(item => item.id === record.id), "knowledge was not persisted on shutdown");
  console.log("Phase 6 E2E PASS: startup, health, voice asset delivery, WAV enrollment, local recognition, voice-to-task-to-speech, knowledge, reasoning, calculation, Hindi/English chat, memory lifecycle, 5,000-cycle memory-retention check, concurrent load, export and graceful persistence.");
} finally {
  if (!stopped && child.exitCode === null) {
    child.kill("SIGTERM");
    await new Promise(resolve => child.once("exit", resolve));
  }
  await rm(dataDir, { recursive: true, force: true });
}
