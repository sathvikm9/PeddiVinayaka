import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { StoredResult } from "./types.js";

type StateMap = Record<string, StoredResult>;

export class StateStore {
  constructor(private readonly filePath: string) {}

  async load(): Promise<StateMap> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      return JSON.parse(raw) as StateMap;
    } catch (error) {
      const nodeError = error as NodeJS.ErrnoException;
      if (nodeError.code === "ENOENT") {
        return {};
      }

      throw error;
    }
  }

  async save(state: StateMap): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(state, null, 2), "utf8");
  }
}
