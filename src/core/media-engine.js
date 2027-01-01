import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

const TYPES = new Set(["image", "video"]);
export class MediaEngine {
  #jobs = new Map();
  capabilities() {
    const trained = existsSync(process.env.BLACKBOX_IMAGE_MODEL || "data/models/tinygen.pt");
    return {
      image: { available: trained, stage: trained ? "experimental-trained-model" : "training-required",
        output: trained ? "32x32 PNG" : "not yet supported",
        reason: trained ? "TinyGen checkpoint found; output quality is experimental." : "Train image-model/TinyGen with a local labeled image dataset first." },
      video: { available: false, stage: "foundation", output: "not yet supported", reason: "A video-generation model and rendering pipeline are not connected." }
    };
  }
  createJob({ type, prompt } = {}) {
    if (!TYPES.has(type)) throw new TypeError("type must be image or video");
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 4000) {
      throw new TypeError("prompt must contain 1 to 4000 characters");
    }
    const capability = this.capabilities()[type];
    const job = { id: randomUUID(), type, prompt: prompt.trim(), status: "blocked",
      createdAt: new Date().toISOString(), output: null, message: capability.reason };
    this.#jobs.set(job.id, job);
    return { ...job };
  }
  get(id) { const job = this.#jobs.get(String(id)); return job ? { ...job } : null; }
  list() { return [...this.#jobs.values()].map(job => ({ ...job })); }
}
