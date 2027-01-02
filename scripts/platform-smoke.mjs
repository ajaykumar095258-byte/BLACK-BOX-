import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import process from "node:process";

const major = Number(process.versions.node.split(".")[0]);
assert.ok(major >= 20, `BLACKBOX requires Node.js 20+, found ${process.version}`);
for (const path of ["src/server.js", "public/index.html", "public/app.js", "image-model/requirements.txt", "language-model"]) {
  assert.ok(existsSync(path), `Required runtime path is missing: ${path}`);
}

const candidates = process.platform === "win32"
  ? [{ command: "py", args: ["-3", "--version"] }, { command: "python", args: ["--version"] }]
  : [{ command: "python3", args: ["--version"] }, { command: "python", args: ["--version"] }];
let python = null;
for (const candidate of candidates) {
  const result = spawnSync(candidate.command, candidate.args, { encoding: "utf8" });
  if (result.status === 0) {
    python = (result.stdout || result.stderr).trim();
    break;
  }
}
assert.ok(python, "Python 3.11+ is required for BLACKBOX learning and image-training features");
const pythonVersion = python.match(/Python (\d+)\.(\d+)/);
assert.ok(pythonVersion && (Number(pythonVersion[1]) > 3 || (Number(pythonVersion[1]) === 3 && Number(pythonVersion[2]) >= 11)), `Python 3.11+ required; found ${python}`);
console.log(`Platform check PASS: ${process.platform}/${process.arch}, Node ${process.version}, ${python}`);
