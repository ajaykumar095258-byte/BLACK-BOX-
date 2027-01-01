import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export class ChatSessionPersistence {
  constructor(filePath) { this.filePath = filePath; this.pending = Promise.resolve(); }
  async load(chat) {
    try {
      const snapshot = JSON.parse(await readFile(this.filePath, "utf8"));
      chat.restore(snapshot);
      return { loaded: true, sessions: chat.stats().sessions };
    } catch (error) {
      if (error.code === "ENOENT") return { loaded: false, sessions: 0 };
      throw new Error("chat database could not be loaded: " + error.message);
    }
  }
  save(chat) {
    const snapshot = chat.snapshot();
    const write = async () => {
      await mkdir(dirname(this.filePath), { recursive: true });
      const temporary = this.filePath + ".tmp";
      await writeFile(temporary, JSON.stringify(snapshot, null, 2), "utf8");
      await rename(temporary, this.filePath);
    };
    this.pending = this.pending.then(write, write);
    return this.pending.then(() => chat.stats());
  }
}
