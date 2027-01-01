import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

const TYPES = new Set(["image", "video"]);
export class MediaEngine {
  #jobs = new Map();
  capabilities() {
    const trained = existsSync(process.env.BLACKBOX_IMAGE_MODEL || "data/models/blackbox-rpf.pt");
    return {
      image: {
        available: trained,
        stage: trained ? "experimental-trained-field" : "training-required",
        output: trained ? "trained image resolution PNG" : "not yet supported",
        architecture: "BLACKBOX-Relational-Pixel-Field-v2",
        conditioning: "trained class and sample-memory selection",
        reason: trained
          ? "Project-authored RPF v2 checkpoint found; image quality and generalization remain experimental."
          : "Train BLACKBOX RPF v2 using a local labeled image dataset first."
      },
      video: {
        available: false,
        stage: "not-implemented",
        output: "not yet supported",
        reason: "BLACKBOX video learning, temporal consistency and frame synthesis are not implemented."
      }
    };
  }
  createJob({ type, prompt } = {}) {
    if (!TYPES.has(type)) throw new TypeError("type must be image or video");
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 4000) {
      throw new TypeError("prompt must contain 1 to 4000 characters");
    }
    const capability = this.capabilities()[type];
    const job = {
      id: randomUUID(), type, prompt: prompt.trim(), status: "blocked",
      createdAt: new Date().toISOString(), output: null, message: capability.reason
    };
    this.#jobs.set(job.id, job);
    return { ...job };
  }
  get(id) { const job = this.#jobs.get(String(id)); return job ? { ...job } : null; }
  list() { return [...this.#jobs.values()].map(job => ({ ...job })); }
}
