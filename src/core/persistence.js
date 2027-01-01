import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
export class KnowledgePersistence {
  constructor(filePath) { this.filePath = filePath; }
  async load(store) {
    try {
      const snapshot = JSON.parse(await readFile(this.filePath, "utf8"));
      store.restore(snapshot);
      return { loaded: true, records: store.stats().records };
    } catch (error) {
      if (error.code === "ENOENT") return { loaded: false, records: 0 };
      throw new Error("knowledge database could not be loaded: " + error.message);
    }
  }
  async save(store) {
    await mkdir(dirname(this.filePath), { recursive: true });
    const temporary = this.filePath + ".tmp";
    await writeFile(temporary, JSON.stringify(store.snapshot(), null, 2), "utf8");
    await rename(temporary, this.filePath);
    return store.stats();
  }
}
