import { randomUUID } from "node:crypto";

export class VoiceInteraction {
  constructor({ voice, aiCore, chatPersistence = null }) {
    if (!voice || !aiCore) throw new TypeError("voice and AI core engines are required");
    this.voice = voice;
    this.aiCore = aiCore;
    this.chatPersistence = chatPersistence;
    this.sessions = new Map();
  }

  #session(sessionId) {
    const id = typeof sessionId === "string" && sessionId.trim() ? sessionId.trim() : randomUUID();
    let session = this.sessions.get(id);
    if (!session) {
      session = { id, state: "idle", turns: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      this.sessions.set(id, session);
    }
    return session;
  }

  plan(transcript) {
    const text = String(transcript || "").trim();
    if (!text || text.length > 4000) throw new TypeError("transcript must contain 1 to 4000 characters");
    const lower = text.toLocaleLowerCase();
    const image = text.match(/^(?:please\\s+)?(?:make|create|generate)\\s+(?:an?\\s+)?image(?:\\s+of)?\\s+(.+)$/i)
      || text.match(/^(?:image|tasveer|photo)\\s+(?:banao|banaye|generate)\\s+(.+)$/i);
    if (image) return { task: "image", prompt: image[1].trim(), acknowledgement: "I am generating your image." };
    const video = text.match(/^(?:make|create|generate)\\s+(?:a\\s+)?video(?:\\s+of)?\\s+(.+)$/i)
      || text.match(/^(?:video|clip)\\s+(?:banao|banaye)\\s+(.+)$/i);
    if (video) return { task: "video", prompt: video[1].trim(), acknowledgement: "I am checking the video engine." };
    const normalizedMath = lower
      .replace(/\\b(guna|multiply|times)\\b/g, "*")
      .replace(/\\b(jodo|plus|add)\\b/g, "+")
      .replace(/\\b(ghatao|minus|subtract)\\b/g, "-")
      .replace(/\\b(bhaag|divide|divided by)\\b/g, "/")
      .replace(/\\b(kitna hota hai|kitna hai)\\b/g, "")
      .replace(/[?।]$/, "").trim();
    const calculation = text.match(/^(?:calculate|solve|what is|hisab)\\s+(.+)$/i)
      || (/\\b(?:kitna hota hai|kitna hai)\\b/.test(lower) && normalizedMath.match(/[\\d()]+\\s*(?:[+\\-*/]\\s*[\\d()]+\\s*)+/))
      || (/\\b(?:guna|jodo|ghatao|bhaag)\\b/.test(lower) && normalizedMath.match(/[\\d()]+\\s*(?:[+\\-*/]\\s*[\\d()]+\\s*)+/));
    if (calculation) {
      const expression = (calculation[1] || normalizedMath).toLocaleLowerCase()
        .replace(/\\b(guna|multiply|times)\\b/g, "*")
        .replace(/\\b(jodo|plus|add)\\b/g, "+")
        .replace(/\\b(ghatao|minus|subtract)\\b/g, "-")
        .replace(/\\b(bhaag|divide|divided by)\\b/g, "/")
        .replace(/\\b(kitna hota hai|kitna hai)\\b/g, "")
        .replace(/[?।]$/, "").trim();
      return { task: "calculate", expression, acknowledgement: "I am calculating that." };
    }
    return { task: "chat", message: text, acknowledgement: "Let me think about that." };
  }

  async #speak(text) {
    try {
      return await this.voice.speak({ text });
    } catch (error) {
      return { generated: false, error: error.message, mimeType: "audio/wav", audioBase64: "" };
    }
  }

  async processTranscript({ transcript, sessionId } = {}) {
    const session = this.#session(sessionId);
    if (session.state === "processing") throw new Error("this voice session is already processing a turn");
    const plan = this.plan(transcript);
    session.state = "processing";
    session.updatedAt = new Date().toISOString();
    try {
      let output;
      if (plan.task === "image" && !this.aiCore.engines.media.capabilities().image.available) {
        output = { task: "image", result: { available: false, status: "training-required" } };
      } else {
        output = await this.aiCore.execute({ ...plan, sessionId: session.id });
      }
      if (plan.task === "chat" && this.chatPersistence) await this.chatPersistence.save(this.aiCore.engines.chat);
      const result = output.result;
      let responseText;
      if (plan.task === "image") {
        responseText = result?.imageUrl ? "Your image is ready." : "Image generation is not ready yet. The BLACKBOX image engine needs its training checkpoint.";
      } else if (plan.task === "video") {
        responseText = result?.available ? "Your video task has been accepted." : "The BLACKBOX video engine is not implemented yet.";
      } else if (plan.task === "calculate") {
        responseText = "The result is " + result.value + ".";
      } else {
        responseText = result?.message || result?.answer || "I could not produce a response.";
      }
      const speech = await this.#speak(responseText);
      session.turns++;
      session.state = "idle";
      session.updatedAt = new Date().toISOString();
      return {
        sessionId: session.id, transcript, task: plan.task,
        acknowledgement: plan.acknowledgement, responseText, result, speech,
        state: session.state, turn: session.turns
      };
    } catch (error) {
      session.state = "error";
      session.updatedAt = new Date().toISOString();
      throw error;
    }
  }

  async processAudio({ audioBase64, sessionId } = {}) {
    const recognition = await this.voice.recognize({ audioBase64 });
    if (!recognition.matched) {
      const responseText = "I did not recognize that phrase. Please enroll the phrase first, then try again.";
      const speech = await this.#speak(responseText);
      return { sessionId: sessionId || null, recognized: false, recognition, responseText, speech };
    }
    const result = await this.processTranscript({ transcript: recognition.text, sessionId });
    return { ...result, recognized: true, recognition };
  }

  status() {
    return {
      connected: true, interaction: "voice-first", activeSessions: this.sessions.size,
      sessions: [...this.sessions.values()].map(({ id, state, turns, updatedAt }) => ({ id, state, turns, updatedAt })),
      recognition: this.voice.status()
    };
  }
}
