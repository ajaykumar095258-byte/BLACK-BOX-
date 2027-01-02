import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);

export class LanguageModelClient {
  constructor({
    checkpoint = process.env.BLACKBOX_LANGUAGE_CHECKPOINT,
    python = process.env.BLACKBOX_PYTHON || "python",
    timeoutMs = 30000,
    maxNewTokens = 160
  } = {}) {
    this.checkpoint = checkpoint || "";
    this.python = python;
    this.timeoutMs = timeoutMs;
    this.maxNewTokens = maxNewTokens;
  }

  get enabled() { return Boolean(this.checkpoint); }

  async generate(prompt) {
    if (!this.enabled) return null;
    if (typeof prompt !== "string" || !prompt.trim()) throw new TypeError("prompt is required");
    const { stdout } = await execute(this.python, [
      "language-model/generate.py",
      "--checkpoint", this.checkpoint,
      "--prompt", prompt.slice(0, 4000),
      "--max-new-tokens", String(this.maxNewTokens),\n      "--continuation-only"
    ], {
      timeout: this.timeoutMs,
      maxBuffer: 1024 * 1024,
      windowsHide: true
    });
    const answer = stdout.trim();
    return answer || null;
  }
}
