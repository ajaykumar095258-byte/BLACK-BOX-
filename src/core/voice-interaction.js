export class VoiceInteraction {
  constructor({ voice, aiCore, chatPersistence = null }) {
    if (!voice || !aiCore) throw new TypeError("voice and AI core engines are required");
    this.voice = voice;
    this.aiCore = aiCore;
    this.chatPersistence = chatPersistence;
    this.sessions = new Map();
  }

  #session(sessionId) {
    const id = typeof sessionId === "string" && sessionId.trim() ? sessionId.trim() : crypto.randomUUID();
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
    const image = lower.match(/^(?:please\s+)?(?:make|create|generate)\s+(?:an?\s+)?image(?:\s+of)?\s+(.+)$/i)
      || lower.match(/^(?:image|tasveer|photo)\s+(?:banao|banaye|generate)\s+(.+)$/i);
    if (image) return { task: "image", prompt: image[1].trim(), acknowledgement: "I am generating your image." };
    const calculation = text.match(/^(?:calculate|solve|what is)\s+(.+)$/i)
      || text.match(/^(?:hisab|calculate)\s+(.+)$/i);
    if (calculation) return { task: "calculate", expression: calculation[1].replace(/\?$/, "").trim(), acknowledgement: "I am calculating that." };
    const video = lower.match(/^(?:make|create|generate)\s+(?:a\s+)?video(?:\s+of)?\s+(.+)$/i);
    if (video) return { task: "video", prompt: video[1].trim(), acknowledgement: "I am checking the video engine." };
    return { task: "chat", message: text, acknowledgement: "Let me think about that." };
  }

  async processTranscript({ transcript, sessionId } = {}) {
    const session = this.#session(sessionId);
    if (session.state === "processing") throw new Error("this voice session is already processing a turn");
    const plan = this.plan(transcript);
    session.state = "processing";
    session.updatedAt = new Date().toISOString();
    try {
      const output = await this.aiCore.execute({ ...plan, sessionId: session.id });
      if (plan.task === "chat" && this.chatPersistence) await this.chatPersistence.save(this.aiCore.engines.chat);
      const result = output.result;
      let responseText;
      if (plan.task === "image") {
        responseText = result?.imageUrl
          ? "Your image is ready."
          : "Image generation did not return an image.";
      } else if (plan.task === "video") {
        responseText = result?.available
          ? "Your video task has been accepted."
          : "The video engine is not available yet.";
      } else if (plan.task === "calculate") {
        responseText = "The result is " + result.value + ".";
      } else {
        responseText = result?.message || result?.answer || "I could not produce a response.";
      }
      const speech = await this.voice.speak({ text: responseText });
      session.turns++;
      session.state = "idle";
      session.updatedAt = new Date().toISOString();
      return {
        sessionId: session.id,
        transcript,
        task: plan.task,
        acknowledgement: plan.acknowledgement,
        responseText,
        result,
        speech,
        state: session.state,
        turn: session.turns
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
      return { sessionId: sessionId || null, recognized: false, recognition, responseText: "I did not recognize that phrase. Enroll the phrase first, then try again." };
    }
    const result = await this.processTranscript({ transcript: recognition.text, sessionId });
    return { ...result, recognized: true, recognition };
  }

  status() {
    return {
      connected: true,
      interaction: "voice-first",
      activeSessions: this.sessions.size,
      sessions: [...this.sessions.values()].map(({ id, state, turns, updatedAt }) => ({ id, state, turns, updatedAt })),
      recognition: this.voice.status()
    };
  }
}
