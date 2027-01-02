import { execFile } from "node:child_process";
import { promisify } from "node:util";

const defaultRunner = promisify(execFile);
const MAX_PROMPT_CHARS = 4000;
const MAX_NEW_TOKENS = 512;

export class LanguageModelClient {
  constructor({
    checkpoint = process.env.BLACKBOX_LANGUAGE_CHECKPOINT,
    python = process.env.BLACKBOX_PYTHON || "python",
    timeoutMs = 30000,
    maxNewTokens = 160,
    temperature = 0.8,
    topK = 40,
    seed = 7,
    runner = defaultRunner
  } = {}) {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1) throw new RangeError("timeoutMs must be a positive integer");
    if (!Number.isInteger(maxNewTokens) || maxNewTokens < 1 || maxNewTokens > MAX_NEW_TOKENS) {
      throw new RangeError("maxNewTokens must be between 1 and 512");
    }
    if (typeof temperature !== "number" || !Number.isFinite(temperature) || temperature <= 0) {
      throw new RangeError("temperature must be a positive finite number");
    }
    if (!Number.isInteger(topK) || topK < 1) throw new RangeError("topK must be a positive integer");
    if (!Number.isInteger(seed)) throw new TypeError("seed must be an integer");
    if (typeof runner !== "function") throw new TypeError("runner must be a function");
    this.checkpoint = checkpoint || "";
    this.python = python;
    this.timeoutMs = timeoutMs;
    this.maxNewTokens = maxNewTokens;
    this.temperature = temperature;
    this.topK = topK;
    this.seed = seed;
    this.runner = runner;
  }

  get enabled() { return Boolean(this.checkpoint); }

  status() {
    return {
      enabled: this.enabled,
      runtime: "python-cpu",
      checkpointConfigured: this.enabled,
      maxNewTokens: this.maxNewTokens,
      timeoutMs: this.timeoutMs
    };
  }

  async generate(prompt, options = {}) {
    if (!this.enabled) return null;
    if (typeof prompt !== "string" || !prompt.trim()) throw new TypeError("prompt is required");
    if (!options || typeof options !== "object" || Array.isArray(options)) throw new TypeError("generation options must be an object");
    const maxNewTokens = options.maxNewTokens ?? this.maxNewTokens;
    const temperature = options.temperature ?? this.temperature;
    const topK = options.topK ?? this.topK;
    const seed = options.seed ?? this.seed;
    if (!Number.isInteger(maxNewTokens) || maxNewTokens < 1 || maxNewTokens > MAX_NEW_TOKENS) {
      throw new RangeError("maxNewTokens must be between 1 and 512");
    }
    if (typeof temperature !== "number" || !Number.isFinite(temperature) || temperature <= 0) {
      throw new RangeError("temperature must be a positive finite number");
    }
    if (!Number.isInteger(topK) || topK < 1) throw new RangeError("topK must be a positive integer");
    if (!Number.isInteger(seed)) throw new TypeError("seed must be an integer");

    const { stdout = "" } = await this.runner(this.python, [
      "language-model/generate.py",
      "--checkpoint", this.checkpoint,
      "--prompt", prompt.slice(0, MAX_PROMPT_CHARS),
      "--max-new-tokens", String(maxNewTokens),
      "--temperature", String(temperature),
      "--top-k", String(topK),
      "--seed", String(seed),
      "--continuation-only"
    ], {
      timeout: this.timeoutMs,
      maxBuffer: 1024 * 1024,
      windowsHide: true
    });
    const answer = String(stdout).trim();
    return answer || null;
  }
}
