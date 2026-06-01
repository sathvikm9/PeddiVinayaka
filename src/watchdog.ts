import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getAppConfig } from "./config.js";
import { readHeartbeat } from "./heartbeat.js";

interface WatchdogState {
  lastAlertedAt?: string;
  stale: boolean;
}

async function loadWatchdogState(filePath: string): Promise<WatchdogState> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as WatchdogState;
  } catch (error) {
    const nodeError = error as NodeJS.ErrnoException;
    if (nodeError.code === "ENOENT") {
      return { stale: false };
    }

    throw error;
  }
}

async function saveWatchdogState(filePath: string, state: WatchdogState): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(state, null, 2), "utf8");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const appConfig = getAppConfig();
  const intervalMs = Math.max(30_000, Math.floor(appConfig.pollIntervalMs / 2));

  while (true) {
    const heartbeat = await readHeartbeat(appConfig.heartbeatPath);
    const watchdogState = await loadWatchdogState(appConfig.watchdogStatePath);
    const now = Date.now();

    if (!heartbeat) {
      if (!watchdogState.stale) {
        await saveWatchdogState(appConfig.watchdogStatePath, {
          stale: true,
          lastAlertedAt: new Date(now).toISOString()
        });
      }

      await sleep(intervalMs);
      continue;
    }

    const heartbeatAgeMs = now - Date.parse(heartbeat.updatedAt);
    const isStale = heartbeat.phase !== "stopped" && heartbeatAgeMs > appConfig.watchdogStaleMs;

    if (isStale && !watchdogState.stale) {
      await saveWatchdogState(appConfig.watchdogStatePath, {
        stale: true,
        lastAlertedAt: new Date(now).toISOString()
      });
    } else if (!isStale && watchdogState.stale) {
      await saveWatchdogState(appConfig.watchdogStatePath, {
        stale: false,
        lastAlertedAt: watchdogState.lastAlertedAt
      });
    }

    await sleep(intervalMs);
  }
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
