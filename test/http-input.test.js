import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { HttpInputError, readJson } from "../src/core/http-input.js";

function request(chunks, headers = {}) {
  const stream = Readable.from(chunks);
  stream.headers = headers;
  return stream;
}

test("reads JSON bodies across multiple UTF-8 chunks", async () => {
  const req = request([Buffer.from('{"name":"Bl'), Buffer.from('ackbox"}')]);
  assert.deepEqual(await readJson(req), { name: "Blackbox" });
});

test("accepts an empty body as an empty object", async () => {
  assert.deepEqual(await readJson(request([])), {});
});

test("rejects malformed JSON with a client error", async () => {
  await assert.rejects(readJson(request(["{bad"])), error =>
    error instanceof HttpInputError && error.statusCode === 400
  );
});

test("rejects non-object JSON bodies", async () => {
  await assert.rejects(readJson(request(["[1,2]"])), /JSON body must be an object/);
});

test("enforces byte limits including multibyte UTF-8", async () => {
  await assert.rejects(readJson(request([Buffer.from('{"x":"😀"}')]), 8), error =>
    error instanceof HttpInputError && error.statusCode === 413
  );
});

test("rejects oversized declared content length before reading", async () => {
  await assert.rejects(readJson(request([], { "content-length": "500" }), 100), error =>
    error instanceof HttpInputError && error.statusCode === 413
  );
});
