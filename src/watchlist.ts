import { readFile } from "node:fs/promises";
import { validateWatchlist } from "./config.js";
import { WatchTarget } from "./types.js";

export async function loadWatchlist(filePath: string): Promise<WatchTarget[]> {
  const raw = await readFile(filePath, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  return validateWatchlist(parsed);
}
