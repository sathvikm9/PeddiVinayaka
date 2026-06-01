import { config as loadDotEnv } from "dotenv";
import path from "node:path";
import { AppConfig, WatchTarget } from "./types.js";

loadDotEnv();

function required(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }

  return value.toLowerCase() === "true";
}

function parseNumber(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);

  if (Number.isNaN(parsed)) {
    throw new Error(`Expected number, received "${value}"`);
  }

  return parsed;
}

export function getAppConfig(): AppConfig {
  const pollIntervalMs = parseNumber(process.env.POLL_INTERVAL_MS, 60_000);
  const pollIntervalMinMs = parseNumber(
    process.env.POLL_INTERVAL_MIN_MS,
    pollIntervalMs
  );
  const pollIntervalMaxMs = parseNumber(
    process.env.POLL_INTERVAL_MAX_MS,
    pollIntervalMs
  );
  const requestTimeoutMs = parseNumber(process.env.REQUEST_TIMEOUT_MS, 15_000);

  if (pollIntervalMinMs > pollIntervalMaxMs) {
    throw new Error("POLL_INTERVAL_MIN_MS cannot be greater than POLL_INTERVAL_MAX_MS");
  }

  return {
    pollIntervalMs,
    pollIntervalMinMs,
    pollIntervalMaxMs,
    requestTimeoutMs,
    staggerMs: parseNumber(process.env.STAGGER_MS, 12_000),
    jitterMs: parseNumber(process.env.JITTER_MS, 5_000),
    browserExecutablePath: required("PLAYWRIGHT_EXECUTABLE_PATH"),
    amcApi: {
      baseUrl: process.env.AMC_API_BASE_URL ?? "https://api.amctheatres.com",
      vendorKey: process.env.AMC_VENDOR_KEY || undefined
    },
    stopAtIso: process.env.STOP_AT_ISO || undefined,
    watchlistPath: path.resolve(process.env.WATCHLIST_PATH ?? "./watchlist.json"),
    statePath: path.resolve(process.env.STATE_PATH ?? "./state/ticket-state.json"),
    heartbeatPath: path.resolve(process.env.HEARTBEAT_PATH ?? "./state/heartbeat.json"),
    watchdogStatePath: path.resolve(process.env.WATCHDOG_STATE_PATH ?? "./state/watchdog-state.json"),
    watchdogStaleMs: parseNumber(
      process.env.WATCHDOG_STALE_MS,
      pollIntervalMs * 2 + requestTimeoutMs + 30_000
    ),
    smtp: {
      host: required("SMTP_HOST"),
      port: parseNumber(process.env.SMTP_PORT, 587),
      secure: parseBoolean(process.env.SMTP_SECURE, false),
      user: required("SMTP_USER"),
      pass: required("SMTP_PASS"),
      from: required("EMAIL_FROM"),
      to: required("EMAIL_TO")
    }
  };
}

export function validateWatchlist(input: unknown): WatchTarget[] {
  if (!Array.isArray(input)) {
    throw new Error("Watchlist must be an array");
  }

  return input.map((item, index) => {
    if (
      typeof item !== "object" ||
      item === null ||
      typeof item.id !== "string" ||
      typeof item.provider !== "string" ||
      typeof item.label !== "string" ||
      typeof item.url !== "string" ||
      typeof item.availability !== "object" ||
      item.availability === null ||
      !Array.isArray(item.availability.selectors) ||
      !Array.isArray(item.availability.keywords)
    ) {
      throw new Error(`Invalid watchlist entry at index ${index}`);
    }

    if (item.provider === "amc-api") {
      if (
        typeof item.amcApi !== "object" ||
        item.amcApi === null ||
        typeof item.amcApi.theatreNumber !== "number" ||
        typeof item.amcApi.date !== "string"
      ) {
        throw new Error(`AMC API watchlist entry at index ${index} is missing amcApi config`);
      }
    }

    return item as WatchTarget;
  });
}
