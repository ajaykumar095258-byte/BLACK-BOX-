const TASKS = new Set(["chat", "reason", "calculate", "image", "video", "status"]);

export class UnifiedAICore {
  constructor({ chat, reasoner, media, imageGenerator, knowledgeStore }) {
    for (const [name, value] of Object.entries({ chat, reasoner, media, imageGenerator, knowledgeStore })) {
      if (!value) throw new TypeError(name + " engine is required");
    }
    this.engines = { chat, reasoner, media, imageGenerator, knowledgeStore };
  }

  route(input = {}) {
    const task = typeof input.task === "string" ? input.task.trim().toLowerCase() : "";
    if (task) {
      if (!TASKS.has(task)) throw new TypeError("unsupported task");
      return task;
    }
    if (typeof input.message === "string" && input.message.trim()) return "chat";
    throw new TypeError("task or message is required");
  }

  status() {
    const { chat, reasoner, media, knowledgeStore } = this.engines;
    const languageModel = chat.languageModel;
    return {
      name: "BLACKBOX Unified AI Core",
      version: 1,
      engines: {
        chat: {
          connected: true,
          localLanguageModel: Boolean(languageModel?.enabled),
          languageRuntime: typeof languageModel?.status === "function"
            ? languageModel.status()
            : { enabled: Boolean(languageModel?.enabled) }
        },
        reasoning: { connected: true },
        knowledge: { connected: true, records: knowledgeStore.stats().records },
        media: { connected: true, capabilities: media.capabilities() }
      }
    };
  }

  async execute(input = {}) {
    const task = this.route(input);
    const { chat, reasoner, media, imageGenerator } = this.engines;
    if (task === "status") return { task, result: this.status() };
    if (task === "chat") {
      const result = await chat.replyWithModel({ sessionId: input.sessionId, message: input.message });
      return { task, result };
    }
    if (task === "reason") {
      if (typeof input.query !== "string" || !input.query.trim()) throw new TypeError("query is required");
      return { task, result: reasoner.answer(input.query, input.filters || {}) };
    }
    if (task === "calculate") {
      if (typeof input.expression !== "string") throw new TypeError("expression is required");
      return { task, result: reasoner.calculate(input.expression) };
    }
    if (task === "image") {
      if (typeof input.prompt !== "string" || !input.prompt.trim()) throw new TypeError("prompt is required");
      return { task, result: await imageGenerator.generate(input.prompt) };
    }
    const capability = media.capabilities().video;
    return { task, result: { available: false, status: "not-implemented", message: capability.reason } };
  }
}
