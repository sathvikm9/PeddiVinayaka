import { getAppConfig } from "./config.js";
import { checkAmcApiAvailability } from "./checkers/amc-api-checker.js";
import { RateLimitError, checkAvailability } from "./checkers/html-checker.js";
import { writeHeartbeat } from "./heartbeat.js";
import { EmailNotifier } from "./notifier.js";
import { StateStore } from "./state-store.js";
import { loadWatchlist } from "./watchlist.js";
import { AppConfig, WatchTarget } from "./types.js";

const MAX_BACKOFF_MS = 10 * 60_000;

function computeRateLimitBackoffMs(
  consecutiveRateLimits: number,
  pollIntervalMs: number,
  configuredBackoffMs?: number
): number {
  if (configuredBackoffMs !== undefined) {
    return Math.max(configuredBackoffMs, pollIntervalMs);
  }

  const multiplier = Math.max(1, 2 ** (consecutiveRateLimits - 1));
  return Math.min(pollIntervalMs * multiplier, MAX_BACKOFF_MS);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeLoopDelayMs(appConfig: AppConfig, startedAt: number, finishedAt: number): number {
  const randomWindowMs =
    appConfig.pollIntervalMinMs +
    Math.floor(Math.random() * (appConfig.pollIntervalMaxMs - appConfig.pollIntervalMinMs + 1));
  const jitterMs = Math.floor(Math.random() * (appConfig.jitterMs + 1));
  const elapsedMs = finishedAt - startedAt;
  return Math.max(0, randomWindowMs + jitterMs - elapsedMs);
}

function shouldStop(appConfig: AppConfig): boolean {
  if (!appConfig.stopAtIso) {
    return false;
  }

  return Date.now() >= Date.parse(appConfig.stopAtIso);
}

async function runCycle(
  appConfig: AppConfig,
  watchlist: WatchTarget[],
  stateStore: StateStore,
  notifier: EmailNotifier
): Promise<void> {
  const previousState = await stateStore.load();
  const nextState = { ...previousState };
  const now = Date.now();
  const tasks = watchlist.map(async (target, index) => {
    const staggerDelayMs = index * appConfig.staggerMs;
    if (staggerDelayMs > 0) {
      await sleep(staggerDelayMs);
    }

    const previous = previousState[target.id];
    const nextAttemptAt = previous?.nextAttemptAt ? Date.parse(previous.nextAttemptAt) : undefined;

    if (nextAttemptAt && nextAttemptAt > now) {
      console.log(
        `[skip] ${target.id}: backing off until ${new Date(nextAttemptAt).toISOString()}`
      );
      return;
    }

    try {
      const result =
        target.provider === "amc-api"
          ? await checkAmcApiAvailability(target, appConfig.requestTimeoutMs, appConfig)
          : await checkAvailability(target, appConfig.requestTimeoutMs, appConfig);

      if (result.available && result.availableSeatGroups.length === 0) {
        console.log(`[skip-alert] ${target.id}: available but no qualified seat group was parsed`);
      } else if (result.available) {
        await notifier.sendAvailabilityAlert(result);
        console.log(`[alert] ${target.id}: email sent`);
      } else {
        console.log(
          `[check] ${target.id}: available=${result.available} detail="${result.details}"`
        );
      }

      nextState[target.id] = {
        available: result.available,
        checkedAt: result.checkedAt,
        consecutiveRateLimits: 0
      };
    } catch (error) {
      if (error instanceof RateLimitError) {
        const consecutiveRateLimits = (previous?.consecutiveRateLimits ?? 0) + 1;
        const backoffMs = computeRateLimitBackoffMs(
          consecutiveRateLimits,
          appConfig.pollIntervalMs,
          target.availability.rateLimitBackoffMs
        );
        const retryAt = new Date(now + backoffMs).toISOString();

        nextState[target.id] = {
          available: previous?.available ?? false,
          checkedAt: previous?.checkedAt ?? new Date(now).toISOString(),
          consecutiveRateLimits,
          nextAttemptAt: retryAt
        };

        console.error(
          `[error] ${target.id}: rate limited, retrying after backoff at ${retryAt}`
        );
        return;
      }

      nextState[target.id] = {
        available: previous?.available ?? false,
        checkedAt: previous?.checkedAt ?? new Date(now).toISOString(),
        consecutiveRateLimits: previous?.consecutiveRateLimits ?? 0,
        nextAttemptAt: previous?.nextAttemptAt
      };

      const message = error instanceof Error ? error.message : String(error);
      console.error(`[error] ${target.id}: ${message}`);
    }
  });

  await Promise.all(tasks);

  await stateStore.save(nextState);
}

async function main(): Promise<void> {
  const appConfig = getAppConfig();
  const watchlist = await loadWatchlist(appConfig.watchlistPath);
  const stateStore = new StateStore(appConfig.statePath);
  const notifier = new EmailNotifier(appConfig.smtp);

  await writeHeartbeat(appConfig.heartbeatPath, "starting", process.pid);

  while (true) {
    if (shouldStop(appConfig)) {
      await writeHeartbeat(appConfig.heartbeatPath, "stopped", process.pid);
      console.log(`[stop] Reached configured stop time ${appConfig.stopAtIso}`);
      return;
    }

    const startedAt = Date.now();
    await writeHeartbeat(appConfig.heartbeatPath, "running", process.pid);
    await runCycle(appConfig, watchlist, stateStore, notifier);
    await writeHeartbeat(appConfig.heartbeatPath, "running", process.pid);
    const delayMs = computeLoopDelayMs(appConfig, startedAt, Date.now());

    if (shouldStop(appConfig)) {
      await writeHeartbeat(appConfig.heartbeatPath, "stopped", process.pid);
      console.log(`[stop] Reached configured stop time ${appConfig.stopAtIso}`);
      return;
    }

    await sleep(delayMs);
  }
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
