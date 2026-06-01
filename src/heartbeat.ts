import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { HeartbeatState } from "./types.js";

export async function writeHeartbeat(
  filePath: string,
  phase: HeartbeatState["phase"],
  pid: number
): Promise<void> {
  const heartbeat: HeartbeatState = {
    updatedAt: new Date().toISOString(),
    phase,
    pid
  };

  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(heartbeat, null, 2), "utf8");
}

export async function readHeartbeat(filePath: string): Promise<HeartbeatState | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as HeartbeatState;
  } catch (error) {
    const nodeError = error as NodeJS.ErrnoException;
    if (nodeError.code === "ENOENT") {
      return null;
    }

    throw error;
  }
}
