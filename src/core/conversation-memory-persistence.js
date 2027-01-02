import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export class ConversationMemoryPersistence {
  constructor(filePath) { this.filePath = filePath; this.pending = Promise.resolve(); }
  async load(memory) {
    try {
      const snapshot = JSON.parse(await readFile(this.filePath, "utf8"));
      memory.restore(snapshot);
      return { loaded: true, ...memory.stats() };
    } catch (error) {
      if (error.code === "ENOENT") return { loaded: false, ...memory.stats() };
      throw new Error("conversation memory could not be loaded: " + error.message);
    }
  }
  save(memory) {
    const snapshot = memory.snapshot();
    const write = async () => {
      await mkdir(dirname(this.filePath), { recursive: true });
      const temporary = this.filePath + ".tmp";
      await writeFile(temporary, JSON.stringify(snapshot, null, 2), "utf8");
      await rename(temporary, this.filePath);
    };
    this.pending = this.pending.then(write, write);
    return this.pending.then(() => memory.stats());
  }
}
