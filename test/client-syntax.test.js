import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("browser application script has valid JavaScript syntax", () => {
  const appPath = fileURLToPath(new URL("../public/app.js", import.meta.url));
  assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", appPath], { stdio: "pipe" }));
});
