import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, writeFile, access } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const runFile = promisify(execFile);
const MAX_AUDIO_BYTES = 1024 * 1024;
const MAX_TEXT = 1000;

export class VoiceEngine {
  constructor({
    python = process.env.BLACKBOX_PYTHON || "python",
    storePath = process.env.BLACKBOX_VOICE_DATA || "./data/voice-templates.json",
    runner = runFile,
    tempRoot = tmpdir(),
    asrCheckpoint = process.env.BLACKBOX_ASR_CHECKPOINT || ""
  } = {}) {
    if (typeof python !== "string" || !python) throw new TypeError("python executable is required");
    if (typeof storePath !== "string" || !storePath) throw new TypeError("voice store path is required");
    if (typeof runner !== "function") throw new TypeError("runner must be a function");
    this.python = python;
    this.storePath = storePath;
    this.runner = runner;
    this.tempRoot = tempRoot;
    this.asrCheckpoint = asrCheckpoint;
  }

  #audio(value) {
    if (typeof value !== "string" || !value || value.length > Math.ceil(MAX_AUDIO_BYTES * 4 / 3) + 16) {
      throw new TypeError("audioBase64 must contain a WAV recording up to 1 MB");
    }
    const encoded = value.replace(/^data:audio\/wav;base64,/i, "");
    const buffer = Buffer.from(encoded, "base64");
    if (buffer.length < 44 || buffer.length > MAX_AUDIO_BYTES || buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
      throw new TypeError("audio must be a valid WAV recording up to 1 MB");
    }
    return buffer;
  }

  async #withAudio(audioBase64, callback) {
    const directory = await mkdtemp(join(this.tempRoot, "blackbox-voice-"));
    const audioPath = join(directory, "input.wav");
    try {
      await writeFile(audioPath, this.#audio(audioBase64), { mode: 0o600 });
      return await callback(audioPath, directory);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  async #run(args) {
    const { stdout = "" } = await this.runner(this.python, ["voice-model/voice_runtime.py", ...args], {
      timeout: 20000,
      maxBuffer: 1024 * 1024,
      windowsHide: true
    });
    return JSON.parse(String(stdout).trim());
  }

  enroll({ audioBase64, phrase } = {}) {
    if (typeof phrase !== "string" || !phrase.trim() || phrase.length > 240) {
      throw new TypeError("phrase must contain 1 to 240 characters");
    }
    return this.#withAudio(audioBase64, audioPath => this.#run([
      "enroll", "--audio", audioPath, "--label", phrase.trim(), "--store", this.storePath
    ]));
  }

  async recognize({ audioBase64 } = {}) {
    return this.#withAudio(audioBase64, async audioPath => {
      if (this.asrCheckpoint) {
        try {
          await access(this.asrCheckpoint);
          const { stdout = "" } = await this.runner(this.python, [
            "voice-model/asr_ctc.py", "recognize", "--audio", audioPath,
            "--checkpoint", this.asrCheckpoint
          ], { timeout: 120000, maxBuffer: 1024 * 1024, windowsHide: true });
          const result = JSON.parse(String(stdout).trim());
          return { ...result, matched: Boolean(result.recognized), mode: "trained-ctc-asr" };
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
      }
      return this.#run(["recognize", "--audio", audioPath, "--store", this.storePath]);
    });
  }

  async speak({ text } = {}) {
    if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT) {
      throw new TypeError("text must contain 1 to 1000 characters");
    }
    const directory = await mkdtemp(join(this.tempRoot, "blackbox-speech-"));
    const outputPath = join(directory, "speech.wav");
    try {
      const metadata = await this.#run(["synthesize", "--text", text.trim(), "--output", outputPath]);
      const audio = await readFile(outputPath);
      return { ...metadata, mimeType: "audio/wav", audioBase64: audio.toString("base64") };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  status() {
    return {
      connected: true,
      mode: this.asrCheckpoint && existsSync(this.asrCheckpoint) ? "trained-ctc-with-enrolled-phrase-fallback" : "offline-enrolled-phrase-recognition",
      unrestrictedSpeechToText: Boolean(this.asrCheckpoint && existsSync(this.asrCheckpoint)),
      asrCheckpoint: this.asrCheckpoint && existsSync(this.asrCheckpoint) ? this.asrCheckpoint : null,
      synthesis: "experimental-formant",
      storePath: this.storePath
    };
  }
}
