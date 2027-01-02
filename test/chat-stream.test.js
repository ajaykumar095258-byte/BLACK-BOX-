import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:net";

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

test("HTTP chat stream emits incremental token events and a final persisted history", async () => {
  const directory = await mkdtemp(join(tmpdir(), "blackbox-stream-"));
  const port = await freePort();
  const base = "http://127.0.0.1:" + port;
  const child = spawn(process.execPath, ["src/server.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      BLACKBOX_DATA: join(directory, "knowledge.json"),
      BLACKBOX_AUDIT_DATA: join(directory, "audit.json"),
      BLACKBOX_CHAT_DATA: join(directory, "chats.json")
    },
    stdio: "ignore"
  });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) throw new Error("BLACKBOX server exited before becoming ready");
      try {
        const response = await fetch(base + "/health");
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    assert.equal(ready, true, "server should become ready");
    const response = await fetch(base + "/chat/stream", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Hello" })
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/event-stream/);
    const stream = await response.text();
    const events = stream.split("\n\n").filter(Boolean);
    const tokenEvents = events.filter(event => event.startsWith("event: token"));
    const doneEvent = events.find(event => event.startsWith("event: done"));
    assert.ok(tokenEvents.length > 1, "response should arrive as multiple token events");
    assert.ok(doneEvent, "stream should finish with a done event");
    const tokenText = tokenEvents.map(event => JSON.parse(event.split("\n").find(line => line.startsWith("data: ")).slice(6)).token).join("");
    const finalData = JSON.parse(doneEvent.split("\n").find(line => line.startsWith("data: ")).slice(6));
    assert.equal(tokenText, finalData.history.at(-1).content);
    assert.ok(finalData.sessionId);
    const history = await fetch(base + "/chat/" + encodeURIComponent(finalData.sessionId));
    assert.equal(history.status, 200);
    assert.equal((await history.json()).history.at(-1).content, tokenText);
  } finally {
    child.kill("SIGTERM");
    await new Promise(resolve => { if (child.exitCode !== null || child.signalCode !== null) resolve(); else child.once("exit", resolve); });
    await rm(directory, { recursive: true, force: true });
  }
});
