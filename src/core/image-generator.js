import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const run = promisify(execFile);
export class ImageGenerator {
  constructor({ checkpoint = process.env.BLACKBOX_IMAGE_MODEL || "data/models/blackbox-rpf.pt",
    outputDir = process.env.BLACKBOX_IMAGE_OUTPUT || "data/generated" } = {}) {
    this.checkpoint = checkpoint;
    this.outputDir = outputDir;
  }

  async generate(prompt) {
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 4000) {
      throw new TypeError("prompt must contain 1 to 4000 characters");
    }
    await mkdir(this.outputDir, { recursive: true });
    const id = randomUUID();
    const filename = id + ".png";
    const output = path.join(this.outputDir, filename);
    const python = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
    const { stdout } = await run(python, [
      "image-model/generate.py", "--checkpoint", this.checkpoint,
      "--prompt", prompt.trim(), "--output", output
    ], { timeout: 120000, maxBuffer: 1024 * 1024 });
    return { ...JSON.parse(stdout), id, imageUrl: "/generated/" + filename };
  }
}
